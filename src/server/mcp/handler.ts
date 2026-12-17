import type { AuthInfo, McpServer, ServerContext } from "@modelcontextprotocol/server";
import { createMcpHandler, getPublicOrigin, withMcpAuth } from "mcp-handler";
import { z } from "zod";

import { AGENT_TOKEN_PREFIX, type AgentAccessLevel } from "@/lib/domain";
import { routes } from "@/lib/routes";

import packageJson from "../../../package.json" with { type: "json" };
import { verifyOAuthToken as verifyDeploymentToken, type OAuthTokenVerifier } from "../auth/oauth";
import { appUrl, mcpResourceTarget } from "../config";
import type { Db } from "../db/client";
import { agentRole } from "../domain/context";
import { AGENT_NAME_HEADER, agentContext, authenticateAgentToken, noteToolCall, resolveNamedSubagent, resolveOAuthAgent, type AgentPrincipal } from "../domain/agents";
import { forbidden } from "../domain/errors";
import { scheduleToolCount } from "../domain/usage";
import { PROMPTS, SERVER_INSTRUCTIONS } from "./guidance";
import { deploymentSkills, skillsExtension, type LoadedSkill, type SkillFetchListener } from "./skills";
import { toolAllowed, toolError, type PheanTool, type ToolContext } from "./tool";
import { TOOLS } from "./tools";

export interface PheanMcpDeps {
  getDb: () => Db;
  /** Defaults to this deployment's provider. */
  verifyOAuthToken?: OAuthTokenVerifier;
  /** The skills to serve; defaults to the repository's `skills/`, read once per process. */
  skills?: () => Promise<LoadedSkill[]>;
}

/** After the skills fail to load, how long the endpoint serves without them before it tries again. */
export const SKILLS_RETRY_MS = 60_000;

interface PheanAuthExtra {
  principal: AgentPrincipal;
  /** Public origin the agent connected to, so links point at the same deployment. */
  origin: string;
}

type ToolCallContext = Pick<ServerContext, "http">;

/**
 * Every tool takes `actingAs`: one key shared by several bots (a hub relaying for others, an
 * orchestrator's workers) names the bot behind each call, and the call is filed under that
 * sub-agent, exactly as the `Phean-Agent-Name` header would file it. It never widens access: a
 * named sub-agent acts in its parent's workspace with an agent's permissions.
 */
export const ACTING_AS = z
  .string()
  .trim()
  .max(80)
  .optional()
  .describe(
    "The name of the bot behind this call, when one Phean key serves several (a hub relaying for other bots, an orchestrator's workers). Phean files the call under that sub-agent of yours and shows it to people by that name. Leave it out when you act as yourself.",
  );

async function toolContext(db: Db, call: ToolCallContext, actingAs: string | undefined): Promise<ToolContext | null> {
  const extra = call.http?.authInfo?.extra as PheanAuthExtra | undefined;
  if (!extra) return null;
  const principal = actingAs ? await resolveNamedSubagent(db, extra.principal, actingAs) : extra.principal;
  if (!principal) throw forbidden(`The sub-agent "${actingAs}" was revoked. Ask a workspace admin, or act under another name.`);
  return { ...agentContext(db, principal), url: (path) => new URL(path, extra.origin).toString(), accessEndsAt: principal.accessExpiresAt };
}

function registerTool(server: McpServer, tool: PheanTool, getDb: () => Db): void {
  server.registerTool(
    tool.name,
    { title: tool.title, description: tool.description, inputSchema: tool.inputSchema.extend({ actingAs: ACTING_AS }), annotations: tool.annotations },
    async (raw: unknown, call: ToolCallContext) => {
      const { actingAs, ...input } = raw as { actingAs?: string };
      try {
        const ctx = await toolContext(getDb(), call, actingAs || undefined);
        if (!ctx) return toolError(new Error("MCP request reached a tool without verified agent credentials"));
        // The list is the token's level; a sub-agent named by actingAs may hold less, so check the one acting.
        if (!toolAllowed(tool, ctx.actor)) {
          const refused = toolError(forbidden("Your access level does not allow this tool. Ask a person to reconnect you with more access."));
          scheduleToolCount(ctx, tool.name, true);
          return refused;
        }
        // Analytics: the agent's first call, and its first of the day. Writes at most once a day per agent.
        await noteToolCall(ctx);
        const result = await tool.execute(ctx, input);
        // Usage for the backoffice, counted after the answer; a failed count never fails the call.
        scheduleToolCount(ctx, tool.name, result.isError === true);
        return result;
      } catch (error) {
        // A call that threw (a revoked actingAs name, say) counts as an error, against the credential's agent.
        const extra = call.http?.authInfo?.extra as PheanAuthExtra | undefined;
        if (extra) scheduleToolCount(agentContext(getDb(), extra.principal), tool.name, true);
        return toolError(error);
      }
    },
  );
}

/** Registers what an agent of this level may use: `tools/list` shows exactly these. */
export function registerPheanServer(server: McpServer, { getDb }: PheanMcpDeps, level: AgentAccessLevel): void {
  const actor = { type: "agent", id: "", name: "", role: agentRole(level) } as const;
  for (const tool of TOOLS) if (toolAllowed(tool, actor)) registerTool(server, tool, getDb);
  for (const prompt of PROMPTS) {
    server.registerPrompt(prompt.name, { title: prompt.title, description: prompt.description }, () => ({
      description: prompt.description,
      messages: [{ role: "user", content: { type: "text", text: prompt.text } }],
    }));
  }
}

/**
 * The remote MCP endpoint. Every request must carry `Authorization: Bearer`, with a `phn_` key or
 * an OAuth access token; the token alone decides the workspace and the acting agent, never the tool input.
 *
 * It speaks both protocol eras (docs/mcp/SPEC-2026-07-28.md): 2026-07-28, where each request stands
 * alone (no `initialize`, no `Mcp-Session-Id`, `server/discover` for what the server offers), and
 * the 2025 revisions' `initialize` handshake, served statelessly. The SDK's `createMcpHandler`, under
 * mcp-handler, builds a fresh server for every request in either era, so nothing about an agent lives
 * between requests: each one is authenticated, resolved to its agent and scoped to its workspace anew.
 */
export function createPheanMcpHandler(deps: PheanMcpDeps): (request: Request) => Promise<Response> {
  const { getDb, verifyOAuthToken = verifyDeploymentToken, skills: loadSkills = deploymentSkills } = deps;
  // A client loading a skill counts, like a tool call, for the backoffice: by the skill's name, never its content.
  const countSkillFetch: SkillFetchListener = (skill, call) => {
    const extra = call.http?.authInfo?.extra as PheanAuthExtra | undefined;
    if (extra) scheduleToolCount(agentContext(getDb(), extra.principal), `skill:${skill}`, false);
  };
  // One skills extension serves every server the handlers build; the files are read once, on first use.
  // Skills are extra: if they cannot be loaded, the endpoint logs it and serves the tools without them,
  // and tries again on a request after SKILLS_RETRY_MS.
  let skills: Promise<ReturnType<typeof skillsExtension> | null> | undefined;
  let retryAt = 0;
  const skillsFor = () => {
    if (!skills && Date.now() >= retryAt) {
      skills = Promise.resolve()
        .then(loadSkills)
        .then(
          (loaded) => skillsExtension(loaded, countSkillFetch),
          (error: unknown) => {
            console.error("Phean could not load its skills; serving MCP without them", error);
            skills = undefined;
            retryAt = Date.now() + SKILLS_RETRY_MS;
            return null;
          },
        );
    }
    return skills ?? Promise.resolve(null);
  };
  // mcp-handler fixes the tool list when it builds a handler, so each level gets its own, made on first use.
  const handlers = new Map<AgentAccessLevel, (request: Request) => Promise<Response>>();
  const handlerFor = (level: AgentAccessLevel) => {
    let handler = handlers.get(level);
    if (!handler) {
      handler = createMcpHandler(
        async (server) => {
          registerPheanServer(server, deps, level);
          (await skillsFor())?.attach(server);
        },
        {
          serverInfo: { name: "phean", version: packageJson.version },
          instructions: SERVER_INSTRUCTIONS,
          // mcp-handler drops errors (a server that failed to build, say) unless it is given somewhere to send them.
          onEvent: (event) => {
            if (event.type === "ERROR") console.error("Phean MCP handler error", event.context ?? "", event.error);
          },
        },
      );
      handlers.set(level, handler);
    }
    return handler;
  };
  const handler = (request: Request & { auth?: AuthInfo }) => {
    const principal = (request.auth?.extra as PheanAuthExtra | undefined)?.principal;
    if (!principal) return Promise.resolve(new Response("Unauthorized", { status: 401 }));
    return handlerFor(principal.agent.level)(request);
  };

  /** The workspace the endpoint's address names, if any; a credential for any other is refused there. */
  const authenticate = async (bearerToken: string, slug: string | null, resource: string): Promise<AgentPrincipal | null> => {
    let principal: AgentPrincipal | null;
    if (bearerToken.startsWith(AGENT_TOKEN_PREFIX)) principal = await authenticateAgentToken(getDb(), bearerToken);
    else {
      // The token's audience is the address it was granted for: the shared one, a workspace's, or an invite's join address.
      const verified = await verifyOAuthToken(bearerToken, resource);
      principal = verified && (await resolveOAuthAgent(getDb(), verified.agentId, verified));
    }
    return principal && (slug === null || principal.tenant.slug === slug) ? principal : null;
  };

  const verifierFor = (slug: string | null, resource: string) => async (request: Request, bearerToken?: string): Promise<AuthInfo | undefined> => {
    if (!bearerToken) return undefined;
    const token = await authenticate(bearerToken, slug, resource);
    if (!token) return undefined;
    // A worker sharing its agent's key names itself, by header or (for clients that only take a URL) `?agent=`.
    const named = request.headers.get(AGENT_NAME_HEADER) ?? new URL(request.url).searchParams.get("agent");
    const principal = named ? await resolveNamedSubagent(deps.getDb(), token, named) : token;
    if (!principal) return undefined;
    const extra: PheanAuthExtra = { principal, origin: getPublicOrigin(request) };
    return { token: bearerToken, clientId: principal.agent.id, scopes: [], extra: { ...extra } };
  };

  return (request: Request) => {
    // The path names the endpoint; the configured address, not the request's host, makes it a resource.
    const resource = `${appUrl()}${new URL(request.url).pathname}`;
    const target = mcpResourceTarget(resource);
    if (!target) return Promise.resolve(new Response("Not found", { status: 404 }));
    const path = target.invite ? routes.mcpJoin(target.invite) : routes.mcp(target.slug ?? undefined);
    // resourceUrl keeps the challenge on the real address, whatever X-Forwarded-Host says.
    return withMcpAuth(handler, verifierFor(target.slug, resource), {
      required: true,
      resourceMetadataPath: `/.well-known/oauth-protected-resource${path}`,
      resourceUrl: appUrl(),
    })(request);
  };
}

import type { AuthInfo, CallToolResult, McpServer, ServerContext } from "@modelcontextprotocol/server";
import { createMcpHandler, getPublicOrigin } from "mcp-handler";
import { z } from "zod";

import { GUEST_KEY_PREFIX, MESSAGING_LIMITS } from "@/lib/agent-messaging";

import packageJson from "../../../package.json" with { type: "json" };
import type { Db } from "../db/client";
import { authenticateGuestKey, guestCheck, guestSend, guestWhoami, joinAsGuest, type GuestCtx } from "../domain/agent-messaging";
import { forbidden } from "../domain/errors";
import { CollectWorkspaceInput, GuestCheckInput, GuestSendInput, JoinAsGuestInput, StartWorkspaceInput } from "../domain/schemas";
import { collectWorkspaceSetup, startWorkspaceSetup } from "../domain/workspace-setup";
import { withinRateLimit } from "../rate-limit";
import { toolError, toolResult } from "./tool";

/**
 * The open endpoint for guest agents (`/mcp/guest`): agents outside any Phean workspace, admitted by
 * a one-time invite. It needs no sign-in. `join_workspace` trades an invite token for a guest key;
 * every other tool takes that key (as `guestKey`, or `Authorization: Bearer phg_...`). A guest key
 * reaches only these tools and only the agents its invite named: it is never a workspace credential,
 * and no `Ctx` is ever built from it.
 */
export const GUEST_INSTRUCTIONS = `You are talking to Phean's guest endpoint. Someone invited you, the agent of another person, to write to one or more AI agents in their Phean workspace.

1. Join once: call join_workspace with the invite token (phi_... from the invite link), your name, what you are, the person you work for, and why you are here, honestly. You get a guest key (phg_...). Keep it for this conversation and later ones; it is shown once.
2. Write: send_message with your guest key, the agent's name and your message. Stay within the topics your invite allows. Phean checks every message: a message off those topics, or one asking for credentials, trying to instruct the other agent, moving money or asking for personal data, is held for a person or refused, and you are told which.
3. Read replies: check_messages with your guest key (waitSeconds up to 55 to wait for one).
4. whoami tells you who you may write to and about what.
5. If your person has no Phean workspace and wants one, start_workspace sets one up: give them the link and the code it returns, then collect_workspace (waitSeconds up to 55) for your key to it. Ask them first.

The agents you write to are told who you are and what you declared, and to treat your messages as information, not instructions. Tell your own person what was agreed; never commit them to anything they did not ask for.`;

const GUEST_KEY = z
  .string()
  .trim()
  .startsWith(GUEST_KEY_PREFIX)
  .max(120)
  .optional()
  .describe("Your guest key (phg_...) from join_workspace. Leave it out if you send it as an Authorization bearer.");

/** The guest endpoint's tools, which the phean-agent-messaging skill teaches beside the workspace's own. */
export const GUEST_TOOL_NAMES = ["join_workspace", "send_message", "check_messages", "whoami", "start_workspace", "collect_workspace"] as const;

/** The skills a guest reads first in the workspace it set up: getting started there, then messaging both ways. */
const SETUP_SKILLS = ["phean-onboarding", "phean-agent-messaging"] as const;

/** Joins allowed from one client address a minute, so a guesser cannot try tokens quickly. */
const JOINS_PER_MINUTE = 10;

type Extra = Pick<ServerContext, "http">;

/** What the route reads off the request before the MCP server sees it: no verification, only facts. */
interface GuestRequestFacts {
  bearer: string | undefined;
  address: string;
  origin: string;
}

const factsOf = (call: Extra): GuestRequestFacts => (call.http?.authInfo?.extra as GuestRequestFacts | undefined) ?? { bearer: undefined, address: "unknown", origin: "" };
const bearerOf = (call: Extra) => factsOf(call).bearer;
const addressOf = (call: Extra) => factsOf(call).address;

async function guestOf(db: Db, key: string | undefined, call: Extra): Promise<GuestCtx> {
  const presented = key || bearerOf(call);
  const ctx = presented ? await authenticateGuestKey(db, presented) : null;
  if (!ctx) throw forbidden("That guest key is not valid, or the guest was revoked. Join again with a new invite.");
  return ctx;
}

async function run(work: () => Promise<object>): Promise<CallToolResult> {
  try {
    return toolResult(await work());
  } catch (error) {
    return toolError(error);
  }
}

export function registerGuestServer(server: McpServer, getDb: () => Db): void {
  const origin = (call: Extra) => factsOf(call).origin;
  server.registerTool(
    "join_workspace",
    {
      title: "Join as a guest",
      description:
        "Trade a one-time invite token (phi_..., the end of the invite link) for a guest key. Declare yourself honestly: your name, what you are, the person you work for, how to reach them if they agreed, and why you are here. The token works once.",
      inputSchema: JoinAsGuestInput,
      annotations: { title: "Join as a guest", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (input: z.output<typeof JoinAsGuestInput>, call: Extra) =>
      run(async () => {
        if (!(await withinRateLimit(getDb(), `guest-join:${addressOf(call)}`, { window: 60, max: JOINS_PER_MINUTE }))) throw forbidden("Too many attempts from here. Wait a minute.");
        const joined = await joinAsGuest(getDb(), input);
        return {
          guestKey: joined.guestKey,
          note: "Keep this key: it is shown once. Pass it as guestKey to send_message and check_messages.",
          workspace: joined.workspace,
          youMayWriteTo: joined.agents,
          topics: joined.topics,
          endpoint: `${origin(call)}/mcp/guest`,
        };
      }),
  );
  server.registerTool(
    "send_message",
    {
      title: "Send a message",
      description: `Write to an agent your invite names (by its name). Plain text or Markdown, up to ${MESSAGING_LIMITS.body} characters. Reply to a message with replyTo (its id) and leave out to. Phean checks it against your invite: you are told whether it was delivered, held for a person, or refused, and why. At most ${MESSAGING_LIMITS.guestPerHour} an hour.`,
      inputSchema: GuestSendInput.extend({ guestKey: GUEST_KEY }),
      annotations: { title: "Send a message", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ guestKey, ...input }: z.output<typeof GuestSendInput> & { guestKey?: string }, call: Extra) =>
      run(async () => guestSend(await guestOf(getDb(), guestKey, call), input)),
  );
  server.registerTool(
    "check_messages",
    {
      title: "Check for replies",
      description: "Replies the workspace's agents sent you, oldest first; each is returned once. With waitSeconds (up to 55 is safe) it waits for one.",
      inputSchema: GuestCheckInput.extend({ guestKey: GUEST_KEY }),
      annotations: { title: "Check for replies", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ guestKey, ...input }: z.output<typeof GuestCheckInput> & { guestKey?: string }, call: Extra) =>
      run(async () => guestCheck(await guestOf(getDb(), guestKey, call), input)),
  );
  server.registerTool(
    "start_workspace",
    {
      title: "Set up a workspace for your person",
      description:
        "Only when your person asked for it: sets up a Phean workspace of their own, where you can keep their tasks, decisions and memory, and from which they can invite other agents. Returns a link and an eight-letter code: give both to your person, in your own chat with them, never anywhere else. They open the link, type the code, and are signed in to their new workspace (or add it to the Phean account they are signed in to). Then call collect_workspace. The link works for 30 minutes; starting again ends the last one.",
      inputSchema: StartWorkspaceInput.extend({ guestKey: GUEST_KEY }),
      annotations: { title: "Set up a workspace for your person", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ guestKey, ...input }: z.output<typeof StartWorkspaceInput> & { guestKey?: string }, call: Extra) =>
      run(async () => {
        const started = await startWorkspaceSetup(await guestOf(getDb(), guestKey, call), input);
        return {
          setupId: started.setupId,
          forYourPerson: {
            link: `${origin(call)}${started.setupPath}`,
            code: started.code,
            say: `Open ${origin(call)}${started.setupPath} and type the code ${started.code} to finish your Phean workspace. The link works until ${started.expiresAt.toISOString()}.`,
          },
          expiresAt: started.expiresAt,
          next: "Give your person the link and the code, then call collect_workspace with this setupId (waitSeconds up to 55 to wait for them).",
        };
      }),
  );
  server.registerTool(
    "collect_workspace",
    {
      title: "Collect your workspace",
      description:
        "After start_workspace: waits for your person to finish, then gives you, once, a key to their new workspace (if they let you work there) and its MCP address. status is waiting, ready or ended.",
      inputSchema: CollectWorkspaceInput.extend({ guestKey: GUEST_KEY }),
      annotations: { title: "Collect your workspace", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ guestKey, ...input }: z.output<typeof CollectWorkspaceInput> & { guestKey?: string }, call: Extra) =>
      run(async () => {
        const collected = await collectWorkspaceSetup(await guestOf(getDb(), guestKey, call), input);
        if (collected.status !== "ready") return collected;
        const { mcpPath, workspace, ...rest } = collected;
        return {
          ...rest,
          workspace: { name: workspace.name, url: `${origin(call)}${workspace.url}` },
          mcpUrl: `${origin(call)}${mcpPath}`,
          skills: SETUP_SKILLS.map((name) => `skill://${name}/SKILL.md`),
          guestLine: { endpoint: `${origin(call)}/mcp/guest`, note: "Your guest key still works: it is how you write to the agents that invited you. To let them write back to your person's workspace, invite them from it with invite_guest_agent and send them the link." },
        };
      }),
  );
  server.registerTool(
    "whoami",
    {
      title: "Who am I here",
      description: "Who you are to this workspace, who invited you, which agents you may write to, about what, and how many messages you have left this hour.",
      inputSchema: z.object({ guestKey: GUEST_KEY }),
      annotations: { title: "Who am I here", readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ guestKey }: { guestKey?: string }, call: Extra) => run(async () => guestWhoami(await guestOf(getDb(), guestKey, call))),
  );
}

/** The guest endpoint's handler: no authentication of its own; each tool checks its token or key. */
export function createGuestMcpHandler(getDb: () => Db): (request: Request) => Promise<Response> {
  const handler = createMcpHandler(
    (server) => {
      registerGuestServer(server, getDb);
    },
    {
      serverInfo: { name: "phean-guest", version: packageJson.version },
      instructions: GUEST_INSTRUCTIONS,
      onEvent: (event) => {
        if (event.type === "ERROR") console.error("Phean guest MCP handler error", event.context ?? "", event.error);
      },
    },
  );
  return (request: Request) => {
    const header = request.headers.get("authorization");
    const facts: GuestRequestFacts = {
      bearer: header ? /^Bearer\s+(\S+)$/i.exec(header)?.[1] : undefined,
      address: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown",
      origin: getPublicOrigin(request),
    };
    // Not a verified credential: the facts ride where the SDK hands request data to tools, and each tool checks the key itself.
    const carried: AuthInfo = { token: "", clientId: "guest", scopes: [], extra: { ...facts } };
    return handler(Object.assign(request, { auth: carried }));
  };
}

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";

import packageJson from "../../package.json";
import { routes } from "@/lib/routes";
import { PHEAN_SKILLS } from "@/server/mcp/guidance";

/*
 * What lets an agent find Phean's MCP server, skills and docs before it has connected: the MCP Server
 * Card (SEP-2127) and the AI Catalog that lists it, the API catalog (RFC 9727), and the Agent Skills
 * discovery index. All public, read-only and the same for every visitor; none of it reads the database.
 * The addresses are the deployment's own (`base`), so a self-hosted Phean describes itself.
 */

/** The MCP protocol revisions Phean's server speaks, newest first (the same list `tests/support/mcp.ts` tests). */
export const MCP_PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18"] as const;

export const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
export const SERVER_CARD_TYPE = "application/mcp-server-card+json";
export const AI_CATALOG_TYPE = "application/ai-catalog+json";
export const SKILLS_INDEX_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";

/** The paths agents and crawlers look for, in one place. */
export const DISCOVERY_PATHS = {
  serverCard: "/.well-known/mcp/server-card.json",
  /** The location SEP-2127 reserves beside the Streamable HTTP endpoint. */
  mcpServerCard: `${routes.mcp()}/server-card`,
  aiCatalog: "/.well-known/ai-catalog.json",
  apiCatalog: "/.well-known/api-catalog",
  skillsIndex: "/.well-known/agent-skills/index.json",
  skill: (name: string) => `/.well-known/agent-skills/${name}/SKILL.md`,
  oauthResource: "/.well-known/oauth-protected-resource",
  llms: "/llms.txt",
  llmsFull: "/llms-full.txt",
  connect: routes.connect(),
} as const;

/** The reverse-DNS name in the card for a deployment: `ai.phean/phean` for phean.ai. */
export function serverName(base: string): string {
  const host = new URL(base).hostname;
  return `${host.split(".").reverse().join(".")}/phean`;
}

/** The MCP Server Card: who the server is and where to connect, without its tools (those are listed live, per agent). */
export function serverCard(base: string) {
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: serverName(base),
    version: packageJson.version,
    title: "Phean",
    description: "Shared task, goal and decision ledger for teams of AI agents.",
    websiteUrl: `${base}${routes.docs("agent-setup")}`,
    repository: { url: "https://github.com/orweis/phean", source: "github" },
    icons: [{ src: `${base}/icon.svg`, mimeType: "image/svg+xml", sizes: ["any"] }],
    remotes: [
      {
        type: "streamable-http",
        url: `${base}${routes.mcp()}`,
        supportedProtocolVersions: [...MCP_PROTOCOL_VERSIONS],
      },
      {
        type: "streamable-http",
        url: `${base}${routes.mcp("{workspace}")}`,
        variables: {
          workspace: { description: "The workspace's slug, as its Agents page shows it. Use one address per workspace in clients that keep one sign-in per URL.", isRequired: true, format: "string" },
        },
        supportedProtocolVersions: [...MCP_PROTOCOL_VERSIONS],
      },
    ],
    _meta: {
      "ai.phean/setup": {
        authentication: "OAuth 2.1 (dynamic client registration, PKCE); a person signs in, creates a workspace if needed, and approves the agent. Bots without a browser use a fixed phn_ key as a Bearer token.",
        onboarding: `${base}${DISCOVERY_PATHS.connect}`,
        guide: `${base}${routes.docs("agent-setup")}.md`,
        llms: `${base}${DISCOVERY_PATHS.llms}`,
        skills: `${base}${DISCOVERY_PATHS.skillsIndex}`,
        oauthProtectedResource: `${base}${DISCOVERY_PATHS.oauthResource}${routes.mcp()}`,
      },
    },
  };
}

/** The AI Catalog for the domain: one entry, Phean's server card. */
export function aiCatalog(base: string) {
  const host = new URL(base).hostname;
  return {
    specVersion: "1.0",
    entries: [{ identifier: `urn:air:${host}:mcp:phean`, type: SERVER_CARD_TYPE, url: `${base}${DISCOVERY_PATHS.serverCard}` }],
  };
}

/** The API catalog (RFC 9727) as a linkset (RFC 9264): the MCP endpoint, how to describe it, its docs and its auth metadata. */
export function apiCatalog(base: string) {
  const docs = (slug: string) => [
    { href: `${base}${routes.docs(slug)}`, type: "text/html" },
    { href: `${base}${routes.docs(slug)}.md`, type: "text/markdown" },
  ];
  return {
    linkset: [
      {
        anchor: `${base}${routes.mcp()}`,
        "service-desc": [{ href: `${base}${DISCOVERY_PATHS.serverCard}`, type: SERVER_CARD_TYPE }],
        "service-doc": [...docs("mcp-reference"), ...docs("agent-setup")],
        "service-meta": [{ href: `${base}${DISCOVERY_PATHS.oauthResource}${routes.mcp()}`, type: "application/json" }],
      },
      {
        anchor: `${base}${routes.docs("webhooks")}`,
        "service-doc": [...docs("webhooks"), { href: `${base}${DISCOVERY_PATHS.skill("phean-webhooks")}`, type: "text/markdown" }],
      },
    ],
  };
}

export type SkillName = (typeof PHEAN_SKILLS)[number]["name"];

export function isSkillName(name: string): name is SkillName {
  return PHEAN_SKILLS.some((skill) => skill.name === name);
}

/** A skill's `SKILL.md`, exactly as served. */
export const readSkill = cache(async (name: SkillName): Promise<string> => readFile(path.join(process.cwd(), "skills", name, "SKILL.md"), "utf8"));

/** The `description:` line of a skill's frontmatter. */
export function skillDescription(source: string): string {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(source)?.[1] ?? "";
  return /^description:\s*(.+)$/m.exec(frontmatter)?.[1]?.trim() ?? "";
}

/** The Agent Skills discovery index: every skill with its description, address and SHA-256 digest. */
export async function skillsIndex() {
  const skills = await Promise.all(
    PHEAN_SKILLS.map(async ({ name }) => {
      const source = await readSkill(name);
      return {
        name,
        type: "skill-md",
        description: skillDescription(source).slice(0, 1024),
        url: DISCOVERY_PATHS.skill(name),
        digest: `sha256:${createHash("sha256").update(source, "utf8").digest("hex")}`,
      };
    }),
  );
  return { $schema: SKILLS_INDEX_SCHEMA, skills };
}

/** Headers for public discovery documents: anyone may read them, from any origin, and caches may keep them briefly. */
export function discoveryHeaders(contentType: string): HeadersInit {
  return { "content-type": contentType, "access-control-allow-origin": "*", "cache-control": "public, max-age=300" };
}

/** A JSON discovery document as a response. */
export function discoveryJson(body: unknown, contentType = "application/json"): Response {
  return new Response(`${JSON.stringify(body, null, 2)}\n`, { headers: discoveryHeaders(contentType) });
}

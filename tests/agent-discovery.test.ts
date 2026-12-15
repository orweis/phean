import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { GET as llmsTxt } from "@/app/llms.txt/route";
import { GET as llmsFull } from "@/app/llms-full.txt/route";
import { GET as markdownRoute } from "@/app/md/[[...path]]/route";
import { GET as skillRoute } from "@/app/.well-known/agent-skills/[name]/SKILL.md/route";
import { agentPrompt } from "@/lib/mcp-config";
import { routes } from "@/lib/routes";
import nextConfig from "../next.config";
import { DISCOVERY_PATHS, MCP_PROTOCOL_VERSIONS, SERVER_CARD_SCHEMA, aiCatalog, apiCatalog, serverCard, serverName, skillDescription, skillsIndex } from "@/server/agent-discovery";
import { loadPosts } from "@/server/blog";
import { DOC_SLUGS } from "@/server/docs";
import { absoluteLinks, docMarkdown, homeMarkdown, markdownPath } from "@/server/markdown-pages";
import { PHEAN_SKILLS } from "@/server/mcp/guidance";
import { PROTOCOLS } from "./support/mcp";

const BASE = "https://phean.ai";

describe("the MCP Server Card", () => {
  const card = serverCard(BASE);

  it("names the server, its endpoints and the revisions it speaks, as SEP-2127 shapes it", () => {
    expect(card.$schema).toBe(SERVER_CARD_SCHEMA);
    expect(card.name).toBe("ai.phean/phean");
    expect(card.description.length).toBeLessThanOrEqual(100);
    expect(card.remotes.map((remote) => remote.url)).toEqual([`${BASE}/mcp`, `${BASE}/mcp/w/{workspace}`]);
    for (const remote of card.remotes) {
      expect(remote.type).toBe("streamable-http");
      expect(remote.supportedProtocolVersions).toEqual([...PROTOCOLS]);
    }
    expect(JSON.stringify(card)).not.toMatch(/phn_[A-Za-z0-9]{6,}|whsec_[A-Za-z0-9]|secret/i);
  });

  it("speaks the same protocol revisions the MCP tests run", () => {
    expect([...MCP_PROTOCOL_VERSIONS]).toEqual([...PROTOCOLS]);
  });

  it("names a self-hosted server after its own host", () => {
    expect(serverName("https://tasks.example.com")).toBe("com.example.tasks/phean");
  });

  it("is listed by the domain's AI Catalog and API catalog", () => {
    expect(aiCatalog(BASE).entries).toEqual([{ identifier: "urn:air:phean.ai:mcp:phean", type: "application/mcp-server-card+json", url: `${BASE}${DISCOVERY_PATHS.serverCard}` }]);
    const [mcp] = apiCatalog(BASE).linkset;
    expect(mcp!.anchor).toBe(`${BASE}/mcp`);
    expect(mcp!["service-desc"]).toEqual([{ href: `${BASE}${DISCOVERY_PATHS.serverCard}`, type: "application/mcp-server-card+json" }]);
  });
});

describe("the Agent Skills index", () => {
  it("lists every skill with the digest of the bytes served", async () => {
    const index = await skillsIndex();
    expect(index.skills.map((skill) => skill.name)).toEqual(PHEAN_SKILLS.map((skill) => skill.name));
    for (const skill of index.skills) {
      const bytes = readFileSync(join(process.cwd(), "skills", skill.name, "SKILL.md"));
      expect(skill.digest).toBe(`sha256:${createHash("sha256").update(bytes).digest("hex")}`);
      expect(skill.description.length).toBeGreaterThan(20);
      expect(skill.url).toBe(`/.well-known/agent-skills/${skill.name}/SKILL.md`);
      const response = await skillRoute(new Request(`${BASE}${skill.url}`), { params: Promise.resolve({ name: skill.name }) });
      expect(Buffer.from(await response.arrayBuffer()).equals(bytes), skill.name).toBe(true);
    }
  });

  it("serves no file but a listed skill", async () => {
    const response = await skillRoute(new Request(`${BASE}/x`), { params: Promise.resolve({ name: "../package.json" }) });
    expect(response.status).toBe(404);
  });

  it("reads a skill's description from its frontmatter", () => {
    expect(skillDescription("---\nname: x\ndescription: Does a thing.\n---\n# X")).toBe("Does a thing.");
  });
});

describe("the site as Markdown", () => {
  it("makes site links absolute and sends docs and posts to their twins, leaving code alone", () => {
    const source = "See [Webhooks](/docs/webhooks#register), [docs](/docs), [home](/) and [connect](/connect.md).\n\n```md\n[x](/docs/webhooks)\n```";
    expect(absoluteLinks(source, BASE)).toBe(
      `See [Webhooks](${BASE}/docs/webhooks.md#register), [docs](${BASE}/docs.md), [home](${BASE}/index.md) and [connect](${BASE}/connect.md).\n\n\`\`\`md\n[x](/docs/webhooks)\n\`\`\``,
    );
    expect(markdownPath("/")).toBe("/index.md");
    expect(markdownPath("/blog/a-post")).toBe("/blog/a-post.md");
  });

  it("serves every docs page and post, with its canonical address", async () => {
    const paths = [[], ["docs"], ...DOC_SLUGS.filter((slug) => slug !== "index").map((slug) => ["docs", slug]), ["blog"], ...(await loadPosts()).map((post) => ["blog", post.slug]), ["privacy"], ["app"]];
    for (const path of paths) {
      const response = await markdownRoute(new Request(`${BASE}/md`), { params: Promise.resolve({ path }) });
      expect(response.status, path.join("/")).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
      expect(response.headers.get("vary")).toBe("Accept");
      expect(response.headers.get("link")).toMatch(/^<.+>; rel="canonical"$/);
      expect(await response.text()).toMatch(/^# .+\n\n> .+/);
    }
  });

  it("answers 404 for anything else", async () => {
    for (const path of [["docs", "nope"], ["docs", "index"], ["w"], ["docs", "webhooks", "x"]]) {
      const response = await markdownRoute(new Request(`${BASE}/md`), { params: Promise.resolve({ path }) });
      expect(response.status, path.join("/")).toBe(404);
    }
  });

  it("gives a docs page its own title and description", async () => {
    const page = await docMarkdown("agent-setup", BASE);
    expect(page).toMatch(/^# Set up a workspace with an agent\n\n> /);
    expect(page).toContain(`(${BASE}/docs/quick-connect.md)`);
    expect(await docMarkdown("../secrets", BASE)).toBeUndefined();
  });

  it("points an agent on the landing page at the onboarding guide and the setup page", async () => {
    const home = await homeMarkdown(BASE);
    expect(home).toContain(`${BASE}/connect.md`);
    expect(home).toContain(`${BASE}/docs/agent-setup.md`);
  });

  it("is reached from each page's .md address, and from the page with Accept: text/markdown", async () => {
    const rewrites = await nextConfig.rewrites!();
    const before = (Array.isArray(rewrites) ? rewrites : rewrites.beforeFiles) ?? [];
    const twins = new Map(before.filter((rewrite) => !rewrite.has).map((rewrite) => [rewrite.source, rewrite.destination]));
    expect(twins.get("/docs/:slug.md")).toBe("/md/docs/:slug");
    expect(twins.get("/blog/:slug.md")).toBe("/md/blog/:slug");
    expect(twins.get("/index.md")).toBe("/md");
    const negotiated = before.filter((rewrite) => rewrite.has);
    expect(negotiated.map((rewrite) => rewrite.source)).toEqual(expect.arrayContaining(["/", "/docs", "/docs/:slug", "/blog/:slug", "/sign-in"]));
    for (const rewrite of negotiated) {
      const accept = new RegExp(`^${rewrite.has![0]!.value}$`);
      expect(accept.test("text/markdown, text/html;q=0.9")).toBe(true);
      expect(accept.test("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")).toBe(false);
    }
  });
});

describe("llms.txt", () => {
  it("leads with the quick setup and links every docs page as Markdown", async () => {
    const text = await (await llmsTxt()).text();
    expect(text).toMatch(/^# Phean\n\n> /);
    expect(text.indexOf("## Quick setup")).toBeLessThan(text.indexOf("## Start here"));
    for (const slug of DOC_SLUGS) expect(text).toContain(slug === "index" ? "/docs.md)" : `/docs/${slug}.md)`);
    for (const path of [DISCOVERY_PATHS.serverCard, DISCOVERY_PATHS.skillsIndex, routes.connect(), DISCOVERY_PATHS.skill("phean-webhooks")]) expect(text).toContain(path);
  });

  it("gives llms-full.txt each page's address and links that work outside the site", async () => {
    const text = await (await llmsFull()).text();
    expect(text).toContain("/docs/webhooks\n");
    expect(text).not.toMatch(/\]\(\/docs/);
  });
});

describe("the prompt for any agent on the Agents page", () => {
  it("names the workspace's server and the onboarding guide, and never a key", () => {
    const prompt = agentPrompt("https://phean.ai/mcp/w/acme", "acme");
    expect(prompt).toContain("https://phean.ai/mcp/w/acme");
    expect(prompt).toContain('"phean-acme"');
    expect(prompt).toContain("https://phean.ai/connect.md");
    expect(prompt).not.toMatch(/phn_|Bearer/);
  });
});

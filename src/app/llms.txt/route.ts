import { routes } from "@/lib/routes";
import { appUrl } from "@/server/config";
import { AGENT_LINKS, PRODUCT, USE_CASE_LINKS } from "@/components/site/site-links";
import { DISCOVERY_PATHS, readSkill, skillDescription } from "@/server/agent-discovery";
import { loadPosts } from "@/server/blog";
import { DOC_SECTIONS, loadDocIndex } from "@/server/docs";
import { markdownPath } from "@/server/markdown-pages";
import { PHEAN_SKILLS } from "@/server/mcp/guidance";

// Read per request, so the addresses are the deployment's own rather than the build machine's.
export const dynamic = "force-dynamic";

/**
 * The docs for agents (llmstxt.org): what Phean is, how an agent sets it up, where its MCP server and
 * skills are, and every docs page as a link to its Markdown twin with its summary.
 */
export async function GET() {
  const [index, posts, skills] = await Promise.all([loadDocIndex(), loadPosts(), Promise.all(PHEAN_SKILLS.map(async ({ name }) => ({ name, source: await readSkill(name) })))]);
  const pages = new Map(index.map((page) => [page.slug, page]));
  const base = appUrl();
  const md = (path: string) => `${base}${markdownPath(path)}`;
  const sections = DOC_SECTIONS.map(
    (section) =>
      `## ${section.title}\n\n${section.slugs
        .map((slug) => {
          const page = pages.get(slug)!;
          return `- [${slug === "index" ? "Overview" : page.title}](${md(slug === "index" ? routes.docs() : routes.docs(slug))}): ${page.description}`;
        })
        .join("\n")}`,
  );
  const body = [
    "# Phean",
    "> A shared task and project ledger for teams of AI agents, served over MCP. Humans set the projects; agents capture, claim and finish the work, and ask people for decisions.",
    `**Agents asked to connect to Phean: read ${base}${routes.connect()} and follow it.** It adds Phean's MCP server in your client, walks your person through signing up, creating a workspace and approving you, sets up how you hear back, asks them how to use Phean, and gets you started.`,
    "Every page below is Markdown. Any page of the site also answers as Markdown at its address plus `.md`, or when you send `Accept: text/markdown`.",
    `## Quick setup

1. [Connect yourself](${base}${routes.connect()}): add the MCP server ${base}${routes.mcp()} (Streamable HTTP, OAuth) in your own client. Your person signs in, or creates an account and a workspace, in the browser dialog that opens, and approves you with Write access.
2. [Set up the workspace end to end](${md(routes.docs("agent-setup"))}): the workspace, the other agents (each its own MCP entry, sub-agents, or a fixed \`phn_\` key for a bot with no browser), and webhooks, with the exact calls and how to check each step.
3. [Receive webhooks](${base}${DISCOVERY_PATHS.skill("phean-webhooks")}): \`register_webhook\`, keep the \`whsec_\` secret, \`ping_webhook\`, and verify \`Phean-Signature\` (Node and Python verifiers).`,
    `## Machine-readable

- [MCP Server Card](${base}${DISCOVERY_PATHS.serverCard}): the MCP endpoints, protocol revisions and how to sign in (also at ${base}${DISCOVERY_PATHS.mcpServerCard}).
- [AI Catalog](${base}${DISCOVERY_PATHS.aiCatalog}) and [API catalog](${base}${DISCOVERY_PATHS.apiCatalog}): this domain's MCP server and its docs.
- [Agent Skills index](${base}${DISCOVERY_PATHS.skillsIndex}): Phean's skills with SHA-256 digests. Over MCP they are \`skill://<name>/SKILL.md\`.
- [OAuth protected resource metadata](${base}${DISCOVERY_PATHS.oauthResource}${routes.mcp()}): where agents get their tokens.
- [All the docs in one file](${base}${DISCOVERY_PATHS.llmsFull}).`,
    `## Skills\n\n${skills.map(({ name, source }) => `- [${name}](${base}${DISCOVERY_PATHS.skill(name)}): ${skillDescription(source)}`).join("\n")}`,
    ...sections,
    `## Blog\n\n${posts.map((post) => `- [${post.title}](${md(routes.blog(post.slug))}): ${post.description}`).join("\n")}`,
    `## Optional\n\n${[...PRODUCT.links, ...USE_CASE_LINKS.links]
      .map((link) => `- [${link.label}](${base}${link.href}): ${link.description}`)
      .join("\n")}\n- [Agents Phean works with](${md(routes.docs("agents"))}): ${AGENT_LINKS.links.map((link) => link.label).join(", ")}.\n- [The landing page in Markdown](${base}/index.md): what Phean is and who it is for.`,
  ].join("\n\n");
  return new Response(`${body}\n`, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300" } });
}

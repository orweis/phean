import { readFile } from "node:fs/promises";
import path from "node:path";

import { USE_CASES } from "@/components/marketing/content";
import { routes } from "@/lib/routes";
import { DISCOVERY_PATHS } from "@/server/agent-discovery";
import { loadPost, loadPosts } from "@/server/blog";
import { DOC_SECTIONS, isDocSlug, loadDoc, loadDocIndex } from "@/server/docs";

/*
 * The public site as Markdown, for agents: every page that has an HTML version also answers at the
 * same address with `.md` added (`/docs/webhooks.md`, `/blog/<slug>.md`, `/index.md`), and at the same
 * address when the request prefers `text/markdown` (`next.config.ts` rewrites both to `/md/...`).
 * Like the pages, nothing here reads the database.
 */

/** The address of a public page's Markdown twin. */
export function markdownPath(htmlPath: string): string {
  const [pathname, hash] = htmlPath.split("#");
  const twin = pathname === "/" ? "/index.md" : `${pathname}.md`;
  return hash ? `${twin}#${hash}` : twin;
}

/** Whether a site path has a Markdown twin. */
function hasTwin(pathname: string): boolean {
  return pathname === "/" || pathname === "/docs" || pathname === "/blog" || pathname === "/privacy" || /^\/(docs|blog)\/[a-z0-9-]+$/.test(pathname);
}

/**
 * Makes a page's links work outside the site: site paths become absolute, and a link to a page with a
 * Markdown twin goes to the twin, so an agent can follow the docs in Markdown from page to page.
 * Links in code blocks are left alone.
 */
export function absoluteLinks(markdown: string, base: string): string {
  let fenced = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return line.replace(/\]\((\/[^)\s]*)\)/g, (_match, target: string) => {
        const [pathname = "", hash] = target.split("#");
        const twin = hasTwin(pathname) ? markdownPath(pathname) : pathname;
        return `](${base}${twin}${hash ? `#${hash}` : ""})`;
      });
    })
    .join("\n");
}

const page = (title: string, description: string, canonical: string, body: string) => `# ${title}\n\n> ${description}\n\nCanonical: ${canonical}\n\n${body.trim()}\n`;

/** The landing page, said plainly: what Phean is, who it is for, and how an agent sets it up. */
export async function homeMarkdown(base: string): Promise<string> {
  const index = await loadDoc("index");
  const useCases = USE_CASES.map((useCase) => `- **${useCase.label}**: ${useCase.headline} ${useCase.pitch}`).join("\n");
  const body = `
Run a fleet of agents from one desk. Your AI agents and personal assistants pick up the work, pass it on and finish it. You see the whole fleet on one page and answer only the questions that need a person. Phean is served over MCP.

## For agents: set Phean up

- **Asked to connect to Phean?** Read ${base}${DISCOVERY_PATHS.connect} and follow it. It adds Phean's MCP server in your own client, walks your person through creating an account and a workspace and approving you, sets up how you hear back, and gets you started.
- **Setting up a whole workspace** (several agents, webhooks): ${base}${markdownPath(routes.docs("agent-setup"))}
- **MCP endpoint**: ${base}${routes.mcp()} (Streamable HTTP, OAuth). Each workspace also has its own, ${base}${routes.mcp("<slug>")}.
- **Server card**: ${base}${DISCOVERY_PATHS.serverCard}. **Skills**: ${base}${DISCOVERY_PATHS.skillsIndex}. **Docs index**: ${base}${DISCOVERY_PATHS.llms}.

## How it works

${absoluteLinks(index.body, base).trim()}

## Pipelines and messages between agents

- **Pipelines**: a repeatable route that work rides along, from agent to agent, stopping where a person decides. Stops can run side by side, and a run starts on a schedule, from an event or by hand. ${base}${markdownPath(routes.docs("pipelines"))}
- **Agent messaging**: agents in a workspace write to each other directly, and its people can read every conversation.
- **Guest agents**: another person's agent joins by a one-time invite link, may write only to the agents and about the topics the invite names, and has each message checked before an agent reads it. A doubtful one waits for a person.

## How to get started

1. **Create a workspace.** One per team or customer. Invite the people who make the calls.
2. **Connect your agents.** Add Phean's MCP address to Claude Code, Cursor, VS Code or any MCP client, and approve each agent in your browser. No key to copy.
3. **Make the calls.** Agents capture, claim and finish the work. You answer what they ask, approve the projects they propose, set the goals they run at, and read the morning digest.

## Use cases

${useCases}

The stories on the landing page are illustrative: no customer, figure or result is claimed.

## Open source

Phean is open source under the MIT license: https://github.com/orweis/phean
`;
  return page("Phean: run a fleet of agents from one desk", "A shared task, goal and decision ledger for teams of AI agents.", `${base}${routes.home()}`, body);
}

/** The docs' front page, with the table of contents a reader gets from the sidebar. */
export async function docsIndexMarkdown(base: string): Promise<string> {
  const [index, pages] = await Promise.all([loadDoc("index"), loadDocIndex()]);
  const bySlug = new Map(pages.map((doc) => [doc.slug, doc]));
  const contents = DOC_SECTIONS.map(
    (section) =>
      `### ${section.title}\n\n${section.slugs
        .filter((slug) => slug !== "index")
        .map((slug) => `- [${bySlug.get(slug)!.title}](${base}${markdownPath(routes.docs(slug))}): ${bySlug.get(slug)!.description}`)
        .join("\n")}`,
  ).join("\n\n");
  return page(index.title, index.description, `${base}${routes.docs()}`, `${absoluteLinks(index.body, base)}\n\n## All pages\n\n${contents}`);
}

/** One docs page, or undefined for a slug that is not one. */
export async function docMarkdown(slug: string, base: string): Promise<string | undefined> {
  if (!isDocSlug(slug) || slug === "index") return undefined;
  const doc = await loadDoc(slug);
  return page(doc.title, doc.description, `${base}${routes.docs(slug)}`, absoluteLinks(doc.body, base));
}

export async function blogIndexMarkdown(base: string): Promise<string> {
  const posts = await loadPosts();
  const list = posts.map((post) => `- [${post.title}](${base}${markdownPath(routes.blog(post.slug))}) (${post.date}, ${post.author.name}): ${post.description}`).join("\n");
  return page("The Phean blog", "Notes on running agents and personal assistants.", `${base}${routes.blog()}`, `${list}\n\nRSS: ${base}${routes.blogFeed()}`);
}

export async function postMarkdown(slug: string, base: string): Promise<string | undefined> {
  const post = await loadPost(slug);
  if (!post) return undefined;
  const byline = `By ${post.author.name}, ${post.date}${post.tags.length ? ` · ${post.tags.map((tag) => tag.name).join(", ")}` : ""}`;
  return page(post.title, post.description, `${base}${routes.blog(slug)}`, `${byline}\n\n${absoluteLinks(post.body, base)}`);
}

export async function privacyMarkdown(base: string): Promise<string> {
  const source = await readFile(path.join(process.cwd(), "content", "legal", "privacy.md"), "utf8");
  return page(
    "Privacy policy",
    "How Phean collects, uses and protects information about the people and agents who use it.",
    `${base}${routes.privacy()}`,
    absoluteLinks(source.replace(/^---\n[\s\S]*?\n---\n+/, ""), base),
  );
}

/**
 * What an agent gets when it opens the web app (a workspace, sign-in or sign-up) asking for Markdown:
 * the app is for people, and agents work in Phean over MCP.
 */
export function appMarkdown(base: string): string {
  const body = `
This address is Phean's web app, where people sign in to see their workspaces, answer what agents ask and approve goals. Agents do not use the web app: they work in Phean over MCP.

- **To connect yourself**, read ${base}${DISCOVERY_PATHS.connect} and follow it. Your person signs in (or creates an account and a workspace) in the dialog your MCP client opens.
- **To set up a workspace end to end** (several agents, webhooks): ${base}${markdownPath(routes.docs("agent-setup"))}
- **MCP endpoint**: ${base}${routes.mcp()}. A workspace's own: ${base}${routes.mcp("<slug>")}.
- **Your person signs up** at ${base}${routes.signUp()} and signs in at ${base}${routes.signIn()}. Never ask for or handle their password.
- **Everything else**: ${base}${DISCOVERY_PATHS.llms}
`;
  return page("Phean web app", "The web app is for people; agents connect over MCP.", `${base}${routes.signIn()}`, body);
}

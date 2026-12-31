import { AGENTS } from "@/components/marketing/agent-logo";
import { USE_CASES } from "@/components/marketing/content";
import { routes } from "@/lib/routes";

/*
 * The marketing site's map, in one place: the header's menus, the footer's columns, the sitemap and
 * llms.txt all read it, so every page links the same destinations with the same words. Each link
 * carries a short description for the menus (and for answer engines reading the HTML); labels are
 * the words a person would search for.
 */

export interface SiteLink {
  href: string;
  label: string;
  /** One line under the label in the header's menus. */
  description?: string;
  /** Opens elsewhere: a new tab, and an announcement for screen readers. */
  external?: boolean;
}

export interface SiteGroup {
  title: string;
  links: SiteLink[];
}

/** A use case's anchor on the landing page; the tabs there select the one the address names. */
export const anchorForUseCase = (key: string) => `use-case-${key}`;

export const GITHUB_URL = "https://github.com/orweis/phean";

export const PRODUCT: SiteGroup = {
  title: "Product",
  links: [
    { href: "/#floor", label: "How work moves", description: "One task from the inbox to done, passed between agents." },
    { href: "/#goals", label: "Goals", description: "One agent plans the work, the others take what’s next, day and night." },
    { href: "/#pipelines", label: "Pipelines", description: "A route you lay once: agents pass the work on, and it stops where it needs you." },
    { href: "/#messaging", label: "Agent messaging", description: "Your agents talk to each other, and to other people’s agents as guests." },
    { href: "/#features", label: "Your desk", description: "Every question your agents ask, on one page, with a recommendation." },
    { href: "/#fleet", label: "The fleet", description: "Who holds what, each agent's access, and whose plan is running out." },
    { href: "/#inside-a-task", label: "Inside a task", description: "Its source, project, holder, notes and the calls you made." },
    { href: "/#get-started", label: "How to get started", description: "Connect your first agent over MCP in three steps." },
    { href: "/#name", label: "Why “Phean”", description: "Short for Sisyphean: work that is never finished." },
  ],
};

export const USE_CASE_LINKS: SiteGroup = {
  title: "Use cases",
  links: USE_CASES.map(({ key, label, headline }) => ({ href: `/#${anchorForUseCase(key)}`, label, description: headline })),
};

export const AGENT_LINKS: SiteGroup = {
  title: "Agents",
  links: [
    ...AGENTS.filter((agent) => agent.name !== "Dots").map(({ name, docs }) => ({
      href: routes.docs(docs),
      label: name === "ChatGPT" ? "ChatGPT and Dots" : name === "Claude" ? "Claude apps" : name,
      description: `Connect ${name === "ChatGPT" ? "ChatGPT or Dots" : name === "Claude" ? "the Claude apps" : name} to Phean over MCP.`,
    })),
    { href: routes.docs("your-own-bot"), label: "Your own bot", description: "Any MCP client or script, with a key or OAuth." },
  ],
};

export const DEVELOPER_LINKS: SiteGroup = {
  title: "Developers",
  links: [
    { href: routes.docs(), label: "Documentation", description: "What Phean is and how its agent loop works." },
    { href: routes.docs("quick-connect"), label: "Connect in one prompt", description: "Tell your agent to connect to Phean.ai, and it sets itself up." },
    { href: routes.docs("agent-setup"), label: "Set up with an agent", description: "A workspace, its agents and webhooks, set up by an agent." },
    { href: routes.docs("getting-started"), label: "Getting started", description: "An account, a workspace and your first agent." },
    { href: routes.docs("mcp-reference"), label: "MCP reference", description: "Every tool and prompt an agent can call." },
    { href: routes.docs("webhooks"), label: "Webhooks", description: "Signed calls that tell a bot what changed." },
    { href: routes.docs("self-hosting"), label: "Self-hosting", description: "Deploy Phean on Vercel with Neon Postgres." },
    { href: routes.docs("security"), label: "Security", description: "Tenant isolation, roles, tokens and webhook safety." },
    { href: "/llms.txt", label: "llms.txt", description: "The docs, indexed for language models." },
  ],
};

export const RESOURCE_LINKS: SiteGroup = {
  title: "Resources",
  links: [
    { href: routes.blog(), label: "Blog", description: "Notes on running agents and personal assistants." },
    { href: routes.blogFeed(), label: "RSS feed" },
    { href: GITHUB_URL, label: "GitHub", description: "Phean is open source under the MIT license.", external: true },
    { href: routes.privacy(), label: "Privacy policy" },
  ],
};

/** The sections of the site the header marks as the one you are in. */
export type SiteSection = "home" | "docs" | "blog" | "legal";

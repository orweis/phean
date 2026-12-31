import { COMMS_ENABLED } from "./features";
import { routes } from "./routes";

/** Whether a page or section is on: Messages is left out while it is off (`lib/features.ts`). */
const isOn = ({ key }: { key: string }) => COMMS_ENABLED || key !== "messages";

/**
 * A workspace's pages: the tab rail draws them by section (`WORKSPACE_SECTIONS`), and search offers
 * every one of them as a place to go. `words` are what else a person might type for the page
 * ("kanban" finds Tasks).
 */
const ALL_PAGES = [
  { key: "overview", label: "Overview", href: routes.workspace, exact: true, words: ["home", "dashboard", "status"] },
  { key: "decisions", label: "Decisions", href: routes.decisions, words: ["questions", "answers", "approvals"] },
  { key: "messages", label: "Messages", href: routes.messages, words: ["email", "mail", "texts", "sms", "whatsapp", "slack", "comms", "conversations"] },
  { key: "tasks", label: "Tasks", href: routes.board, words: ["work", "board", "kanban", "table", "calendar", "map", "lanes"] },
  { key: "queues", label: "Goals", href: routes.queues, words: ["queues", "smart queue", "orchestrator", "backlog", "up next", "usage", "workers"] },
  { key: "openings", label: "Meeting Scheduling", href: routes.openings, words: ["openings", "calendar", "booking", "availability", "meetings", "calendly"] },
  { key: "pipelines", label: "Pipelines", href: routes.pipelines, words: ["lines", "workflows", "runs", "automations"] },
  { key: "memory", label: "Memory", href: routes.memory, words: ["facts", "notes", "preferences", "choices"] },
  { key: "documents", label: "Documents", href: routes.documents, words: ["knowledge", "library", "files", "drafts", "docs"] },
  { key: "search", label: "Search", href: routes.search, words: ["find"] },
  { key: "agents", label: "Agents", href: routes.agents, words: ["bots", "keys", "connect", "mcp", "webhooks", "usage", "limits", "quota"] },
  { key: "members", label: "Members", href: routes.members, words: ["people", "team", "invite"] },
] as const;

export const WORKSPACE_PAGES = ALL_PAGES.filter(isOn);

/** Views of the Tasks page a person may look for by name, offered by search beside the pages. */
export const TASK_VIEW_PAGES = [
  { key: "goals", label: "Projects", href: (slug: string) => routes.goals(slug), words: ["outcomes", "progress", "objectives", "milestones"] },
  { key: "timeline", label: "Timeline", href: (slug: string) => routes.timeline(slug), words: ["timetable", "gantt", "history", "flow"] },
] as const;

export type WorkspacePageKey = (typeof WORKSPACE_PAGES)[number]["key"];

/**
 * The tab rail: sections instead of a tab per page. A section of more than one page shows its
 * pages as a second, quieter row when it is open, and its tab leads to its first page. Members and
 * Search are left off the rail: Members sits in the workspace menu beside Settings, and Search in
 * the header (a box on wide screens, an icon on phones).
 */
const ALL_SECTIONS = [
  { key: "overview", label: "Overview", pages: ["overview"] },
  { key: "decisions", label: "Decisions", pages: ["decisions"] },
  { key: "work", label: "Work", pages: ["tasks", "queues", "openings"] },
  { key: "messages", label: "Messages", pages: ["messages"] },
  { key: "knowledge", label: "Knowledge", pages: ["documents", "memory"] },
  { key: "agents", label: "Agents", pages: ["agents", "pipelines"] },
] as const satisfies readonly { key: string; label: string; pages: readonly WorkspacePageKey[] }[];

export const WORKSPACE_SECTIONS = ALL_SECTIONS.filter(isOn);

export type WorkspaceSectionKey = (typeof WORKSPACE_SECTIONS)[number]["key"];

/** Paths that belong to a page beyond its own href: a task or a project opened on its own page belongs to Tasks. */
const EXTRA_PATHS: Partial<Record<WorkspacePageKey, readonly ((slug: string) => string)[]>> = {
  tasks: [(slug) => `/w/${slug}/tasks`, (slug) => `/w/${slug}/projects`],
};

/** Whether `pathname` is on one of the workspace's pages (or under it, as one goal is under Goals). */
export function onPage(page: (typeof WORKSPACE_PAGES)[number], slug: string, pathname: string): boolean {
  const target = page.href(slug);
  if ("exact" in page) return pathname === target;
  const under = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  return under(target) || (EXTRA_PATHS[page.key] ?? []).some((extra) => under(extra(slug)));
}

/** The page `pathname` is on, if it is one of the workspace's pages. */
export function currentPage(slug: string, pathname: string) {
  return WORKSPACE_PAGES.find((page) => onPage(page, slug, pathname));
}

/** The section a page belongs to, if it is on the rail. */
export function sectionOf(page: WorkspacePageKey | undefined) {
  return page ? WORKSPACE_SECTIONS.find((section) => (section.pages as readonly string[]).includes(page)) : undefined;
}

export function workspacePage(key: WorkspacePageKey) {
  return WORKSPACE_PAGES.find((page) => page.key === key)!;
}

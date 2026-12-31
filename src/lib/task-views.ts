import { DELEGATION_META, DELEGATION_STATES, TASK_STATUSES, type GoalStatus, type TaskStatus } from "./domain";

/** The ways the Tasks page lays out the same tasks. The board is the default. */
export const TASK_LAYOUTS = ["board", "table", "projects", "timeline", "calendar", "map"] as const;
export type TaskLayout = (typeof TASK_LAYOUTS)[number];

export const TASK_LAYOUT_META: Record<TaskLayout, { label: string; hint: string }> = {
  board: { label: "Board", hint: "Lanes by stage, People above Agents" },
  table: { label: "Table", hint: "Every task as a row, sortable by any column" },
  projects: { label: "Projects", hint: "Every project with its progress and its tasks" },
  timeline: { label: "Timeline", hint: "Where each task stood, day by day" },
  calendar: { label: "Calendar", hint: "Tasks on their due dates, a month at a time" },
  map: { label: "Map", hint: "Projects, their tasks and subtasks as one tree" },
};

/** The query values the Tasks page reads, shared by every layout so switching keeps them. */
export type TaskQuery = {
  view?: string;
  /** A project's id, or `none` (`NO_PROJECT`) for tasks in no project. */
  project?: string;
  agent?: string;
  status?: string;
  lane?: string;
  sort?: string;
  dir?: string;
  month?: string;
  /** `none`: only tasks without a due date, in the table. */
  due?: string;
  /** Tasks in a handover (`HANDOFF_FILTERS`): any, one delegation state, or handed to you. */
  handoff?: string;
  /** The timeline's window, in days. */
  days?: string;
  /** Which projects the Projects view lists (`PROJECT_VIEWS`). */
  show?: string;
};

/** The `?project=` value that asks for tasks filed under no project. */
export const NO_PROJECT = "none";

/** The project filter as the task queries take it: one project's subtree, or tasks in none. */
export function projectScope(project: string | undefined): { goalId?: string; unfiled: boolean } {
  return project === NO_PROJECT ? { unfiled: true } : { goalId: project, unfiled: false };
}

/** Which projects the Projects view lists: the open ones by default, or what was finished. */
export const PROJECT_VIEWS = {
  open: { label: "Open", statuses: ["proposed", "active"] },
  completed: { label: "Completed", statuses: ["achieved"] },
  abandoned: { label: "Abandoned", statuses: ["abandoned"] },
  all: { label: "All", statuses: ["proposed", "active", "achieved", "abandoned"] },
} as const satisfies Record<string, { label: string; statuses: readonly GoalStatus[] }>;
export type ProjectView = keyof typeof PROJECT_VIEWS;

export function parseProjectView(value: string | undefined): ProjectView {
  // The status was called achieved until 2026-12-31, and its links still say so.
  if (value === "achieved") return "completed";
  return value && Object.hasOwn(PROJECT_VIEWS, value) ? (value as ProjectView) : "open";
}

export function parseTaskLayout(value: string | undefined): TaskLayout {
  return TASK_LAYOUTS.includes(value as TaskLayout) ? (value as TaskLayout) : "board";
}

/** Which tasks a layout lists: the open ones by default, every one but dropped, or one status. */
export const STATUS_FILTERS = ["open", "all", ...TASK_STATUSES] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];

export function parseStatusFilter(value: string | undefined): StatusFilter {
  return STATUS_FILTERS.includes(value as StatusFilter) ? (value as StatusFilter) : "open";
}

/** Names the filters that are not statuses, for the status picker. */
export const STATUS_FILTER_LABELS: Record<Exclude<StatusFilter, TaskStatus>, string> = { open: "Open", all: "All but dropped" };

/**
 * Which handovers a layout lists: every task (`all`), any task in a handover, one delegation state,
 * or the tasks being handed to you (by name, or to anyone).
 */
export const HANDOFF_FILTERS = ["all", "any", ...DELEGATION_STATES, "to_me"] as const;
export type HandoffFilter = (typeof HANDOFF_FILTERS)[number];

export const HANDOFF_FILTER_LABELS: Record<HandoffFilter, string> = {
  all: "All tasks",
  any: "In a handover",
  handing_off: DELEGATION_META.handing_off.label,
  picking_up: DELEGATION_META.picking_up.label,
  returned: DELEGATION_META.returned.label,
  to_me: "Handed to you",
};

export function parseHandoffFilter(value: string | undefined): HandoffFilter {
  return HANDOFF_FILTERS.includes(value as HandoffFilter) ? (value as HandoffFilter) : "all";
}

/**
 * The filters to carry from one layout to another: project, agent, status and handoff apply to all of them;
 * a sort, a month or a phone's lane belong to one layout and are dropped on the way.
 */
export function carriedFilters(query: TaskQuery): Pick<TaskQuery, "project" | "agent" | "status" | "handoff"> {
  return { project: query.project, agent: query.agent, status: query.status, handoff: query.handoff };
}

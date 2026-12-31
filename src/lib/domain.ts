/**
 * Single source of truth for Phean's domain vocabulary. Used by the database
 * enums, the zod input schemas, and the UI, so it must stay client-safe.
 */
import type { LinkKind, RequestKind, RequestOutcome } from "./agent-sessions";
import { DAY_MS, isPastDue } from "./dates";
import { roleCan } from "./permissions";

/** Narrows an untrusted value (a query parameter, a logged event field) to one of `values`. */
export function isOneOf<V extends string | number>(values: readonly V[], value: unknown): value is V {
  return (values as readonly unknown[]).includes(value);
}

/** A tally of zero for each value, to fill in values a grouped count did not return. */
export function zeroCounts<V extends string>(values: readonly V[]): Record<V, number> {
  return Object.fromEntries(values.map((value) => [value, 0])) as Record<V, number>;
}

/**
 * Where a task stands. Backlog is work accepted but not planned yet: open, but parked between the
 * inbox and to do. A workspace's own stages (lanes) each belong to one of these.
 */
export const TASK_STATUSES = ["inbox", "backlog", "todo", "in_progress", "done", "dropped"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const OPEN_TASK_STATUSES = ["inbox", "backlog", "todo", "in_progress"] as const satisfies readonly TaskStatus[];
/** The stations a task passes through, in board and chart order; "dropped" is an end, not a station. */
export const STATIONS = ["inbox", "backlog", "todo", "in_progress", "done"] as const satisfies readonly TaskStatus[];

/**
 * The board's lanes, left to right: the flow from new to finished, with Backlog parked to the right
 * of Done, out of the way of work in motion. The workflow (lanes, move menus, the table's Stage sort,
 * the lane editor) follows it; the charts keep `STATIONS`, the order a task travels.
 */
export const LANE_ORDER = ["inbox", "todo", "in_progress", "done", "backlog"] as const satisfies readonly (typeof STATIONS)[number][];
export type Station = (typeof STATIONS)[number];

/**
 * Where a task stands between operators. A task's operator is whoever is working on it right now (an
 * agent's claim, or a person); delegation is the handover around them:
 * - `handing_off`: the operator is passing it on, to a named agent or person, or to anyone. It stays
 *   theirs until someone picks it up, so it is never orphaned.
 * - `picking_up`: a new operator has taken it over and is getting up to speed from the handoff note.
 *   Their first step forward (a session, a question, an update, completing it) ends it.
 * - `returned`: the operator let go of it with a note; it waits for a new operator.
 * No delegation (null) is the steady state.
 */
export const DELEGATION_STATES = ["handing_off", "picking_up", "returned"] as const;

/**
 * Why an agent follows an object: it acted on it (`auto`), asked to (`manual`), or handed the task
 * off (`handoff`), which keeps it hearing about the task until it is done, whatever its topics.
 */
export const WATCH_REASONS = ["auto", "manual", "handoff"] as const;
export type WatchReason = (typeof WATCH_REASONS)[number];
export type DelegationState = (typeof DELEGATION_STATES)[number];

export const GOAL_STATUSES = ["proposed", "active", "achieved", "abandoned"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const SOURCES = ["email", "slack", "calendar", "chat", "manual", "other"] as const;
export type Source = (typeof SOURCES)[number];

export const MEMORY_KINDS = ["fact", "preference", "decision", "context", "note"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

/**
 * The tag on an agent's brief: the memory, saved while it onboards, of how its person wants it to use
 * Phean (what it sweeps, what it owns, when to ask, how it hears back). `whoami` reports whether the
 * agent has saved one, and every agent can `recall` the others' with this tag.
 */
export const AGENT_BRIEF_TAG = "agent-brief";

/** `system` is the framework's, for work no person or agent did; nothing in Phean writes it yet. */
export const ACTOR_TYPES = ["user", "agent", "system"] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const MEMBER_ROLES = ["owner", "admin", "member"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** How much an agent may do: read the workspace, contribute to it, or also manage other agents. */
export const AGENT_ACCESS_LEVELS = ["read", "write", "admin"] as const;
export type AgentAccessLevel = (typeof AGENT_ACCESS_LEVELS)[number];

/** How long an agent's approval lasts, in days. There is no "never". */
export const AGENT_LIFETIME_DAYS = [1, 7, 30, 90, 365] as const;
export const DEFAULT_AGENT_LIFETIME_DAYS = 30;

/** Less than this is not worth offering: a day after a 30-day approval, "30 days" adds a day; a minute after, nothing. */
const WORTH_EXTENDING_MS = DAY_MS / 2;

/** The lifetimes, counted from now, that would give an agent noticeably more time than it has. Empty for a key, which has no end. */
export function longerLifetimes(accessExpiresAt: Date | null, now = Date.now()): (typeof AGENT_LIFETIME_DAYS)[number][] {
  if (!accessExpiresAt) return [];
  return AGENT_LIFETIME_DAYS.filter((days) => now + days * DAY_MS - accessExpiresAt.getTime() >= WORTH_EXTENDING_MS);
}

/** Sub-agents one agent may run at once. */
export const MAX_SUBAGENTS = 1024;
/** How many of one agent's sub-agents a page shows before it counts the rest. */
export const SUBAGENTS_SHOWN = 20;

/** What the dialog calls a lifetime. */
export function lifetimeLabel(days: number): string {
  if (days === 365) return "1 year";
  return days === 1 ? "1 day" : `${days} days`;
}

/**
 * The levels a person of this role may grant: Admin only with `agent:manage` in the policy matrix,
 * since an Admin agent holds it; any other role, present or future, stops at Write.
 */
export function grantableLevels(role: string): readonly AgentAccessLevel[] {
  return roleCan(role, "agent:manage") ? AGENT_ACCESS_LEVELS : ["read", "write"];
}

/** The highest level a person of this role may grant. */
export function highestGrantableLevel(role: MemberRole): AgentAccessLevel {
  const levels = grantableLevels(role);
  return levels[levels.length - 1]!;
}

/** The lower of two levels. */
export function lowerLevel(a: AgentAccessLevel, b: AgentAccessLevel): AgentAccessLevel {
  return AGENT_ACCESS_LEVELS.indexOf(a) <= AGENT_ACCESS_LEVELS.indexOf(b) ? a : b;
}

/** Better Auth stores roles as a comma-separated list (or none); Phean uses the most privileged one. */
export function toMemberRole(raw: string | null): MemberRole {
  const roles = (raw ?? "").split(",").map((role) => role.trim());
  if (roles.includes("owner")) return "owner";
  if (roles.includes("admin")) return "admin";
  return "member";
}

export const INVITABLE_ROLES = ["member", "admin"] as const satisfies readonly MemberRole[];

/** What a watch, and so a webhook delivery, can be about. */
export const WATCHED_ENTITY_TYPES = ["task", "goal", "memory"] as const;
export type WatchedEntityType = (typeof WATCHED_ENTITY_TYPES)[number];

/** What a webhook can subscribe to; an event can belong to more than one. */
export const WEBHOOK_TOPICS = ["decisions", "tasks", "goals", "memory", "pipelines", "comms"] as const;
export type WebhookTopic = (typeof WEBHOOK_TOPICS)[number];

/** What each topic sends, for the person setting a webhook up. */
export const WEBHOOK_TOPIC_META: Record<WebhookTopic, { label: string; hint: string }> = {
  decisions: { label: "Decisions", hint: "A person answers the agent, or decides on its project" },
  tasks: { label: "Tasks", hint: "Changes to tasks it follows" },
  goals: { label: "Projects", hint: "Changes to projects it follows" },
  memory: { label: "Memory", hint: "Changes to memories it follows" },
  pipelines: { label: "Pipelines", hint: "Runs and stops it takes part in" },
  comms: { label: "Messages", hint: "Messages reported to accounts it reads" },
};

/**
 * Pipelines (see `lib/pipelines.ts`): a named route of stops that work rides along by handoff.
 * `regular` repeats (a schedule, an event, a person or an agent starts each run); `adhoc` is one job
 * split between a few actors, created already running; `factory` is reserved for the floor plan
 * that will group regular pipelines, and nothing makes one yet.
 */
export const PIPELINE_KINDS = ["regular", "adhoc", "factory"] as const;
export type PipelineKind = (typeof PIPELINE_KINDS)[number];
/** The kinds a pipeline can be defined as today. */
export const DEFINABLE_PIPELINE_KINDS = ["regular", "adhoc"] as const satisfies readonly PipelineKind[];
export const PIPELINE_STATUSES = ["active", "paused", "archived"] as const;
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];
/** Where an agent's proposed change to a regular pipeline stands; null on versions people saved directly. */
export const PROPOSAL_STATES = ["proposed", "approved", "rejected"] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];
/**
 * A run's state, rolled up from its stops: waiting on a person beats running, which beats a failure
 * on another branch, so a run is never failed while a branch is alive.
 */
export const RUN_STATUSES = ["running", "waiting", "done", "failed", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export const LIVE_RUN_STATUSES = ["running", "waiting"] as const satisfies readonly RunStatus[];
/** What started a run. */
export const RUN_TRIGGERS = ["manual", "agent", "schedule", "event", "webhook"] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];
/**
 * A stop's state in one run. A stop with no row yet is upcoming. `active`: its task is handed to
 * its agent (or being worked); `waiting`: it holds its branch for a person's decision; `skipped`: a
 * choice took another branch; `not_reached`: its inputs never came (a failure upstream, or the
 * losing side of a "first" join); `cancelled`: the run was cancelled, or another branch won a join.
 */
export const STOP_STATES = ["active", "waiting", "done", "failed", "skipped", "not_reached", "cancelled"] as const;
export type StopState = (typeof STOP_STATES)[number];
export const LIVE_STOP_STATES = ["active", "waiting"] as const satisfies readonly StopState[];
/** Who serves a stop. `pipeline` (start another line's run) is reserved for factories and refused for now. */
export const STOP_KINDS = ["agent", "person", "any_agent", "pipeline"] as const;
export type StopKind = (typeof STOP_KINDS)[number];
/** At a stop where branches meet: wait for every live branch, or go on with the first and cancel the rest. */
export const JOIN_MODES = ["all", "first"] as const;
export type JoinMode = (typeof JOIN_MODES)[number];
/** What happens when a stop fails (its task is dropped, or its time runs out). */
export const FAILURE_ACTIONS = ["retry", "hand_back", "ask", "fail"] as const;
export type FailureAction = (typeof FAILURE_ACTIONS)[number];
/** Who may decide at a person stop by role: `admin` (owners and admins) or any `member`. */
export const APPROVER_ROLES = ["admin", "member"] as const;
export type ApproverRole = (typeof APPROVER_ROLES)[number];
export const PIPELINE_TRIGGER_KINDS = ["schedule", "event", "webhook"] as const;
export type PipelineTriggerKind = (typeof PIPELINE_TRIGGER_KINDS)[number];

export const PIPELINE_STATUS_META: Record<PipelineStatus, EnumMeta> = {
  active: { label: "Active", tone: "info" },
  paused: { label: "Paused", tone: "neutral" },
  archived: { label: "Archived", tone: "neutral" },
};

export const RUN_STATUS_META: Record<RunStatus, EnumMeta> = {
  running: { label: "In progress", tone: "info" },
  waiting: { label: "Waiting on a person", tone: "warning" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Includes `upcoming`, a stop the run has not reached yet (it has no row). */
export const STOP_STATE_META: Record<StopState | "upcoming", EnumMeta> = {
  upcoming: { label: "Upcoming", tone: "neutral" },
  active: { label: "In progress", tone: "info" },
  waiting: { label: "Waiting on a person", tone: "warning" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  skipped: { label: "Skipped", tone: "neutral" },
  not_reached: { label: "Not reached", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/**
 * A stop as the map, the grid and the run page show it: its state, with `handing_off` split out of
 * `active` while no one has picked its task up yet (the plan's states table). Each is an icon, a word
 * and a line form (`STOP_STYLE` in `components/charts/stations.ts`); hue is the last cue.
 */
export const STOP_VIEW_STATES = ["upcoming", "handing_off", "active", "waiting", "done", "failed", "skipped", "not_reached", "cancelled"] as const;
export type StopViewState = (typeof STOP_VIEW_STATES)[number];

export const STOP_VIEW_META: Record<StopViewState, EnumMeta> = {
  upcoming: { label: "Upcoming", tone: "neutral" },
  handing_off: { label: "Handing off", tone: "fresh" },
  active: { label: "In progress", tone: "info" },
  waiting: { label: "Waiting on a person", tone: "warning" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  skipped: { label: "Skipped", tone: "neutral" },
  not_reached: { label: "Not reached", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const STOP_KIND_META: Record<StopKind, EnumMeta> = {
  agent: { label: "Agent", tone: "neutral" },
  person: { label: "Person", tone: "neutral" },
  any_agent: { label: "Any agent", tone: "neutral" },
  pipeline: { label: "Another pipeline", tone: "neutral" },
};

export const PIPELINE_KIND_META: Record<PipelineKind, EnumMeta> = {
  regular: { label: "Regular", tone: "neutral" },
  adhoc: { label: "Ad hoc", tone: "neutral" },
  factory: { label: "Factory", tone: "neutral" },
};

export const FAILURE_ACTION_META: Record<FailureAction, EnumMeta> = {
  fail: { label: "Fail this branch", tone: "neutral" },
  retry: { label: "Retry the stop", tone: "neutral" },
  hand_back: { label: "Hand back to the stop before", tone: "neutral" },
  ask: { label: "Ask a person", tone: "neutral" },
};

export const PROPOSAL_STATE_META: Record<ProposalState, EnumMeta> = {
  proposed: { label: "Proposed", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "neutral" },
};

export const RUN_TRIGGER_META: Record<RunTrigger, EnumMeta> = {
  manual: { label: "Started by a person", tone: "neutral" },
  agent: { label: "Started by an agent", tone: "neutral" },
  schedule: { label: "On schedule", tone: "neutral" },
  event: { label: "On an event", tone: "neutral" },
  webhook: { label: "By webhook", tone: "neutral" },
};

/**
 * Smart Queues (see `lib/queues.ts`, docs/queues/PLAN.md). An agent's queue starts `proposed` until a
 * person starts it; `paused` hands nothing out while work under way finishes.
 */
export const QUEUE_STATUSES = ["proposed", "active", "paused", "archived"] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];
export const QUEUE_STATUS_META: Record<QueueStatus, EnumMeta> = {
  proposed: { label: "Proposed", tone: "warning" },
  active: { label: "Running", tone: "info" },
  paused: { label: "Paused", tone: "neutral" },
  archived: { label: "Archived", tone: "neutral" },
};

/** Where a task on a queue stands, derived from the task and its place (`itemState`), never stored. */
export const QUEUE_ITEM_STATES = ["working", "waiting", "ready", "new", "blocked", "held", "stuck", "done", "dropped"] as const;
export type QueueItemState = (typeof QUEUE_ITEM_STATES)[number];
export const QUEUE_ITEM_STATE_META: Record<QueueItemState, EnumMeta> = {
  working: { label: "Under way", tone: "info" },
  waiting: { label: "Waiting on you", tone: "warning" },
  ready: { label: "Ready", tone: "neutral" },
  new: { label: "New", tone: "fresh" },
  blocked: { label: "Blocked", tone: "neutral" },
  held: { label: "Held", tone: "neutral" },
  stuck: { label: "Stuck", tone: "danger" },
  done: { label: "Done", tone: "success" },
  dropped: { label: "Dropped", tone: "neutral" },
};

/** Why a queue wants a planning pass from its orchestrator, in the order they are told: what holds work up first. */
export const PLAN_REASONS = ["message", "question", "stuck", "quiet", "untaken", "goal_idle", "running_low", "due", "decision", "pipeline", "results", "new_work", "incoming", "guidance_changed", "interval", "status_due", "retro_due", "strategy_due"] as const;
export type PlanReason = (typeof PLAN_REASONS)[number];
export const PLAN_REASON_META: Record<PlanReason, EnumMeta> = {
  message: { label: "A person wrote to you", tone: "neutral" },
  question: { label: "An agent has a question", tone: "neutral" },
  stuck: { label: "A task is stuck", tone: "neutral" },
  quiet: { label: "A task went quiet", tone: "neutral" },
  untaken: { label: "Nobody takes ready work", tone: "neutral" },
  goal_idle: { label: "A project has no next step", tone: "neutral" },
  running_low: { label: "Ready work is running low", tone: "neutral" },
  due: { label: "A due date is near or past", tone: "neutral" },
  decision: { label: "A person decided something", tone: "neutral" },
  pipeline: { label: "A pipeline run moved on", tone: "neutral" },
  results: { label: "Results came in", tone: "neutral" },
  new_work: { label: "New work to place", tone: "neutral" },
  incoming: { label: "Something new in the workspace", tone: "neutral" },
  guidance_changed: { label: "The guidance changed", tone: "neutral" },
  interval: { label: "Time for a regular look", tone: "neutral" },
  status_due: { label: "A status is due", tone: "neutral" },
  retro_due: { label: "A retro is due", tone: "neutral" },
  strategy_due: { label: "A strategy review is due", tone: "neutral" },
};

/**
 * What a queue's orchestrator may answer for the people: nothing, agents' questions (facts it can
 * find), or their decisions too. A pipeline's approvals are always a person's.
 */
export const QUEUE_ANSWERS = ["none", "questions", "decisions"] as const;
export type QueueAnswers = (typeof QUEUE_ANSWERS)[number];
export const QUEUE_ANSWERS_META: Record<QueueAnswers, EnumMeta> = {
  none: { label: "Nothing", tone: "neutral" },
  questions: { label: "Questions, not decisions", tone: "neutral" },
  decisions: { label: "Questions and decisions", tone: "neutral" },
};

/** The longest a queue goes without a planning pass, in minutes, as people pick it. */
export const QUEUE_REVIEW_MINUTES = [15, 30, 60, 180, 720, 1440] as const;
export const DEFAULT_REVIEW_MINUTES = 60;

export const GOAL_MAX_DEPTH = 4;
export const AGENT_TOKEN_PREFIX = "phn_";

/** Longest accepted values, shared by the input schemas and the forms' `maxLength`. */
export const LIMITS = {
  title: 200,
  text: 5000,
  memory: 4000,
  note: 2000,
  name: 80,
  query: 200,
  tag: 40,
  sourceRef: 500,
  slug: 40,
  url: 2000,
  ref: 200,
  command: 500,
  brief: 500,
  question: 1000,
  /** A request's headline in the decisions queue. */
  requestTitle: 80,
  /** A request's summary, read in full before answering. */
  requestSummary: 400,
  option: 200,
  headerValue: 2000,
  /** An endpoint's own signing secret, pasted in when it will not take one Phean makes. */
  webhookSecret: 200,
  linkTitle: 120,
  /** A pipeline run's name: the thing it makes ("Issue 42: AI agents roundup"). */
  runName: 120,
  stageLabel: 40,
  queuePurpose: 200,
  /** A queue's guidance: the prompt its orchestrator plans by. */
  queueGuidance: 8000,
  /** One line on why a task is where it is on a queue. */
  queueWhy: 300,
  /** What a planning pass changed and why. */
  queueSummary: 1000,
  skill: 30,
  model: 80,
  documentTitle: 200,
  documentSummary: 500,
  /** Characters of a text document. */
  documentText: 500_000,
  /** Bytes of a binary document (a PDF, an image), before base64. */
  documentBytes: 5_000_000,
  /** The shortest password Phean accepts, and the longest. */
  passwordMin: 8,
  passwordMax: 128,
} as const;

/**
 * A workspace's URL slug, as a pattern source rather than a RegExp so forms can use it too: the
 * escaped hyphen keeps it valid under the `v` flag browsers apply to the HTML `pattern` attribute.
 */
export const WORKSPACE_SLUG_PATTERN = `[a-z0-9](?:[a-z0-9\\-]{0,${LIMITS.slug - 2}}[a-z0-9])?`;

/** A slug suggestion for a workspace name: "Acme Corp." becomes "acme-corp", "Café Zürich" "cafe-zurich". */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, LIMITS.slug)
    .replace(/-+$/, "");
}

/** `fresh` is the inbox's sky; `warning` is the ember of what waits on a person; `accent` the ember badge. */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "accent" | "fresh";

export interface EnumMeta {
  label: string;
  tone: Tone;
}

export const TASK_STATUS_META: Record<TaskStatus, EnumMeta> = {
  inbox: { label: "Inbox", tone: "fresh" },
  backlog: { label: "Backlog", tone: "neutral" },
  todo: { label: "To do", tone: "neutral" },
  in_progress: { label: "In progress", tone: "info" },
  done: { label: "Done", tone: "success" },
  dropped: { label: "Dropped", tone: "neutral" },
};

export const DELEGATION_META: Record<DelegationState, EnumMeta> = {
  handing_off: { label: "Handing off", tone: "fresh" },
  picking_up: { label: "Picking up", tone: "info" },
  returned: { label: "Returned", tone: "neutral" },
};

export const GOAL_STATUS_META: Record<GoalStatus, EnumMeta> = {
  proposed: { label: "Proposed", tone: "warning" },
  active: { label: "Active", tone: "info" },
  achieved: { label: "Completed", tone: "success" },
  abandoned: { label: "Abandoned", tone: "neutral" },
};

export const PRIORITY_META: Record<Priority, EnumMeta> = {
  urgent: { label: "Urgent", tone: "danger" },
  high: { label: "High", tone: "warning" },
  medium: { label: "Medium", tone: "neutral" },
  low: { label: "Low", tone: "neutral" },
};

export const SOURCE_META: Record<Source, EnumMeta> = {
  email: { label: "Email", tone: "neutral" },
  slack: { label: "Slack", tone: "neutral" },
  calendar: { label: "Calendar", tone: "neutral" },
  chat: { label: "Chat", tone: "neutral" },
  manual: { label: "Manual", tone: "neutral" },
  other: { label: "Other", tone: "neutral" },
};

export const REQUEST_KIND_META: Record<RequestKind, EnumMeta> = {
  question: { label: "Question", tone: "neutral" },
  decision: { label: "Decision", tone: "warning" },
};

export const REQUEST_OUTCOME_META: Record<RequestOutcome, EnumMeta> = {
  answered: { label: "Answered", tone: "success" },
  answered_elsewhere: { label: "Answered elsewhere", tone: "success" },
  resolved: { label: "Resolved by the agent", tone: "neutral" },
  closed: { label: "Closed with the task", tone: "neutral" },
};

/** What saving a webhook does with its signing secret: keep it, have Phean make one, or use the endpoint's own. */
export const WEBHOOK_SECRET_CHOICES = ["keep", "generate", "own"] as const;
export type WebhookSecretChoice = (typeof WEBHOOK_SECRET_CHOICES)[number];
export const WEBHOOK_SECRET_MIN = 16;

export const WEBHOOK_STATES = ["setup", "active", "failing", "disabled"] as const;
export type WebhookState = (typeof WEBHOOK_STATES)[number];

export const WEBHOOK_STATE_META: Record<WebhookState, EnumMeta> = {
  setup: { label: "Needs setup", tone: "warning" },
  active: { label: "Delivering", tone: "success" },
  failing: { label: "Retrying", tone: "warning" },
  disabled: { label: "Disabled", tone: "danger" },
};

/** How a webhook is doing, from its status and its run of failures. */
export function webhookState(webhook: { status: "active" | "disabled"; consecutiveFailures: number; missingHeaderNames: readonly string[] }): WebhookState {
  if (webhook.status === "disabled") return "disabled";
  // Deliveries wait until a person fills in the headers the agent could not.
  if (webhook.missingHeaderNames.length > 0) return "setup";
  return webhook.consecutiveFailures > 0 ? "failing" : "active";
}

export const LINK_KIND_META: Record<LinkKind, EnumMeta> = {
  conversation: { label: "Conversation", tone: "accent" },
  source: { label: "Source", tone: "neutral" },
  doc: { label: "Doc", tone: "neutral" },
  other: { label: "Link", tone: "neutral" },
};

/**
 * Kinds are categories, not states, so they stay neutral; facts, the kind agents lean on most, take
 * the info tint. "decision" reads as "Choice", so "decision" on screen always means an agent's request.
 */
export const MEMORY_KIND_META: Record<MemoryKind, EnumMeta> = {
  fact: { label: "Fact", tone: "info" },
  preference: { label: "Preference", tone: "neutral" },
  decision: { label: "Choice", tone: "neutral" },
  context: { label: "Context", tone: "neutral" },
  note: { label: "Note", tone: "neutral" },
};

export const ACCESS_LEVEL_META: Record<AgentAccessLevel, EnumMeta> = {
  read: { label: "Read", tone: "neutral" },
  write: { label: "Write", tone: "info" },
  admin: { label: "Admin", tone: "warning" },
};

/** Matches the window the workspace stats use for "active agents". */
const ACTIVE_AGENT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type AgentStatus = "active" | "idle" | "expired" | "approver_left" | "revoked";

export const AGENT_STATUS_META: Record<AgentStatus, EnumMeta> = {
  active: { label: "Active", tone: "success" },
  idle: { label: "Idle", tone: "neutral" },
  // Amber, not red: an expired agent is waiting for someone to approve it again, not cut off for cause.
  expired: { label: "Expired", tone: "warning" },
  // Amber too: it resumes if its approver returns, or someone else connects it again.
  approver_left: { label: "Approver left", tone: "warning" },
  revoked: { label: "Revoked", tone: "danger" },
};

/**
 * Where an agent stands: revoked, past the end of its access, unable to act for another reason (its
 * approver, or its parent's, left the workspace), or active or idle by when it was last seen. For a
 * sub-agent, pass its access end from `agentAccessEnds`, so it lapses with its parent, and `live`
 * from the server's standing, so this never second-guesses what a request would be told.
 */
export function agentStatus(
  agent: { revokedAt: Date | null; lastSeenAt: Date | null; accessExpiresAt: Date | null; live?: boolean },
  now = Date.now(),
): AgentStatus {
  if (agent.revokedAt) return "revoked";
  if (agent.accessExpiresAt && agent.accessExpiresAt.getTime() <= now) return "expired";
  if (agent.live === false) return "approver_left";
  return agent.lastSeenAt && now - agent.lastSeenAt.getTime() < ACTIVE_AGENT_WINDOW_MS ? "active" : "idle";
}

/** When an agent's access ends: its own end, or its parent's if that comes first. Null for a key that does not lapse. */
export function agentAccessEnds(agent: { accessExpiresAt: Date | null }, parent?: { accessExpiresAt: Date | null }): Date | null {
  const ends = [agent.accessExpiresAt, parent?.accessExpiresAt].filter((date): date is Date => !!date);
  return ends.sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
}

/** How an agent reaches Phean: signed in through the browser, with a fixed key, or naming itself on its parent's key. */
export type AgentConnection = "oauth" | "key" | "shared_key";

export const AGENT_CONNECTION_META: Record<AgentConnection, EnumMeta> = {
  oauth: { label: "OAuth sign-in", tone: "accent" },
  key: { label: "Fixed key", tone: "neutral" },
  shared_key: { label: "Shared key", tone: "neutral" },
};

export function agentConnection(agent: { authKind: "key" | "oauth" | "system"; sharesParentKey: boolean }): AgentConnection {
  // The pipelines agent never connects; it is never listed, and reads as a key if it ever is.
  return agent.sharesParentKey ? "shared_key" : agent.authKind === "system" ? "key" : agent.authKind;
}

export const ROLE_META: Record<MemberRole | "platform_admin", EnumMeta> = {
  owner: { label: "Owner", tone: "info" },
  admin: { label: "Admin", tone: "info" },
  member: { label: "Member", tone: "neutral" },
  platform_admin: { label: "Read-only", tone: "warning" },
};

export function isOpenTaskStatus(status: TaskStatus): boolean {
  return isOneOf(OPEN_TASK_STATUSES, status);
}

/** Still open after its due day has ended (in UTC, like the database's overdue filter). */
export function isLate(task: { status: TaskStatus; dueDate: string | null }, now = new Date()): boolean {
  return isOpenTaskStatus(task.status) && isPastDue(task.dueDate, now);
}

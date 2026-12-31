import { DAY_MS } from "./dates";
import { PLAN_REASONS, PRIORITIES, QUEUE_ANSWERS, type PlanReason, type Priority, type QueueAnswers, type QueueItemState, type TaskStatus } from "./domain";

import { RECORD_REASON, recordsToAsk, type RecordClock } from "./goal-records";
import type { Allowance } from "./usage";

/**
 * The rules of a Smart Queue, as pure functions: where an item stands, who may take what, when the
 * orchestrator should plan and which workers to wake. Phean applies them without a model, so a
 * queue keeps moving whatever its agents do; judgment is the orchestrator's. Client-safe.
 */

const MINUTE_MS = 60_000;

/** A new task waits this long for the orchestrator to place it, then goes out anyway. */
export const PLACE_WITHIN_MINUTES = 10;
/** Handed out this often and let go each time, a task is stuck until it is planned afresh. */
export const MAX_ATTEMPTS = 3;
/** The least time between passes: short for what holds work up, longer for news that can wait and add up. */
export const URGENT_GAP_MINUTES = 1;
export const PLAN_GAP_MINUTES = 5;
/** After this many unanswered wake-ups, the backup orchestrator is woken too. */
export const BACKUP_AFTER_NUDGES = 2;
/** An agent heard from this recently is awake, and asks for itself. */
const AWAKE_MINUTES = 2;

export const QUEUE_LIMITS = { items: 500, workers: 50, changes: 100, skills: 10, waitsFor: 10, maxActive: 50, waitSeconds: 240 } as const;

/** What holds work up, as something that happened. */
const URGENT: readonly PlanReason[] = ["message", "question", "stuck", "quiet", "untaken"];
/** What is wrong with the queue's stock of work; as urgent only when the queue's own work moved. */
const SHORTAGES: readonly PlanReason[] = ["goal_idle", "running_low"];
const OWN_NEWS: readonly PlanReason[] = [...URGENT, "decision", "pipeline", "results", "new_work"];
/** Ready work nobody takes for this long needs the orchestrator, and for this much longer a person. */
export const UNTAKEN_MINUTES = 30;
export const STALLED_MINUTES = 90;
/** An orchestrator that read the queue this recently is at work, or asks by itself. */
const READING_MINUTES = 10;
/** The longest an orchestrator with an open request goes without being woken again. */
const PLANNER_BACKOFF_MINUTES = 60;

/** What a pass did, counted. */
export type PassCounts = Partial<Record<"created" | "added" | "updated" | "retired" | "removed" | "requeued" | "answered" | "workers", number>>;

/** Minutes until an unanswered wake-up is sent again: 10, 20, 40… up to `most` (6 hours). */
export function wakeBackoffMinutes(sent: number, most = 360): number {
  return Math.min(10 * 2 ** Math.max(0, sent - 1), most);
}

const minutesSince = (at: Date | null, now: Date) => (at ? (now.getTime() - at.getTime()) / MINUTE_MS : Infinity);

/** What the rules read of a queued task. */
export interface QueuedTask {
  taskId: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  /** The agent working on it, or that is being handed it by name; the pool's own id for a sub-agent of a worker. */
  workerId: string | null;
  /** Someone or something is on it: an agent's claim, a person, a handoff to an agent, or a pipeline run. */
  busy: boolean;
  /** An open question or decision, or a handoff to a person. */
  waitsOnPerson: boolean;
  /** The last sign of work on it. */
  touchedAt: Date;
  position: number;
  needs: readonly string[];
  assignedAgentId: string | null;
  /** Tasks it waits for that are still open. */
  openBlockers: readonly string[];
  held: boolean;
  pinnedAt: Date | null;
  plannedAt: Date | null;
  attempts: number;
  takenAt: Date | null;
  addedAt: Date;
}

export function itemState(task: QueuedTask): QueueItemState {
  if (task.status === "done" || task.status === "dropped") return task.status;
  if (task.waitsOnPerson) return "waiting";
  if (task.busy) return "working";
  if (task.held) return "held";
  if (task.openBlockers.length) return "blocked";
  if (task.attempts >= MAX_ATTEMPTS) return "stuck";
  return task.plannedAt || task.pinnedAt ? "ready" : "new";
}

/** The order work goes out in: what people pinned, then the orchestrator's order, then new work by urgency. */
export function queueOrder(a: QueuedTask, b: QueuedTask): number {
  if (a.pinnedAt || b.pinnedAt) {
    if (!a.pinnedAt || !b.pinnedAt) return a.pinnedAt ? -1 : 1;
    // The latest "move to top" is the top.
    return b.pinnedAt.getTime() - a.pinnedAt.getTime();
  }
  if (Boolean(a.plannedAt) !== Boolean(b.plannedAt)) return a.plannedAt ? -1 : 1;
  if (a.plannedAt) return a.position - b.position || a.addedAt.getTime() - b.addedAt.getTime();
  return (
    PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
    (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
    a.addedAt.getTime() - b.addedAt.getTime()
  );
}

/** Whether a task may go out now. New work first gives the orchestrator, if there is one, a moment to place it. */
export function isOffered(task: QueuedTask, orchestrated: boolean, now: Date): boolean {
  const state = itemState(task);
  return state === "ready" || (state === "new" && (!orchestrated || minutesSince(task.addedAt, now) >= PLACE_WITHIN_MINUTES));
}

/** What the rules read of a worker. */
export interface PoolWorker {
  agentId: string;
  /** Connected, and at Write or above. */
  live: boolean;
  skills: readonly string[];
  maxActive: number;
  active: number;
  dailyTokens: number | null;
  tokensToday: number;
  /** What is left of its own plans, as it last reported; null when it never did. */
  allowance: Allowance | null;
  lastHeardAt: Date | null;
  wokenAt: Date | null;
  wakes: number;
  /** Whether Phean can wake it. Left out where no one is about to be woken. */
  reachable?: boolean;
}

/** Why a worker can take nothing now. `busy` passes by itself; for the others, its work may go to someone else. */
export type WorkerBlock = "gone" | "budget" | "quota" | "busy";

export function workerBlock(worker: PoolWorker, now: Date): WorkerBlock | null {
  if (!worker.live) return "gone";
  if (worker.dailyTokens !== null && worker.tokensToday >= worker.dailyTokens) return "budget";
  if (worker.allowance?.left === 0 && !worker.allowance.beyond) return "quota";
  return worker.active >= worker.maxActive ? "busy" : null;
}

const skillsFit = (worker: Pick<PoolWorker, "skills">, needs: readonly string[]) => needs.every((need) => worker.skills.includes(need));

/**
 * Whether `worker` may take a task: it has the skills, and the task is its own, no one's, or that of
 * a worker who cannot take it (gone, or out of budget or quota).
 */
export function canTake(worker: PoolWorker, task: QueuedTask, pool: readonly PoolWorker[], now: Date): boolean {
  if (!skillsFit(worker, task.needs)) return false;
  if (!task.assignedAgentId || task.assignedAgentId === worker.agentId) return true;
  const assignee = pool.find((candidate) => candidate.agentId === task.assignedAgentId);
  const block = assignee ? workerBlock(assignee, now) : "gone";
  return block !== null && block !== "busy";
}

/** The queue as the rules see it. */
export interface QueueState {
  status: "proposed" | "active" | "paused" | "archived";
  orchestrated: boolean;
  reviewMinutes: number;
  quietMinutes: number;
  maxActive: number | null;
  dailyTokens: number | null;
  dailyCostMicros: number | null;
  tokensToday: number;
  costMicrosToday: number;
  createdAt: Date;
  guidanceChangedAt: Date | null;
  lastPlannedAt: Date | null;
  plannedThrough: Date | null;
  /** When it last handed work out. */
  lastServedAt: Date | null;
  /** Open tasks only, in `queueOrder`. */
  tasks: readonly QueuedTask[];
  workers: readonly PoolWorker[];
  /** Goals being chased (active), and how many open tasks on the queue serve each. */
  goals: readonly { goalId: string; openTasks: number }[];
  /** What happened since `plannedThrough`, by the reason it gives for a pass. */
  news: ReadonlySet<PlanReason>;
  /** The status, retro and strategy: how often, and when each was last written and asked for. */
  records: Pick<RecordClock, "every" | "last" | "asked">;
  /** When the person whose message has no answer yet wrote it. */
  messagedAt: Date | null;
}

/** Why a queue hands nothing out at all. */
export type QueueBlock = "not_running" | "token_budget" | "cost_budget" | "busy";

export function queueBlock(queue: QueueState): QueueBlock | null {
  if (queue.status !== "active") return "not_running";
  if (queue.dailyTokens !== null && queue.tokensToday >= queue.dailyTokens) return "token_budget";
  if (queue.dailyCostMicros !== null && queue.costMicrosToday >= queue.dailyCostMicros) return "cost_budget";
  if (queue.maxActive !== null && queue.tasks.filter((task) => itemState(task) === "working").length >= queue.maxActive) return "busy";
  return null;
}

export const QUEUE_BLOCK_LABEL: Record<QueueBlock, string> = {
  not_running: "The queue is not running",
  token_budget: "Today's token budget is spent; it starts again at 00:00 UTC",
  cost_budget: "Today's dollar budget is spent; it starts again at 00:00 UTC",
  busy: "As many tasks are under way as the queue allows",
};

export const WORKER_BLOCK_LABEL: Record<WorkerBlock, string> = {
  gone: "Not connected",
  budget: "Budget spent for today",
  quota: "Out of plan limits",
  busy: "At its limit",
};

/** The first task `worker` may take, or null. `except` leaves out tasks already promised to others. */
export function nextFor(queue: QueueState, worker: PoolWorker, now: Date, except: ReadonlySet<string> = new Set()): QueuedTask | null {
  if (queueBlock(queue) || workerBlock(worker, now)) return null;
  return queue.tasks.find((task) => !except.has(task.taskId) && isOffered(task, queue.orchestrated, now) && canTake(worker, task, queue.workers, now)) ?? null;
}

/** Whether a task under way has shown no sign of work for too long. One waiting on a person is not quiet. */
export function isQuiet(task: QueuedTask, quietMinutes: number, now: Date): boolean {
  return itemState(task) === "working" && task.workerId !== null && minutesSince(task.touchedAt, now) >= quietMinutes;
}

/**
 * Since when ready work has sat with nobody to take it, or null. Work whose workers are only busy is
 * not untaken: they get to it.
 */
export function untakenSince(queue: QueueState, now: Date): Date | null {
  if (queueBlock(queue)) return null;
  const since = queue.tasks
    .filter((task) => isOffered(task, queue.orchestrated, now) && !queue.workers.some((worker) => workerBlock(worker, now) === "busy" && canTake(worker, task, queue.workers, now)))
    .map((task) => Math.max((task.plannedAt ?? task.addedAt).getTime(), task.touchedAt.getTime(), queue.lastServedAt?.getTime() ?? 0));
  return since.length ? new Date(Math.min(...since)) : null;
}

const later = (at: Date, minutes: number) => new Date(at.getTime() + minutes * MINUTE_MS);

/** The moments a due date asks for a look: a day before it, and once it has passed. */
function dueMoments(dueDate: string): Date[] {
  const day = Date.parse(`${dueDate}T00:00:00Z`);
  return [new Date(day - DAY_MS), new Date(day + DAY_MS)];
}

/**
 * Why the orchestrator should plan now, or nothing. What holds work up (a question, a stuck or quiet
 * task, a goal with no next step, workers about to run dry) calls for a pass a minute after the last;
 * other news waits until five minutes after it, so a burst costs one pass, and so does a shortage that
 * only news from elsewhere brought up again. A condition the last pass already saw does not ask again
 * until the next regular look.
 */
export function planReasons(queue: QueueState, now: Date): PlanReason[] {
  if (queue.status !== "active" || !queue.orchestrated) return [];
  const last = queue.lastPlannedAt;
  const through = queue.plannedThrough ?? last;
  const since = (at: Date | null) => at !== null && at <= now && (!through || at > through);
  const reasons = new Set<PlanReason>(queue.news);
  const holds = queue.tasks.length > 0 || queue.goals.length > 0;

  if (queue.tasks.some((task) => !task.plannedAt && since(task.addedAt))) reasons.add("new_work");
  if (since(queue.guidanceChangedAt)) reasons.add("guidance_changed");
  if (queue.tasks.some((task) => itemState(task) === "stuck" && since(task.takenAt))) reasons.add("stuck");
  if (queue.tasks.some((task) => isQuiet(task, queue.quietMinutes, now) && since(new Date(task.touchedAt.getTime() + queue.quietMinutes * MINUTE_MS)))) reasons.add("quiet");
  const untaken = untakenSince(queue, now);
  if (untaken && since(later(untaken, UNTAKEN_MINUTES))) reasons.add("untaken");
  if (last && queue.tasks.some((task) => task.dueDate !== null && dueMoments(task.dueDate).some(since))) reasons.add("due");
  // These two are states, not events: they ask only when something moved since the last pass, or there was none.
  const moved = !last || reasons.size > 0;
  if (moved && queue.goals.some((goal) => goal.openTasks === 0)) reasons.add("goal_idle");
  const slots = queue.workers.filter((worker) => workerBlock(worker, now) === null).length;
  const offered = queue.tasks.filter((task) => isOffered(task, true, now)).length;
  if (moved && holds && slots > 0 && offered < slots && queue.goals.length > 0) reasons.add("running_low");
  if (holds && minutesSince(last ?? queue.createdAt, now) >= queue.reviewMinutes) reasons.add("interval");
  if (since(queue.messagedAt)) reasons.add("message");
  if (holds) for (const kind of recordsToAsk({ ...queue.records, lastPlannedAt: last, createdAt: queue.createdAt }, now)) reasons.add(RECORD_REASON[kind]);

  const has = (some: readonly PlanReason[]) => some.some((reason) => reasons.has(reason));
  const urgent = has(URGENT) || (has(SHORTAGES) && has(OWN_NEWS));
  if (last && minutesSince(last, now) < (urgent ? URGENT_GAP_MINUTES : PLAN_GAP_MINUTES)) return [];
  return PLAN_REASONS.filter((reason) => reasons.has(reason));
}

/** Whether an orchestrator is at the queue: it read it a moment ago. */
export const isReading = (readAt: Date | null, now: Date) => minutesSince(readAt, now) < READING_MINUTES;

/** An open request for a pass, as the wake-ups for it go. */
export interface PlanRequest {
  nudges: number;
  nudgedAt: Date | null;
  requestedAt: Date | null;
  readAt: Date | null;
  reasons: readonly PlanReason[];
}

/**
 * Whether to wake the orchestrator for an open request: at once, then with backoff. Something that
 * holds work up and was not among the reasons yet wakes it again without waiting, unless it is
 * reading the queue already and will be asked about it after its pass.
 */
export function nudgeDue(request: PlanRequest, fresh: readonly PlanReason[], now: Date): boolean {
  if (request.nudges === 0 || minutesSince(request.nudgedAt, now) >= wakeBackoffMinutes(request.nudges, PLANNER_BACKOFF_MINUTES)) return true;
  if (minutesSince(request.nudgedAt, now) < URGENT_GAP_MINUTES || !fresh.some((reason) => URGENT.includes(reason) && !request.reasons.includes(reason))) return false;
  return !(request.requestedAt && request.readAt && request.readAt >= request.requestedAt && isReading(request.readAt, now));
}

/** Why a queue stands still until a person does something. */
export const QUEUE_STALLS = ["no_orchestrator", "silent_orchestrator", "budget", "untaken"] as const;
export type QueueStall = (typeof QUEUE_STALLS)[number];

export const QUEUE_STALL_LABEL: Record<QueueStall, string> = {
  no_orchestrator: "Its orchestrator is no longer connected, so nobody plans it",
  silent_orchestrator: "Its orchestrator has not answered for over an hour",
  budget: "Today's budget is spent with work still ready",
  untaken: "Work is ready and no agent takes it",
};

/** What stops a running queue that its agents cannot fix, or null. `planners`: how many orchestrators are named, connected or not. */
export function stallOf(queue: QueueState, request: Pick<PlanRequest, "requestedAt" | "readAt">, planners: number, now: Date): QueueStall | null {
  if (queue.status !== "active" || (queue.tasks.length === 0 && queue.goals.length === 0)) return null;
  if (planners > 0 && !queue.orchestrated) return "no_orchestrator";
  const block = queueBlock(queue);
  if ((block === "token_budget" || block === "cost_budget") && queue.tasks.some((task) => isOffered(task, queue.orchestrated, now))) return "budget";
  if (request.requestedAt && minutesSince(request.requestedAt, now) >= STALLED_MINUTES && !(request.readAt && request.readAt >= request.requestedAt)) return "silent_orchestrator";
  const untaken = untakenSince(queue, now);
  return untaken && minutesSince(untaken, now) >= STALLED_MINUTES ? "untaken" : null;
}

/** A worker woken this often without a word may not be there: others are asked first. */
const UNANSWERED_WAKES = 2;

/** Who goes first among workers that could take the same task: one that answers, then more of its plan left, then less spent today. */
const mostToSpare = (a: PoolWorker, b: PoolWorker) =>
  Number(a.wakes >= UNANSWERED_WAKES) - Number(b.wakes >= UNANSWERED_WAKES) || (b.allowance?.left ?? 100) - (a.allowance?.left ?? 100) || a.tokensToday - b.tokensToday;

/**
 * The workers to wake now, those with the most to spare first so use evens out across the pool, each
 * because a task is there for it that no one woken before it would take. One Phean cannot wake is
 * promised nothing. An agent just heard from is awake; one woken already is woken again only with backoff.
 */
export function workersToWake(queue: QueueState, now: Date): PoolWorker[] {
  const promised = new Set<string>();
  const woken: PoolWorker[] = [];
  const room = queue.maxActive === null ? Infinity : queue.maxActive - queue.tasks.filter((task) => itemState(task) === "working").length;
  for (const worker of queue.workers.filter((one) => one.reachable !== false).sort(mostToSpare)) {
    if (promised.size >= room) break;
    const task = nextFor(queue, worker, now, promised);
    if (!task) continue;
    promised.add(task.taskId);
    if (minutesSince(worker.lastHeardAt, now) < AWAKE_MINUTES) continue;
    if (worker.wokenAt && minutesSince(worker.wokenAt, now) < wakeBackoffMinutes(worker.wakes)) continue;
    woken.push(worker);
  }
  return woken;
}

/** Whether adding `waitsFor` to `taskId` would make tasks wait for each other in a circle. */
export function makesCircle(waits: ReadonlyMap<string, readonly string[]>, taskId: string): boolean {
  const seen = new Set<string>();
  const stack = [...(waits.get(taskId) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (next === taskId) return true;
    if (seen.has(next)) continue;
    seen.add(next);
    stack.push(...(waits.get(next) ?? []));
  }
  return false;
}

export const MICROS = 1_000_000;
export const toMicros = (usd: number) => Math.round(usd * MICROS);

/** "$1.24", "$0.003": two decimals, or three below a cent. */
export function formatCost(micros: number): string {
  const usd = micros / MICROS;
  return `$${usd > 0 && usd < 0.01 ? usd.toFixed(3) : usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "1.2M", "48K", "900". */
export function formatTokens(tokens: number): string {
  if (tokens >= 999_500) return `${trim(tokens / 1e6)}M`;
  if (tokens >= 1000) return `${trim(tokens / 1000)}K`;
  return String(tokens);
}
const trim = (value: number) => (value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, ""));

/** "3 created, 2 retired", or "No changes". */
export function passCountsLabel(counts: PassCounts): string {
  const words: [keyof PassCounts, string][] = [
    ["created", "created"],
    ["added", "added"],
    ["updated", "updated"],
    ["answered", "answered"],
    ["requeued", "put back"],
    ["retired", "retired"],
    ["removed", "taken off"],
    ["workers", "workers added"],
  ];
  return words.flatMap(([key, word]) => (counts[key] ? [`${counts[key]} ${word}`] : [])).join(", ") || "No changes";
}

// Changing how a queue runs

/** The parts of a queue that can be changed, by their columns, in words. */
export const QUEUE_PART_LABEL = {
  name: "the name",
  purpose: "the purpose",
  guidance: "the guidance",
  orchestratorAgentId: "the orchestrator",
  backupAgentId: "the backup",
  answers: "what the orchestrator may answer",
  watchWorkspace: "what it reacts to",
  reviewMinutes: "how often it looks",
  statusEvery: "how often it writes a status",
  retroEvery: "how often it holds a retro",
  strategyEvery: "how often it reviews the strategy",
  quietMinutes: "when a task counts as quiet",
  maxActive: "the limit on tasks at once",
  dailyTokens: "the limit on tokens a day",
  dailyCostMicros: "the limit on dollars a day",
  workers: "the workers",
} as const;
export type QueuePart = keyof typeof QUEUE_PART_LABEL;

const partList = new Intl.ListFormat("en-US", { type: "conjunction" });
/** "guidance, workers, and tokens a day" */
export const describeParts = (parts: readonly QueuePart[]) => partList.format(parts.map((part) => QUEUE_PART_LABEL[part]));

/** What holds a queue in: its limits, and what its orchestrator may answer. */
export interface QueueBounds {
  maxActive: number | null;
  dailyTokens: number | null;
  dailyCostMicros: number | null;
  answers: QueueAnswers;
}

/** Whether a limit goes up or away. Null is no limit; undefined is no change. */
export const raisesLimit = (from: number | null, to: number | null | undefined) => to !== undefined && from !== null && (to === null || to > from);

/** The parts a change makes looser: a limit raised or lifted, or more left to the orchestrator to answer. Only a person does that. */
export function loosenedParts(queue: QueueBounds, change: Partial<QueueBounds>): QueuePart[] {
  const raised = (["maxActive", "dailyTokens", "dailyCostMicros"] as const).filter((limit) => raisesLimit(queue[limit], change[limit]));
  const wider = change.answers !== undefined && QUEUE_ANSWERS.indexOf(change.answers) > QUEUE_ANSWERS.indexOf(queue.answers);
  return wider ? [...raised, "answers"] : raised;
}

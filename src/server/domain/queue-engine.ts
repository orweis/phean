import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, max, or, sql, type SQL } from "drizzle-orm";

import type { InputRequest } from "@/lib/agent-sessions";
import { isOpenTaskStatus, LIVE_RUN_STATUSES, OPEN_TASK_STATUSES, PLAN_REASON_META, type PlanReason, type TaskStatus } from "@/lib/domain";
import { subtreeIds } from "@/lib/goal-tree";
import { DAY_MS } from "@/lib/dates";
import { truncate } from "@/lib/format";
import { RECORD_KINDS, RECORD_REASON, type RecordClock, type RecordKind } from "@/lib/goal-records";
import { allowanceOf } from "@/lib/usage";
import {
  BACKUP_AFTER_NUDGES,
  isOffered,
  isQuiet,
  isReading,
  nudgeDue,
  planReasons,
  QUEUE_STALL_LABEL,
  queueOrder,
  stallOf,
  workersToWake,
  type PoolWorker,
  type QueuedTask,
  type QueueState,
} from "@/lib/queues";

import type { Db } from "../db/client";
import { agents as agentRows, events, goals, organization, pipelineRuns, queueItems, queueMessages, queueRecords, queues, queueWorkers, realtimeStreams, tasks, webhooks, type NewsSeen, type QueueItemRow, type QueueRow, type QueueWorkerRow } from "../db/schema";
import type { QueueSignal } from "../queues/trigger";
import { listAgents, type ListedAgent } from "./agents";
import { inTenant, inTransaction, tenantRow, type Ctx, type Tenant } from "./context";
import { notFound } from "./errors";
import { recordEvent } from "./events";
import { pipelineContext, systemContext } from "./pipeline-engine";
import { takeBackTask } from "./tasks";
import { dayStart, loadPlans, spendByAgent, type Spend } from "./usage-reports";

/**
 * What keeps a Smart Queue moving without a person: it reads what happened, asks the orchestrator
 * for a planning pass when the rules in `lib/queues.ts` call for one, and wakes workers when there
 * is work for them. It runs after every change that may matter (`queues/trigger.ts`) and every
 * minute from the pipelines tick. Everything about one queue happens under a lock on its row, taken
 * before any task's, and never `for update`, which would block a usage report filed with a task done.
 */

/** The agent an agent answers to: its parent, or itself. */
export type Agents = ReadonlyMap<string, ListedAgent>;
export const rootOf = (agents: Agents, id: string) => agents.get(id)?.parentAgentId ?? id;

/** A queue's task as loaded: its row on the queue, and the task's own facts the rules and pages read. */
export interface LoadedTask {
  item: QueueItemRow;
  task: {
    id: string;
    title: string;
    status: TaskStatus;
    goalId: string | null;
    operatorUserId: string | null;
    claimedByAgentId: string | null;
    delegation: string | null;
    delegateToAgentId: string | null;
    delegateToUserId: string | null;
    delegationNote: string;
    inputRequest: InputRequest | null;
    updatedAt: Date;
    completedAt: Date | null;
  };
  queued: QueuedTask;
  /** A live pipeline run on the task. */
  runId: string | null;
}

export type NewsReason = Extract<PlanReason, "question" | "decision" | "pipeline" | "results" | "incoming">;

/** Something that happened since the last pass and may change the plan. */
export interface QueueNews {
  /** The event's own id. */
  id: number;
  reason: NewsReason;
  at: Date;
  who: string;
  summary: string;
  /** What the agent wrote when it finished or let go of the task. */
  note?: string;
  entityType: string;
  entityId: string;
}

export interface LoadedQueue {
  queue: QueueRow;
  agents: Agents;
  /** Open tasks on the queue, in the order they go out. */
  open: LoadedTask[];
  /** Tasks finished or dropped in the last week, latest first. */
  closed: LoadedTask[];
  /** The goals on the queue, with everything under each. */
  goals: { item: QueueItemRow; goal: { id: string; title: string; status: string }; subtree: string[]; openTasks: number }[];
  workers: QueueWorkerRow[];
  spentToday: ReadonlyMap<string, Spend>;
  news: QueueNews[];
  /** How far `news` reads, when there is more of it than fits; null when it is all there. */
  newsThrough: Date | null;
  state: QueueState;
}

const NEWS_LIMIT = 300;
/** A new queue does not read the whole past as news. */
const CLOSED_DAYS = 7;

export async function findQueue(ctx: Ctx, queueId: string, { lock = false } = {}): Promise<QueueRow> {
  const query = ctx.db.select().from(queues).where(tenantRow(ctx, queues, queueId));
  const [queue] = lock ? await query.for("no key update") : await query;
  if (!queue) throw notFound("queue", queueId);
  return queue;
}

export async function agentsById(ctx: Ctx): Promise<Agents> {
  return new Map((await listAgents(ctx, {})).map((agent) => [agent.id, agent]));
}

const canWork = (agent: ListedAgent | undefined) => Boolean(agent?.live && agent.level !== "read");

/** The orchestrators that can plan now, the queue's own before its backup. */
export function plannersOf(queue: Pick<QueueRow, "orchestratorAgentId" | "backupAgentId">, agents: Agents): string[] {
  return [queue.orchestratorAgentId, queue.backupAgentId].filter((id): id is string => id !== null && canWork(agents.get(id)));
}

/** Whether the acting agent plans this queue: its orchestrator or backup, or the agent one of them is a sub-agent of. Their own sub-agents only work. */
export async function plansQueue(ctx: Ctx, queue: Pick<QueueRow, "orchestratorAgentId" | "backupAgentId">): Promise<boolean> {
  if (ctx.actor.type !== "agent") return false;
  const planners = [queue.orchestratorAgentId, queue.backupAgentId].filter((id) => id !== null);
  if (planners.includes(ctx.actor.id)) return true;
  if (planners.length === 0) return false;
  const parents = await ctx.db.select({ id: agentRows.parentAgentId }).from(agentRows).where(and(inTenant(ctx, agentRows), inArray(agentRows.id, planners)));
  return parents.some((parent) => parent.id === ctx.actor.id);
}

/** How often each review is written, and when each was last asked for. */
export function recordTimes(queue: Pick<QueueRow, "statusEvery" | "retroEvery" | "strategyEvery" | "recordsAsked">): Pick<RecordClock, "every" | "asked"> {
  const asked = Object.entries(queue.recordsAsked).map(([kind, at]) => [kind, new Date(at)]);
  return { every: { status: queue.statusEvery, retro: queue.retroEvery, strategy: queue.strategyEvery }, asked: Object.fromEntries(asked) as RecordClock["asked"] };
}

/** When each review was last written, and since when a person's message has no answer. */
async function heardLast(ctx: Ctx, queueId: string): Promise<{ last: Partial<Record<RecordKind, Date>>; messagedAt: Date | null }> {
  const [written, [message]] = await Promise.all([
    ctx.db.select({ kind: queueRecords.kind, at: max(queueRecords.createdAt) }).from(queueRecords).where(and(inTenant(ctx, queueRecords), eq(queueRecords.queueId, queueId))).groupBy(queueRecords.kind),
    ctx.db.select({ by: queueMessages.createdByType, at: queueMessages.createdAt }).from(queueMessages).where(and(inTenant(ctx, queueMessages), eq(queueMessages.queueId, queueId))).orderBy(desc(queueMessages.createdAt), desc(queueMessages.id)).limit(1),
  ]);
  return { last: Object.fromEntries(written.flatMap(({ kind, at }) => (at ? [[kind, at]] : []))), messagedAt: message?.by === "user" ? message.at : null };
}

/** What may change the plan when it is about the queue's own tasks and goals. */
const OWN_ACTIONS = [
  "task.captured",
  "task.assigned",
  "task.updated",
  "task.released",
  "task.completed",
  "task.input_requested",
  "task.input_answered",
  "task.input_retracted",
  "comms.message_linked",
  "document.attached",
  "document.updated",
  "memory.saved",
  "goal.created",
  "goal.proposed",
  "goal.updated",
  "goal.approved",
  "goal.reactivated",
  "goal.achieved",
  "goal.abandoned",
  "pipeline.run_ended",
  "pipeline.run_cancelled",
  "pipeline.stop_failed",
  "pipeline.stop_stuck",
];
/** What may, when it is about anything else in the workspace: new tasks and goals, and decisions. */
const ELSEWHERE_ACTIONS = ["task.captured", "task.assigned", "task.input_answered", "goal.created", "goal.proposed", "goal.approved", "goal.reactivated", "goal.achieved", "goal.abandoned"];
/** What other agents may change about a queued task that its plan was built on. */
const PLANNED_ON = ["title", "description", "priority", "dueDate", "goalId", "links"];
/** An event is stamped when its transaction starts, so one read a moment later may still have been missing. */
const LATE_MS = 30_000;
const NOTE_CHARS = 500;
const textIn = (data: Record<string, unknown>, key: string) => (typeof data[key] === "string" ? (data[key] as string) : null);

interface NewsScope {
  queue: QueueRow;
  agents: Agents;
  taskIds: ReadonlySet<string>;
  goalIds: ReadonlySet<string>;
}

/**
 * What happened since the last pass that bears on the queue, oldest first, from the activity log:
 * its own tasks and goals always, the rest of the workspace while the queue watches it, except work
 * another queue already has. What an orchestrator did itself is no news to it, except work it finished.
 * `through` is set when there was more than one reading takes: the pass then counts as having read
 * only that far.
 */
async function newsFor(ctx: Ctx, { queue, agents, taskIds, goalIds }: NewsScope): Promise<{ news: QueueNews[]; through: Date | null }> {
  const since = queue.plannedThrough ?? queue.createdAt;
  const seen = new Set(queue.plannedNews?.ids);
  const from = queue.plannedNews ? new Date(Math.max(since.getTime() - LATE_MS, Date.parse(queue.plannedNews.from))) : since;
  const aboutTask = sql<string | null>`case when ${events.entityType} = 'task' then ${events.entityId} else ${events.data}->>'taskId' end`;
  const aboutGoal = sql<string | null>`case when ${events.entityType} = 'goal' then ${events.entityId} else coalesce(${events.data}->>'goalId', ${tasks.goalId}) end`;
  const own = sql`(coalesce(${aboutTask} = any(${sql.param([...taskIds])}::text[]), false) or coalesce(${aboutGoal} = any(${sql.param([...goalIds])}::text[]), false))`;
  const onAnotherQueue = sql`exists (select 1 from ${queueItems} where ${queueItems.tenantId} = ${events.tenantId} and ${queueItems.queueId} <> ${queue.id} and ${queueItems.removedAt} is null
    and (${queueItems.taskId} = ${aboutTask} or (${events.entityType} = 'goal' and ${queueItems.goalId} = ${events.entityId})))`;
  const read = (actions: string[], which: SQL) =>
    ctx.db
      .select({ event: events, taskId: aboutTask, goalId: aboutGoal, holderId: tasks.claimedByAgentId })
      .from(events)
      .leftJoin(tasks, and(eq(tasks.tenantId, events.tenantId), eq(tasks.id, aboutTask)))
      .where(and(inTenant(ctx, events), gt(events.createdAt, from), inArray(events.action, actions), which))
      .orderBy(asc(events.createdAt), asc(events.id))
      .limit(NEWS_LIMIT);
  const [ours, elsewhere] = await Promise.all([read(OWN_ACTIONS, own), queue.watchWorkspace ? read(ELSEWHERE_ACTIONS, sql`not ${own} and not ${onAnotherQueue}`) : []]);
  const planners = new Set([queue.orchestratorAgentId, queue.backupAgentId]);
  const fromKnownAgent = (event: (typeof ours)[number]["event"]) => event.actorType !== "agent" || agents.has(event.actorId);

  const ownReason = ({ event, taskId, goalId, holderId }: (typeof ours)[number]): NewsReason | null => {
    const { action, data } = event;
    const queued = taskId !== null && taskIds.has(taskId);
    const chased = goalId !== null && goalIds.has(goalId);
    // An orchestrator's own changes, except what it finished or let go of as a worker, and what it asked.
    if (event.actorType === "agent" && planners.has(event.actorId)) {
      const worked = action === "task.completed" || (action === "task.released" && data.fromAgentId === event.actorId);
      if (!worked && !(action === "task.input_requested" && event.actorId !== queue.orchestratorAgentId)) return null;
    }
    if (action.startsWith("pipeline.")) return "pipeline";
    if (action.startsWith("comms.")) return "incoming";
    // Its worker's own notes come with its result.
    if (action.startsWith("document.") || action === "memory.saved") return event.actorId === holderId ? null : "incoming";
    // A pipeline's approval, or a decision left to people, holds the task up but is not the orchestrator's to answer.
    if (action === "task.input_requested") return !queued ? null : mayAnswer(queue, textIn(data, "kind")) && fromKnownAgent(event) ? "question" : "incoming";
    if (action.startsWith("task.input_")) return queued ? "decision" : fromKnownAgent(event) && action === "task.input_answered" ? "incoming" : null;
    if (event.entityType === "goal") return ["goal.updated", "goal.created", "goal.proposed"].includes(action) ? "incoming" : "decision";
    if (action === "task.completed" || action === "task.released") return "results";
    if (action === "task.updated") {
      if (data.status === "done" || data.status === "dropped") return "results";
      if (!queued) return null;
      if (event.actorType === "user") return "incoming";
      const changed = Array.isArray(data.changed) ? data.changed : [];
      return event.actorId !== holderId && changed.some((field) => PLANNED_ON.includes(field)) ? "incoming" : null;
    }
    // Captured or filed under a chased goal. A pipeline's own steps are not news.
    return !queued && chased && fromKnownAgent(event) ? "incoming" : null;
  };
  const line = ({ event }: (typeof ours)[number], reason: NewsReason): QueueNews => {
    const note = textIn(event.data, "note");
    return { id: event.id, reason, at: event.createdAt, who: event.actorName, summary: event.summary, ...(note && { note: truncate(note, NOTE_CHARS) }), entityType: event.entityType, entityId: event.entityId };
  };
  const fresh = (row: (typeof ours)[number]) => !seen.has(row.event.id);
  const news = [
    ...ours.filter(fresh).flatMap((row) => {
      const reason = ownReason(row);
      return reason ? [line(row, reason)] : [];
    }),
    ...elsewhere.filter((row) => fresh(row) && fromKnownAgent(row.event) && !(row.event.actorType === "agent" && planners.has(row.event.actorId))).map((row) => line(row, "incoming")),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || a.id - b.id);
  // Just short of the last one read, since others may share its moment.
  const cuts = [ours, elsewhere].filter((rows) => rows.length === NEWS_LIMIT).map((rows) => rows.at(-1)!.event.createdAt.getTime() - 1);
  return { news, through: cuts.length ? new Date(Math.min(...cuts)) : null };
}

/** What a reading covered, to find what was stamped before it and committed after. */
export function seenBy(queue: QueueRow, news: readonly QueueNews[], readAt: Date): NewsSeen {
  return { from: (queue.plannedThrough ?? queue.createdAt).toISOString(), ids: news.filter((entry) => entry.at.getTime() > readAt.getTime() - LATE_MS).map((entry) => entry.id) };
}

/** Whether the queue's people let its orchestrator answer a request of this kind. */
export const mayAnswer = (queue: Pick<QueueRow, "answers">, kind: string | null) => queue.answers === "decisions" || (queue.answers === "questions" && kind === "question");

/** Everything about one queue the rules, the orchestrator and the pages read. Does not lock. */
export async function loadQueue(ctx: Ctx, queue: QueueRow, now = new Date(), known?: Agents): Promise<LoadedQueue> {
  const onQueue = and(inTenant(ctx, queueItems), eq(queueItems.queueId, queue.id), isNull(queueItems.removedAt));
  const taskFacts = {
    id: tasks.id,
    title: tasks.title,
    status: tasks.status,
    priority: tasks.priority,
    dueDate: tasks.dueDate,
    goalId: tasks.goalId,
    operatorUserId: tasks.operatorUserId,
    claimedByAgentId: tasks.claimedByAgentId,
    delegation: tasks.delegation,
    delegateToAgentId: tasks.delegateToAgentId,
    delegateToUserId: tasks.delegateToUserId,
    delegationNote: tasks.delegationNote,
    inputRequest: tasks.inputRequest,
    updatedAt: tasks.updatedAt,
    completedAt: tasks.completedAt,
  };
  const agents = known ?? (await agentsById(ctx));
  const [taskRows, goalRows, hierarchy, workers, spentToday, plans, heard] = await Promise.all([
    ctx.db
      .select({ item: queueItems, task: taskFacts })
      .from(queueItems)
      .innerJoin(tasks, and(eq(tasks.tenantId, queueItems.tenantId), eq(tasks.id, queueItems.taskId)))
      .where(and(onQueue, or(inArray(tasks.status, [...OPEN_TASK_STATUSES]), gte(tasks.updatedAt, new Date(now.getTime() - CLOSED_DAYS * DAY_MS))))),
    ctx.db
      .select({ item: queueItems, goal: { id: goals.id, title: goals.title, status: goals.status } })
      .from(queueItems)
      .innerJoin(goals, and(eq(goals.tenantId, queueItems.tenantId), eq(goals.id, queueItems.goalId)))
      .where(onQueue)
      .orderBy(asc(queueItems.position), asc(queueItems.createdAt)),
    ctx.db.select({ id: goals.id, parentId: goals.parentId }).from(goals).where(inTenant(ctx, goals)),
    ctx.db.select().from(queueWorkers).where(and(inTenant(ctx, queueWorkers), eq(queueWorkers.queueId, queue.id))).orderBy(asc(queueWorkers.createdAt), asc(queueWorkers.agentId)),
    spendByAgent(ctx, queue.id, dayStart(now)),
    loadPlans(ctx, agents),
    heardLast(ctx, queue.id),
  ]);

  const openIds = taskRows.filter(({ task }) => isOpenTaskStatus(task.status)).map(({ task }) => task.id);
  const awaited = [...new Set(taskRows.flatMap(({ item }) => item.waitsFor))];
  const [blockers, runs] = await Promise.all([
    awaited.length ? ctx.db.select({ id: tasks.id }).from(tasks).where(and(inTenant(ctx, tasks), inArray(tasks.id, awaited), inArray(tasks.status, [...OPEN_TASK_STATUSES]))) : [],
    openIds.length
      ? ctx.db
          .select({ id: pipelineRuns.id, taskId: pipelineRuns.taskId })
          .from(pipelineRuns)
          .where(and(inTenant(ctx, pipelineRuns), inArray(pipelineRuns.taskId, openIds), inArray(pipelineRuns.status, [...LIVE_RUN_STATUSES])))
      : [],
  ]);
  const openBlockers = new Set(blockers.map((row) => row.id));
  const runOf = new Map(runs.map((run) => [run.taskId, run.id]));
  // A sub-agent works in its parent's slot, unless it is a worker of its own.
  const listed = new Set(workers.map((worker) => worker.agentId));
  const slotOf = (agentId: string) => (listed.has(agentId) ? agentId : listed.has(rootOf(agents, agentId)) ? rootOf(agents, agentId) : agentId);

  const loaded = taskRows.map(({ item, task }): LoadedTask => {
    const handedToAgent = task.delegation === "handing_off" ? task.delegateToAgentId : null;
    const agentId = task.claimedByAgentId ?? handedToAgent;
    const runId = runOf.get(task.id) ?? null;
    return {
      item,
      task,
      runId,
      queued: {
        taskId: task.id,
        status: task.status,
        priority: task.priority,
        dueDate: task.dueDate,
        workerId: agentId && slotOf(agentId),
        busy: Boolean(agentId || task.operatorUserId || runId),
        waitsOnPerson: Boolean(task.inputRequest) || (task.delegation === "handing_off" && task.delegateToUserId !== null),
        touchedAt: task.updatedAt,
        position: item.position,
        needs: item.needs,
        assignedAgentId: item.assignedAgentId,
        openBlockers: item.waitsFor.filter((id) => openBlockers.has(id)),
        held: item.heldBy !== null,
        pinnedAt: item.pinnedAt,
        plannedAt: item.plannedAt,
        attempts: item.attempts,
        takenAt: item.takenAt,
        addedAt: item.createdAt,
      },
    };
  });
  const open = loaded.filter(({ task }) => isOpenTaskStatus(task.status)).sort((a, b) => queueOrder(a.queued, b.queued));
  const closed = loaded.filter(({ task }) => !isOpenTaskStatus(task.status)).sort((a, b) => b.task.updatedAt.getTime() - a.task.updatedAt.getTime());
  const chased = goalRows.map((row) => {
    const subtree = subtreeIds(hierarchy, row.goal.id);
    return { ...row, subtree, openTasks: open.filter(({ item, task }) => !item.heldBy && task.goalId !== null && subtree.includes(task.goalId)).length };
  });

  const planners = plannersOf(queue, agents);
  const { news, through } =
    queue.status === "active" && planners.length
      ? await newsFor(ctx, { queue, agents, taskIds: new Set(loaded.map(({ task }) => task.id)), goalIds: new Set(chased.flatMap((goal) => goal.subtree)) })
      : { news: [], through: null };
  const spent = [...spentToday.values()];
  // Work waiting on an answer leaves its worker free to do something else meanwhile.
  const working = open.filter(({ queued }) => queued.workerId !== null && !queued.waitsOnPerson);

  const state: QueueState = {
    status: queue.status,
    orchestrated: planners.length > 0,
    reviewMinutes: queue.reviewMinutes,
    quietMinutes: queue.quietMinutes,
    maxActive: queue.maxActive,
    dailyTokens: queue.dailyTokens,
    dailyCostMicros: queue.dailyCostMicros,
    tokensToday: spent.reduce((sum, row) => sum + row.tokens, 0),
    costMicrosToday: spent.reduce((sum, row) => sum + row.costMicros, 0),
    createdAt: queue.createdAt,
    guidanceChangedAt: queue.guidanceChangedAt,
    lastPlannedAt: queue.lastPlannedAt,
    plannedThrough: queue.plannedThrough,
    lastServedAt: queue.lastServedAt,
    tasks: open.map(({ queued }) => queued),
    workers: workers.map((worker): PoolWorker => ({
      ...worker,
      live: canWork(agents.get(worker.agentId)),
      active: working.filter(({ queued }) => queued.workerId === worker.agentId).length,
      // A sub-agent on its parent's plans says nothing of its own.
      allowance: allowanceOf(plans.filter((plan) => plan.agentIds.includes(worker.agentId)), now) ?? allowanceOf(plans.filter((plan) => plan.agentIds.includes(rootOf(agents, worker.agentId))), now),
      tokensToday: [...spentToday].reduce((sum, [agentId, spend]) => sum + (slotOf(agentId) === worker.agentId ? spend.tokens : 0), 0),
    })),
    goals: chased.filter(({ goal }) => goal.status === "active").map(({ goal, openTasks }) => ({ goalId: goal.id, openTasks })),
    news: new Set(news.map((entry) => entry.reason)),
    records: { ...recordTimes(queue), last: heard.last },
    messagedAt: heard.messagedAt,
  };
  return { queue, agents, open, closed, goals: chased, workers, spentToday, news, newsThrough: through, state };
}

/** Of `agentIds`, those Phean can wake: a working webhook of their own or their parent's, or an open stream. */
export async function reachable(ctx: Ctx, agents: Agents, agentIds: readonly string[]): Promise<Set<string>> {
  const family = [...new Set(agentIds.flatMap((id) => [id, rootOf(agents, id)]))];
  if (family.length === 0) return new Set();
  const [hooks, streams] = await Promise.all([
    ctx.db.select({ id: webhooks.agentId }).from(webhooks).where(and(inTenant(ctx, webhooks), inArray(webhooks.agentId, family), eq(webhooks.status, "active"))),
    ctx.db.select({ id: realtimeStreams.rootAgentId }).from(realtimeStreams).where(and(inTenant(ctx, realtimeStreams), inArray(realtimeStreams.rootAgentId, family), gte(realtimeStreams.renewedAt, sql`now() - interval '2 minutes'`))),
  ]);
  const awake = new Set([...hooks, ...streams].map((row) => row.id));
  return new Set(agentIds.filter((id) => awake.has(id) || awake.has(rootOf(agents, id))));
}

/**
 * Lets go of tasks whose agent can no longer finish them: it was revoked, or its access lapsed and
 * the task has gone quiet. Whoever takes one next reads why it came back. Says whether there were any.
 */
async function releaseLost(phean: Ctx, { queue, agents, open }: LoadedQueue, now: Date): Promise<boolean> {
  const lost = open.filter(({ task, queued, runId }) => {
    const holder = agents.get(task.claimedByAgentId ?? (task.delegation === "handing_off" ? task.delegateToAgentId : null) ?? "");
    if (!holder || holder.live || runId) return false;
    return holder.revokedAt !== null || isQuiet(queued, queue.quietMinutes, now);
  });
  for (const { task } of lost) {
    const holder = agents.get(task.claimedByAgentId ?? task.delegateToAgentId!)!;
    await takeBackTask(phean, task.id, holder.id, `${holder.name} is no longer connected, so the queue "${queue.name}" put this back.`);
  }
  return lost.length > 0;
}

/** What one look at a queue did. */
export interface Pulse {
  asked: PlanReason[];
  woken: string[];
}

/**
 * One look at a queue: opens a request for a planning pass when there is reason to, wakes the
 * orchestrator for it (again with backoff, and its backup when it does not answer or cannot be
 * reached), puts back what a disconnected agent left, wakes the workers there is work for, and tells
 * its people once when it stands still for want of them.
 */
export async function pulseQueue(ctx: Ctx, queueId: string, now = new Date(), known?: Agents): Promise<Pulse> {
  return inTransaction(ctx, async (tx) => {
    const queue = await findQueue(tx, queueId, { lock: true });
    if (queue.status !== "active") return { asked: [], woken: [] };
    const phean = await pipelineContext(tx, queue.name);
    let loaded = await loadQueue(tx, queue, now, known);
    if (await releaseLost(phean, loaded, now)) loaded = await loadQueue(tx, queue, now, known);
    const { agents } = loaded;
    const planners = plannersOf(queue, agents);
    const reach = await reachable(tx, agents, [...planners, ...loaded.workers.map((worker) => worker.agentId)]);
    const state: QueueState = { ...loaded.state, workers: loaded.state.workers.map((worker) => ({ ...worker, reachable: reach.has(worker.agentId) })) };
    const patch: Partial<typeof queues.$inferInsert> = { pulsedAt: now };
    const wake = (action: "queue.plan_requested" | "queue.work_ready", toAgentId: string, summary: string, data: Record<string, unknown> = {}) =>
      recordEvent(phean, { action, entityType: "queue", entityId: queue.id, summary, data: { queueId: queue.id, toAgentId, ...data } });

    const fresh = planReasons(state, now);
    const owed = RECORD_KINDS.filter((kind) => fresh.includes(RECORD_REASON[kind]));
    if (owed.length) patch.recordsAsked = { ...queue.recordsAsked, ...Object.fromEntries(owed.map((kind) => [kind, now.toISOString()])) };
    // A request stays open until a pass answers it; reasons that come up meanwhile join it.
    const reasons = [...new Set([...queue.planReasons, ...fresh])];
    const asked: PlanReason[] = [];
    if (reasons.length && (queue.planRequestedAt || fresh.length)) {
      patch.planRequestedAt = queue.planRequestedAt ?? now;
      patch.planReasons = reasons;
      if (nudgeDue({ nudges: queue.planNudges, nudgedAt: queue.planNudgedAt, requestedAt: queue.planRequestedAt, readAt: queue.readAt, reasons: queue.planReasons }, fresh, now)) {
        // An orchestrator that waits on the queue by itself needs no wake-up, and no backup in its place.
        const hearing = planners.filter((id) => reach.has(id));
        const itself = isReading(queue.readAt, now) && !hearing.includes(planners[0] ?? "");
        const toWake = queue.planNudges >= BACKUP_AFTER_NUDGES ? hearing : itself ? [] : hearing.slice(0, 1);
        for (const agentId of toWake) {
          await wake("queue.plan_requested", agentId, `needs planning: ${reasons.map((reason) => PLAN_REASON_META[reason].label.toLowerCase()).join(", ")}`, { reasons, nudge: queue.planNudges + 1 });
        }
        // A wake-up nobody could hear does not count, so an agent that returns is woken at once.
        if (toWake.length) {
          patch.planNudges = queue.planNudges + 1;
          patch.planNudgedAt = now;
        }
        asked.push(...reasons);
      }
    }

    const woken = workersToWake(state, now);
    const ready = state.tasks.filter((task) => isOffered(task, state.orchestrated, now)).length;
    for (const worker of woken) {
      await wake("queue.work_ready", worker.agentId, `has work ready for ${agents.get(worker.agentId)?.name ?? "a worker"}`, { ready });
      await tx.db
        .update(queueWorkers)
        .set({ wokenAt: now, wakes: worker.wakes + 1 })
        .where(and(inTenant(tx, queueWorkers), eq(queueWorkers.queueId, queue.id), eq(queueWorkers.agentId, worker.agentId)));
    }
    const named = [queue.orchestratorAgentId, queue.backupAgentId].filter((id) => id !== null).length;
    const stall = stallOf(state, { requestedAt: patch.planRequestedAt ?? queue.planRequestedAt, readAt: queue.readAt }, named, now);
    if (stall !== queue.stalledAs) {
      Object.assign(patch, { stalledAs: stall, stalledAt: stall && now });
      if (stall) await recordEvent(phean, { action: "queue.stalled", entityType: "queue", entityId: queue.id, summary: `reports that the queue "${queue.name}" stands still: ${QUEUE_STALL_LABEL[stall]}`, data: { queueId: queue.id, stall } });
    }
    await tx.db.update(queues).set(patch).where(tenantRow(tx, queues, queue.id));
    return { asked, woken: woken.map((worker) => worker.agentId) };
  });
}

/** Looks at every running queue of a workspace after something changed there. */
export async function pulseWorkspace(db: Db, { tenant, heardFrom, returned }: QueueSignal, now = new Date()): Promise<void> {
  const ctx = systemContext(db, tenant);
  const running = await db.select({ id: queues.id }).from(queues).where(and(inTenant(ctx, queues), eq(queues.status, "active"))).orderBy(asc(queues.id));
  if (running.length === 0) return;
  const agents = await agentsById(ctx);
  const familyOf = (ids: readonly string[]) => [...agents.values()].filter((agent) => ids.includes(agent.id) || ids.includes(rootOf(agents, agent.id))).map((agent) => agent.id);
  if (returned.length) {
    // Whatever went unanswered while it was away says nothing about it now.
    const back = familyOf(returned);
    await db.update(queueWorkers).set({ wokenAt: null, wakes: 0 }).where(and(inTenant(ctx, queueWorkers), inArray(queueWorkers.agentId, back)));
    await db
      .update(queues)
      .set({ planNudges: 0, planNudgedAt: null })
      .where(and(inTenant(ctx, queues), isNotNull(queues.planRequestedAt), or(inArray(queues.orchestratorAgentId, back), inArray(queues.backupAgentId, back))));
  }
  if (heardFrom.length) {
    const awake = [...new Set(heardFrom.flatMap((id) => [id, rootOf(agents, id)]))];
    await db.update(queueWorkers).set({ lastHeardAt: now }).where(and(inTenant(ctx, queueWorkers), inArray(queueWorkers.agentId, awake)));
  }
  for (const { id } of running) await pulseQueue(ctx, id, now, agents);
}

const SWEEP_LIMIT = 200;
/** Leaves the tick time for its other work; what is left is first in line a minute later. */
const SWEEP_MS = 40_000;

/**
 * The cron run (`/api/pipelines/tick`): looks at the running queues, longest unseen first, for what
 * no event announces: time passing. A failure is logged and never stops the rest.
 */
export async function sweepQueues(db: Db, now = new Date()): Promise<{ looked: number; asked: number; woken: number }> {
  const due = await db
    .select({ id: queues.id, tenant: { id: organization.id, slug: organization.slug, name: organization.name } })
    .from(queues)
    .innerJoin(organization, eq(organization.id, queues.tenantId))
    .where(eq(queues.status, "active"))
    .orderBy(sql`${queues.pulsedAt} asc nulls first`)
    .limit(SWEEP_LIMIT);
  const report = { looked: 0, asked: 0, woken: 0 };
  const deadline = Date.now() + SWEEP_MS;
  const known = new Map<string, Agents>();
  for (const { id, tenant } of due as { id: string; tenant: Tenant }[]) {
    if (Date.now() > deadline) break;
    try {
      const ctx = systemContext(db, tenant);
      if (!known.has(tenant.id)) known.set(tenant.id, await agentsById(ctx));
      const pulse = await pulseQueue(ctx, id, now, known.get(tenant.id));
      report.looked++;
      if (pulse.asked.length) report.asked++;
      report.woken += pulse.woken.length;
    } catch (error) {
      console.error(`Smart Queue ${id} failed`, error);
    }
  }
  return report;
}

import { and, asc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";

import type { InputRequest } from "@/lib/agent-sessions";
import { isOpenTaskStatus, LIVE_RUN_STATUSES, OPEN_TASK_STATUSES, PLAN_REASON_META, type PlanReason, type TaskStatus } from "@/lib/domain";
import { subtreeIds } from "@/lib/goal-tree";
import { DAY_MS } from "@/lib/dates";
import {
  BACKUP_AFTER_NUDGES,
  isOffered,
  isQuiet,
  nudgeDue,
  planReasons,
  queueOrder,
  workersToWake,
  type PoolWorker,
  type QueuedTask,
  type QueueState,
} from "@/lib/queues";

import type { Db } from "../db/client";
import { events, goals, organization, pipelineRuns, queueItems, queues, queueWorkers, realtimeStreams, tasks, webhooks, type QueueItemRow, type QueueRow, type QueueWorkerRow } from "../db/schema";
import type { QueueSignal } from "../queues/trigger";
import { listAgents, type ListedAgent } from "./agents";
import { inTenant, inTransaction, tenantRow, type Ctx, type Tenant } from "./context";
import { notFound } from "./errors";
import { recordEvent } from "./events";
import { pipelineContext, systemContext } from "./pipeline-engine";
import { takeBackTask } from "./tasks";
import { dayStart, spendByAgent, type Spend } from "./queue-usage";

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
  reason: NewsReason;
  at: Date;
  who: string;
  summary: string;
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

const NEWS_ACTIONS = [
  "task.captured",
  "task.assigned",
  "task.updated",
  "task.released",
  "task.completed",
  "task.input_requested",
  "task.input_answered",
  "task.input_retracted",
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
const WORK_ENDS = ["task.completed", "task.released"];
const textIn = (data: Record<string, unknown>, key: string) => (typeof data[key] === "string" ? (data[key] as string) : null);

interface NewsScope {
  queue: QueueRow;
  agents: Agents;
  taskIds: ReadonlySet<string>;
  goalIds: ReadonlySet<string>;
}

/**
 * What happened since the last pass that bears on the queue, oldest first, from the activity log:
 * its own tasks and goals always, the rest of the workspace while the queue watches it. What the
 * orchestrator did itself is no news to it, except work it or its sub-agents finished.
 */
async function newsFor(ctx: Ctx, { queue, agents, taskIds, goalIds }: NewsScope): Promise<QueueNews[]> {
  const since = queue.plannedThrough ?? queue.createdAt;
  const rows = await ctx.db
    .select()
    .from(events)
    .where(and(inTenant(ctx, events), gt(events.createdAt, since), inArray(events.action, NEWS_ACTIONS)))
    .orderBy(asc(events.createdAt), asc(events.id))
    .limit(NEWS_LIMIT);
  const planners = new Set([queue.orchestratorAgentId, queue.backupAgentId].flatMap((id) => (id ? [rootOf(agents, id)] : [])));

  return rows.flatMap((event): QueueNews[] => {
    const { action, data } = event;
    const goalId = event.entityType === "goal" ? event.entityId : textIn(data, "goalId");
    const taskId = event.entityType === "task" ? event.entityId : textIn(data, "taskId");
    const queued = taskId !== null && taskIds.has(taskId);
    const chased = goalId !== null && goalIds.has(goalId);
    const byPlanner = event.actorType === "agent" && planners.has(rootOf(agents, event.actorId));
    if (byPlanner && !(action === "task.completed" || action === "task.input_requested")) return [];

    const reason = ((): NewsReason | null => {
      if (action.startsWith("pipeline.")) return queued || chased ? "pipeline" : null;
      if (action === "task.input_requested") return queued && mayAnswer(queue, textIn(data, "kind")) && event.actorId !== queue.orchestratorAgentId ? "question" : null;
      if (action.startsWith("task.input_") && queued) return "decision";
      if (event.entityType === "goal" && chased) return ["goal.updated", "goal.created", "goal.proposed"].includes(action) ? "incoming" : "decision";
      if (WORK_ENDS.includes(action) && (queued || chased)) return "results";
      if (action === "task.updated") {
        const closed = data.status === "done" || data.status === "dropped";
        if (queued) return closed ? "results" : event.actorType === "user" ? "incoming" : null;
        return chased && closed ? "results" : null;
      }
      // The rest: new tasks and goals, and decisions elsewhere. A pipeline's own steps are not news.
      const elsewhere = ["task.captured", "task.assigned", "task.input_answered", "goal.created", "goal.proposed", "goal.approved", "goal.reactivated", "goal.achieved", "goal.abandoned"].includes(action);
      if (!elsewhere || queued || (event.actorType === "agent" && !agents.has(event.actorId))) return null;
      return chased || queue.watchWorkspace ? "incoming" : null;
    })();
    return reason ? [{ reason, at: event.createdAt, who: event.actorName, summary: event.summary, entityType: event.entityType, entityId: event.entityId }] : [];
  });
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
    inputRequest: tasks.inputRequest,
    updatedAt: tasks.updatedAt,
    completedAt: tasks.completedAt,
  };
  const agents = known ?? (await agentsById(ctx));
  const [taskRows, goalRows, hierarchy, workers, spentToday] = await Promise.all([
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
  const news =
    queue.status === "active" && planners.length
      ? await newsFor(ctx, { queue, agents, taskIds: new Set(loaded.map(({ task }) => task.id)), goalIds: new Set(chased.flatMap((goal) => goal.subtree)) })
      : [];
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
    tasks: open.map(({ queued }) => queued),
    workers: workers.map((worker): PoolWorker => ({
      ...worker,
      live: canWork(agents.get(worker.agentId)),
      active: working.filter(({ queued }) => queued.workerId === worker.agentId).length,
      tokensToday: [...spentToday].reduce((sum, [agentId, spend]) => sum + (slotOf(agentId) === worker.agentId ? spend.tokens : 0), 0),
    })),
    goals: chased.filter(({ goal }) => goal.status === "active").map(({ goal, openTasks }) => ({ goalId: goal.id, openTasks })),
    news: new Set(news.map((entry) => entry.reason)),
  };
  return { queue, agents, open, closed, goals: chased, workers, spentToday, news, state };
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
    await takeBackTask(phean, task.id, `${holder.name} is no longer connected, so the queue "${queue.name}" put this back.`);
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
 * orchestrator for it (again with backoff, and its backup when it does not answer), puts back what a
 * disconnected agent left, and wakes the workers there is work for.
 */
export async function pulseQueue(ctx: Ctx, queueId: string, now = new Date(), known?: Agents): Promise<Pulse> {
  return inTransaction(ctx, async (tx) => {
    const queue = await findQueue(tx, queueId, { lock: true });
    if (queue.status !== "active") return { asked: [], woken: [] };
    const phean = await pipelineContext(tx, queue.name);
    let loaded = await loadQueue(tx, queue, now, known);
    if (await releaseLost(phean, loaded, now)) loaded = await loadQueue(tx, queue, now, known);
    const { state, agents } = loaded;
    const patch: Partial<typeof queues.$inferInsert> = { pulsedAt: now };
    const wake = (action: "queue.plan_requested" | "queue.work_ready", toAgentId: string, summary: string, data: Record<string, unknown> = {}) =>
      recordEvent(phean, { action, entityType: "queue", entityId: queue.id, summary, data: { queueId: queue.id, toAgentId, ...data } });

    const fresh = planReasons(state, now);
    // A request stays open until a pass answers it; reasons that come up meanwhile join it.
    const reasons = [...new Set([...queue.planReasons, ...fresh])];
    const asked: PlanReason[] = [];
    if (reasons.length && (queue.planRequestedAt || fresh.length)) {
      patch.planRequestedAt = queue.planRequestedAt ?? now;
      patch.planReasons = reasons;
      if (nudgeDue({ nudges: queue.planNudges, nudgedAt: queue.planNudgedAt }, now)) {
        const planners = plannersOf(queue, agents);
        const unanswered = queue.planNudges >= BACKUP_AFTER_NUDGES;
        for (const agentId of unanswered ? planners : planners.slice(0, 1)) {
          await wake("queue.plan_requested", agentId, `needs planning: ${reasons.map((reason) => PLAN_REASON_META[reason].label.toLowerCase()).join(", ")}`, { reasons, nudge: queue.planNudges + 1 });
        }
        patch.planNudges = queue.planNudges + 1;
        patch.planNudgedAt = now;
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
    await tx.db.update(queues).set(patch).where(tenantRow(tx, queues, queue.id));
    return { asked, woken: woken.map((worker) => worker.agentId) };
  });
}

/** Looks at every running queue of a workspace after something changed there. */
export async function pulseWorkspace(db: Db, { tenant, heardFrom }: QueueSignal, now = new Date()): Promise<void> {
  const ctx = systemContext(db, tenant);
  const running = await db.select({ id: queues.id }).from(queues).where(and(inTenant(ctx, queues), eq(queues.status, "active"))).orderBy(asc(queues.id));
  if (running.length === 0) return;
  const agents = await agentsById(ctx);
  if (heardFrom.length) {
    const awake = [...new Set(heardFrom.flatMap((id) => [id, rootOf(agents, id)]))];
    await db.update(queueWorkers).set({ lastHeardAt: now }).where(and(inTenant(ctx, queueWorkers), inArray(queueWorkers.agentId, awake)));
  }
  for (const { id } of running) await pulseQueue(ctx, id, now, agents);
}

const SWEEP_LIMIT = 200;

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
  for (const { id, tenant } of due as { id: string; tenant: Tenant }[]) {
    try {
      const pulse = await pulseQueue(systemContext(db, tenant), id, now);
      report.looked++;
      if (pulse.asked.length) report.asked++;
      report.woken += pulse.woken.length;
    } catch (error) {
      console.error(`Smart Queue ${id} failed`, error);
    }
  }
  return report;
}

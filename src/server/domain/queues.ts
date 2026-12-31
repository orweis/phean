import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, max, ne, sql } from "drizzle-orm";
import { patchOf, publicColumns } from "@byo/core/db";

import {
  isOpenTaskStatus,
  LIVE_RUN_STATUSES,
  LIVE_STOP_STATES,
  OPEN_TASK_STATUSES,
  type PlanReason,
  type Priority,
  type QueueItemState,
  type QueueStatus,
  type RunStatus,
  type TaskStatus,
} from "@/lib/domain";
import { COMMS_ENABLED } from "@/lib/features";
import type { StatusBody } from "@/lib/goal-records";
import type { WithProgress } from "@/lib/goal-tree";
import { roleCan } from "@/lib/permissions";
import {
  describeParts,
  isQuiet,
  itemState,
  loosenedParts,
  makesCircle,
  nextFor,
  QUEUE_BLOCK_LABEL,
  queueBlock,
  queueOrder,
  QUEUE_LIMITS,
  raisesLimit,
  toMicros,
  workerBlock,
  WORKER_BLOCK_LABEL,
  type PassCounts,
  type PoolWorker,
  type QueuePart,
  type QueueBlock,
  type WorkerBlock,
} from "@/lib/queues";

import type { Allowance } from "@/lib/usage";

import { newId } from "../db/ids";
import { goals, member, pipelineRuns, pipelineRunStops, pipelines, queueEdits, queueItems, queuePasses, queues, queueWorkers, tasks, user, type QueueEditRow, type QueueItemRow, type QueuePassRow, type QueueRow } from "../db/schema";
import { createdByFields, inTenant, inTransaction, tenantRow, type Ctx } from "./context";
import { conversationsAbout } from "./comms";
import { conflict, forbidden, invalid, isDomainError, notFound } from "./errors";
import { recordEvent, type EventAction } from "./events";
import { allGoalsWithProgress, assertGoalsExist, type Goal } from "./goals";
import { agentsById, findQueue, loadQueue, mayAnswer, plansQueue, reachable, rootOf, seenBy, type Agents, type LoadedQueue, type LoadedTask, type QueueNews } from "./queue-engine";
import { describeReviews, latestStatuses, lessonsForWorker, saveStatus, type ReviewsView } from "./queue-records";
import { runView } from "./pipeline-engine";
import { ownerFor } from "./pipelines";
import { assertCan, can } from "./policy";
import { savePlans, spendOver, type SpendOver } from "./usage-reports";
import {
  AddQueueTaskInput,
  AddToQueueInput,
  ChangeQueueItemInput,
  DefineQueueInput,
  EditQueueInput,
  GetQueueInput,
  ListQueuesInput,
  NextFromQueueInput,
  PlanQueueInput,
  QueuePlaceInput,
  QueueRefInput,
  QueueUsageInput,
  QueueWorkerInput,
  QueueWorkerRefInput,
  RemoveFromQueueInput,
  RestoreQueueItemInput,
  SetQueueStatusInput,
  UpdateQueueInput,
} from "./schemas";
import { service } from "./service";
import { answerForPeople, captureTasks, claimTask, findTask, namedAgent, takeBackTask, updateTask, type Task } from "./tasks";

/**
 * Smart Queues, as people and agents use them (docs/queues/PLAN.md): defining and running a queue,
 * putting work on it, taking the next task, and the orchestrator's planning pass. What moves a
 * queue between those calls is `queue-engine.ts`; the rules both follow are `lib/queues.ts`. Every
 * change locks the queue before any task.
 */

export type Queue = Omit<QueueRow, "tenantId">;
export type QueuePass = Omit<QueuePassRow, "tenantId" | "queueId">;
const queueColumns = publicColumns(queues, ["tenantId"]);
const passColumns = publicColumns(queuePasses, ["tenantId", "queueId"]);

const POLL_MS = 3000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether the actor may start, pause and change the queue: its owner, or an owner or admin of the workspace. */
export function canManageQueue(ctx: Ctx, queue: Pick<QueueRow, "ownerUserId">): boolean {
  return ctx.actor.type === "user" && (can(ctx.actor, "queue:manage") || (queue.ownerUserId === ctx.actor.id && can(ctx.actor, "queue:write")));
}

function assertManages(ctx: Ctx, queue: QueueRow): void {
  if (!canManageQueue(ctx, queue)) assertCan(ctx, "queue:manage");
}

/**
 * An agent edits a queue for the person who connected it (its parent's, for a sub-agent), so it may
 * edit the queues that person may change.
 */
async function assertEdits(ctx: Ctx, queue: QueueRow): Promise<void> {
  assertCan(ctx, "queue:write");
  if (ctx.actor.type === "user") return assertManages(ctx, queue);
  const personId = await ownerFor(ctx);
  const [person] = personId ? await ctx.db.select({ role: member.role }).from(member).where(and(eq(member.organizationId, ctx.tenant.id), eq(member.userId, personId))) : [];
  if (person && (personId === queue.ownerUserId || roleCan(person.role, "queue:manage"))) return;
  throw forbidden(`The goal "${queue.name}" is not your person's to change. Ask its owner with request_input, on a task it affects.`);
}

function assertOpen(queue: QueueRow): void {
  if (queue.status === "archived") throw conflict(`The goal "${queue.name}" is archived.`);
}

const queueEvent = (ctx: Ctx, queue: Pick<QueueRow, "id" | "name">, action: EventAction, summary: string, data: Record<string, unknown> = {}) =>
  recordEvent(ctx, { action, entityType: "queue", entityId: queue.id, summary, data: { queueId: queue.id, ...data } });

/** Keeps a change to how a queue runs, for the queue's page and the activity log. */
async function recordEdit(ctx: Ctx, queue: Pick<QueueRow, "id" | "name">, { changed, reason = "", previousGuidance = null }: { changed: QueuePart[]; reason?: string; previousGuidance?: string | null }, summary: string): Promise<void> {
  await ctx.db.insert(queueEdits).values({ id: newId("qe"), tenantId: ctx.tenant.id, queueId: queue.id, changed, reason, previousGuidance, ...createdByFields(ctx.actor), createdAt: new Date() });
  await queueEvent(ctx, queue, "queue.updated", reason ? `${summary}: ${reason}` : summary, { changed, ...(reason && { reason }) });
}

/** Runs `change` on one queue, held for as long as it takes. */
function withQueue<T>(ctx: Ctx, queueId: string, change: (tx: Ctx, queue: QueueRow) => Promise<T>): Promise<T> {
  return inTransaction(ctx, async (tx) => {
    const queue = await findQueue(tx, queueId, { lock: true });
    assertOpen(queue);
    return change(tx, queue);
  });
}

// Defining and running a queue

/** An agent that may plan or work: connected, and at Write or above. */
async function workingAgent(ctx: Ctx, agents: Agents, ref: string): Promise<{ id: string; name: string }> {
  const agent = await namedAgent(ctx, ref);
  if (agents.get(agent.id)?.level === "read") throw invalid(`"${agent.name}" has Read access, so it cannot work on a goal. Give it Write access first.`);
  return agent;
}

/** Makes a queue. A person's runs at once; an agent's is a proposal a person starts. */
export const defineQueue = service(DefineQueueInput, async (ctx, input): Promise<Queue> => {
  assertCan(ctx, "queue:write");
  const byPerson = ctx.actor.type === "user";
  const agents = await agentsById(ctx);
  const orchestrator = input.orchestrator ? await workingAgent(ctx, agents, input.orchestrator) : null;
  const workers: { agentId: string; skills: string[]; maxActive: number }[] = [];
  for (const worker of input.workers) workers.push({ skills: worker.skills, maxActive: worker.maxActive, agentId: (await workingAgent(ctx, agents, worker.agent)).id });
  if (new Set(workers.map((worker) => worker.agentId)).size !== workers.length) throw invalid("Name each worker once.");
  const ownerUserId = await ownerFor(ctx);

  return inTransaction(ctx, async (tx) => {
    const [queue] = await tx.db
      .insert(queues)
      .values({
        id: newId("sq"),
        tenantId: tx.tenant.id,
        name: input.name,
        purpose: input.purpose,
        guidance: input.guidance,
        status: byPerson ? "active" : "proposed",
        ownerUserId,
        orchestratorAgentId: orchestrator?.id ?? null,
        ...createdByFields(tx.actor),
      })
      .returning(queueColumns);
    if (workers.length) {
      await tx.db.insert(queueWorkers).values(workers.map((worker) => ({ tenantId: tx.tenant.id, queueId: queue!.id, ...worker })));
    }
    await queueEvent(tx, queue!, byPerson ? "queue.created" : "queue.proposed", `${byPerson ? "created" : "proposed"} the goal "${queue!.name}"`);
    return queue!;
  });
});

type QueuePatch = Partial<typeof queues.$inferInsert>;

/** Writes the parts of `patch` that differ from the queue as it is, and says which they were. */
async function applySettings(ctx: Ctx, queue: QueueRow, patch: QueuePatch): Promise<QueuePart[]> {
  const changed = (Object.keys(patch) as (keyof QueueRow & QueuePart)[]).filter((key) => patch[key] !== queue[key]);
  if (changed.length === 0) return [];
  const orchestratorNow = patch.orchestratorAgentId === undefined ? queue.orchestratorAgentId : patch.orchestratorAgentId;
  const backupNow = patch.backupAgentId === undefined ? queue.backupAgentId : patch.backupAgentId;
  if (orchestratorNow && orchestratorNow === backupNow) throw invalid("The backup must be another agent than the orchestrator.");
  const written: QueuePatch = { ...patch };
  // An orchestrator that wrote the guidance itself need not be woken to read it.
  if (changed.includes("guidance") && ctx.actor.id !== orchestratorNow) written.guidanceChangedAt = new Date();
  // A new orchestrator is asked afresh, not where the last one left off answering.
  if (changed.includes("orchestratorAgentId")) Object.assign(written, { planNudges: 0, planNudgedAt: null, ...(queue.lastPlannedAt && { guidanceChangedAt: new Date() }) });
  await ctx.db.update(queues).set({ ...written, updatedAt: new Date() }).where(tenantRow(ctx, queues, queue.id));
  return changed;
}

const queueNow = async (ctx: Ctx, queueId: string): Promise<Queue> => (await ctx.db.select(queueColumns).from(queues).where(tenantRow(ctx, queues, queueId)))[0]!;

/** Changes a queue: its guidance, orchestrators, limits and what it reacts to. A person's call; an agent edits with `editQueue`. */
export const updateQueue = service(UpdateQueueInput, async (ctx, { queueId, orchestrator, backup, dailyCostUsd, ...fields }): Promise<Queue> => {
  assertCan(ctx, "queue:write");
  const agents = await agentsById(ctx);
  const planner = async (ref: string | null | undefined) => (ref ? (await workingAgent(ctx, agents, ref)).id : ref);
  const planners = { orchestratorAgentId: await planner(orchestrator), backupAgentId: await planner(backup) };
  return withQueue(ctx, queueId, async (tx, queue) => {
    assertManages(tx, queue);
    const changed = await applySettings(tx, queue, patchOf({ ...fields, ...planners, dailyCostMicros: dailyCostUsd == null ? dailyCostUsd : toMicros(dailyCostUsd) }));
    const updated = await queueNow(tx, queueId);
    if (changed.length) await recordEdit(tx, updated, { changed, previousGuidance: changed.includes("guidance") ? queue.guidance : null }, `changed the goal "${updated.name}"`);
    return updated;
  });
});

export interface QueueEditResult {
  queue: Queue;
  /** What differs from before; empty when nothing does. */
  changed: QueuePart[];
}

/**
 * An agent's edit of a queue its person may change, whole or not at all. It never loosens what holds
 * the queue in (its limits, a worker's budget, what the orchestrator may answer), and never starts,
 * pauses or archives it: those stay with people. New guidance is refused when someone else changed
 * it since the agent read it.
 */
export const editQueue = service(EditQueueInput, async (ctx, { queueId, reason, asOf, orchestrator, backup, dailyCostUsd, workers, removeWorkers, ...fields }): Promise<QueueEditResult> => {
  assertCan(ctx, "queue:write");
  const agents = await agentsById(ctx);
  const planner = async (ref: string | null | undefined) => (ref ? (await workingAgent(ctx, agents, ref)).id : ref);
  const planners = { orchestratorAgentId: await planner(orchestrator), backupAgentId: await planner(backup) };
  const saving: { id: string; name: string; change: Pick<(typeof workers)[number], "skills" | "maxActive" | "dailyTokens"> }[] = [];
  for (const { agent, ...change } of workers) saving.push({ ...(await workingAgent(ctx, agents, agent)), change });

  return withQueue(ctx, queueId, async (tx, queue) => {
    await assertEdits(tx, queue);
    const patch = patchOf({ ...fields, ...planners, dailyCostMicros: dailyCostUsd === undefined ? undefined : toMicros(dailyCostUsd) });
    const loosened = loosenedParts(queue, patch);
    if (loosened.length) throw forbidden(`Only a person loosens these: ${describeParts(loosened)}. Ask with request_input, or change them in the goal's Settings in Phean.`);

    if (patch.guidance !== undefined && patch.guidance !== queue.guidance) {
      if (!asOf) throw invalid("Pass get_goal's asOf with new guidance, so an edit made since you read it is not lost.");
      const [since] = await tx.db
        .select({ by: queueEdits.createdByName })
        .from(queueEdits)
        .where(and(inTenant(tx, queueEdits), eq(queueEdits.queueId, queueId), isNotNull(queueEdits.previousGuidance), gt(queueEdits.createdAt, new Date(asOf)), ne(queueEdits.createdById, tx.actor.id)))
        .limit(1);
      if (since) throw conflict(`${since.by} changed the guidance after you read it. Read it again with get_goal, then make your change to that.`);
    }

    const pool = new Map((await tx.db.select().from(queueWorkers).where(and(inTenant(tx, queueWorkers), eq(queueWorkers.queueId, queueId)))).map((worker) => [worker.agentId, worker]));
    const leaving: string[] = [];
    for (const ref of removeWorkers) {
      // By the pool first: a worker whose agent is gone has no name to look up any more.
      const id = pool.has(ref) ? ref : (await namedAgent(tx, ref)).id;
      const worker = pool.get(id);
      if (!worker) throw notFound("worker", ref);
      // Taken off and added again, it would come back without its budget.
      if (worker.dailyTokens !== null) throw forbidden(`${agents.get(id)?.name ?? ref} has a daily budget here, so a person takes it off the goal.`);
      leaving.push(id);
    }
    const named = [...leaving, ...saving.map(({ id }) => id)];
    if (new Set(named).size !== named.length) throw invalid("Name each worker once.");

    const changed = await applySettings(tx, queue, patch);
    let poolChanged = leaving.length > 0;
    for (const id of leaving) await dropWorker(tx, queueId, id);
    for (const { id, name, change } of saving) {
      const now = pool.get(id);
      if (now && raisesLimit(now.dailyTokens, change.dailyTokens)) throw forbidden(`Only a person raises a worker's daily budget, and ${name}'s is ${now.dailyTokens} tokens.`);
      const next = { skills: change.skills ?? now?.skills ?? [], maxActive: change.maxActive ?? now?.maxActive ?? 1, dailyTokens: change.dailyTokens ?? now?.dailyTokens ?? null };
      if (now && next.maxActive === now.maxActive && next.dailyTokens === now.dailyTokens && next.skills.join() === now.skills.join()) continue;
      await putWorker(tx, queue, { agentId: id, ...next });
      poolChanged = true;
    }
    if (poolChanged) changed.push("workers");

    const updated = await queueNow(tx, queueId);
    if (changed.length) {
      await recordEdit(tx, updated, { changed, reason, previousGuidance: changed.includes("guidance") ? queue.guidance : null }, `changed ${describeParts(changed)} of the goal "${updated.name}"`);
    }
    return { queue: updated, changed };
  });
});

export type QueueEdit = Omit<QueueEditRow, "tenantId" | "queueId">;

/** The latest changes to how a queue runs, newest first. */
export const listQueueEdits = service(QueueRefInput, async (ctx, { queueId }): Promise<QueueEdit[]> => {
  assertCan(ctx, "workspace:read");
  await findQueue(ctx, queueId);
  return ctx.db
    .select(publicColumns(queueEdits, ["tenantId", "queueId"]))
    .from(queueEdits)
    .where(and(inTenant(ctx, queueEdits), eq(queueEdits.queueId, queueId)))
    .orderBy(desc(queueEdits.createdAt), desc(queueEdits.id))
    .limit(20);
});

const STATUS_CHANGES: Record<Exclude<QueueStatus, "proposed">, { action: EventAction; verb: string }> = {
  active: { action: "queue.started", verb: "started" },
  paused: { action: "queue.paused", verb: "paused" },
  archived: { action: "queue.archived", verb: "archived" },
};

/**
 * Starts (or approves), pauses, or archives a queue. Pausing hands nothing more out; work under way
 * goes on. Archiving, which is also declining a proposal, takes everything off the queue.
 */
export const setQueueStatus = service(SetQueueStatusInput, async (ctx, { queueId, status }): Promise<Queue> => {
  assertCan(ctx, "queue:write");
  return withQueue(ctx, queueId, async (tx, queue) => {
    assertManages(tx, queue);
    if (status === "paused" && queue.status !== "active") throw conflict(`"${queue.name}" is not running.`);
    const [updated] = await tx.db
      .update(queues)
      .set({ status, updatedAt: new Date(), planRequestedAt: null, planReasons: [], planNudges: 0, planNudgedAt: null, stalledAs: null, stalledAt: null })
      .where(tenantRow(tx, queues, queueId))
      .returning(queueColumns);
    if (status === "archived") {
      await tx.db
        .update(queueItems)
        .set({ removedAt: new Date(), removedAs: "removed", removedReason: "The goal was archived", removedByName: tx.actor.name })
        .where(and(inTenant(tx, queueItems), eq(queueItems.queueId, queueId), isNull(queueItems.removedAt)));
    }
    if (queue.status !== status) await queueEvent(tx, queue, STATUS_CHANGES[status].action, `${STATUS_CHANGES[status].verb} the goal "${queue.name}"`);
    return updated!;
  });
});

/** Adds a worker to a queue's pool, or changes what it can do and spend. */
export const saveQueueWorker = service(QueueWorkerInput, async (ctx, { queueId, agentId, skills, maxActive, dailyTokens }): Promise<void> => {
  assertCan(ctx, "queue:write");
  const agent = await workingAgent(ctx, await agentsById(ctx), agentId);
  await withQueue(ctx, queueId, async (tx, queue) => {
    assertManages(tx, queue);
    await putWorker(tx, queue, { agentId: agent.id, skills, maxActive, dailyTokens });
    await recordEdit(tx, queue, { changed: ["workers"] }, `set ${agent.name}'s place in the goal "${queue.name}"`);
  });
});

async function putWorker(ctx: Ctx, queue: QueueRow, worker: { agentId: string; skills: string[]; maxActive: number; dailyTokens?: number | null }): Promise<void> {
  const [{ n }] = (await ctx.db.select({ n: sql<number>`count(*)::int` }).from(queueWorkers).where(and(inTenant(ctx, queueWorkers), eq(queueWorkers.queueId, queue.id), ne(queueWorkers.agentId, worker.agentId)))) as [{ n: number }];
  if (n >= QUEUE_LIMITS.workers) throw conflict(`A goal takes at most ${QUEUE_LIMITS.workers} workers.`);
  await ctx.db
    .insert(queueWorkers)
    .values({ tenantId: ctx.tenant.id, queueId: queue.id, ...worker })
    .onConflictDoUpdate({ target: [queueWorkers.queueId, queueWorkers.agentId], set: { skills: worker.skills, maxActive: worker.maxActive, dailyTokens: worker.dailyTokens } });
}

async function dropWorker(ctx: Ctx, queueId: string, agentId: string): Promise<void> {
  const [gone] = await ctx.db.delete(queueWorkers).where(and(inTenant(ctx, queueWorkers), eq(queueWorkers.queueId, queueId), eq(queueWorkers.agentId, agentId))).returning({ agentId: queueWorkers.agentId });
  if (!gone) throw notFound("worker", agentId);
  await ctx.db
    .update(queueItems)
    .set({ assignedAgentId: null })
    .where(and(inTenant(ctx, queueItems), eq(queueItems.queueId, queueId), eq(queueItems.assignedAgentId, agentId), isNull(queueItems.removedAt)));
}

/** Takes a worker out of the pool. What it is working on stays with it; what was meant for it goes to anyone who fits. */
export const removeQueueWorker = service(QueueWorkerRefInput, async (ctx, { queueId, agentId }): Promise<void> => {
  assertCan(ctx, "queue:write");
  await withQueue(ctx, queueId, async (tx, queue) => {
    assertManages(tx, queue);
    await dropWorker(tx, queueId, agentId);
    await recordEdit(tx, queue, { changed: ["workers"] }, `took a worker off the goal "${queue.name}"`);
  });
});

// Work on the queue

const liveItem = (ctx: Ctx, queueId: string) => and(inTenant(ctx, queueItems), eq(queueItems.queueId, queueId), isNull(queueItems.removedAt));

/** Puts tasks and goals on a queue. What is on it already stays as it is; what is on another is refused. */
async function putOn(
  ctx: Ctx,
  queue: QueueRow,
  { taskIds, goalIds }: { taskIds: readonly string[]; goalIds: readonly string[] },
  extra: Partial<typeof queueItems.$inferInsert> = {},
): Promise<QueueItemRow[]> {
  const wantedTasks = [...new Set(taskIds)];
  const wantedGoals = [...new Set(goalIds)];
  await assertGoalsExist(ctx, wantedGoals);
  if (wantedTasks.length) {
    const found = await ctx.db.select({ id: tasks.id, title: tasks.title, status: tasks.status }).from(tasks).where(and(inTenant(ctx, tasks), inArray(tasks.id, wantedTasks)));
    const missing = wantedTasks.find((id) => !found.some((task) => task.id === id));
    if (missing) throw notFound("task", missing);
    const closed = found.find((task) => !isOpenTaskStatus(task.status));
    if (closed) throw conflict(`"${closed.title}" is already ${closed.status}. Reopen it first.`);
    const [step] = await ctx.db
      .select({ taskId: pipelineRunStops.taskId })
      .from(pipelineRunStops)
      .where(and(inTenant(ctx, pipelineRunStops), inArray(pipelineRunStops.taskId, wantedTasks), isNull(pipelineRunStops.supersededAt), inArray(pipelineRunStops.state, [...LIVE_STOP_STATES])));
    if (step) throw conflict(`"${found.find((task) => task.id === step.taskId)!.title}" is a stop of a running pipeline, which hands it on itself. Add the run's own task instead.`);
  }
  const live = await ctx.db
    .select({ taskId: queueItems.taskId, goalId: queueItems.goalId, queueId: queueItems.queueId, queue: queues.name })
    .from(queueItems)
    .innerJoin(queues, and(eq(queues.tenantId, queueItems.tenantId), eq(queues.id, queueItems.queueId)))
    .where(and(inTenant(ctx, queueItems), isNull(queueItems.removedAt), sql`(${queueItems.taskId} = any(${sql.param(wantedTasks)}::text[]) or ${queueItems.goalId} = any(${sql.param(wantedGoals)}::text[]))`));
  const elsewhere = live.find((row) => row.queueId !== queue.id);
  if (elsewhere) throw conflict(`${elsewhere.taskId ?? elsewhere.goalId} is on the goal "${elsewhere.queue}" (${elsewhere.queueId}). Take it off there first.`);

  const [counts] = await ctx.db
    .select({ open: sql<number>`count(*) filter (where ${queueItems.goalId} is not null or ${tasks.status} in ${[...OPEN_TASK_STATUSES]})::int`, last: max(queueItems.position) })
    .from(queueItems)
    .leftJoin(tasks, and(eq(tasks.tenantId, queueItems.tenantId), eq(tasks.id, queueItems.taskId)))
    .where(liveItem(ctx, queue.id));
  const adding = [
    ...wantedTasks.filter((id) => !live.some((row) => row.taskId === id)).map((taskId) => ({ taskId })),
    ...wantedGoals.filter((id) => !live.some((row) => row.goalId === id)).map((goalId) => ({ goalId })),
  ];
  if (adding.length === 0) return [];
  if ((counts?.open ?? 0) + adding.length > QUEUE_LIMITS.items) throw conflict(`A goal holds at most ${QUEUE_LIMITS.items} open tasks and projects.`);
  return ctx.db
    .insert(queueItems)
    .values(adding.map((what, index) => ({ id: newId("qi"), tenantId: ctx.tenant.id, queueId: queue.id, position: (counts?.last ?? 0) + index + 1, ...createdByFields(ctx.actor), ...extra, ...what })))
    .returning();
}

const countOf = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Puts existing tasks and goals on a queue; its orchestrator then places them. */
export const addToQueue = service(AddToQueueInput, async (ctx, { queueId, taskIds, goalIds, needs }): Promise<{ added: number }> => {
  assertCan(ctx, "queue:write");
  if (taskIds.length + goalIds.length === 0) throw invalid("Name at least one task or project to add.");
  return withQueue(ctx, queueId, async (tx, queue) => {
    const added = await putOn(tx, queue, { taskIds, goalIds }, { needs });
    if (added.length) {
      const nTasks = added.filter((item) => item.taskId).length;
      const what = [nTasks && countOf(nTasks, "task"), added.length - nTasks && countOf(added.length - nTasks, "project")].filter(Boolean).join(" and ");
      await queueEvent(tx, queue, "queue.added", `added ${what} to the goal "${queue.name}"`, { taskIds: added.flatMap((item) => item.taskId ?? []), goalIds: added.flatMap((item) => item.goalId ?? []) });
    }
    return { added: added.length };
  });
});

/** Writes a task and queues it in one step (the queue page's own field). */
export const addQueueTask = service(AddQueueTaskInput, async (ctx, { queueId, title, description }): Promise<{ taskId: string }> => {
  assertCan(ctx, "queue:write");
  return withQueue(ctx, queueId, async (tx, queue) => {
    const { created } = await captureTasks(tx, { tasks: [{ title, description, status: "todo" }] });
    const taskId = created[0]!.id;
    await putOn(tx, queue, { taskIds: [taskId], goalIds: [] });
    await queueEvent(tx, queue, "queue.added", `added 1 task to the goal "${queue.name}"`, { taskIds: [taskId] });
    return { taskId };
  });
});

async function itemOf(ctx: Ctx, queue: QueueRow, ref: { taskId?: string; goalId?: string }): Promise<QueueItemRow> {
  const which = ref.taskId ? eq(queueItems.taskId, ref.taskId) : ref.goalId ? eq(queueItems.goalId, ref.goalId) : null;
  if (!which) throw invalid("Name a task or a project.");
  const [item] = await ctx.db.select().from(queueItems).where(and(liveItem(ctx, queue.id), which));
  if (!item) throw invalid(`${ref.taskId ?? ref.goalId} is not on the goal "${queue.name}".`);
  return item;
}

/** An agent of the queue's pool, by name or id. A queue with no workers listed takes any connected agent. */
async function poolAgent(ctx: Ctx, queue: QueueRow, agents: Agents, ref: string): Promise<string> {
  const agent = await workingAgent(ctx, agents, ref);
  const pool = await ctx.db.select({ agentId: queueWorkers.agentId }).from(queueWorkers).where(and(inTenant(ctx, queueWorkers), eq(queueWorkers.queueId, queue.id)));
  if (pool.length && !pool.some((worker) => worker.agentId === agent.id)) throw invalid(`"${agent.name}" is not a worker of the goal "${queue.name}".`);
  return agent.id;
}

/** A person's own say on one task: to the top, held or let go, or meant for one worker. It outranks the orchestrator's. */
export const changeQueueItem = service(ChangeQueueItemInput, async (ctx, { queueId, taskId, move, held, assignTo }): Promise<void> => {
  assertCan(ctx, "queue:write");
  if (ctx.actor.type !== "user") throw invalid("Agents change a goal's plan with plan_goal.");
  await withQueue(ctx, queueId, async (tx, queue) => {
    const item = await itemOf(tx, queue, { taskId });
    const patch: Partial<typeof queueItems.$inferInsert> = {
      ...(move && { pinnedAt: move === "top" ? new Date() : null }),
      ...(held !== undefined && { heldBy: held ? ("person" as const) : null }),
      ...(assignTo !== undefined && { assignedAgentId: assignTo && (await poolAgent(tx, queue, await agentsById(tx), assignTo)) }),
    };
    if (Object.keys(patch).length === 0) throw invalid("Nothing to change.");
    // Someone looked at it again, so its failed attempts are forgiven.
    await tx.db.update(queueItems).set({ ...patch, attempts: 0 }).where(tenantRow(tx, queueItems, item.id));
    const task = await findTask(tx, taskId);
    const did = move === "top" ? "moved to the top" : move ? "unpinned" : held === undefined ? "reassigned" : held ? "held" : "let go";
    await queueEvent(tx, queue, "queue.changed", `${did} "${task.title}" on the goal "${queue.name}"`, { taskIds: [taskId] });
  });
});

async function takeOff(ctx: Ctx, item: QueueItemRow, as: "retired" | "removed", reason: string): Promise<void> {
  await ctx.db.update(queueItems).set({ removedAt: new Date(), removedAs: as, removedReason: reason, removedByName: ctx.actor.name }).where(tenantRow(ctx, queueItems, item.id));
}

/** Takes a task or goal off a queue. It stays in the workspace as it is. */
export const removeFromQueue = service(RemoveFromQueueInput, async (ctx, { queueId, taskId, goalId, reason }): Promise<{ itemId: string }> => {
  assertCan(ctx, "queue:write");
  return withQueue(ctx, queueId, async (tx, queue) => {
    const item = await itemOf(tx, queue, { taskId, goalId });
    // An agent takes back what an agent added; the rest is the orchestrator's or a person's.
    if (tx.actor.type === "agent" && item.createdById !== tx.actor.id) throw forbidden("You can take off only what you added. The goal's orchestrator does the rest with plan_goal.");
    await takeOff(tx, item, "removed", reason);
    await queueEvent(tx, queue, "queue.changed", `took 1 ${item.taskId ? "task" : "goal"} off the goal "${queue.name}"`, { taskIds: item.taskId ? [item.taskId] : [] });
    return { itemId: item.id };
  });
});

/** Puts back what left the queue: a retired task is reopened too. */
export const restoreQueueItem = service(RestoreQueueItemInput, async (ctx, { queueId, itemId }): Promise<void> => {
  assertCan(ctx, "queue:write");
  if (ctx.actor.type !== "user") throw invalid("Only people restore what a goal let go of. Add it again with add_to_goal or plan_goal.");
  await withQueue(ctx, queueId, async (tx, queue) => {
    const [item] = await tx.db.select().from(queueItems).where(and(tenantRow(tx, queueItems, itemId), eq(queueItems.queueId, queueId), isNotNull(queueItems.removedAt)));
    if (!item) throw notFound("retired item", itemId);
    if (item.taskId) {
      const task = await findTask(tx, item.taskId, { lock: true });
      if (!isOpenTaskStatus(task.status)) await updateTask(tx, { taskId: task.id, status: "todo" });
    }
    // The note tells the orchestrator that a person wants it after all.
    const [back] = await putOn(tx, queue, { taskIds: item.taskId ? [item.taskId] : [], goalIds: item.goalId ? [item.goalId] : [] }, { needs: item.needs, why: `Restored by ${tx.actor.name}` });
    if (back) await tx.db.delete(queueItems).where(tenantRow(tx, queueItems, item.id));
    await queueEvent(tx, queue, "queue.added", `put 1 ${item.taskId ? "task" : "goal"} back on the goal "${queue.name}"`, { taskIds: item.taskId ? [item.taskId] : [] });
  });
});

// Taking work

const NO_WORKER: Omit<PoolWorker, "agentId"> = { live: true, skills: [], maxActive: 1, active: 0, dailyTokens: null, tokensToday: 0, allowance: null, lastHeardAt: null, wokenAt: null, wakes: 0 };

/** The worker an agent counts as on a queue: listed itself, or in its parent's place. A queue with no one listed takes any agent, one task at a time. */
function workerFor(loaded: LoadedQueue, agentId: string): PoolWorker | null {
  const { workers, tasks: queued } = loaded.state;
  const own = workers.find((worker) => worker.agentId === agentId) ?? workers.find((worker) => worker.agentId === rootOf(loaded.agents, agentId));
  if (own) return own;
  return workers.length ? null : { ...NO_WORKER, agentId, active: queued.filter((task) => task.workerId === agentId && itemState(task) === "working").length };
}

export interface HandedOut {
  task: Task;
  queue: { id: string; name: string; guidance: string };
  /** Why it is next, in the orchestrator's words. */
  why: string;
  /** What the orchestrator's retros taught the team and you. The guidance outranks them. */
  lessons: string[];
  /** How often it was handed out before this and let go. */
  earlierAttempts: number;
}

export interface NextFromQueue {
  handedOut: HandedOut | null;
  /** With nothing handed out: why, by queue. */
  nothing: { queueId: string; queue: string; reason: string }[];
  /** What you already have under way on these queues. */
  underWay: { taskId: string; title: string; queueId: string; state: QueueItemState }[];
}

async function heardFrom(ctx: Ctx, agents: Agents): Promise<void> {
  const family = [...new Set([ctx.actor.id, rootOf(agents, ctx.actor.id)])];
  await ctx.db
    .update(queueWorkers)
    .set({ lastHeardAt: new Date(), wokenAt: null, wakes: 0 })
    .where(and(inTenant(ctx, queueWorkers), inArray(queueWorkers.agentId, family)));
}

/**
 * Claims the next task for the acting agent: from one queue, or from whichever of its queues was
 * served longest ago. Waits up to `waitSeconds` when there is none yet.
 */
export const nextFromQueue = service(NextFromQueueInput, async (ctx, { queueId, plans: said, session, waitSeconds }): Promise<NextFromQueue> => {
  assertCan(ctx, "task:write");
  if (ctx.actor.type !== "agent") throw invalid("Only agents take work from a goal. People take a task from its page.");
  const me = ctx.actor.id;
  const deadline = Date.now() + waitSeconds * 1000;
  if (said) await savePlans(ctx, said);
  await heardFrom(ctx, await agentsById(ctx));

  for (;;) {
    const candidates = queueId
      ? [await findQueue(ctx, queueId)]
      : await ctx.db.select().from(queues).where(and(inTenant(ctx, queues), eq(queues.status, "active"))).orderBy(sql`${queues.lastServedAt} asc nulls first`, asc(queues.createdAt));
    const result: NextFromQueue = { handedOut: null, nothing: [], underWay: [] };
    for (const candidate of candidates) {
      const outcome = await inTransaction(ctx, (tx) => handOut(tx, candidate.id, me, session));
      if (!outcome) {
        if (queueId) throw forbidden(`You are not a worker of the goal "${candidate.name}". Ask a person to add you, or the agent that runs it.`);
        continue;
      }
      result.underWay.push(...outcome.underWay);
      if (outcome.handedOut) return { ...result, handedOut: outcome.handedOut, nothing: [] };
      result.nothing.push({ queueId: candidate.id, queue: candidate.name, reason: outcome.reason });
    }
    const left = deadline - Date.now();
    if (left <= 0) return result;
    await sleep(Math.min(POLL_MS, left));
    await heardFrom(ctx, await agentsById(ctx));
  }
});

async function handOut(
  tx: Ctx,
  queueId: string,
  me: string,
  session: ReturnType<(typeof NextFromQueueInput)["parse"]>["session"],
): Promise<{ handedOut: HandedOut | null; reason: string; underWay: NextFromQueue["underWay"] } | null> {
  const now = new Date();
  const queue = await findQueue(tx, queueId, { lock: true });
  const loaded = await loadQueue(tx, queue, now);
  const worker = workerFor(loaded, me);
  if (!worker) return null;
  const underWay = loaded.open.filter(({ task }) => task.claimedByAgentId === me).map(({ task, queued }) => ({ taskId: task.id, title: task.title, queueId, state: itemState(queued) }));
  const refused = new Set<string>();
  for (;;) {
    const next = nextFor(loaded.state, worker, now, refused);
    if (!next) break;
    const { item } = loaded.open.find(({ task }) => task.id === next.taskId)!;
    let task: Task;
    try {
      task = await claimTask(tx, { taskId: next.taskId, session });
    } catch (error) {
      // Someone changed it since the queue was read; the one after it may still go.
      if (!isDomainError(error)) throw error;
      refused.add(next.taskId);
      continue;
    }
    await tx.db.update(queueItems).set({ attempts: item.attempts + 1, takenAt: now }).where(tenantRow(tx, queueItems, item.id));
    await tx.db.update(queues).set({ lastServedAt: now }).where(tenantRow(tx, queues, queueId));
    return { handedOut: { task, queue: { id: queue.id, name: queue.name, guidance: queue.guidance }, why: item.why, lessons: await lessonsForWorker(tx, queueId, loaded.agents, me), earlierAttempts: item.attempts }, reason: "", underWay };
  }
  const stopped = queueBlock(loaded.state);
  const blocked = workerBlock(worker, now);
  const reason = stopped ? QUEUE_BLOCK_LABEL[stopped] : blocked ? `${WORKER_BLOCK_LABEL[blocked]}: finish or release what you have first, or wait for your budget to renew` : "Nothing is ready for you now";
  return { handedOut: null, reason, underWay };
}

// Planning

export interface PlanResult {
  counts: PassCounts;
  /** Ids of the created tasks, in the order given, with the refs they came with. */
  created: { ref: string | null; taskId: string; title: string }[];
  /** Ready to hand out now. */
  ready: number;
  /** Parts of the pass that no longer applied, because the task moved on since the queue was read. The rest went through. */
  skipped: { taskId: string; why: string }[];
}

/** Whether `planner` may answer a request: within what the queue's people allow, never its own, and never a decision its own family asked for. */
function mayAnswerRequest(queue: QueueRow, agents: Agents, request: { kind: string; agentId: string; pipeline?: unknown }, planner: string): boolean {
  if (request.pipeline || !mayAnswer(queue, request.kind) || request.agentId === planner) return false;
  return request.kind !== "decision" || rootOf(agents, request.agentId) !== rootOf(agents, planner);
}

interface Placing {
  needs?: string[];
  assignTo?: string | null;
  waitsFor?: string[];
  hold?: boolean;
  why?: string;
}

/**
 * One planning pass: the orchestrator answers questions, takes stuck work back, retires what is
 * obsolete, creates and adds tasks, improves them, and sets the order. A mistake in it refuses it
 * whole; what a task outran while the orchestrator was thinking (finished, answered, picked up) is
 * skipped and named in the result. What a person pinned or held stays as they left it. The pass
 * answers the queue's open request.
 */
export const planQueue = service(PlanQueueInput, async (ctx, input): Promise<PlanResult> => {
  assertCan(ctx, "queue:write");
  assertCan(ctx, "task:write");
  const now = new Date();
  return withQueue(ctx, input.queueId, async (tx, queue) => {
    if (!(await plansQueue(tx, queue))) throw forbidden(`Only the orchestrator of the goal "${queue.name}" plans it. Add work with add_to_goal, or take some with next_from_goal.`);
    if (queue.status === "proposed") throw conflict(`"${queue.name}" is a proposal. A person starts it first.`);
    const agents = await agentsById(tx);
    const { open, closed, newsThrough } = await loadQueue(tx, queue, now, agents);
    const finished = new Map(closed.map((entry) => [entry.task.id, entry.task.status]));
    const skipped: PlanResult["skipped"] = [];
    /** Runs one change to a task, unless the task moved on since the queue was read. */
    const unlessMoved = async (taskId: string, change: () => Promise<void>) => {
      if (finished.has(taskId)) return void skipped.push({ taskId, why: `It is ${finished.get(taskId)} already.` });
      try {
        await change();
      } catch (error) {
        if (!isDomainError(error) || error.code !== "conflict") throw error;
        skipped.push({ taskId, why: error.message });
      }
    };
    const byTask = new Map(open.map((entry) => [entry.task.id, entry]));
    const onQueue = (taskId: string): LoadedTask => {
      const entry = byTask.get(taskId);
      if (!entry) throw invalid(`${taskId} is not an open task on the goal "${queue.name}". Add it first.`);
      return entry;
    };
    const counts: PassCounts = {};
    const count = (key: keyof PassCounts, n = 1) => {
      if (n) counts[key] = (counts[key] ?? 0) + n;
    };

    for (const { agent: ref, skills, maxActive } of input.addWorkers) {
      const agent = await workingAgent(tx, agents, ref);
      if (agents.get(agent.id)?.parentAgentId !== rootOf(agents, tx.actor.id)) throw forbidden(`"${agent.name}" is not a sub-agent of yours, so a person adds it to the goal.`);
      await putWorker(tx, queue, { agentId: agent.id, skills, maxActive });
      count("workers");
    }

    for (const { taskId, requestId, answer } of input.answer) {
      await unlessMoved(taskId, async () => {
        const { task } = onQueue(taskId);
        const request = task.inputRequest;
        if (request && !mayAnswer(queue, request.kind)) {
          throw forbidden(queue.answers === "none" ? "This goal leaves every question to people." : `"${task.title}" waits on a decision, and this goal leaves decisions to people.`);
        }
        if (request?.kind === "decision" && rootOf(agents, request.agentId) === rootOf(agents, tx.actor.id)) throw forbidden(`Your own family asked for the decision on "${task.title}", so a person makes it.`);
        await answerForPeople(tx, { taskId, requestId, answer, mayDecide: queue.answers === "decisions" });
        count("answered");
      });
    }

    for (const { taskId, reason, assignTo } of input.requeue) {
      await unlessMoved(taskId, async () => {
        const entry = onQueue(taskId);
        await takeBack(tx, queue, agents, entry, reason, now);
        const assignedAgentId = assignTo === undefined ? entry.item.assignedAgentId : assignTo && (await poolAgent(tx, queue, agents, assignTo));
        await tx.db.update(queueItems).set({ attempts: 0, plannedAt: now, assignedAgentId }).where(tenantRow(tx, queueItems, entry.item.id));
        count("requeued");
      });
    }

    for (const { taskId, reason } of input.retire) {
      await unlessMoved(taskId, async () => {
        const { item, task, queued } = onQueue(taskId);
        if (item.pinnedAt || item.heldBy === "person") throw forbidden(`A person ${item.pinnedAt ? "put" : "holds"} "${task.title}" ${item.pinnedAt ? "at the top" : "back"}, so only a person retires it.`);
        if (queued.busy || queued.waitsOnPerson) throw conflict(`Someone is on "${task.title}". Requeue it first if it is stuck, or let it finish.`);
        await updateTask(tx, { taskId, status: "dropped" });
        await takeOff(tx, item, "retired", reason);
        byTask.delete(taskId);
        count("retired");
      });
    }
    for (const { taskId, goalId, reason } of input.remove) {
      const item = await itemOf(tx, queue, { taskId, goalId });
      if (goalId && item.createdByType === "user") throw forbidden("A person put this project on the goal, so a person takes it off. Say in your summary why you think it should go.");
      if (item.pinnedAt || item.heldBy === "person") throw forbidden("A person pinned or holds this task, so only a person takes it off.");
      await takeOff(tx, item, "removed", reason);
      if (taskId) byTask.delete(taskId);
      count("removed");
    }

    const refs = new Map<string, string>();
    const created: PlanResult["created"] = [];
    if (input.create.length) {
      const { created: made } = await captureTasks(tx, {
        tasks: input.create.map(({ title, description, priority, dueDate, goalId, links }) => ({ title, description, priority, dueDate, goalId, links, status: "todo", source: "other" })),
      });
      for (const [index, task] of made.entries()) {
        const { ref } = input.create[index]!;
        if (ref) {
          if (refs.has(ref) || ref.startsWith("t_")) throw invalid(`"${ref}" cannot be a ref here: use a short handle of your own, once.`);
          refs.set(ref, task.id);
        }
        created.push({ ref: ref ?? null, taskId: task.id, title: task.title });
      }
      count("created", made.length);
    }
    const adding = input.add.map(({ taskId, goalId, ...placing }) => {
      if (Boolean(taskId) === Boolean(goalId)) throw invalid("Each entry of add names one task or one project.");
      return { taskId, goalId, placing };
    });
    const added = await putOn(tx, queue, { taskIds: [...created.map((task) => task.taskId), ...adding.flatMap((entry) => entry.taskId ?? [])], goalIds: adding.flatMap((entry) => entry.goalId ?? []) }, { plannedAt: now });
    count("added", added.length - created.length);

    // Placing: skills, worker, order of dependence, holds and reasons, on rows as they are now.
    const rows = new Map((await tx.db.select().from(queueItems).where(liveItem(tx, queue.id))).map((item) => [item.taskId ?? item.goalId!, item]));
    const taskOf = (ref: string): string => {
      const taskId = refs.get(ref) ?? ref;
      if (!taskId.startsWith("t_")) throw invalid(`No task in this call has the ref "${ref}".`);
      return taskId;
    };
    const waits = new Map([...rows.values()].flatMap((item) => (item.taskId ? [[item.taskId, item.waitsFor] as const] : [])));
    const place = async (id: string, placing: Placing) => {
      const item = rows.get(id);
      if (!item) throw invalid(`${id} is not on the goal "${queue.name}". Add it first.`);
      if (placing.hold === false && item.heldBy === "person") throw forbidden(`A person holds ${id}, so only a person lets it go.`);
      const waitsFor = placing.waitsFor && [...new Set(placing.waitsFor.map(taskOf))];
      if (waitsFor) {
        const known = await tx.db.select({ id: tasks.id }).from(tasks).where(and(inTenant(tx, tasks), inArray(tasks.id, waitsFor)));
        const missing = waitsFor.find((other) => !known.some((task) => task.id === other));
        if (missing) throw notFound("task", missing);
        waits.set(id, waitsFor);
      }
      const patch: Partial<typeof queueItems.$inferInsert> = patchOf({
        needs: placing.needs,
        why: placing.why,
        waitsFor,
        assignedAgentId: placing.assignTo ? await poolAgent(tx, queue, agents, placing.assignTo) : placing.assignTo,
        heldBy: placing.hold === undefined || item.heldBy === "person" ? undefined : placing.hold ? ("orchestrator" as const) : null,
      });
      await tx.db.update(queueItems).set({ ...patch, plannedAt: item.plannedAt ?? now, attempts: 0 }).where(tenantRow(tx, queueItems, item.id));
    };
    for (const [index, { taskId }] of created.entries()) await place(taskId, input.create[index]!);
    for (const { taskId, goalId, placing } of adding) await place((taskId ?? goalId)!, placing);

    for (const { taskId, addContext, needs, assignTo, waitsFor, hold, why, ...facts } of input.update) {
      await unlessMoved(taskId, async () => {
        const { task } = onQueue(taskId);
        const change = patchOf(facts);
        if (addContext) {
          const before = facts.description ?? (await findTask(tx, taskId)).description;
          change.description = `${before}\n\nContext (${tx.actor.name}): ${addContext}`.trim();
        }
        if (Object.keys(change).length) await updateTask(tx, { taskId: task.id, ...change });
        await place(taskId, { needs, assignTo, waitsFor, hold, why });
        count("updated");
      });
    }
    const circle = [...waits.keys()].find((taskId) => makesCircle(waits, taskId));
    if (circle) throw invalid(`${circle} would wait for itself through the tasks it waits for.`);

    const after = await loadQueue(tx, queue, now, agents);
    const order = input.order.map(taskOf).filter((taskId) => !finished.has(taskId));
    if (order.length) await reorder(tx, after, order, now);

    // Up to where the orchestrator read: never later than now or than the news it was shown, and never
    // earlier than before, so nothing is missed or read twice.
    const asOf = input.asOf ? new Date(input.asOf) : (queue.readAt ?? now);
    const readTo = new Date(Math.min(asOf.getTime(), now.getTime(), newsThrough?.getTime() ?? Infinity));
    const moves = !queue.plannedThrough || queue.plannedThrough <= readTo;
    const plannedThrough = moves ? readTo : queue.plannedThrough;
    const plannedNews = !moves ? queue.plannedNews : queue.readAt?.getTime() === readTo.getTime() ? queue.readNews : null;
    await tx.db.insert(queuePasses).values({ id: newId("qp"), tenantId: tx.tenant.id, queueId: queue.id, agentId: tx.actor.id, agentName: tx.actor.name, reasons: queue.planReasons, summary: input.summary, counts });
    if (input.status) await saveStatus(tx, queue, input.status, now);
    await tx.db.update(queues).set({ lastPlannedAt: now, plannedThrough, plannedNews, planRequestedAt: null, planReasons: [], planNudges: 0, planNudgedAt: null }).where(tenantRow(tx, queues, queue.id));
    await queueEvent(tx, queue, "queue.planned", `planned the goal "${queue.name}"`, { counts });
    const settled = order.length ? await loadQueue(tx, queue, now, agents) : after;
    return { counts, created, ready: settled.open.filter(({ queued }) => itemState(queued) === "ready").length, skipped };
  });
});

/** Lets go of a task for someone else to take, when its worker cannot go on: quiet, asking, gone, or of the orchestrator's own family. */
async function takeBack(ctx: Ctx, queue: QueueRow, agents: Agents, { task, queued, runId }: LoadedTask, reason: string, now: Date): Promise<void> {
  if (task.operatorUserId || (task.delegation === "handing_off" && task.delegateToUserId)) throw forbidden(`A person is on "${task.title}", so it is theirs to let go.`);
  if (runId) throw conflict(`A pipeline runs on "${task.title}". Cancel or rerun its run (${runId}) instead.`);
  if (!queued.busy) {
    if (queued.waitsOnPerson) throw conflict(`"${task.title}" waits on a person and no agent has it.`);
    // Stuck: nothing to take back, only its attempts to forgive.
    return;
  }
  if (task.inputRequest?.pipeline) throw conflict(`"${task.title}" waits on a pipeline's approval, which only its approvers give.`);
  const holder = task.claimedByAgentId ?? task.delegateToAgentId!;
  const gone = !agents.get(holder)?.live;
  const own = rootOf(agents, holder) === rootOf(agents, ctx.actor.id);
  if (!gone && !own && !task.inputRequest && !isQuiet(queued, queue.quietMinutes, now)) {
    throw conflict(`${agents.get(holder)?.name ?? "Its worker"} is on "${task.title}" and was active in the last ${queue.quietMinutes} minutes. Message it first.`);
  }
  if (!(await takeBackTask(ctx, task.id, holder, reason))) throw conflict(`"${task.title}" moved on just now.`);
}

/** Puts `first` at the head of the order; every other placed task keeps its place after them. */
async function reorder(ctx: Ctx, { queue, open }: LoadedQueue, first: readonly string[], now: Date): Promise<void> {
  const byTask = new Map(open.map((entry) => [entry.task.id, entry]));
  const head = [...new Set(first)].map((taskId) => {
    const entry = byTask.get(taskId);
    if (!entry) throw invalid(`${taskId} is not an open task on the goal "${queue.name}", so it has no place in the order.`);
    return entry;
  });
  const named = new Set(head);
  // Pins sit on top whatever their number, so the order underneath ignores them.
  const rest = open.filter((entry) => !named.has(entry) && entry.item.plannedAt).sort((a, b) => queueOrder({ ...a.queued, pinnedAt: null }, { ...b.queued, pinnedAt: null }));
  const ids = [...head, ...rest].map(({ item }) => item.id);
  await ctx.db
    .update(queueItems)
    .set({ position: sql`array_position(${sql.param(ids)}::text[], ${queueItems.id})`, plannedAt: sql`coalesce(${queueItems.plannedAt}, ${now.toISOString()}::timestamptz)` })
    .where(and(inTenant(ctx, queueItems), inArray(queueItems.id, ids)));
}

// Reading a queue

export interface QueueTaskView {
  itemId: string;
  taskId: string;
  title: string;
  status: TaskStatus;
  state: QueueItemState;
  priority: Priority;
  dueDate: string | null;
  goalId: string | null;
  goalTitle: string | null;
  why: string;
  needs: string[];
  /** Who is on it now: an agent or a person. */
  worker: { id: string; name: string; kind: "agent" | "person" } | null;
  assignedTo: { id: string; name: string } | null;
  /** The open tasks it waits for. */
  waitsFor: { taskId: string; title: string }[];
  heldBy: "person" | "orchestrator" | null;
  pinned: boolean;
  quiet: boolean;
  attempts: number;
  /** What the last agent on it wrote when it let go, while it waits for the next one. */
  returnedNote: string | null;
  /** The conversations it came from or is about, latest first, when you may read them. */
  conversations: { conversationId: string; title: string; lastMessageAt: Date | null }[];
  /** An open question or decision, and whether the orchestrator may answer it. */
  request: { requestId: string; kind: "question" | "decision"; question: string; askedBy: string; options: string[]; mayAnswer: boolean } | null;
  runId: string | null;
  updatedAt: Date;
}

export interface QueueWorkerView {
  agentId: string;
  name: string;
  /** The agent it is a sub-agent of. */
  parentName: string | null;
  skills: string[];
  maxActive: number;
  active: number;
  dailyTokens: number | null;
  tokensToday: number;
  costMicrosToday: number;
  /** What is left of its own plans, as it last reported. */
  allowance: Allowance | null;
  lastHeardAt: Date | null;
  block: WorkerBlock | null;
  /** Whether Phean can wake it: it has a webhook or an open stream. */
  reachable: boolean;
}

export interface QueueGoalView {
  goalId: string;
  title: string;
  status: Goal["status"];
  progress: number;
  openTasks: number;
  /** No open task on the queue serves it, so nothing moves it. */
  idle: boolean;
  /** The conversations about the goal, latest first, when you may read them. */
  conversations: { conversationId: string; title: string; lastMessageAt: Date | null }[];
  /** Open tasks filed under it that are not on this queue. */
  notQueued: { taskId: string; title: string }[];
}

export interface QueueRunView {
  runId: string;
  taskId: string | null;
  title: string;
  status: RunStatus;
  /** Where it stands, in words. */
  headline: string;
  /** Its stops still to come. */
  ahead: string[];
}

export interface QueueView extends ReviewsView {
  /** Pass it to plan_queue, so nothing that happens while you plan is missed. */
  asOf: string;
  queue: Queue;
  ownerName: string | null;
  orchestrator: { id: string; name: string; live: boolean; reachable: boolean } | null;
  backup: { id: string; name: string; live: boolean; reachable: boolean } | null;
  canManage: boolean;
  /** The acting agent plans this queue. */
  youPlan: boolean;
  /** Why it wants planning now; empty when it does not. */
  reasons: PlanReason[];
  block: QueueBlock | null;
  counts: Record<QueueItemState, number>;
  tasks: QueueTaskView[];
  /** Finished in the last week, latest first. */
  finished: { taskId: string; title: string; status: TaskStatus; at: Date }[];
  goals: QueueGoalView[];
  runs: QueueRunView[];
  /** What happened since the last pass, oldest first. */
  news: QueueNews[];
  /** There is more news than this; the rest comes after the next pass. */
  moreNews: boolean;
  workers: QueueWorkerView[];
  today: { tokens: number; costMicros: number };
  passes: QueuePass[];
  /** What left the queue lately, with why, latest first. */
  removed: { itemId: string; taskId: string | null; goalId: string | null; title: string; as: "retired" | "removed"; reason: string; byName: string | null; at: Date }[];
}

const EMPTY_STATES: Record<QueueItemState, number> = { working: 0, waiting: 0, ready: 0, new: 0, blocked: 0, held: 0, stuck: 0, done: 0, dropped: 0 };

function countStates(loaded: LoadedQueue): Record<QueueItemState, number> {
  const counts = { ...EMPTY_STATES };
  for (const { queued } of [...loaded.open, ...loaded.closed]) counts[itemState(queued)]++;
  return counts;
}

async function runsOn(ctx: Ctx, loaded: LoadedQueue): Promise<QueueRunView[]> {
  const chased = loaded.goals.flatMap((goal) => goal.subtree);
  const rows = await ctx.db
    .select({ id: pipelineRuns.id })
    .from(pipelineRuns)
    .innerJoin(pipelines, and(eq(pipelines.tenantId, pipelineRuns.tenantId), eq(pipelines.id, pipelineRuns.pipelineId)))
    .leftJoin(tasks, and(eq(tasks.tenantId, pipelineRuns.tenantId), eq(tasks.id, pipelineRuns.taskId)))
    .where(
      and(
        inTenant(ctx, pipelineRuns),
        inArray(pipelineRuns.status, [...LIVE_RUN_STATUSES]),
        sql`(${pipelineRuns.taskId} = any(${sql.param(loaded.open.map(({ task }) => task.id))}::text[]) or ${tasks.goalId} = any(${sql.param(chased)}::text[]))`,
      ),
    )
    .orderBy(desc(pipelineRuns.startedAt))
    .limit(20);
  return Promise.all(
    rows.map(async ({ id }) => {
      const { run, pipeline, headline, stops } = await runView(ctx, id);
      return { runId: run.id, taskId: run.taskId, title: run.name ?? `${pipeline.name} #${run.number}`, status: run.status, headline, ahead: stops.filter((stop) => stop.state === "upcoming").map((stop) => stop.name) };
    }),
  );
}

/** The whole queue as people and its orchestrator read it. */
async function describeQueue(ctx: Ctx, row: QueueRow): Promise<QueueView> {
  const now = new Date();
  const loaded = await loadQueue(ctx, row, now);
  const { agents, state } = loaded;
  const operators = [...new Set(loaded.open.flatMap(({ task }) => task.operatorUserId ?? []))];
  const awaited = [...new Set(loaded.open.flatMap(({ queued }) => queued.openBlockers))];
  const chased = loaded.goals.flatMap((goal) => goal.subtree);
  const [people, blockers, allGoals, unqueued, runs, passes, removed, reach, [queue], canPlan, talks] = await Promise.all([
    ctx.db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, [...operators, ...(row.ownerUserId ? [row.ownerUserId] : []), ""])),
    awaited.length ? ctx.db.select({ id: tasks.id, title: tasks.title }).from(tasks).where(and(inTenant(ctx, tasks), inArray(tasks.id, awaited))) : [],
    allGoalsWithProgress(ctx),
    chased.length
      ? ctx.db
          .select({ taskId: tasks.id, title: tasks.title, goalId: tasks.goalId })
          .from(tasks)
          .where(
            and(
              inTenant(ctx, tasks),
              inArray(tasks.goalId, chased),
              inArray(tasks.status, [...OPEN_TASK_STATUSES]),
              sql`not exists (select 1 from ${queueItems} where ${queueItems.tenantId} = ${tasks.tenantId} and ${queueItems.taskId} = ${tasks.id} and ${queueItems.removedAt} is null)`,
            ),
          )
          .orderBy(asc(tasks.createdAt))
          .limit(200)
      : [],
    runsOn(ctx, loaded),
    ctx.db.select(passColumns).from(queuePasses).where(and(inTenant(ctx, queuePasses), eq(queuePasses.queueId, row.id))).orderBy(desc(queuePasses.createdAt)).limit(10),
    ctx.db
      .select({ itemId: queueItems.id, taskId: queueItems.taskId, goalId: queueItems.goalId, title: sql<string>`coalesce(${tasks.title}, ${goals.title})`, as: queueItems.removedAs, reason: queueItems.removedReason, byName: queueItems.removedByName, at: queueItems.removedAt })
      .from(queueItems)
      .leftJoin(tasks, and(eq(tasks.tenantId, queueItems.tenantId), eq(tasks.id, queueItems.taskId)))
      .leftJoin(goals, and(eq(goals.tenantId, queueItems.tenantId), eq(goals.id, queueItems.goalId)))
      .where(and(inTenant(ctx, queueItems), eq(queueItems.queueId, row.id), isNotNull(queueItems.removedAt)))
      .orderBy(desc(queueItems.removedAt))
      .limit(30),
    reachable(ctx, agents, [...loaded.workers.map((worker) => worker.agentId), ...[row.orchestratorAgentId, row.backupAgentId].filter((id) => id !== null)]),
    ctx.db.select(queueColumns).from(queues).where(tenantRow(ctx, queues, row.id)),
    plansQueue(ctx, row),
    COMMS_ENABLED ? conversationsAbout(ctx, [...loaded.open.map(({ task }) => task.id), ...loaded.goals.map(({ goal }) => goal.id)]) : [],
  ]);
  const reviews = await describeReviews(ctx, row, agents, { planner: canPlan, now });
  const about = (id: string) => talks.filter((talk) => talk.targetId === id).slice(0, 5).map(({ conversationId, title, lastMessageAt }) => ({ conversationId, title, lastMessageAt }));
  const agentRef = (id: string | null) => (id ? { id, name: agents.get(id)?.name ?? "A former agent" } : null);
  const planner = (id: string | null) => (id ? { ...agentRef(id)!, live: Boolean(agents.get(id)?.live), reachable: reach.has(id) } : null);
  const personName = (id: string | null) => people.find((person) => person.id === id)?.name ?? null;
  const goalOf = new Map<string, WithProgress<Goal>>(allGoals.map((goal) => [goal.id, goal]));

  return {
    asOf: now.toISOString(),
    queue: queue!,
    ownerName: personName(row.ownerUserId),
    orchestrator: planner(row.orchestratorAgentId),
    backup: planner(row.backupAgentId),
    canManage: canManageQueue(ctx, row),
    youPlan: canPlan,
    reasons: row.planRequestedAt ? row.planReasons : [],
    ...reviews,
    block: queueBlock(state),
    counts: countStates(loaded),
    tasks: loaded.open.map(({ item, task, queued, runId }): QueueTaskView => {
      const agent = agentRef(task.claimedByAgentId ?? (task.delegation === "handing_off" ? task.delegateToAgentId : null));
      const request = task.inputRequest;
      return {
        itemId: item.id,
        taskId: task.id,
        title: task.title,
        status: task.status,
        state: itemState(queued),
        priority: queued.priority,
        dueDate: queued.dueDate,
        goalId: task.goalId,
        goalTitle: (task.goalId && goalOf.get(task.goalId)?.title) || null,
        why: item.why,
        needs: item.needs,
        worker: agent ? { ...agent, kind: "agent" } : task.operatorUserId ? { id: task.operatorUserId, name: personName(task.operatorUserId) ?? "Someone", kind: "person" } : null,
        assignedTo: agentRef(item.assignedAgentId),
        waitsFor: queued.openBlockers.map((id) => ({ taskId: id, title: blockers.find((row) => row.id === id)?.title ?? id })),
        heldBy: item.heldBy,
        pinned: item.pinnedAt !== null,
        quiet: isQuiet(queued, row.quietMinutes, now),
        attempts: item.attempts,
        returnedNote: (task.delegation === "returned" && task.delegationNote) || null,
        conversations: about(task.id),
        request: request && {
          requestId: request.id,
          kind: request.kind,
          question: request.question,
          askedBy: request.agentName,
          options: [...(request.options ?? [])],
          mayAnswer: mayAnswerRequest(row, agents, request, canPlan ? ctx.actor.id : (row.orchestratorAgentId ?? "")),
        },
        runId,
        updatedAt: task.updatedAt,
      };
    }),
    finished: loaded.closed.filter(({ task }) => task.status === "done").map(({ task }) => ({ taskId: task.id, title: task.title, status: task.status, at: task.completedAt ?? task.updatedAt })),
    goals: loaded.goals.map(({ goal, openTasks, subtree }) => ({
      goalId: goal.id,
      title: goal.title,
      status: goal.status as Goal["status"],
      progress: goalOf.get(goal.id)?.progress ?? 0,
      openTasks,
      idle: goal.status === "active" && openTasks === 0,
      conversations: about(goal.id),
      notQueued: unqueued.filter((task) => subtree.includes(task.goalId!)).slice(0, 20).map(({ taskId, title }) => ({ taskId, title })),
    })),
    runs,
    news: loaded.news,
    moreNews: loaded.newsThrough !== null,
    workers: state.workers.map((worker): QueueWorkerView => {
      const agent = agents.get(worker.agentId);
      return {
        agentId: worker.agentId,
        name: agent?.name ?? "A former agent",
        parentName: (agent?.parentAgentId && agents.get(agent.parentAgentId)?.name) || null,
        skills: [...worker.skills],
        maxActive: worker.maxActive,
        active: worker.active,
        dailyTokens: worker.dailyTokens,
        tokensToday: worker.tokensToday,
        costMicrosToday: loaded.spentToday.get(worker.agentId)?.costMicros ?? 0,
        allowance: worker.allowance,
        lastHeardAt: worker.lastHeardAt,
        block: workerBlock(worker, now),
        reachable: reach.has(worker.agentId),
      };
    }),
    today: { tokens: state.tokensToday, costMicros: state.costMicrosToday },
    passes,
    removed: removed.map((entry) => ({ ...entry, as: entry.as!, at: entry.at! })),
  };
}

/**
 * One queue whole. For its orchestrator, `waitSeconds` holds the answer until the queue wants a
 * planning pass, and reading it counts as answering the wake-up: the next one waits its turn.
 */
export const getQueue = service(GetQueueInput, async (ctx, { queueId, waitSeconds }): Promise<QueueView> => {
  assertCan(ctx, "workspace:read");
  let queue = await findQueue(ctx, queueId);
  const planner = ctx.actor.type === "agent" && can(ctx.actor, "queue:write") && (await plansQueue(ctx, queue));
  if (planner) {
    const deadline = Date.now() + waitSeconds * 1000;
    while (queue.status === "active" && !queue.planRequestedAt && Date.now() < deadline) {
      await sleep(Math.min(POLL_MS, Math.max(0, deadline - Date.now())));
      queue = await findQueue(ctx, queueId);
    }
    if (queue.planRequestedAt) {
      await ctx.db
        .update(queues)
        .set({ planNudgedAt: new Date(), planNudges: sql`greatest(${queues.planNudges}, 1)` })
        .where(and(tenantRow(ctx, queues, queueId), isNotNull(queues.planRequestedAt)));
    }
  }
  const view = await describeQueue(ctx, queue);
  if (planner) {
    const readAt = new Date(view.asOf);
    await ctx.db.update(queues).set({ readAt, readNews: seenBy(queue, view.news, readAt) }).where(tenantRow(ctx, queues, queueId));
  }
  return view;
});

export interface QueueSummary {
  queue: Queue;
  orchestratorName: string | null;
  orchestratorLive: boolean;
  workers: number;
  goals: number;
  counts: Record<QueueItemState, number>;
  today: { tokens: number; costMicros: number };
  /** Where its latest status puts it; null before the first. */
  standing: Pick<StatusBody, "outlook" | "progress"> | null;
  block: QueueBlock | null;
  canManage: boolean;
}

/** Every queue in the workspace: running first, then proposals and paused ones, or the archived ones. */
export const listQueues = service(ListQueuesInput, async (ctx, { archived }): Promise<QueueSummary[]> => {
  assertCan(ctx, "workspace:read");
  const rows = await ctx.db
    .select()
    .from(queues)
    .where(and(inTenant(ctx, queues), archived ? eq(queues.status, "archived") : sql`${queues.status} <> 'archived'`))
    .orderBy(sql`case ${queues.status} when 'active' then 0 when 'proposed' then 1 else 2 end`, asc(queues.createdAt))
    .limit(100);
  if (rows.length === 0) return [];
  const [agents, statuses] = await Promise.all([agentsById(ctx), latestStatuses(ctx, rows.map((row) => row.id))]);
  return Promise.all(
    rows.map(async (row) => {
      const loaded = await loadQueue(ctx, row, new Date(), agents);
      const { tenantId: _tenant, ...queue } = row;
      void _tenant;
      const orchestrator = row.orchestratorAgentId ? agents.get(row.orchestratorAgentId) : undefined;
      const status = statuses.get(row.id)?.body;
      return {
        queue,
        orchestratorName: orchestrator?.name ?? null,
        orchestratorLive: Boolean(orchestrator?.live),
        workers: loaded.workers.length,
        goals: loaded.goals.length,
        counts: countStates(loaded),
        today: { tokens: loaded.state.tokensToday, costMicros: loaded.state.costMicrosToday },
        standing: status ? { outlook: status.outlook, progress: status.progress } : null,
        block: queueBlock(loaded.state),
        canManage: canManageQueue(ctx, row),
      };
    }),
  );
});

/** What a queue spent and finished over a week or a month. */
export const queueUsage = service(QueueUsageInput, async (ctx, { queueId, days }): Promise<SpendOver> => {
  assertCan(ctx, "workspace:read");
  await findQueue(ctx, queueId);
  return spendOver(ctx, { queueId, days });
});

/** The queue a task or goal is on, and those it could go on. */
export const queuePlace = service(QueuePlaceInput, async (ctx, { taskId, goalId }): Promise<{ on: { id: string; name: string } | null; options: { id: string; name: string }[] }> => {
  assertCan(ctx, "workspace:read");
  const which = taskId ? eq(queueItems.taskId, taskId) : goalId ? eq(queueItems.goalId, goalId) : null;
  if (!which) throw invalid("Name a task or a project.");
  const [[on], options] = await Promise.all([
    ctx.db
      .select({ id: queues.id, name: queues.name })
      .from(queueItems)
      .innerJoin(queues, and(eq(queues.tenantId, queueItems.tenantId), eq(queues.id, queueItems.queueId)))
      .where(and(inTenant(ctx, queueItems), isNull(queueItems.removedAt), which)),
    ctx.db.select({ id: queues.id, name: queues.name }).from(queues).where(and(inTenant(ctx, queues), inArray(queues.status, ["active", "paused"]))).orderBy(asc(queues.createdAt)),
  ]);
  return { on: on ?? null, options };
});

/** Asks the orchestrator to look at the queue now, whatever the clock says. A person's button. */
export const requestPlan = service(QueueRefInput, async (ctx, { queueId }): Promise<void> => {
  assertCan(ctx, "queue:write");
  await withQueue(ctx, queueId, async (tx, queue) => {
    if (queue.status !== "active") throw conflict(`"${queue.name}" is not running.`);
    if (!queue.orchestratorAgentId && !queue.backupAgentId) throw conflict("Connect an orchestrator first.");
    await tx.db
      .update(queues)
      .set({ planRequestedAt: queue.planRequestedAt ?? new Date(), planReasons: queue.planReasons.length ? queue.planReasons : ["interval"], planNudges: 0, planNudgedAt: null })
      .where(tenantRow(tx, queues, queueId));
    await queueEvent(tx, queue, "queue.changed", `asked for a fresh plan of the goal "${queue.name}"`);
  });
});

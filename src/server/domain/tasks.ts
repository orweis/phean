import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import { patchOf, publicColumns } from "@byo/core/db";
import { liveAgent } from "@byo/core/domain";

import {
  chosenOption,
  chosenOptions,
  DELIVERED_OUTCOMES,
  MAX_ANSWERS,
  movesSession,
  withSession,
  type AgentSession,
  type InputAnswer,
  type InputRequest,
  type PipelineRequestRef,
  type RequestOutcome,
  type TaskLink,
} from "@/lib/agent-sessions";
import { countBucket } from "@/lib/analytics";
import { isOpenTaskStatus, OPEN_TASK_STATUSES, SOURCE_META, TASK_STATUS_META, type Source, type TaskStatus } from "@/lib/domain";
import type { DocumentRef } from "@/lib/documents";
import { isBuiltIn, stageLabel, type Stage } from "@/lib/workflow";
import { COMMS_ENABLED } from "@/lib/features";
import { truncate } from "@/lib/format";

import { newId } from "../db/ids";
import { agents, events, goals, member, tasks, user, watches, type TaskRow } from "../db/schema";
import { assertCanTransferClaims } from "./agents";
import { trackAfterCommit } from "./analytics";
import { conversationsLinkedTo, linkFromMessage } from "./comms";
import { createdByFields, inTenant, inTransaction, tenantRow, type Ctx } from "./context";
import { conflict, forbidden, invalid, notFound } from "./errors";
import { recordEvent, recordEvents, taskActivity, type Activity } from "./events";
import { assertGoalsExist, findGoal } from "./goals";
import { onRequestAnswered, onTaskFinished, onTasksCaptured } from "./pipeline-engine";
import { assertCan } from "./policy";
import { recordUsage, type Usage } from "./usage-reports";
import { loadWorkflow } from "./workflow";
import {
  AnswerInput,
  RetractAnswerInput,
  SnoozeRequestInput,
  AskInput,
  AssignTasksInput,
  CaptureTasksInput,
  ClaimTaskInput,
  CollectAnswersInput,
  CompleteTaskInput,
  DecisionsInput,
  HandOffChoiceInput,
  HandOffInput,
  LinkSessionInput,
  ListGoalTasksInput,
  ListTasksInput,
  NextActionsInput,
  ReleaseTaskInput,
  RequestRefInput,
  SessionInput,
  TaskDraft,
  TaskRefInput,
  TransferClaimsInput,
  Empty,
  UpdateTaskInput,
  WaitForAnswersInput,
} from "./schemas";
import { service } from "./service";

export type Task = Omit<TaskRow, "tenantId" | "search">;
/** Who last handed a task over, so whoever works on it now can hand it back. */
export interface HandedOffBy {
  kind: "agent" | "person";
  id: string;
  name: string;
}
/**
 * A task with the labels every list needs: its goal's title, who has claimed it, the task it is a
 * subtask of, and how many subtasks of its own are done.
 */
export type TaskView = Task & {
  goalTitle: string | null;
  claimedByName: string | null;
  /** Who is working on it right now: an agent (its claim) or a person, or null. */
  operatorType: "agent" | "user" | null;
  operatorName: string | null;
  /** Who a handoff is meant for, when it names someone. */
  delegateToName: string | null;
  /** Who last handed it over (kept through the pick-up and the work), or null: `hand_off_task` with `handBack` returns it to them. */
  handedOffBy: HandedOffBy | null;
  parentTitle: string | null;
  subtaskCount: number;
  subtasksDone: number;
  /** Documents attached to the task, oldest first. */
  documents: DocumentRef[];
};

export const taskColumns = publicColumns(tasks, ["tenantId", "search"]);

/** Most urgent first: priority, then due date (undated last), then oldest. */
export const byUrgency: SQL[] = [
  sql`case ${tasks.priority} when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end`,
  sql`${tasks.dueDate} asc nulls last`,
  asc(tasks.createdAt),
];

const agentIdOf = (ctx: Ctx) => (ctx.actor.type === "agent" ? ctx.actor.id : null);

/** Phean itself running a pipeline (`pipelineContext`): its changes are not reported back to the engine. */
const isPipelineActor = (ctx: Ctx) => ctx.actor.type === "agent" && ctx.actor.system === true;

/** The acting agent's id, for operations only agents perform; `instead` tells a person what they do. */
function agentOnly(ctx: Ctx, instead: string): string {
  const me = agentIdOf(ctx);
  if (!me) throw invalid(instead);
  return me;
}

/** The acting person's id, for operations only people perform; `instead` tells an agent what it does. */
function userOnly(ctx: Ctx, instead: string): string {
  if (ctx.actor.type !== "user") throw invalid(instead);
  return ctx.actor.id;
}

/**
 * Whether two agents are one family: the same agent, a parent and its sub-agent, or two sub-agents
 * of the same parent. A family shares its claims; each member still acts only at its own level.
 */
export async function sameFamily(ctx: Ctx, agentId: string, otherId: string): Promise<boolean> {
  if (agentId === otherId) return true;
  const rows = await ctx.db
    .select({ id: agents.id, parentAgentId: agents.parentAgentId })
    .from(agents)
    .where(and(inTenant(ctx, agents), inArray(agents.id, [agentId, otherId])));
  const rootOf = (id: string) => {
    const row = rows.find((candidate) => candidate.id === id);
    return row && (row.parentAgentId ?? row.id);
  };
  const root = rootOf(agentId);
  return root !== undefined && root === rootOf(otherId);
}

/** Whether the acting agent or person is the task's operator. An agent operates a task its family claimed. */
async function operates(ctx: Ctx, task: Pick<Task, "claimedByAgentId" | "operatorUserId">): Promise<boolean> {
  if (ctx.actor.type !== "agent") return task.operatorUserId === ctx.actor.id;
  return task.claimedByAgentId !== null && sameFamily(ctx, ctx.actor.id, task.claimedByAgentId);
}

/** The claimant an agent acts for when it works on a family member's claim, for the activity log; nothing when it is its own. */
function onBehalfOf(ctx: Ctx, task: Pick<Task, "claimedByAgentId">): { claimedByAgentId: string } | Record<string, never> {
  return ctx.actor.type === "agent" && task.claimedByAgentId && task.claimedByAgentId !== ctx.actor.id ? { claimedByAgentId: task.claimedByAgentId } : {};
}

/** No one working on it. */
const NO_OPERATOR = { claimedByAgentId: null, operatorUserId: null, claimedAt: null } as const;
/** No handover under way. */
const NO_DELEGATION = { delegation: null, delegateToAgentId: null, delegateToUserId: null, delegationNote: "", delegatedAt: null } as const;

/** A new operator's first step forward (a session, a question, an update) ends their pick-up. */
const settledBy = async (ctx: Ctx, task: Task) => (task.delegation === "picking_up" && (await operates(ctx, task)) ? NO_DELEGATION : {});

/** Tasks being handed to the actor by name, or to anyone, that they do not already operate. */
export function handedTo(ctx: Ctx): SQL {
  const named = ctx.actor.type === "agent" ? eq(tasks.delegateToAgentId, ctx.actor.id) : eq(tasks.delegateToUserId, ctx.actor.id);
  const theirs = ctx.actor.type === "agent" ? sql`${tasks.claimedByAgentId} is distinct from ${ctx.actor.id}` : sql`${tasks.operatorUserId} is distinct from ${ctx.actor.id}`;
  return and(eq(tasks.delegation, "handing_off"), or(named, and(isNull(tasks.delegateToAgentId), isNull(tasks.delegateToUserId))), theirs)!;
}

export const isOpenTask = inArray(tasks.status, [...OPEN_TASK_STATUSES]);
export const isOverdue = and(isOpenTask, sql`${tasks.dueDate} < current_date`)!;
export const isDueWithinWeek = and(
  isOpenTask,
  sql`${tasks.dueDate} between current_date and current_date + 7`,
)!;
export const isAwaitingInput = and(isOpenTask, isNotNull(tasks.inputRequest))!;

/** The queue of open requests, longest waiting first: a snoozed one waits from when it was snoozed (`queuedAt`). */
export const requestQueueOrder = sql`coalesce(${tasks.inputRequest}->>'snoozedAt', ${tasks.inputRequest}->>'askedAt')`;

const parentTask = alias(tasks, "parent_task");
const operatorUser = alias(user, "operator_user");
const delegateAgent = alias(agents, "delegate_agent");
const delegateUser = alias(user, "delegate_user");
const handerAgent = alias(agents, "hander_agent");
const handerUser = alias(user, "hander_user");

const subtaskTally = (filter: SQL) =>
  sql<number>`(select count(*)::int from tasks as sub where sub.tenant_id = ${tasks.tenantId} and sub.parent_task_id = ${tasks.id} and ${filter})`;

/** Selects tenant tasks as `TaskView`s; callers add filters, ordering, and limits. */
export function selectTaskViews(ctx: Ctx, where?: SQL) {
  return ctx.db
    .select({
      ...taskColumns,
      goalTitle: goals.title,
      claimedByName: agents.name,
      operatorType: sql<"agent" | "user" | null>`case when ${tasks.claimedByAgentId} is not null then 'agent' when ${tasks.operatorUserId} is not null then 'user' end`,
      operatorName: sql<string | null>`coalesce(${agents.name}, ${operatorUser.name})`,
      delegateToName: sql<string | null>`coalesce(${delegateAgent.name}, ${delegateUser.name})`,
      handedOffBy: sql<HandedOffBy | null>`case
        when ${tasks.handedOffByAgentId} is not null then json_build_object('kind', 'agent', 'id', ${tasks.handedOffByAgentId}, 'name', ${handerAgent.name})
        when ${tasks.handedOffByUserId} is not null then json_build_object('kind', 'person', 'id', ${tasks.handedOffByUserId}, 'name', ${handerUser.name}) end`,
      parentTitle: parentTask.title,
      // Dropped subtasks are not part of the work any more.
      subtaskCount: subtaskTally(sql`sub.status <> 'dropped'`),
      subtasksDone: subtaskTally(sql`sub.status = 'done'`),
      // What lists show of each attached document: enough to mark it and link to it.
      documents: sql<DocumentRef[]>`coalesce((select json_agg(json_build_object('id', doc.id, 'title', doc.title, 'format', doc.format) order by doc.created_at)
        from documents as doc where doc.tenant_id = ${tasks.tenantId} and doc.task_id = ${tasks.id}), '[]'::json)`,
    })
    .from(tasks)
    .leftJoin(goals, and(eq(goals.tenantId, tasks.tenantId), eq(goals.id, tasks.goalId)))
    .leftJoin(agents, and(eq(agents.tenantId, tasks.tenantId), eq(agents.id, tasks.claimedByAgentId)))
    .leftJoin(operatorUser, eq(operatorUser.id, tasks.operatorUserId))
    .leftJoin(delegateAgent, and(eq(delegateAgent.tenantId, tasks.tenantId), eq(delegateAgent.id, tasks.delegateToAgentId)))
    .leftJoin(delegateUser, eq(delegateUser.id, tasks.delegateToUserId))
    .leftJoin(handerAgent, and(eq(handerAgent.tenantId, tasks.tenantId), eq(handerAgent.id, tasks.handedOffByAgentId)))
    .leftJoin(handerUser, eq(handerUser.id, tasks.handedOffByUserId))
    .leftJoin(parentTask, and(eq(parentTask.tenantId, tasks.tenantId), eq(parentTask.id, tasks.parentTaskId)))
    .where(and(inTenant(ctx, tasks), where));
}

/**
 * Checks that `parentId` can take `childId` (or new tasks) as a subtask: it exists in the tenant,
 * is not itself a subtask, and is not the task. A task that has subtasks cannot become one.
 */
async function assertValidParent(ctx: Ctx, parentId: string, childId?: string): Promise<Task> {
  if (parentId === childId) throw invalid("A task cannot be its own subtask.");
  const parent = await findTask(ctx, parentId);
  if (parent.parentTaskId) {
    throw invalid(`"${parent.title}" is already a subtask. Subtasks go one level deep: attach this to "${parent.parentTaskId}" instead.`);
  }
  if (childId) {
    const [child] = await ctx.db.select({ id: tasks.id }).from(tasks).where(and(inTenant(ctx, tasks), eq(tasks.parentTaskId, childId))).limit(1);
    if (child) throw invalid("This task has subtasks of its own, so it cannot become a subtask. Move its subtasks first.");
  }
  return parent;
}

/** Postgres' unique violation, however the driver wraps it. */
function isUniqueViolation(error: unknown): boolean {
  for (let current = error; current && typeof current === "object"; current = (current as { cause?: unknown }).cause) {
    if ((current as { code?: unknown }).code === "23505") return true;
  }
  return false;
}

/** Applies addLinks and removeLinks to a task's links: added urls replace links with the same url. */
function mergedLinks(current: readonly TaskLink[], add: readonly TaskLink[] = [], remove: readonly string[] = []): TaskLink[] {
  const normalized = normalizeLinks(add);
  const removed = new Set(remove.map((url) => { try { return new URL(url).href; } catch { return url; } }));
  const added = new Set(normalized.map((link) => link.url));
  return [...current.filter((link) => !removed.has(link.url) && !added.has(link.url)), ...normalized];
}

/** With `lock`, holds the row until the transaction ends, for read-modify-write updates. */
export async function findTask(ctx: Ctx, taskId: string, { lock = false } = {}): Promise<Task> {
  const query = ctx.db
    .select(taskColumns)
    .from(tasks)
    .where(tenantRow(ctx, tasks, taskId));
  const [task] = await (lock ? query.for("update") : query);
  if (!task) throw notFound("task", taskId);
  return task;
}

function sessionOf(ctx: Ctx, input: z.output<typeof SessionInput>): AgentSession {
  return {
    agentId: ctx.actor.id,
    agentName: ctx.actor.name,
    app: input.app || null,
    // Stored as the browser will read it, so the scheme that was checked is the one clicked.
    url: input.url ? new URL(input.url).href : null,
    sessionId: input.sessionId || null,
    messageId: input.messageId || null,
    command: input.command || null,
    brief: input.brief,
    linkedAt: new Date().toISOString(),
  };
}

/** Links as the browser will read them, so the scheme that was checked is the one clicked. */
const normalizeLinks = (links: readonly TaskLink[]): TaskLink[] =>
  links.map(({ url, title, kind }) => ({ url: new URL(url).href, title, kind }));

interface Closing {
  outcome: RequestOutcome;
  answer?: string;
  choices?: string[];
  answeredByName?: string | null;
  answeredByUserId?: string;
}

/** A request as it is kept once closed. Only what a person decided waits for the agent to collect. */
function closed(request: InputRequest, { outcome, answer = "", choices, answeredByName = null, answeredByUserId }: Closing): InputAnswer {
  return {
    ...request,
    outcome,
    answer,
    ...(choices && { choices }),
    answeredByName,
    ...(answeredByUserId && { answeredByUserId }),
    closedAt: new Date().toISOString(),
    collected: !DELIVERED_OUTCOMES.includes(outcome),
  };
}

const withAnswer = (answers: readonly InputAnswer[], answer: InputAnswer): InputAnswer[] => [answer, ...answers].slice(0, MAX_ANSWERS);

/**
 * Closes the open request in SQL, for updates that do not read the row first: the task moved on
 * (completed, released, out of progress), so the question is archived as "closed". Every SET
 * expression reads the row as it was, so this pairs with `inputRequest: null`.
 */
const archiveOpenRequest = () => {
  const closing = JSON.stringify({ outcome: "closed", answer: "", answeredByName: null, closedAt: new Date().toISOString(), collected: true });
  return sql`case when ${tasks.inputRequest} is null then ${tasks.inputAnswers}
    else jsonb_path_query_array(jsonb_build_array(${tasks.inputRequest} || ${closing}::jsonb) || ${tasks.inputAnswers}, ${`$[0 to ${MAX_ANSWERS - 1}]`}::jsonpath) end`;
};

/** Clears a task's open question, keeping it in the task's answer history. */
const closeOpenRequest = () => ({ inputRequest: null, inputAnswers: archiveOpenRequest() });

/**
 * Marks the open request on a task as a pipeline's decision, so the Decisions page can badge and
 * sort it, notifications can say "Pipeline", and an answer moves the run on. Only the pipeline
 * engine calls it, right after asking (`requestInput` as the pipelines agent), on the locked row.
 */
export async function tagPipelineRequest(ctx: Ctx, taskId: string, requestId: string, pipeline: PipelineRequestRef): Promise<void> {
  await inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (current.inputRequest?.id !== requestId) return;
    await tx.db.update(tasks).set({ inputRequest: { ...current.inputRequest, pipeline } }).where(tenantRow(tx, tasks, taskId));
  });
}

/**
 * Marks a person's answer collected by whoever asked it, for answers the pipeline engine acted on
 * itself: the pipelines agent never calls `collect_answers`, and an answer the run already moved
 * on with cannot be taken back.
 */
export async function markAnswerCollected(ctx: Ctx, taskId: string, requestId: string): Promise<void> {
  await inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (!current.inputAnswers.some((entry) => entry.id === requestId && !entry.collected)) return;
    const inputAnswers = current.inputAnswers.map((entry) => (entry.id === requestId ? { ...entry, collected: true } : entry));
    await tx.db.update(tasks).set({ inputAnswers }).where(tenantRow(tx, tasks, taskId));
  });
}

/** What the activity log keeps of a session: enough to find the conversation again. */
const sessionData = ({ app, url, sessionId }: AgentSession) => ({ app, url, sessionId });

/** The name of whoever works on a task, for messages. */
async function operatorName(ctx: Ctx, task: Pick<Task, "claimedByAgentId" | "operatorUserId">): Promise<string> {
  if (task.claimedByAgentId) {
    const [row] = await ctx.db.select({ name: agents.name }).from(agents).where(and(inTenant(ctx, agents), eq(agents.id, task.claimedByAgentId)));
    return row?.name ?? "another agent";
  }
  if (task.operatorUserId) {
    const [row] = await ctx.db.select({ name: user.name }).from(user).where(eq(user.id, task.operatorUserId));
    return row?.name ?? "someone";
  }
  return "no one";
}

/**
 * Agents must not change work another operator (an agent's claim, or a person working on it) holds;
 * people may always step in. A claim held by the agent's own family (its parent, its sub-agents, or
 * its parent's other sub-agents) counts as its own.
 */
async function assertNotClaimedByOther(ctx: Ctx, task: Task): Promise<void> {
  // A pipeline's own moves on its stops are the run's decision, whoever works on the task.
  if (isPipelineActor(ctx)) return;
  const me = agentIdOf(ctx);
  if (!me || (!task.claimedByAgentId && !task.operatorUserId) || (await operates(ctx, task))) return;
  const who = await operatorName(ctx, task);
  throw conflict(
    task.claimedByAgentId
      ? `"${task.title}" is claimed by ${who}. Pick another task, or ask a human to release it.`
      : `"${task.title}" is being worked on by ${who}. Pick another task, or ask them to hand it off to you.`,
  );
}

/** " for <claimant>" when an agent completes or releases a claim its family holds, so the log says whose work it was. */
async function forWhom(ctx: Ctx, task: Task): Promise<string> {
  return "claimedByAgentId" in onBehalfOf(ctx, task) ? ` for ${await operatorName(ctx, task)}` : "";
}

export interface CaptureResult {
  created: Task[];
  duplicates: { title: string; source: string; sourceRef: string; existingTaskId: string | null }[];
}

export const captureTasks = service(CaptureTasksInput, (ctx, { tasks: drafts }) => capture(ctx, drafts));

/** One task entered by hand (the web app's quick add). */
export const addTask = service(TaskDraft, (ctx, draft) => capture(ctx, [draft]));

/** A draft as the task row takes it: the message it came from is linked, not stored on the task. */
function withoutMessage<T extends { messageId?: string }>(draft: T): Omit<T, "messageId"> {
  const copy = { ...draft };
  delete copy.messageId;
  return copy;
}

async function capture(ctx: Ctx, drafts: z.output<typeof TaskDraft>[]): Promise<CaptureResult> {
  assertCan(ctx, "task:write");
  await assertGoalsExist(ctx, drafts.flatMap((draft) => (draft.goalId ? [draft.goalId] : [])));
  const parents = new Map<string, Task>();
  for (const parentId of new Set(drafts.flatMap((draft) => (draft.parentTaskId ? [draft.parentTaskId] : [])))) {
    parents.set(parentId, await assertValidParent(ctx, parentId));
  }

  if (drafts.some((draft) => draft.messageId)) assertCan(ctx, "comms:read");
  const rows = drafts.map((draft) => ({
    ...withoutMessage(draft),
    id: newId("t"),
    tenantId: ctx.tenant.id,
    dueDate: draft.dueDate ?? null,
    // A subtask belongs to its parent's goal unless it says otherwise.
    goalId: draft.goalId ?? (draft.parentTaskId ? parents.get(draft.parentTaskId)!.goalId : null),
    parentTaskId: draft.parentTaskId ?? null,
    links: normalizeLinks(draft.links),
    ...createdByFields(ctx.actor),
  }));

  return inTransaction(ctx, async (tx) => {
    // The partial unique index on (tenant, source, source_ref) silently skips re-captures.
    const created = await tx.db.insert(tasks).values(rows).onConflictDoNothing().returning(taskColumns);
    const createdIds = new Set(created.map((task) => task.id));
    const skipped = rows.filter((row) => !createdIds.has(row.id));

    const existing = skipped.length
      ? await tx.db
          .select({ id: tasks.id, source: tasks.source, sourceRef: tasks.sourceRef })
          .from(tasks)
          .where(
            and(
              inTenant(tx, tasks),
              or(...skipped.map((row) => and(eq(tasks.source, row.source), eq(tasks.sourceRef, row.sourceRef)))),
            ),
          )
      : [];

    // A task captured from a reported message is linked to it, and so is the task a re-capture found.
    for (const [index, draft] of drafts.entries()) {
      if (!draft.messageId) continue;
      const row = rows[index]!;
      const taskId = createdIds.has(row.id) ? row.id : existing.find((task) => task.source === row.source && task.sourceRef === row.sourceRef)?.id;
      if (taskId) await linkFromMessage(tx, { messageId: draft.messageId }, { type: "task", id: taskId }, "created_from", { silent: createdIds.has(taskId) });
    }

    await recordEvents(
      tx,
      created.map((task) => ({
        action: "task.captured" as const,
        entityType: "task" as const,
        entityId: task.id,
        summary: task.source === "manual" ? `added "${task.title}" by hand` : `captured "${task.title}" from ${SOURCE_META[task.source].label.toLowerCase()}`,
        data: { goalId: task.goalId, source: task.source, status: task.status },
      })),
    );

    // A pipeline whose trigger matches a new task starts a run on it.
    if (!isPipelineActor(tx)) await onTasksCaptured(tx, created);
    // What agents capture, by source (a fixed list); people's quick adds are counted on the page.
    if (tx.actor.type === "agent" && !isPipelineActor(tx)) {
      const bySource = new Map<Source, number>();
      for (const task of created) bySource.set(task.source, (bySource.get(task.source) ?? 0) + 1);
      await trackAfterCommit(tx, ...[...bySource].map(([source, count]) => ({ name: "task_capture" as const, params: { count_bucket: countBucket(count), source } })));
    }

    return {
      created,
      duplicates: skipped.map((row) => ({
        title: row.title,
        source: row.source,
        sourceRef: row.sourceRef,
        existingTaskId:
          existing.find((task) => task.source === row.source && task.sourceRef === row.sourceRef)?.id ?? null,
      })),
    };
  });
}

/**
 * Resolves a requested stage and status into what the task stores: a stage sets the status to its
 * kind (and is kept only when it is not the kind's own stage); a new status alone leaves any stage
 * of the old one.
 */
function placement(workflow: readonly Stage[], current: Task, status: TaskStatus | undefined, stage: string | null | undefined) {
  if (stage === undefined) return { status, stage: status !== undefined && status !== current.status ? null : undefined };
  if (stage === null) return { status, stage: null };
  const target = workflow.find((candidate) => candidate.key === stage);
  if (!target) throw invalid(`There is no stage "${stage}" in this workspace. whoami lists its stages.`);
  if (status !== undefined && status !== target.kind) throw invalid(`The "${target.label}" stage is a ${target.kind} stage, so it cannot go with status "${status}".`);
  return { status: target.kind, stage: isBuiltIn(target) ? null : target.key };
}

export const updateTask = service(UpdateTaskInput, async (ctx, input): Promise<Task> => {
  assertCan(ctx, "task:write");
  const { taskId, addLinks, removeLinks, ...requested } = input;
  const current0 = await findTask(ctx, taskId);
  const workflow = requested.stage !== undefined || requested.status !== undefined ? await loadWorkflow(ctx) : [];
  const placed = placement(workflow, current0, requested.status, requested.stage);
  const fields = { ...requested, status: placed.status, stage: placed.stage === current0.stage ? undefined : placed.stage };
  if (fields.links && (addLinks || removeLinks)) throw invalid("Pass links to replace them all, or addLinks and removeLinks to change some, not both.");
  const current = current0;
  if (fields.goalId) await assertGoalsExist(ctx, [fields.goalId]);
  if (fields.parentTaskId) await assertValidParent(ctx, fields.parentTaskId, current.id);

  const links = fields.links ? normalizeLinks(fields.links) : addLinks || removeLinks ? mergedLinks(current.links, addLinks, removeLinks) : undefined;
  const patch: Partial<typeof tasks.$inferInsert> = patchOf({ ...fields, links });
  const changed = Object.keys(patch);
  if (changed.length === 0) throw invalid("Nothing to update: pass at least one field to change.");

  const statusChange = fields.status !== undefined && fields.status !== current.status ? fields.status : null;
  const moved = statusChange !== null || fields.stage !== undefined;
  if (statusChange) {
    await assertNotClaimedByOther(ctx, current);
    patch.completedAt = statusChange === "done" ? new Date() : null;
    // Archiving files finished work away; work that moves again is back on the board.
    patch.archivedAt = null;
    // An operator only means "working on it right now"; their open question goes with them.
    if (statusChange !== "in_progress") Object.assign(patch, { ...NO_OPERATOR, ...closeOpenRequest() });
    // Finished work has no handover left, and a pick-up ends with any move.
    if (statusChange === "done" || statusChange === "dropped" || current.delegation === "picking_up") Object.assign(patch, NO_DELEGATION);
  }
  Object.assign(patch, await settledBy(ctx, current));

  return inTransaction(ctx, async (tx) => {
    const [task] = await tx.db
      .update(tasks)
      .set(patch)
      .where(tenantRow(tx, tasks, current.id))
      .returning(taskColumns)
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) throw conflict(`Another task already tracks ${fields.source ?? current.source} "${fields.sourceRef ?? current.sourceRef}". Update that task instead.`);
        throw error;
      });
    await recordEvent(tx, {
      action: "task.updated",
      entityType: "task",
      entityId: current.id,
      summary: moved
        ? `moved "${task!.title}" to ${stageLabel(workflow, task!)}`
        : `updated "${task!.title}" (${changed.join(", ")})`,
      // The status lets the timeline replay where a task stood on each day.
      data: { changed, goalId: task!.goalId, ...(statusChange && { status: statusChange }), ...(moved && { stage: task!.stage }) },
    });
    // A pipeline stop's task that is finished or dropped moves its run on.
    if ((statusChange === "done" || statusChange === "dropped") && !isPipelineActor(tx)) {
      await onTaskFinished(tx, task!, { kind: statusChange === "done" ? "completed" : "dropped", note: "" });
    }
    return task!;
  });
});

export const claimTask = service(ClaimTaskInput, async (ctx, { taskId, session }): Promise<Task> => {
  assertCan(ctx, "task:write");
  const me = agentOnly(ctx, "Only agents claim tasks. People take a task from its menu instead.");
  const linked = session && sessionOf(ctx, session);

  return inTransaction(ctx, async (tx) => {
    // The row stays locked until the claim commits, so concurrent claims cannot both succeed.
    const current = await findTask(tx, taskId, { lock: true });
    if (!isOpenTaskStatus(current.status)) {
      throw conflict(`"${current.title}" is already ${TASK_STATUS_META[current.status].label.toLowerCase()}.`);
    }
    const mine = current.claimedByAgentId === me;
    const offered = current.delegation === "handing_off" && !mine;
    const forMe = offered && (current.delegateToAgentId === me || (!current.delegateToAgentId && !current.delegateToUserId));
    if (offered && !forMe) {
      const [target] = await selectTaskViews(tx, eq(tasks.id, taskId));
      throw conflict(`"${current.title}" is being handed off to ${target?.delegateToName ?? "someone else"}. Pick another task.`);
    }
    // A task handed to this agent is its to take, whoever holds it until then.
    if (!forMe) await assertNotClaimedByOther(tx, current);
    const pickingUp = forMe || current.delegation === "returned";

    const [task] = await tx.db
      .update(tasks)
      .set({
        claimedByAgentId: me,
        operatorUserId: null,
        claimedAt: mine ? current.claimedAt : new Date(),
        status: "in_progress",
        // A task already in one of the workspace's in-progress stages ("Review") stays in it.
        stage: current.status === "in_progress" ? current.stage : null,
        ...(linked && { agentSessions: withSession(current.agentSessions, linked) }),
        ...(pickingUp && { delegation: "picking_up" as const, delegateToAgentId: null, delegateToUserId: null, delegatedAt: new Date() }),
      })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);

    await recordEvent(tx, {
      action: pickingUp ? "task.picked_up" : "task.claimed",
      entityType: "task",
      entityId: taskId,
      summary: pickingUp ? `picked up "${current.title}"` : `claimed "${current.title}"`,
      data: {
        goalId: current.goalId,
        ...(pickingUp && { fromAgentId: current.claimedByAgentId, fromUserId: current.operatorUserId }),
        // A claim taken from one of its family is recorded with whose it was.
        ...(!pickingUp && current.claimedByAgentId && !mine && { fromAgentId: current.claimedByAgentId }),
        ...(linked && { session: sessionData(linked) }),
      },
    });
    return task!;
  });
});

/** A person takes a task on as its operator: starting it, picking up a handoff, or stepping in for an agent. */
export const takeTask = service(TaskRefInput, async (ctx, { taskId }): Promise<Task> => {
  assertCan(ctx, "task:write");
  const me = userOnly(ctx, "Agents take a task with claim_task.");

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (!isOpenTaskStatus(current.status)) {
      throw conflict(`"${current.title}" is already ${TASK_STATUS_META[current.status].label.toLowerCase()}.`);
    }
    const mine = current.operatorUserId === me;
    if (mine && current.status === "in_progress" && current.delegation !== "handing_off") return current;
    // Taking over from someone, or taking a handoff, starts with getting up to speed.
    const pickingUp = !mine && (current.delegation === "handing_off" || current.delegation === "returned" || Boolean(current.claimedByAgentId || current.operatorUserId));

    const [task] = await tx.db
      .update(tasks)
      .set({
        claimedByAgentId: null,
        operatorUserId: me,
        claimedAt: mine ? current.claimedAt : new Date(),
        status: "in_progress",
        stage: current.status === "in_progress" ? current.stage : null,
        // An agent stepped away from has no one left to act on its question.
        ...(current.claimedByAgentId && closeOpenRequest()),
        ...(pickingUp ? { delegation: "picking_up" as const, delegateToAgentId: null, delegateToUserId: null, delegatedAt: new Date() } : NO_DELEGATION),
      })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);

    await recordEvent(tx, {
      action: pickingUp ? "task.picked_up" : "task.claimed",
      entityType: "task",
      entityId: taskId,
      summary: pickingUp ? `picked up "${current.title}"` : `started "${current.title}"`,
      data: { goalId: current.goalId, ...(pickingUp && { fromAgentId: current.claimedByAgentId, fromUserId: current.operatorUserId }) },
    });
    return task!;
  });
});

/** A connected agent by id or name, refused when no one or several answer to it. The pipelines agent is never named. */
export async function namedAgent(ctx: Ctx, nameOrId: string, field = "the agent"): Promise<{ id: string; name: string }> {
  const connected = and(inTenant(ctx, agents), sql`${agents.authKind} <> 'system'`, liveAgent());
  const [byId] = await ctx.db.select({ id: agents.id, name: agents.name }).from(agents).where(and(connected, eq(agents.id, nameOrId)));
  if (byId) return byId;
  const named = await ctx.db
    .select({ id: agents.id, name: agents.name })
    .from(agents)
    .where(and(connected, sql`lower(${agents.name}) = lower(${nameOrId})`))
    .orderBy(asc(agents.createdAt))
    .limit(5);
  if (named.length === 0) throw notFound("connected agent named or with id", nameOrId);
  // Two agents can share a name (under different parents, say); the work must reach the one meant.
  if (named.length > 1) {
    throw invalid(`${named.length > 4 ? "Several" : named.length} connected agents are named "${nameOrId}" (${named.map((agent) => agent.id).join(", ")}). Pass ${field} as the id of the one you mean.`);
  }
  return named[0]!;
}

/** Who a handoff is for, found in this workspace: a live agent by id or name, or a member by user id or email. */
async function handoffTarget(ctx: Ctx, toAgent?: string, toPerson?: string): Promise<{ agentId: string | null; userId: string | null; name: string } | null> {
  if (toAgent) {
    const agent = await namedAgent(ctx, toAgent, "toAgent");
    return { agentId: agent.id, userId: null, name: agent.name };
  }
  if (toPerson) {
    const [person] = await ctx.db
      .select({ id: user.id, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, ctx.tenant.id), or(eq(user.id, toPerson), sql`lower(${user.email}) = lower(${toPerson})`)))
      .limit(1);
    if (!person) throw notFound("member with email or user id", toPerson);
    return { agentId: null, userId: person.id, name: person.name };
  }
  return null;
}

/** Who handed a task over before the handoff being made or called off now, as its `task.handed_off` event keeps it. */
type Hander = { agentId: string | null; userId: string | null };
const handerOf = (task: Pick<Task, "handedOffByAgentId" | "handedOffByUserId">): Hander => ({ agentId: task.handedOffByAgentId, userId: task.handedOffByUserId });

/** The hander before the latest handoff of a task, from that handoff's event; null when it kept none. */
async function handerBeforeLatestHandoff(ctx: Ctx, taskId: string): Promise<Hander | null> {
  const [latest] = await ctx.db
    .select({ data: events.data })
    .from(events)
    .where(and(inTenant(ctx, events), eq(events.entityType, "task"), eq(events.entityId, taskId), eq(events.action, "task.handed_off")))
    .orderBy(desc(events.id))
    .limit(1);
  const before = latest?.data.handedOffByBefore as Hander | undefined;
  return before && typeof before === "object" ? { agentId: before.agentId ?? null, userId: before.userId ?? null } : null;
}

/** Whoever handed the task to the actor, as a handoff target: refused when there is no one, or they can no longer take it. */
async function handBackTarget(ctx: Ctx, task: Task): Promise<{ agentId: string | null; userId: string | null; name: string }> {
  if (task.handedOffByAgentId) {
    const [agent] = await ctx.db
      .select({ id: agents.id, name: agents.name, live: sql<boolean>`(${liveAgent()})` })
      .from(agents)
      .where(and(inTenant(ctx, agents), eq(agents.id, task.handedOffByAgentId)));
    if (!agent?.live) {
      throw invalid(`${agent?.name ?? "The agent"} handed "${task.title}" over but is no longer connected. Hand it to someone with toAgent or toPerson, or complete it.`);
    }
    return { agentId: agent.id, userId: null, name: agent.name };
  }
  if (task.handedOffByUserId) {
    const [person] = await ctx.db
      .select({ id: user.id, name: user.name })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(eq(member.organizationId, ctx.tenant.id), eq(user.id, task.handedOffByUserId)));
    if (!person) throw invalid(`The person who handed "${task.title}" over is no longer in this workspace. Hand it to someone with toAgent or toPerson, or complete it.`);
    return { agentId: null, userId: person.id, name: person.name };
  }
  throw invalid(`Nobody handed "${task.title}" over, so there is no one to hand it back to. Name toAgent or toPerson, or complete it yourself.`);
}

/**
 * Hands a task on: to a named agent or person, to anyone, or back to whoever handed it over
 * (`handBack`). It stays with its operator until someone picks it up. Its operator may hand it off,
 * and so may a person or, for a task no one works on, any agent that may write. The task remembers
 * who handed it off (`handedOffBy`) until the next handoff, so the work can come back to them.
 */
export const handOffTask = service(HandOffInput, async (ctx, { taskId, toAgent, toPerson, handBack, note }): Promise<Task> => {
  assertCan(ctx, "task:write");

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (!isOpenTaskStatus(current.status)) {
      throw conflict(`"${current.title}" is already ${TASK_STATUS_META[current.status].label.toLowerCase()}. Capture a new task for follow-up work.`);
    }
    await assertNotClaimedByOther(tx, current);
    const target = handBack ? await handBackTarget(tx, current) : await handoffTarget(tx, toAgent, toPerson);
    if (target && (target.agentId ?? target.userId) === ctx.actor.id) {
      throw invalid(handBack ? `You handed "${current.title}" over yourself, so there is no one to hand it back to. Name toAgent or toPerson instead.` : "You cannot hand a task to yourself.");
    }
    if (target && ((target.agentId && target.agentId === current.claimedByAgentId) || (target.userId && target.userId === current.operatorUserId))) {
      throw invalid(`${target.name} is already working on "${current.title}".`);
    }
    // Handing off again while a handoff waits replaces it, so the hander before both is the one to keep.
    const before = current.delegation === "handing_off" ? ((await handerBeforeLatestHandoff(tx, taskId)) ?? handerOf(current)) : handerOf(current);

    const [task] = await tx.db
      .update(tasks)
      .set({
        delegation: "handing_off",
        delegateToAgentId: target?.agentId ?? null,
        delegateToUserId: target?.userId ?? null,
        delegationNote: note,
        delegatedAt: new Date(),
        handedOffByAgentId: tx.actor.type === "agent" ? tx.actor.id : null,
        handedOffByUserId: tx.actor.type === "user" ? tx.actor.id : null,
      })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);
    // The agent passing the work on keeps hearing about it until it is done (`handed_off_by_you`).
    if (tx.actor.type === "agent") {
      await tx.db
        .insert(watches)
        .values({ tenantId: tx.tenant.id, agentId: tx.actor.id, entityType: "task", entityId: taskId, reason: "handoff" })
        .onConflictDoUpdate({ target: [watches.agentId, watches.entityType, watches.entityId], set: { reason: "handoff" } });
    }
    await recordEvent(tx, {
      action: "task.handed_off",
      entityType: "task",
      entityId: taskId,
      summary: handBack ? `is handing "${current.title}" back to ${target!.name}` : `is handing off "${current.title}" to ${target?.name ?? "anyone"}`,
      data: {
        goalId: current.goalId,
        toAgentId: target?.agentId ?? null,
        toUserId: target?.userId ?? null,
        toName: target?.name ?? null,
        ...(handBack && { handBack: true }),
        ...(note && { note }),
        // Calling this handoff off restores who had handed the task over before it.
        handedOffByBefore: before,
      },
    });
    // Handing a pipeline stop back to the pipeline that handed it over finishes the stop with the note.
    if (handBack && !isPipelineActor(tx)) await onTaskFinished(tx, task!, { kind: "handed_back", note });
    // An agent passing work on; people's handoffs are counted on the page, the engine's are the run's.
    if (tx.actor.type === "agent" && !isPipelineActor(tx)) {
      await trackAfterCommit(tx, { name: "hand_off", params: { to: target?.agentId ? "agent" : target?.userId ? "person" : "anyone" } });
    }
    return task!;
  });
});

/** The same handoff from the web form, where one choice names an agent, a person, or anyone. */
export const handOffTaskByChoice = service(HandOffChoiceInput, (ctx, { to, ...rest }) =>
  handOffTask(ctx, {
    ...rest,
    ...(to.startsWith("agent:") && { toAgent: to.slice("agent:".length) }),
    ...(to.startsWith("person:") && { toPerson: to.slice("person:".length) }),
  }),
);

/** Calls a handoff off: the task stays with its operator, or with no one. */
export const cancelHandOff = service(TaskRefInput, async (ctx, { taskId }): Promise<Task> => {
  assertCan(ctx, "task:write");

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (current.delegation !== "handing_off") return current;
    await assertNotClaimedByOther(tx, current);
    // The handoff never happened, so whoever had handed the task over before it still has.
    const before = await handerBeforeLatestHandoff(tx, taskId);
    const [task] = await tx.db
      .update(tasks)
      .set({ ...NO_DELEGATION, ...(before && { handedOffByAgentId: before.agentId, handedOffByUserId: before.userId }) })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);
    await recordEvent(tx, {
      action: "task.handoff_cancelled",
      entityType: "task",
      entityId: taskId,
      summary: `called off the handoff of "${current.title}"`,
      data: { goalId: current.goalId },
    });
    return task!;
  });
});

/** An agent's session on a task, refreshed in place: one per agent, newest first. */
export const linkSession = service(LinkSessionInput, async (ctx, { taskId, session }): Promise<Task> => {
  assertCan(ctx, "task:write");
  const me = agentOnly(ctx, "Only agents link their sessions to tasks.");
  const next = sessionOf(ctx, session);

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    await assertNotClaimedByOther(tx, current);
    const [task] = await tx.db
      .update(tasks)
      .set({ agentSessions: withSession(current.agentSessions, next), ...(await settledBy(tx, current)) })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);
    // Refreshing the brief or the message is routine; only a new place to resume is news.
    if (movesSession(current.agentSessions.find((existing) => existing.agentId === me), next)) {
      await recordEvent(tx, {
        action: "task.session_linked",
        entityType: "task",
        entityId: taskId,
        summary: `linked a session to "${current.title}"`,
        data: { goalId: current.goalId, session: sessionData(next) },
      });
    }
    return task!;
  });
});

/** An agent's question for a person; the task shows as waiting on them until it is answered. */
export const requestInput = service(AskInput, async (ctx, { taskId, title, question, summary, kind, context, options, multiple, recommended, links, session }): Promise<Task> => {
  assertCan(ctx, "task:write");
  const me = agentOnly(ctx, "Only agents ask for input. People can add a note to the task instead.");
  const choices = [...new Set(options)];
  if (multiple && choices.length < 2) throw invalid("A request that takes several answers needs at least two distinct options.");
  const suggested = recommendedPositions(options, choices, recommended, multiple);
  const next = session && sessionOf(ctx, session);

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (!isOpenTaskStatus(current.status)) {
      throw conflict(`"${current.title}" is already ${TASK_STATUS_META[current.status].label.toLowerCase()}. Capture a new task for follow-up work.`);
    }
    await assertNotClaimedByOther(tx, current);
    const open = current.inputRequest;
    if (open && open.agentId !== me) {
      throw conflict(`"${current.title}" already waits on ${open.agentName}'s question. Wait until it is answered.`);
    }

    // A sub-agent asks in its own name; people also see the agent it works for.
    const parent = alias(agents, "parent");
    const [via] = await tx.db
      .select({ name: parent.name })
      .from(agents)
      .innerJoin(parent, eq(parent.id, agents.parentAgentId))
      .where(and(inTenant(tx, agents), eq(agents.id, me)));
    const inputRequest: InputRequest = {
      id: newId("q"),
      ...(via && { viaAgentName: via.name }),
      kind,
      ...(title && { title }),
      question,
      ...(summary && { summary }),
      context,
      // The pipeline engine's text embeds free-text notes and reasons, so it stays plain text.
      ...(!isPipelineActor(ctx) && { format: "markdown" as const }),
      options: choices,
      ...(multiple && { multiple: true }),
      ...(suggested.length > 0 && { recommended: suggested }),
      links: normalizeLinks(links),
      agentId: me,
      agentName: ctx.actor.name,
      askedAt: new Date().toISOString(),
    };
    // Asking again replaces the agent's own open question; the earlier one is kept as resolved.
    const inputAnswers = open ? withAnswer(current.inputAnswers, closed(open, { outcome: "resolved" })) : current.inputAnswers;
    const [task] = await tx.db
      .update(tasks)
      .set({ inputRequest, inputAnswers, ...(next && { agentSessions: withSession(current.agentSessions, next) }), ...(await settledBy(tx, current)) })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);
    await recordEvent(tx, {
      action: "task.input_requested",
      entityType: "task",
      entityId: taskId,
      summary: `${kind === "decision" ? "asked for a decision on" : "asked about"} "${current.title}": ${truncate(question, 120)}`,
      data: { goalId: current.goalId, requestId: inputRequest.id, kind, question, ...(multiple && { multiple: true }), ...(next && { session: sessionData(next) }) },
    });
    // A pipeline's person stop asks through here too, as Phean's pipelines agent.
    await trackAfterCommit(tx, { name: "decision_ask", params: { kind, with_options: choices.length > 0, is_pipeline: isPipelineActor(tx), with_title: Boolean(title), with_summary: Boolean(summary) } });
    return task!;
  });
});

/**
 * The options an agent recommends, as positions in the deduplicated `choices`, in order. `recommended`
 * counts positions in the options as the agent gave them; one at most unless several may be picked.
 */
function recommendedPositions(given: readonly string[], choices: readonly string[], recommended: number | number[] | undefined, multiple: boolean): number[] {
  if (recommended === undefined) return [];
  const positions = [recommended].flat();
  if (!positions.length) return [];
  if (!given.length) throw invalid("recommended names an option, so give options too.");
  const outside = positions.find((position) => position >= given.length);
  if (outside !== undefined) throw invalid(`recommended names option ${outside}, but there are only ${given.length} options (counted from 0).`);
  const labels = new Set(positions.map((position) => given[position]!));
  const picked = choices.flatMap((option, index) => (labels.has(option) ? [index] : []));
  if (!multiple && picked.length > 1) throw invalid("Recommend one option, or set multiple when several may be picked together.");
  return picked;
}

/** The asking agent closes its question once it has what it needed. */
export const resolveInput = service(TaskRefInput, async (ctx, { taskId }): Promise<Task> => {
  assertCan(ctx, "task:write");
  const me = agentOnly(ctx, "People mark an agent's question answered from the task in Phean.");

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    const open = current.inputRequest;
    if (!open) return current;
    if (open.agentId !== me) {
      throw conflict(`The open question on "${current.title}" is ${open.agentName}'s. Only they, or a person, can close it.`);
    }
    const [task] = await tx.db
      .update(tasks)
      .set({ inputRequest: null, inputAnswers: withAnswer(current.inputAnswers, closed(open, { outcome: "resolved" })) })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);
    await recordEvent(tx, {
      action: "task.input_resolved",
      entityType: "task",
      entityId: taskId,
      summary: `closed its question on "${current.title}"`,
      data: { goalId: current.goalId, question: open.question },
    });
    return task!;
  });
});

/**
 * A person answers an agent's question from Phean, or marks it answered in the agent's own
 * conversation. A written answer is appended to the task, where the agent reads it next time.
 */
export const answerInput = service(AnswerInput, async (ctx, { taskId, answer: written, choices, requestId }): Promise<Task> => {
  assertCan(ctx, "task:write");
  if (agentIdOf(ctx)) throw invalid("Agents close their own questions with resolve_input.");

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    const open = current.inputRequest;
    // An answer meant for one request (a notification's button) never lands on a newer one.
    if (requestId !== undefined && open?.id !== requestId) {
      throw conflict(open ? `${open.agentName} has asked something newer on "${current.title}". Open it in Phean to answer.` : `That question on "${current.title}" was already answered or closed.`);
    }
    if (!open) {
      if (!written && !choices.length) return current;
      throw conflict(`There is no open question on "${current.title}" any more.`);
    }
    return settleRequest(tx, current, open, { written, choices });
  });
});

/** Closes an open request with an answer from a person, or from a Smart Queue's orchestrator in their place. */
async function settleRequest(tx: Ctx, current: Task, open: InputRequest, { written, choices }: { written: string; choices: readonly number[] }): Promise<Task> {
  const picked = pickedOptions(open, choices);
  // Ticked options read as one answer, with anything written after them.
  const answer = picked ? [...picked, ...(written ? [written] : [])].join("; ") : written;
  const description = answer ? `${current.description}\n\n${answerNote(open, answer, tx.actor.name)}`.trim() : current.description;
  const record = closed(open, {
    outcome: answer ? "answered" : "answered_elsewhere",
    answer,
    choices: picked,
    answeredByName: tx.actor.name,
    // Without a person's id, any person may take the answer back while the agent has not collected it.
    ...(tx.actor.type === "user" && { answeredByUserId: tx.actor.id }),
  });
  const [task] = await tx.db
    .update(tasks)
    .set({ inputRequest: null, inputAnswers: withAnswer(current.inputAnswers, record), description })
    .where(tenantRow(tx, tasks, current.id))
    .returning(taskColumns);
  await recordEvent(tx, {
    action: "task.input_answered",
    entityType: "task",
    entityId: current.id,
    summary: answer ? `answered ${open.agentName} on "${current.title}"` : `marked ${open.agentName}'s question on "${current.title}" answered`,
    data: { goalId: current.goalId, agentId: open.agentId, requestId: open.id, kind: open.kind, question: open.question, answer, ...(picked && { choices: picked }) },
  });
  // A pipeline's decision moves its run on; an answer from someone the stop does not ask is refused.
  if (open.pipeline) await onRequestAnswered(tx, task!, record);
  return task!;
}

/**
 * Answers an agent's request in people's place, for the orchestrator of the Smart Queue the task is
 * on, so its work goes on. Only `planQueue` calls it, after checking what the queue's people let it
 * answer. A pipeline's approval is a person's, and an agent never answers itself.
 */
export async function answerForPeople(ctx: Ctx, { taskId, requestId, answer, mayDecide }: { taskId: string; requestId: string; answer: string; mayDecide: boolean }): Promise<Task> {
  assertCan(ctx, "task:write");
  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    const open = current.inputRequest;
    if (open?.id !== requestId) throw conflict(`That question on "${current.title}" was already answered or closed.`);
    if (open.pipeline) throw forbidden(`"${open.question}" is a pipeline's approval, which only its approvers give.`);
    if (open.agentId === tx.actor.id) throw invalid("You asked this yourself, so a person answers it.");
    if (open.kind === "decision" && !mayDecide) throw forbidden(`"${open.question}" is a decision, and this queue leaves decisions to people.`);
    return settleRequest(tx, current, open, { written: answer, choices: [] });
  });
}

/**
 * `answerInput` as the app's forms run it: the answered task, and whether this was the person's
 * first answer in this workspace, which the page reports to analytics (`decision_answer`'s
 * `first_answer`). Counted from the workspace's own `task.input_answered` events, so it never reads
 * another workspace; a person's first answer in a second workspace counts as a first there too.
 */
export const answerInputFromPage = service(AnswerInput, async (ctx, input): Promise<{ task: Task; firstAnswer: boolean }> => {
  const task = await answerInput(ctx, input);
  return { task, firstAnswer: await isFirstAnswer(ctx) };
});

/** Whether the acting person has answered exactly one request in this workspace: the one just answered. */
export async function isFirstAnswer(ctx: Ctx): Promise<boolean> {
  const answers = await ctx.db
    .select({ id: events.id })
    .from(events)
    .where(and(inTenant(ctx, events), eq(events.action, "task.input_answered"), eq(events.actorType, ctx.actor.type), eq(events.actorId, ctx.actor.id)))
    .limit(2);
  return answers.length === 1;
}

/**
 * A person sends an open request to the back of the queue, to come back to it after the others; or,
 * with `undo`, puts it back where it was. The agent's request is otherwise untouched, and it is told.
 */
export const snoozeRequest = service(SnoozeRequestInput, async (ctx, { taskId, requestId, undo }): Promise<Task> => {
  assertCan(ctx, "task:write");
  if (agentIdOf(ctx)) throw invalid("People snooze requests on the Decisions page.");

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    const open = current.inputRequest;
    if (!open || open.id !== requestId) throw conflict(`That request on "${current.title}" is no longer waiting.`);
    if (undo && !open.snoozedAt) return current;
    const request: InputRequest = { ...open, snoozedAt: new Date().toISOString() };
    if (undo) delete request.snoozedAt;
    const [task] = await tx.db.update(tasks).set({ inputRequest: request }).where(tenantRow(tx, tasks, taskId)).returning(taskColumns);
    await recordEvent(tx, {
      action: "task.input_snoozed",
      entityType: "task",
      entityId: taskId,
      summary: undo ? `brought back ${open.agentName}'s request on "${current.title}"` : `snoozed ${open.agentName}'s request on "${current.title}"`,
      data: { goalId: current.goalId, agentId: open.agentId, requestId: open.id, kind: open.kind, snoozed: !undo },
    });
    return task!;
  });
});

/** The options ticked on a request that takes several, in the order the agent gave them. */
function pickedOptions(request: InputRequest, positions: readonly number[]): string[] | undefined {
  if (!positions.length) return undefined;
  if (!request.multiple) throw invalid(`${request.agentName} asked for one answer. Pick one option, or write your answer.`);
  const wanted = new Set(positions);
  if ([...wanted].some((position) => position >= request.options.length)) throw invalid("That option is not on the request any more.");
  return request.options.filter((_, position) => wanted.has(position));
}

/** The note `answerInput` appends to the description, so taking the answer back can remove it. */
function answerNote(request: InputRequest, answer: string, by: string): string {
  return `${request.kind === "decision" ? "Decision asked by" : "Question from"} ${request.agentName}: ${request.question}\nAnswer from ${by}: ${answer}`;
}

/**
 * A person takes back the answer they just gave (Undo), while the asking agent has not collected
 * it: the question opens again exactly as it was asked, and the note on the task goes. Once the
 * agent has the answer it is too late; the person answers again in the agent's conversation.
 */
export const retractAnswer = service(RetractAnswerInput, async (ctx, { taskId, requestId }): Promise<Task> => {
  assertCan(ctx, "task:write");
  if (agentIdOf(ctx)) throw invalid("Only the person who answered can take an answer back.");

  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    const record = current.inputAnswers.find((entry) => entry.id === requestId);
    if (!record || !DELIVERED_OUTCOMES.includes(record.outcome)) throw notFound("answer", requestId);
    // Only the person who answered takes it back. Answers recorded before Phean kept who gave them are anyone's.
    if (record.answeredByUserId && record.answeredByUserId !== ctx.actor.id) {
      throw forbidden(`Only ${record.answeredByName ?? "the person who answered"} can take that answer back.`);
    }
    if (record.collected) throw conflict(`${record.agentName} already has that answer. Tell them in their conversation if it changed.`);

    if (current.inputRequest) throw conflict(`"${current.title}" has a newer question open, so the earlier answer stays.`);
    if (!isOpenTaskStatus(current.status)) throw conflict(`"${current.title}" has moved on, so its question stays answered.`);

    const { answer, answeredByName } = record;
    const request: InputRequest = {
      id: record.id,
      kind: record.kind,
      ...(record.title && { title: record.title }),
      question: record.question,
      ...(record.summary && { summary: record.summary }),
      context: record.context,
      ...(record.format && { format: record.format }),
      options: record.options,
      ...(record.multiple && { multiple: true }),
      ...(record.recommended && record.recommended.length > 0 && { recommended: record.recommended }),
      ...(record.viaAgentName && { viaAgentName: record.viaAgentName }),
      links: record.links,
      agentId: record.agentId,
      agentName: record.agentName,
      askedAt: record.askedAt,
    };
    const note = answer ? answerNote(request, answer, answeredByName ?? "") : "";
    const description = note && current.description.endsWith(note) ? current.description.slice(0, -note.length).trimEnd() : current.description;
    const [task] = await tx.db
      .update(tasks)
      .set({ inputRequest: request, inputAnswers: current.inputAnswers.filter((entry) => entry !== record), description })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);
    await recordEvent(tx, {
      action: "task.input_retracted",
      entityType: "task",
      entityId: taskId,
      summary: `took back the answer to ${request.agentName} on "${current.title}"`,
      data: { goalId: current.goalId, agentId: request.agentId, requestId: request.id, kind: request.kind, question: request.question },
    });
    return task!;
  });
});

/**
 * Files a finished (done or dropped) task away: off the board's Done lane and agents' default task
 * list, but kept with its history, so goal progress, charts and search still count it. Reopening
 * the task, or `unarchiveTask`, brings it back.
 */
export const archiveTask = service(TaskRefInput, async (ctx, { taskId }): Promise<Task> => {
  assertCan(ctx, "task:write");
  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (isOpenTaskStatus(current.status)) throw conflict(`"${current.title}" is still open. Only done or dropped tasks are archived.`);
    if (current.archivedAt) return current;
    const [task] = await tx.db.update(tasks).set({ archivedAt: new Date() }).where(tenantRow(tx, tasks, taskId)).returning(taskColumns);
    await recordEvent(tx, { action: "task.archived", entityType: "task", entityId: taskId, summary: `archived "${current.title}"`, data: { goalId: current.goalId } });
    return task!;
  });
});

export const unarchiveTask = service(TaskRefInput, async (ctx, { taskId }): Promise<Task> => {
  assertCan(ctx, "task:write");
  return inTransaction(ctx, async (tx) => {
    const current = await findTask(tx, taskId, { lock: true });
    if (!current.archivedAt) return current;
    const [task] = await tx.db.update(tasks).set({ archivedAt: null }).where(tenantRow(tx, tasks, taskId)).returning(taskColumns);
    await recordEvent(tx, { action: "task.unarchived", entityType: "task", entityId: taskId, summary: `unarchived "${current.title}"`, data: { goalId: current.goalId } });
    return task!;
  });
});

/** Archives every done task in the workspace at once: the board's Done lane, cleared. */
export const archiveDoneTasks = service(Empty, async (ctx): Promise<{ archived: number }> => {
  assertCan(ctx, "task:write");
  return inTransaction(ctx, async (tx) => {
    const archived = await tx.db
      .update(tasks)
      .set({ archivedAt: new Date() })
      .where(and(inTenant(tx, tasks), eq(tasks.status, "done"), isNull(tasks.archivedAt)))
      .returning({ id: tasks.id, title: tasks.title, goalId: tasks.goalId });
    await recordEvents(
      tx,
      archived.map((task) => ({ action: "task.archived", entityType: "task", entityId: task.id, summary: `archived "${task.title}"`, data: { goalId: task.goalId } })),
    );
    return { archived: archived.length };
  });
});

/** The operator lets a task go, with a note for whoever takes it next; it waits, returned, for a new operator. */
export const releaseTask = service(ReleaseTaskInput, async (ctx, { taskId, note, usage }): Promise<Task> => {
  assertCan(ctx, "task:write");
  const current = await findTask(ctx, taskId);
  if (!current.claimedByAgentId && !current.operatorUserId) return current;
  await assertNotClaimedByOther(ctx, current);
  return letGo(ctx, current, note, usage);
});

/** Leaves a task without an operator, marked "returned" with the note, for whoever takes it next. */
async function letGo(ctx: Ctx, current: Task, note: string, usage?: Usage): Promise<Task> {
  return inTransaction(ctx, async (tx) => {
    const [task] = await tx.db
      .update(tasks)
      .set({
        ...NO_OPERATOR,
        ...closeOpenRequest(),
        status: current.status === "in_progress" ? "todo" : current.status,
        stage: current.status === "in_progress" ? null : current.stage,
        ...NO_DELEGATION,
        delegation: "returned",
        delegationNote: note,
        delegatedAt: new Date(),
      })
      .where(tenantRow(tx, tasks, current.id))
      .returning(taskColumns);
    if (usage) await recordUsage(tx, current.id, usage);
    await recordEvent(tx, {
      action: "task.released",
      entityType: "task",
      entityId: current.id,
      summary: `released "${current.title}"${await forWhom(tx, current)}`,
      data: { goalId: current.goalId, fromAgentId: current.claimedByAgentId, fromUserId: current.operatorUserId, ...(note && { note }) },
    });
    // A pipeline stop its operator lets go of has failed: its failure rule says what next.
    if (!isPipelineActor(tx)) await onTaskFinished(tx, task!, { kind: "released", note });
    return task!;
  });
}

/**
 * Takes a task back from `holderId`, the worker holding it, for the Smart Queue it is on; nothing
 * happens, and it returns null, when that worker finished it or let it go in the meantime.
 * Only `planQueue` and the queue engine call it, after checking that the task went quiet, waits on
 * a question or lost its worker; everyone else goes through `releaseTask`, which refuses another operator's work.
 */
export async function takeBackTask(ctx: Ctx, taskId: string, holderId: string, note: string): Promise<Task | null> {
  assertCan(ctx, "task:write");
  const task = await findTask(ctx, taskId, { lock: true });
  const holder = task.claimedByAgentId ?? (task.delegation === "handing_off" ? task.delegateToAgentId : null);
  return isOpenTaskStatus(task.status) && holder === holderId ? letGo(ctx, task, note) : null;
}

/**
 * A person hands every open claim one agent and its sub-agents hold (`from`) to another of their
 * agents (`to`), as when a client reconnected under the wrong agent. Each task keeps its status,
 * stage, sessions and history; only its operator changes, so the one-operator rule holds. A handoff
 * under way stays under way, except one meant for `to`, which `to` has now picked up. An open
 * question, and any answer not yet collected, that `from`'s family asked goes with the work, so
 * `collect_answers` delivers it to `to`; nothing is closed, since the run goes on. `to` follows each
 * task from now on, so it hears of later changes like any task it claimed. Open work `from`'s family
 * handed off is `to`'s to hear about and take back: `to` follows it as a handoff, and a hand-back
 * goes to `to`. Earlier followers, the agent that handed the work to `from` among them, keep hearing.
 */
export const transferClaims = service(TransferClaimsInput, async (ctx, { fromAgentId, toAgentId }): Promise<{ moved: Task[] }> => {
  const { from, to } = await assertCanTransferClaims(ctx, fromAgentId, toAgentId);

  return inTransaction(ctx, async (tx) => {
    const family = await tx.db
      .select({ id: agents.id, name: agents.name })
      .from(agents)
      .where(and(inTenant(tx, agents), or(eq(agents.id, from.id), eq(agents.parentAgentId, from.id))));
    const familyIds = new Set(family.map((agent) => agent.id));
    // Locked until the move commits, so a concurrent claim, release or completion waits for it.
    const held = await tx.db
      .select(taskColumns)
      .from(tasks)
      .where(and(inTenant(tx, tasks), inArray(tasks.claimedByAgentId, [...familyIds]), isOpenTask))
      .orderBy(asc(tasks.createdAt))
      .for("update");

    // A question the family asked is `to`'s now: it gets the answer, and `to` is top-level, so no "via".
    const asTo = <R extends InputRequest>(request: R): R => {
      const moved = { ...request, agentId: to.id, agentName: to.name };
      delete moved.viaAgentName;
      return moved;
    };
    const moved: Task[] = [];
    for (const current of held) {
      const open = current.inputRequest;
      const inputRequest = open && familyIds.has(open.agentId) ? asTo(open) : open;
      const inputAnswers = current.inputAnswers.map((entry) => (entry.collected || !familyIds.has(entry.agentId) ? entry : asTo(entry)));
      // A handoff meant for `to` is one it has now taken; any other stays under way.
      const pickedUp = current.delegation === "handing_off" && current.delegateToAgentId === to.id;
      const [task] = await tx.db
        .update(tasks)
        .set({
          claimedByAgentId: to.id,
          operatorUserId: null,
          inputRequest,
          inputAnswers,
          ...(pickedUp && { delegation: "picking_up" as const, delegateToAgentId: null, delegateToUserId: null, delegatedAt: new Date() }),
        })
        .where(tenantRow(tx, tasks, current.id))
        .returning(taskColumns);
      moved.push(task!);
    }
    if (moved.length) {
      await tx.db
        .insert(watches)
        .values(moved.map((task) => ({ tenantId: tx.tenant.id, agentId: to.id, entityType: "task" as const, entityId: task.id, reason: "auto" as const })))
        // A follow `to` already has (a handoff's, say) is never downgraded.
        .onConflictDoNothing();
    }
    // Open work the family handed off comes back to `to` now, and `to` hears how it goes.
    const handedOff = await tx.db
      .update(tasks)
      .set({ handedOffByAgentId: to.id })
      .where(and(inTenant(tx, tasks), inArray(tasks.handedOffByAgentId, [...familyIds]), isOpenTask))
      .returning({ id: tasks.id, title: tasks.title, goalId: tasks.goalId });
    if (handedOff.length) {
      await tx.db
        .insert(watches)
        .values(handedOff.map((task) => ({ tenantId: tx.tenant.id, agentId: to.id, entityType: "task" as const, entityId: task.id, reason: "handoff" as const })))
        .onConflictDoUpdate({ target: [watches.agentId, watches.entityType, watches.entityId], set: { reason: "handoff" } });
    }
    const nameOf = (id: string | null) => family.find((agent) => agent.id === id)?.name ?? from.name;
    const movedIds = new Set(moved.map((task) => task.id));
    await recordEvents(tx, [
      ...held.map((current) => ({
        action: "task.claim_transferred" as const,
        entityType: "task" as const,
        entityId: current.id,
        summary: `handed "${current.title}" from ${nameOf(current.claimedByAgentId)} to ${to.name}`,
        data: { goalId: current.goalId, fromAgentId: current.claimedByAgentId, toAgentId: to.id, toName: to.name },
      })),
      // A task handed off and now worked on by someone else changes only who it comes back to.
      ...handedOff
        .filter((task) => !movedIds.has(task.id))
        .map((task) => ({
          action: "task.updated" as const,
          entityType: "task" as const,
          entityId: task.id,
          summary: `moved the handoff of "${task.title}" to ${to.name}, who takes it back when it is done`,
          data: { changed: ["handedOffByAgentId"], goalId: task.goalId },
        })),
    ]);
    return { moved };
  });
});

export const completeTask = service(CompleteTaskInput, async (ctx, { taskId, note, usage }): Promise<Task> => {
  assertCan(ctx, "task:write");
  const current = await findTask(ctx, taskId);
  if (current.status === "done") return current;
  await assertNotClaimedByOther(ctx, current);

  const description = note
    ? `${current.description}\n\nCompletion note (${ctx.actor.name}): ${note}`.trim()
    : current.description;

  return inTransaction(ctx, async (tx) => {
    const [task] = await tx.db
      .update(tasks)
      .set({ status: "done", stage: null, completedAt: new Date(), ...NO_OPERATOR, ...NO_DELEGATION, ...closeOpenRequest(), description })
      .where(tenantRow(tx, tasks, taskId))
      .returning(taskColumns);
    if (usage) await recordUsage(tx, taskId, usage);
    await recordEvent(tx, {
      action: "task.completed",
      entityType: "task",
      entityId: taskId,
      summary: `completed "${current.title}"${await forWhom(tx, current)}`,
      data: { goalId: current.goalId, note, ...onBehalfOf(ctx, current) },
    });
    // The result of a pipeline stop goes to the next one.
    if (!isPipelineActor(tx)) await onTaskFinished(tx, task!, { kind: "completed", note });
    return task!;
  });
});

export const assignTasksToGoal = service(AssignTasksInput, async (ctx, { taskIds, goalId }): Promise<Task[]> => {
  assertCan(ctx, "task:write");
  const goal = await findGoal(ctx, goalId);
  const ids = [...new Set(taskIds)];

  return inTransaction(ctx, async (tx) => {
    const updated = await tx.db
      .update(tasks)
      .set({
        goalId,
        // Filing an untriaged task under a goal is the triage step: inbox becomes todo.
        status: sql`case when ${tasks.status} = 'inbox' then 'todo'::task_status else ${tasks.status} end`,
      })
      .where(and(inTenant(tx, tasks), inArray(tasks.id, ids)))
      .returning(taskColumns);

    const missing = ids.find((id) => !updated.some((task) => task.id === id));
    if (missing) throw notFound("task", missing);

    await recordEvents(
      tx,
      updated.map((task) => ({
        action: "task.assigned" as const,
        entityType: "task" as const,
        entityId: task.id,
        summary: `filed "${task.title}" under "${goal.title}"`,
        data: { goalId },
      })),
    );
    return updated;
  });
});

export const listTasks = service(ListTasksInput, async (ctx, input): Promise<TaskView[]> => {
  assertCan(ctx, "workspace:read");
  const claimed = {
    any: undefined,
    mine: ctx.actor.type === "agent" ? eq(tasks.claimedByAgentId, ctx.actor.id) : eq(tasks.operatorUserId, ctx.actor.id),
    unclaimed: and(isNull(tasks.claimedByAgentId), isNull(tasks.operatorUserId)),
    handed_to_me: handedTo(ctx),
    // Tasks this agent or its sub-agents handed off, wherever they went since: picked up, updated, done.
    handed_off_by_me:
      ctx.actor.type === "agent"
        ? sql`exists (select 1 from ${watches} where ${watches.tenantId} = ${tasks.tenantId} and ${watches.entityType} = 'task' and ${watches.entityId} = ${tasks.id} and ${watches.reason} = 'handoff'
            and (${watches.agentId} = ${ctx.actor.id} or ${watches.agentId} in (select ${agents.id} from ${agents} where ${agents.tenantId} = ${tasks.tenantId} and ${agents.parentAgentId} = ${ctx.actor.id})))`
        : sql`false`,
  }[input.claimed];
  const due = { any: undefined, overdue: isOverdue, next_7_days: isDueWithinWeek }[input.due];

  return selectTaskViews(
    ctx,
    and(
      input.status ? eq(tasks.status, input.status) : undefined,
      input.goalId ? eq(tasks.goalId, input.goalId) : undefined,
      input.parentTaskId ? eq(tasks.parentTaskId, input.parentTaskId) : undefined,
      input.priority ? eq(tasks.priority, input.priority) : undefined,
      input.includeArchived ? undefined : isNull(tasks.archivedAt),
      claimed,
      due,
    ),
  )
    .orderBy(...byUrgency)
    .limit(input.limit);
});

/**
 * Open tasks in a handover, for the overview: the ones being handed to the viewer (by name, or to
 * anyone) first, then the longest waiting.
 */
export const listHandoffs = service(Empty, async (ctx): Promise<TaskView[]> => {
  assertCan(ctx, "workspace:read");
  return selectTaskViews(ctx, and(isOpenTask, isNotNull(tasks.delegation), isNull(tasks.archivedAt)))
    .orderBy(sql`case when ${handedTo(ctx)} then 0 else 1 end`, asc(tasks.delegatedAt))
    .limit(20);
});

/** Every task filed under a goal, not dropped and not archived, most urgent first: what the Goals page peeks into. */
export const listGoalTasks = service(ListGoalTasksInput, async (ctx): Promise<TaskView[]> => {
  assertCan(ctx, "workspace:read");
  return selectTaskViews(ctx, and(isNotNull(tasks.goalId), isNull(tasks.archivedAt), sql`${tasks.status} <> 'dropped'`)).orderBy(...byUrgency);
});

export const suggestNextActions = service(NextActionsInput, async (ctx, { limit }): Promise<TaskView[]> => {
  assertCan(ctx, "workspace:read");
  const me = agentIdOf(ctx);
  return selectTaskViews(
    ctx,
    and(
      inArray(tasks.status, ["todo", "in_progress"]),
      // Agents should not be steered toward work another operator holds, or work waiting on a person,
      // unless it is being handed to them.
      me
        ? and(
            isNull(tasks.inputRequest),
            or(and(isNull(tasks.claimedByAgentId), isNull(tasks.operatorUserId), sql`${tasks.delegation} is distinct from 'handing_off'`), eq(tasks.claimedByAgentId, me), handedTo(ctx)),
          )
        : undefined,
    ),
  )
    // Work handed to the agent comes first: someone is waiting for it to be picked up.
    .orderBy(...(me ? [sql`case when ${handedTo(ctx)} then 0 else 1 end`] : []), ...byUrgency)
    .limit(limit);
});

/** Ready work no agent holds, asks about or is passing on (Handoffs has that): what a person, or the next free agent, could start. */
export const listUpNext = service(NextActionsInput, async (ctx, { limit }): Promise<TaskView[]> => {
  assertCan(ctx, "workspace:read");
  return selectTaskViews(
    ctx,
    and(eq(tasks.status, "todo"), isNull(tasks.claimedByAgentId), isNull(tasks.inputRequest), isNull(tasks.delegation)),
  )
    .orderBy(...byUrgency)
    .limit(limit);
});

/** A person's answer to an agent's question or decision, as the asking agent collects it. */
export interface CollectedAnswer {
  taskId: string;
  taskTitle: string;
  requestId: string;
  kind: InputAnswer["kind"];
  /** The request's headline, when the agent gave one: quote it when you report what was decided. */
  title?: string;
  question: string;
  outcome: InputAnswer["outcome"];
  /** Empty when the person said they answered elsewhere (in your conversation, say). */
  answer: string;
  /** The option the answer picks, if it picks exactly one. */
  chosenOption: string | null;
  /** Every option the answer picks: several on a request that takes several, else at most one. */
  chosenOptions: string[];
  answeredByName: string | null;
  answeredAt: string;
}

const uncollectedBy = (agentId: string) => sql`${tasks.inputAnswers} @> ${JSON.stringify([{ agentId, collected: false }])}::jsonb`;

/**
 * Answers people gave to the acting agent's questions since it last collected, oldest first. Each
 * is marked collected, so it is delivered exactly once, whichever of the agent's sessions asks.
 */
export const collectAnswers = service(CollectAnswersInput, async (ctx, { taskIds }): Promise<CollectedAnswer[]> => {
  assertCan(ctx, "task:write");
  const me = agentOnly(ctx, "Only agents collect answers. People see them on the Decisions page.");

  return inTransaction(ctx, async (tx) => {
    const rows = await tx.db
      .select(taskColumns)
      .from(tasks)
      .where(and(inTenant(tx, tasks), uncollectedBy(me), taskIds?.length ? inArray(tasks.id, taskIds) : undefined))
      .for("update");

    const collected: CollectedAnswer[] = [];
    for (const row of rows) {
      const inputAnswers = row.inputAnswers.map((entry) => {
        if (entry.agentId !== me || entry.collected) return entry;
        collected.push({
          taskId: row.id,
          taskTitle: row.title,
          requestId: entry.id,
          kind: entry.kind,
          ...(entry.title && { title: entry.title }),
          question: entry.question,
          outcome: entry.outcome,
          answer: entry.answer,
          chosenOption: entry.choices ? (entry.choices.length === 1 ? entry.choices[0]! : null) : entry.answer ? chosenOption(entry, entry.answer) : null,
          chosenOptions: chosenOptions(entry),
          answeredByName: entry.answeredByName,
          answeredAt: entry.closedAt,
        });
        return { ...entry, collected: true };
      });
      await tx.db.update(tasks).set({ inputAnswers }).where(tenantRow(tx, tasks, row.id));
    }
    return collected.sort((a, b) => a.answeredAt.localeCompare(b.answeredAt));
  });
});

/** How often a waiting agent checks for answers. */
export const ANSWER_POLL_MS = 1500;

export interface WaitResult {
  answers: CollectedAnswer[];
  timedOut: boolean;
  /** Questions of yours still open, on these tasks if you named them. */
  stillOpen: number;
}

/**
 * Blocks until a person answers one of the acting agent's questions (on `taskIds`, if given), then
 * collects and returns the answers. Polls the database, so an answer given on any instance of the
 * web app wakes it. Returns `timedOut` with nothing collected when the wait runs out.
 */
export const waitForAnswers = service(WaitForAnswersInput, async (ctx, { taskIds, timeoutSeconds }): Promise<WaitResult> => {
  const me = agentOnly(ctx, "Only agents wait for answers.");
  const deadline = Date.now() + timeoutSeconds * 1000;
  const stillOpen = async () => {
    const [row] = await ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(tasks)
      .where(
        and(
          inTenant(ctx, tasks),
          isAwaitingInput,
          sql`${tasks.inputRequest}->>'agentId' = ${me}`,
          taskIds?.length ? inArray(tasks.id, taskIds) : undefined,
        ),
      );
    return row?.n ?? 0;
  };

  for (;;) {
    const answers = await collectAnswers(ctx, { taskIds });
    if (answers.length) return { answers, timedOut: false, stillOpen: await stillOpen() };
    const left = deadline - Date.now();
    if (left <= 0) return { answers: [], timedOut: true, stillOpen: await stillOpen() };
    await new Promise((resolve) => setTimeout(resolve, Math.min(ANSWER_POLL_MS, left)));
  }
});

/** A closed question or decision, with the task it was asked on. */
export interface DecisionRecord {
  task: Pick<TaskView, "id" | "title" | "status" | "goalId" | "goalTitle" | "agentSessions">;
  request: InputAnswer;
}

export interface Decisions {
  /** Waiting on a person, longest waiting first. */
  open: TaskView[];
  /** Answered or closed, newest first. */
  closed: DecisionRecord[];
}

/** Everything agents asked people to decide or answer: what still waits, and what was settled. */
/** The task holding one question or decision, open or already answered: what a link to the request shows. */
export const findRequest = service(RequestRefInput, async (ctx, { requestId }): Promise<{ task: TaskView; record: DecisionRecord | null }> => {
  assertCan(ctx, "workspace:read");
  const [task] = await selectTaskViews(
    ctx,
    sql`(${tasks.inputRequest}->>'id' = ${requestId} or ${tasks.inputAnswers} @> ${JSON.stringify([{ id: requestId }])}::jsonb)`,
  ).limit(1);
  if (!task) throw notFound("question or decision", requestId);
  if (task.inputRequest?.id === requestId) return { task, record: null };
  const request = task.inputAnswers.find((answer) => answer.id === requestId)!;
  const { id, title, status, goalId, goalTitle, agentSessions } = task;
  return { task, record: { task: { id, title, status, goalId, goalTitle, agentSessions }, request } };
});

export const listDecisions = service(DecisionsInput, async (ctx, { limit }): Promise<Decisions> => {
  assertCan(ctx, "workspace:read");
  const [open, withHistory] = await Promise.all([
    selectTaskViews(ctx, isAwaitingInput).orderBy(requestQueueOrder),
    selectTaskViews(ctx, sql`jsonb_array_length(${tasks.inputAnswers}) > 0`),
  ]);
  const closedRecords = withHistory
    .flatMap(({ id, title, status, goalId, goalTitle, agentSessions, inputAnswers }) =>
      inputAnswers.map((request) => ({ task: { id, title, status, goalId, goalTitle, agentSessions }, request })),
    )
    .sort((a, b) => b.request.closedAt.localeCompare(a.request.closedAt))
    .slice(0, limit);
  return { open, closed: closedRecords };
});

export interface TaskDetail {
  task: TaskView;
  /** The task it is a step of, if any. */
  parent: Pick<Task, "id" | "title" | "status"> | null;
  subtasks: TaskView[];
  activity: Activity[];
  /** The reported conversations it came from or is about, among those the reader may see (the Messages page). */
  conversations: Awaited<ReturnType<typeof conversationsLinkedTo>>;
}

/** One task with everything on it: links, sessions, open and answered questions, subtasks, history. */
export const getTask = service(TaskRefInput, async (ctx, { taskId }): Promise<TaskDetail> => {
  assertCan(ctx, "workspace:read");
  const [task] = await selectTaskViews(ctx, eq(tasks.id, taskId));
  if (!task) throw notFound("task", taskId);
  const [parent, subtasks, activity, conversations] = await Promise.all([
    task.parentTaskId ? findTask(ctx, task.parentTaskId).then(({ id, title, status }) => ({ id, title, status })) : null,
    selectTaskViews(ctx, eq(tasks.parentTaskId, task.id)).orderBy(asc(tasks.createdAt)),
    taskActivity(ctx, task.id),
    COMMS_ENABLED ? conversationsLinkedTo(ctx, "task", task.id) : [],
  ]);
  return { task, parent, subtasks, activity, conversations };
});

import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { publicColumns } from "@byo/core/db";

import { DAY_MS } from "@/lib/dates";
import { dueRecords, RECORD_KIND_META, RECORD_KINDS, RECORD_LIMITS, RECORD_REASON, type LessonAudience, type RecordBodies, type RecordContent, type RecordKind } from "@/lib/goal-records";
import type { ProgressPoint } from "@/lib/goal-journey";
import type { PassCounts } from "@/lib/queues";

import { newId } from "../db/ids";
import { events, queueItems, queueLessons, queueMessages, queuePasses, queueRecords, queues, queueWorkers, type QueueMessageRow, type QueueRecordRow, type QueueRow } from "../db/schema";
import { createdByFields, inTenant, inTransaction, tenantRow, type Ctx } from "./context";
import { conflict, forbidden, invalid, notFound } from "./errors";
import { recordEvent } from "./events";
import { assertCan, can } from "./policy";
import { agentsById, findQueue, plansQueue, recordTimes, rootOf, type Agents } from "./queue-engine";
import { RECORD_PROMPTS } from "./queue-prompts";
import { LessonRefInput, ListRecordsInput, ProgressInput, QueueMessageInput, RetroInput, StatusInput, WriteRecordInput } from "./schemas";
import { service } from "./service";
import { spendByAgent } from "./usage-reports";

/**
 * How a goal's orchestrator steps back from planning, and talks with its people
 * (docs/queues/REVIEWS.md): the status, retro and strategy it writes, the lessons a retro applies,
 * and the goal's chat. A goal here is a `queue`. When one is due is `lib/goal-records.ts`'s call,
 * and asking for it the engine's.
 */

export type GoalRecord = Omit<QueueRecordRow, "tenantId" | "queueId" | "kind" | "body"> & RecordContent;

export interface LessonView {
  id: string;
  audience: LessonAudience;
  agentId: string | null;
  /** The worker's name, for one worker's lesson. */
  agentName: string | null;
  text: string;
  because: string;
  createdAt: Date;
}

export interface ChatMessage {
  id: string;
  from: "person" | "orchestrator";
  authorName: string;
  text: string;
  /** Whether its author could change the goal then. From someone who could not, it is a request to weigh. */
  mayChange: boolean;
  createdAt: Date;
}

/** What an orchestrator reads at the start of each run beside the plan, and people see on the goal's page. */
export interface ReviewsView {
  /** The latest of each kind. */
  records: { [Kind in RecordKind]: Extract<GoalRecord, { kind: Kind }> | null };
  lessons: LessonView[];
  /** Lessons a person took off lately: not to be brought back. */
  lessonsTakenOff: { text: string; byName: string | null; at: Date }[];
  /** The latest messages, oldest first. */
  chat: ChatMessage[];
  /** For the orchestrator: the reviews due now, and how to write each. */
  owed: { kind: RecordKind; how: string }[];
}

const recordColumns = publicColumns(queueRecords, ["tenantId", "queueId"]);
const asRecord = (row: Omit<QueueRecordRow, "tenantId" | "queueId">) => row as GoalRecord;

const ofQueue = (ctx: Ctx, table: typeof queueRecords | typeof queueLessons | typeof queueMessages, queueId: string) => and(inTenant(ctx, table), eq(table.queueId, queueId));

async function activeLessons(ctx: Ctx, queueId: string, agents: Agents): Promise<LessonView[]> {
  const rows = await ctx.db.select().from(queueLessons).where(and(ofQueue(ctx, queueLessons, queueId), isNull(queueLessons.endedAt))).orderBy(asc(queueLessons.createdAt), asc(queueLessons.id));
  return rows.map(({ id, audience, agentId, text, because, createdAt }) => ({ id, audience, agentId, agentName: agentId && (agents.get(agentId)?.name ?? null), text, because, createdAt }));
}

const chatView = (row: QueueMessageRow): ChatMessage => ({
  id: row.id,
  from: row.createdByType === "user" ? "person" : "orchestrator",
  authorName: row.createdByName,
  text: row.text,
  mayChange: row.mayChange,
  createdAt: row.createdAt,
});

/** The latest reviews, lessons and chat of a goal, for its page and its orchestrator. */
export async function describeReviews(ctx: Ctx, queue: QueueRow, agents: Agents, { planner, now }: { planner: boolean; now: Date }): Promise<ReviewsView> {
  const [latest, lessons, takenOff, messages] = await Promise.all([
    ctx.db.selectDistinctOn([queueRecords.kind], recordColumns).from(queueRecords).where(ofQueue(ctx, queueRecords, queue.id)).orderBy(queueRecords.kind, desc(queueRecords.createdAt), desc(queueRecords.id)),
    activeLessons(ctx, queue.id, agents),
    ctx.db
      .select({ text: queueLessons.text, byName: queueLessons.endedByName, at: queueLessons.endedAt })
      .from(queueLessons)
      .where(and(ofQueue(ctx, queueLessons, queue.id), eq(queueLessons.endedByType, "user"), isNotNull(queueLessons.endedAt)))
      .orderBy(desc(queueLessons.endedAt))
      .limit(20),
    ctx.db.select().from(queueMessages).where(ofQueue(ctx, queueMessages, queue.id)).orderBy(desc(queueMessages.createdAt), desc(queueMessages.id)).limit(RECORD_LIMITS.chat),
  ]);
  const latestOf = (kind: RecordKind) => latest.find((row) => row.kind === kind) ?? null;
  const last = Object.fromEntries(latest.map((row) => [row.kind, row.createdAt]));
  const due = planner && queue.status === "active" ? dueRecords({ every: recordTimes(queue).every, last, lastPlannedAt: queue.lastPlannedAt, createdAt: queue.createdAt }, now) : [];
  // The pass this reading leads to is a run too, so its status is owed before it is late.
  const owed = planner && queue.status === "active" && queue.statusEvery === "every_run" && !due.includes("status") ? (["status", ...due] as const) : due;
  return {
    records: Object.fromEntries(RECORD_KINDS.map((kind) => [kind, latestOf(kind)])) as ReviewsView["records"],
    lessons,
    lessonsTakenOff: takenOff.map((row) => ({ ...row, at: row.at! })),
    chat: messages.reverse().map(chatView),
    owed: owed.map((kind) => ({ kind, how: RECORD_PROMPTS[kind] })),
  };
}

/** What retros taught a worker and the whole team, to go with a task. A sub-agent has its parent's too. */
export async function lessonsForWorker(ctx: Ctx, queueId: string, agents: Agents, agentId: string): Promise<string[]> {
  const family = [agentId, rootOf(agents, agentId)];
  return (await activeLessons(ctx, queueId, agents)).filter((lesson) => lesson.audience === "team" || (lesson.agentId !== null && family.includes(lesson.agentId))).map((lesson) => lesson.text);
}

async function insertRecord<Kind extends RecordKind>(ctx: Ctx, queue: QueueRow, record: { id: string; kind: Kind; headline: string; body: RecordBodies[Kind] }, now: Date): Promise<void> {
  await ctx.db.insert(queueRecords).values({ ...record, tenantId: ctx.tenant.id, queueId: queue.id, agentId: ctx.actor.id, agentName: ctx.actor.name, createdAt: now });
}

/** Keeps a status. The caller holds the queue. */
export async function saveStatus(ctx: Ctx, queue: QueueRow, { headline, ...body }: z.output<typeof StatusInput>, now: Date): Promise<string> {
  const id = newId("qr");
  await insertRecord(ctx, queue, { id, kind: "status", headline, body }, now);
  return id;
}

/** Keeps a retro and applies its lessons: what it drops first, so a full audience can make room. */
async function saveRetro(ctx: Ctx, queue: QueueRow, { headline, scores, lessons, dropLessons, ...rest }: z.output<typeof RetroInput>, now: Date): Promise<string> {
  const id = newId("qr");
  const agents = await agentsById(ctx);
  const pool = (await ctx.db.select({ agentId: queueWorkers.agentId }).from(queueWorkers).where(and(inTenant(ctx, queueWorkers), eq(queueWorkers.queueId, queue.id)))).map((row) => row.agentId);
  /** A worker of the pool, by id or name; one that is no longer connected can still be scored. */
  const workerOf = (ref: string): { agentId: string; name: string } => {
    const named = pool.filter((agentId) => agentId === ref || agents.get(agentId)?.name.toLowerCase() === ref.toLowerCase());
    if (named.length > 1) throw invalid(`${named.length} workers are named "${ref}". Pass the id of the one you mean.`);
    if (!named[0]) throw notFound("worker", ref);
    return { agentId: named[0], name: agents.get(named[0])?.name ?? "A former agent" };
  };
  const workers = scores.workers.map(({ agent, ...score }) => ({ ...score, ...workerOf(agent) }));
  if (new Set(workers.map((worker) => worker.agentId)).size !== workers.length) throw invalid("Score each worker once.");

  const active = new Map((await activeLessons(ctx, queue.id, agents)).map((lesson) => [lesson.id, lesson]));
  const dropped: RecordBodies["retro"]["dropped"] = [];
  for (const { lessonId, reason } of dropLessons) {
    const lesson = active.get(lessonId);
    if (!lesson) throw notFound("active lesson", lessonId);
    active.delete(lessonId);
    dropped.push({ lessonId, text: lesson.text, reason });
  }
  const added = lessons.map(({ for: who, text, because }) => {
    const audience: LessonAudience = who === "orchestrator" || who === "team" ? who : "worker";
    const worker = audience === "worker" ? workerOf(who) : null;
    return { lessonId: newId("ql"), audience, agentId: worker?.agentId ?? null, name: worker?.name ?? null, text, because };
  });
  const audienceOf = (lesson: { audience: LessonAudience; agentId: string | null }) => lesson.agentId ?? lesson.audience;
  for (const lesson of added) {
    const n = [...active.values(), ...added].filter((other) => audienceOf(other) === audienceOf(lesson)).length;
    if (n > RECORD_LIMITS.lessonsPerAudience) throw conflict(`At most ${RECORD_LIMITS.lessonsPerAudience} lessons are active for ${lesson.name ?? (lesson.audience === "team" ? "the team" : "you")}. Drop or merge some with dropLessons.`);
  }

  await insertRecord(ctx, queue, { id, kind: "retro", headline, body: { ...rest, scores: { ...scores, workers }, added: added.map(({ agentId: _agentId, ...lesson }) => (void _agentId, lesson)), dropped } }, now);
  for (const { lessonId, reason } of dropped) {
    await ctx.db.update(queueLessons).set({ endedAt: now, endedByType: "agent", endedByName: ctx.actor.name, endedReason: reason }).where(tenantRow(ctx, queueLessons, lessonId));
  }
  if (added.length) {
    await ctx.db.insert(queueLessons).values(added.map(({ lessonId, audience, agentId, text, because }) => ({ id: lessonId, tenantId: ctx.tenant.id, queueId: queue.id, recordId: id, audience, agentId, text, because, createdAt: now })));
  }
  return id;
}

/** Runs `change` on a goal for its orchestrator, held for as long as it takes. */
function asOrchestrator<T>(ctx: Ctx, queueId: string, change: (tx: Ctx, queue: QueueRow) => Promise<T>): Promise<T> {
  assertCan(ctx, "queue:write");
  return inTransaction(ctx, async (tx) => {
    const queue = await findQueue(tx, queueId, { lock: true });
    if (!(await plansQueue(tx, queue))) throw forbidden(`Only the orchestrator of "${queue.name}" writes here.`);
    if (queue.status === "archived" || queue.status === "proposed") throw conflict(`"${queue.name}" is ${queue.status}.`);
    return change(tx, queue);
  });
}

/** Takes what was answered out of the open request for a run, and closes it when nothing is left. */
async function settleReasons(ctx: Ctx, queue: QueueRow, answered: readonly string[]): Promise<void> {
  const planReasons = queue.planReasons.filter((reason) => !answered.includes(reason));
  if (!queue.planRequestedAt || planReasons.length === queue.planReasons.length) return;
  await ctx.db
    .update(queues)
    .set({ planReasons, ...(planReasons.length === 0 && { planRequestedAt: null, planNudges: 0, planNudgedAt: null }) })
    .where(tenantRow(ctx, queues, queue.id));
}

export interface WrittenRecords {
  written: { kind: RecordKind; recordId: string }[];
  /** Every lesson that applies from now on. */
  lessons: LessonView[];
}

/** Keeps the orchestrator's status, retro or strategy, whole or not at all. A retro's lessons apply at once. */
export const writeRecord = service(WriteRecordInput, async (ctx, { queueId, status, retro, strategy }): Promise<WrittenRecords> => {
  if (!status && !retro && !strategy) throw invalid("Pass a status, a retro or a strategy.");
  return asOrchestrator(ctx, queueId, async (tx, queue) => {
    const now = new Date();
    const written: WrittenRecords["written"] = [];
    if (status) written.push({ kind: "status", recordId: await saveStatus(tx, queue, status, now) });
    if (retro) written.push({ kind: "retro", recordId: await saveRetro(tx, queue, retro, now) });
    if (strategy) {
      const { headline, ...body } = strategy;
      const recordId = newId("qr");
      await insertRecord(tx, queue, { id: recordId, kind: "strategy", headline, body }, now);
      written.push({ kind: "strategy", recordId });
    }
    await settleReasons(tx, queue, written.map(({ kind }) => RECORD_REASON[kind]));
    const kinds = written.map(({ kind }) => RECORD_KIND_META[kind].label.toLowerCase());
    await recordEvent(tx, { action: "queue.recorded", entityType: "queue", entityId: queue.id, summary: `wrote the ${kinds.join(" and ")} of "${queue.name}"`, data: { queueId: queue.id, kinds: written.map(({ kind }) => kind) } });
    return { written, lessons: await activeLessons(tx, queue.id, await agentsById(tx)) };
  });
});

/** What Phean counted since the last retro, so its scores rest on more than memory. */
export interface RetroFacts {
  since: Date;
  orchestrator: { runs: number; changes: PassCounts; overruled: number; answersTakenBack: number };
  workers: { agentId: string; name: string; done: number; letGo: number; takenBack: number; asked: number; tokens: number; costMicros: number }[];
}

async function retroFacts(ctx: Ctx, queue: QueueRow, now: Date): Promise<RetroFacts> {
  const agents = await agentsById(ctx);
  const [last] = await ctx.db.select({ at: queueRecords.createdAt }).from(queueRecords).where(and(ofQueue(ctx, queueRecords, queue.id), eq(queueRecords.kind, "retro"))).orderBy(desc(queueRecords.createdAt)).limit(1);
  const since = last?.at ?? new Date(Math.max(queue.createdAt.getTime(), now.getTime() - 7 * DAY_MS));
  const onQueue = sql`exists (select 1 from ${queueItems} where ${queueItems.tenantId} = ${events.tenantId} and ${queueItems.queueId} = ${queue.id} and ${queueItems.taskId} = ${events.entityId})`;
  const [pool, passes, work, overruled, spend] = await Promise.all([
    ctx.db.select({ agentId: queueWorkers.agentId }).from(queueWorkers).where(and(inTenant(ctx, queueWorkers), eq(queueWorkers.queueId, queue.id))).orderBy(asc(queueWorkers.createdAt)),
    ctx.db.select({ counts: queuePasses.counts }).from(queuePasses).where(and(inTenant(ctx, queuePasses), eq(queuePasses.queueId, queue.id), gte(queuePasses.createdAt, since))),
    ctx.db
      .select({ action: events.action, actorId: events.actorId, fromAgentId: sql<string | null>`${events.data}->>'fromAgentId'` })
      .from(events)
      .where(and(inTenant(ctx, events), gte(events.createdAt, since), eq(events.entityType, "task"), inArray(events.action, ["task.completed", "task.released", "task.input_requested", "task.input_retracted"]), onQueue))
      .limit(5000),
    ctx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(events)
      .where(and(inTenant(ctx, events), gte(events.createdAt, since), eq(events.entityType, "queue"), eq(events.entityId, queue.id), eq(events.actorType, "user"), inArray(events.action, ["queue.changed", "queue.updated"]))),
    spendByAgent(ctx, queue.id, since),
  ]);
  const listed = new Set(pool.map((row) => row.agentId));
  const slotOf = (agentId: string) => (listed.has(agentId) ? agentId : rootOf(agents, agentId));
  const changes: PassCounts = {};
  for (const { counts } of passes) for (const [key, n] of Object.entries(counts) as [keyof PassCounts, number][]) changes[key] = (changes[key] ?? 0) + n;
  const count = (agentId: string, matches: (row: (typeof work)[number], who: string) => boolean) => work.filter((row) => slotOf(row.fromAgentId ?? row.actorId) === agentId && matches(row, row.fromAgentId ?? row.actorId)).length;
  return {
    since,
    orchestrator: { runs: passes.length, changes, overruled: overruled[0]?.n ?? 0, answersTakenBack: work.filter((row) => row.action === "task.input_retracted").length },
    workers: pool.map(({ agentId }) => {
      const spent = [...spend].filter(([id]) => slotOf(id) === agentId).map(([, amount]) => amount);
      return {
        agentId,
        name: agents.get(agentId)?.name ?? "A former agent",
        done: count(agentId, (row) => row.action === "task.completed"),
        letGo: count(agentId, (row, who) => row.action === "task.released" && row.actorId === who),
        takenBack: count(agentId, (row, who) => row.action === "task.released" && row.actorId !== who),
        asked: count(agentId, (row) => row.action === "task.input_requested"),
        tokens: spent.reduce((sum, amount) => sum + amount.tokens, 0),
        costMicros: spent.reduce((sum, amount) => sum + amount.costMicros, 0),
      };
    }),
  };
}

const recordsOf = (ctx: Ctx, { queueId, kind, limit }: z.output<typeof ListRecordsInput>) =>
  ctx.db
    .select(recordColumns)
    .from(queueRecords)
    .where(and(ofQueue(ctx, queueRecords, queueId), kind && eq(queueRecords.kind, kind)))
    .orderBy(desc(queueRecords.createdAt), desc(queueRecords.id))
    .limit(limit)
    .then((rows) => rows.map(asRecord));

/** A goal's reviews, latest first. */
export const listRecords = service(ListRecordsInput, async (ctx, input): Promise<GoalRecord[]> => {
  assertCan(ctx, "workspace:read");
  await findQueue(ctx, input.queueId);
  return recordsOf(ctx, input);
});

/** The latest status of each of these goals, by the goal's id. The caller has checked who may read them. */
export async function latestStatuses(ctx: Ctx, queueIds: readonly string[]): Promise<Map<string, Extract<GoalRecord, { kind: "status" }>>> {
  if (queueIds.length === 0) return new Map();
  const rows = await ctx.db
    .selectDistinctOn([queueRecords.queueId], { ...recordColumns, queueId: queueRecords.queueId })
    .from(queueRecords)
    .where(and(inTenant(ctx, queueRecords), inArray(queueRecords.queueId, [...queueIds]), eq(queueRecords.kind, "status")))
    .orderBy(queueRecords.queueId, desc(queueRecords.createdAt), desc(queueRecords.id));
  return new Map(rows.map(({ queueId, ...row }) => [queueId, asRecord(row) as Extract<GoalRecord, { kind: "status" }>]));
}

/** Days of progress the journey chart reaches back; it draws the last status of each. */
const JOURNEY_DAYS = 120;

/** How far along a goal was at the end of each day it had a status, oldest first, up to `until`. */
export const progressOver = service(ProgressInput, async (ctx, { queueId, until }): Promise<ProgressPoint[]> => {
  assertCan(ctx, "workspace:read");
  await findQueue(ctx, queueId);
  const day = sql`date_trunc('day', ${queueRecords.createdAt} at time zone 'UTC')`;
  const rows = await ctx.db
    .selectDistinctOn([day], { at: queueRecords.createdAt, progress: sql<number>`(${queueRecords.body}->>'progress')::float`.mapWith(Number) })
    .from(queueRecords)
    .where(and(ofQueue(ctx, queueRecords, queueId), eq(queueRecords.kind, "status"), until ? lte(queueRecords.createdAt, until) : undefined))
    .orderBy(desc(day), desc(queueRecords.createdAt))
    .limit(JOURNEY_DAYS);
  return rows.reverse();
});

/** A goal's reviews with what the next retro should rest on: the active lessons, and the work Phean counted. */
export const readRecords = service(ListRecordsInput, async (ctx, input): Promise<{ records: GoalRecord[]; lessons: LessonView[]; facts: RetroFacts }> => {
  assertCan(ctx, "workspace:read");
  const queue = await findQueue(ctx, input.queueId);
  const [records, lessons, facts] = await Promise.all([recordsOf(ctx, input), activeLessons(ctx, queue.id, await agentsById(ctx)), retroFacts(ctx, queue, new Date())]);
  return { records, lessons, facts };
});

/** Whether the person may change how the goal runs: its owner, or an owner or admin of the workspace. */
const mayChange = (ctx: Ctx, queue: QueueRow) => can(ctx.actor, "queue:manage") || (queue.ownerUserId === ctx.actor.id && can(ctx.actor, "queue:write"));

/** A person takes a lesson off, or puts back one they took off. */
export const setLesson = service(LessonRefInput, async (ctx, { queueId, lessonId, active }): Promise<void> => {
  assertCan(ctx, "queue:write");
  if (ctx.actor.type !== "user") throw invalid("Drop a lesson in a retro, with write_goal_record.");
  await inTransaction(ctx, async (tx) => {
    const queue = await findQueue(tx, queueId, { lock: true });
    if (!mayChange(tx, queue)) assertCan(tx, "queue:manage");
    const [lesson] = await tx.db.select().from(queueLessons).where(and(tenantRow(tx, queueLessons, lessonId), eq(queueLessons.queueId, queueId)));
    if (!lesson || (active && lesson.endedByType !== "user")) throw notFound("lesson", lessonId);
    if (active === (lesson.endedAt === null)) return;
    await tx.db
      .update(queueLessons)
      .set(active ? { endedAt: null, endedByType: null, endedByName: null } : { endedAt: new Date(), endedByType: "user", endedByName: tx.actor.name })
      .where(tenantRow(tx, queueLessons, lessonId));
    await recordEvent(tx, { action: "queue.changed", entityType: "queue", entityId: queue.id, summary: `${active ? "put back" : "took off"} a lesson of "${queue.name}"`, data: { queueId } });
  });
});

async function say(ctx: Ctx, queue: QueueRow, text: string, trusted: boolean): Promise<ChatMessage> {
  const [row] = await ctx.db.insert(queueMessages).values({ id: newId("qm"), tenantId: ctx.tenant.id, queueId: queue.id, ...createdByFields(ctx.actor), text, mayChange: trusted, createdAt: new Date() }).returning();
  // The words stay in the chat: the activity log says only that there are some.
  await recordEvent(ctx, { action: "queue.messaged", entityType: "queue", entityId: queue.id, summary: `${ctx.actor.type === "user" ? "wrote to" : "answered as"} the orchestrator of "${queue.name}"`, data: { queueId: queue.id } });
  return chatView(row!);
}

/** A person writes to the orchestrator, which is woken for it. */
export const messageOrchestrator = service(QueueMessageInput, async (ctx, { queueId, text }): Promise<ChatMessage> => {
  assertCan(ctx, "queue:write");
  if (ctx.actor.type !== "user") throw invalid("This is where people write. The orchestrator answers with reply_in_goal_chat; other agents use send_agent_message.");
  return inTransaction(ctx, async (tx) => {
    const queue = await findQueue(tx, queueId, { lock: true });
    if (queue.status === "archived") throw conflict(`"${queue.name}" is archived.`);
    if (!queue.orchestratorAgentId && !queue.backupAgentId) throw conflict("No orchestrator is picked yet. Choose one in Settings.");
    return say(tx, queue, text, mayChange(tx, queue));
  });
});

/** The orchestrator answers in the goal's chat, or tells its people something there. */
export const replyInChat = service(QueueMessageInput, async (ctx, { queueId, text }): Promise<ChatMessage> =>
  asOrchestrator(ctx, queueId, async (tx, queue) => {
    await settleReasons(tx, queue, ["message"]);
    return say(tx, queue, text, false);
  }),
);

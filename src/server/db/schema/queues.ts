import { sql } from "drizzle-orm";
import { bigint, boolean, check, foreignKey, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";

import { DEFAULT_REVIEW_MINUTES, QUEUE_ANSWERS, QUEUE_STATUSES, type PlanReason } from "../../../lib/domain";
import { LESSON_AUDIENCES, RECORD_CADENCES, RECORD_KINDS, type RecordBodies, type RecordKind } from "../../../lib/goal-records";
import { QUEUE_STALLS, type PassCounts, type QueuePart } from "../../../lib/queues";
import { USAGE_CADENCES, type BeyondPlan, type PlanLimit } from "../../../lib/usage";

import { organization, user } from "./auth";
import { actorTypeEnum, agents, goals, tasks } from "./domain";

/**
 * Smart Queues (see `lib/queues.ts`, `domain/queues.ts` and docs/queues/PLAN.md): tasks and goals in
 * an order an orchestrating agent keeps, taken from the top by a pool of workers. Whether a task is
 * done lives on the task, never here. Every table is a tenant table.
 */
export const queueStatusEnum = pgEnum("queue_status", QUEUE_STATUSES);
export const queueAnswersEnum = pgEnum("queue_answers", QUEUE_ANSWERS);

const timestampTz = (name: string) => timestamp(name, { withTimezone: true });

const tenantId = () =>
  text("tenant_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

const createdBy = {
  createdByType: actorTypeEnum("created_by_type").notNull(),
  createdById: text("created_by_id").notNull(),
  createdByName: text("created_by_name").notNull(),
};

/** Token counts and costs outgrow an integer; both stay far inside a JavaScript number. */
const amount = (name: string) => bigint(name, { mode: "number" });

/** What a reading of the queue covered: from when (ISO), and the ids of its latest events. */
export interface NewsSeen {
  from: string;
  ids: number[];
}

export const queues = pgTable(
  "queues",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    name: text("name").notNull(),
    purpose: text("purpose").notNull().default(""),
    /** The prompt the orchestrator plans by, and workers read with each task. */
    guidance: text("guidance").notNull().default(""),
    status: queueStatusEnum("status").notNull(),
    /** The person whose call a change to the queue is (with the workspace's owners and admins). */
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    orchestratorAgentId: text("orchestrator_agent_id"),
    /** Plans when the orchestrator does not answer. */
    backupAgentId: text("backup_agent_id"),
    /** What the orchestrator may answer in people's place. */
    answers: queueAnswersEnum("answers").notNull().default("questions"),
    /** Whether new tasks, goals and decisions anywhere in the workspace call for a look, or only the queue's own. */
    watchWorkspace: boolean("watch_workspace").notNull().default(true),
    /** The longest it goes without a planning pass. */
    reviewMinutes: integer("review_minutes").notNull().default(DEFAULT_REVIEW_MINUTES),
    /** How often the orchestrator writes each review (`lib/goal-records.ts`), and when each was last asked for (ISO). */
    statusEvery: text("status_every", { enum: RECORD_CADENCES }).notNull().default("every_run"),
    retroEvery: text("retro_every", { enum: RECORD_CADENCES }).notNull().default("day"),
    strategyEvery: text("strategy_every", { enum: RECORD_CADENCES }).notNull().default("day"),
    recordsAsked: jsonb("records_asked").$type<Partial<Record<RecordKind, string>>>().notNull().default(sql`'{}'::jsonb`),
    /** A task under way with no sign of work for this long has gone quiet. */
    quietMinutes: integer("quiet_minutes").notNull().default(120),
    /** Limits across every worker; null for none. */
    maxActive: integer("max_active"),
    dailyTokens: amount("daily_tokens"),
    /** In millionths of a dollar. */
    dailyCostMicros: amount("daily_cost_micros"),
    guidanceChangedAt: timestampTz("guidance_changed_at"),
    lastPlannedAt: timestampTz("last_planned_at"),
    /** What the last pass had read up to: later events are news to the next one. */
    plannedThrough: timestampTz("planned_through"),
    /** Events from just before `plannedThrough` the last pass had read; one missing here committed late and is news. Null when not known. */
    plannedNews: jsonb("planned_news").$type<NewsSeen>(),
    /** When an orchestrator last read the queue, and the latest events it was shown then. */
    readAt: timestampTz("read_at"),
    readNews: jsonb("read_news").$type<NewsSeen>(),
    /** The open request for a pass: since when, why, and how often the orchestrator was woken for it. */
    planRequestedAt: timestampTz("plan_requested_at"),
    planReasons: jsonb("plan_reasons").$type<PlanReason[]>().notNull().default(sql`'[]'::jsonb`),
    planNudges: integer("plan_nudges").notNull().default(0),
    planNudgedAt: timestampTz("plan_nudged_at"),
    /** When it last handed work out, so an agent on several queues serves each in turn. */
    lastServedAt: timestampTz("last_served_at"),
    /** Why it stands still until a person acts, once they were told, and since when. */
    stalledAs: text("stalled_as", { enum: QUEUE_STALLS }),
    stalledAt: timestampTz("stalled_at"),
    /** When the sweep last looked, so every queue gets its turn. */
    pulsedAt: timestampTz("pulsed_at"),
    ...createdBy,
    createdAt: timestampTz("created_at").notNull().defaultNow(),
    updatedAt: timestampTz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("queues_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "queues_orchestrator_fk", columns: [t.tenantId, t.orchestratorAgentId], foreignColumns: [agents.tenantId, agents.id] }),
    foreignKey({ name: "queues_backup_fk", columns: [t.tenantId, t.backupAgentId], foreignColumns: [agents.tenantId, agents.id] }),
    index("queues_tenant_status_idx").on(t.tenantId, t.status),
    index("queues_pulse_idx").on(t.pulsedAt).where(sql`status = 'active'`),
  ],
);

/** An agent in a queue's pool: what it can do, how much at once, and what it has left to spend. */
export const queueWorkers = pgTable(
  "queue_workers",
  {
    tenantId: tenantId(),
    queueId: text("queue_id").notNull(),
    agentId: text("agent_id").notNull(),
    skills: text("skills").array().notNull().default(sql`'{}'::text[]`),
    maxActive: integer("max_active").notNull().default(1),
    dailyTokens: amount("daily_tokens"),
    /** Unused since agents report their plans' limits (`usage_plans`); a later migration drops these three. */
    quotaPercent: integer("quota_percent"),
    quotaResetsAt: timestampTz("quota_resets_at"),
    quotaReportedAt: timestampTz("quota_reported_at"),
    /** When it last asked for work or finished some: it is awake then, so nothing wakes it. */
    lastHeardAt: timestampTz("last_heard_at"),
    /** Wake-ups since it last asked. */
    wokenAt: timestampTz("woken_at"),
    wakes: integer("wakes").notNull().default(0),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "queue_workers_pk", columns: [t.queueId, t.agentId] }),
    foreignKey({ name: "queue_workers_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }).onDelete("cascade"),
    foreignKey({ name: "queue_workers_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
    index("queue_workers_agent_idx").on(t.tenantId, t.agentId),
  ],
);

/**
 * One task or goal on a queue. A row that left the queue (`removedAt`) is kept for its reason; at
 * most one live row per task or goal, so nothing is handed out by two queues.
 */
export const queueItems = pgTable(
  "queue_items",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    queueId: text("queue_id").notNull(),
    taskId: text("task_id"),
    goalId: text("goal_id"),
    /** Its place among the queue's tasks (or goals): lower first. */
    position: integer("position").notNull().default(0),
    /** Why it is where it is, in the orchestrator's words. */
    why: text("why").notNull().default(""),
    /** Skills a worker needs for it. */
    needs: text("needs").array().notNull().default(sql`'{}'::text[]`),
    assignedAgentId: text("assigned_agent_id"),
    /** Tasks that must be done (or dropped) first. */
    waitsFor: text("waits_for").array().notNull().default(sql`'{}'::text[]`),
    /** Parked, and by whom: what a person holds, only a person lets go. */
    heldBy: text("held_by", { enum: ["person", "orchestrator"] }),
    /** Put at the top by a person, ahead of the orchestrator's order. */
    pinnedAt: timestampTz("pinned_at"),
    /** When the orchestrator first placed it; null while it is new. */
    plannedAt: timestampTz("planned_at"),
    /** How many times it was handed out since it was last planned afresh, and when last. */
    attempts: integer("attempts").notNull().default(0),
    takenAt: timestampTz("taken_at"),
    removedAt: timestampTz("removed_at"),
    /** `retired`: the task was dropped as obsolete. `removed`: only taken off the queue. */
    removedAs: text("removed_as", { enum: ["retired", "removed"] }),
    removedReason: text("removed_reason").notNull().default(""),
    removedByName: text("removed_by_name"),
    ...createdBy,
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("queue_items_tenant_id_uq").on(t.tenantId, t.id),
    check("queue_items_one_thing_ck", sql`num_nonnulls(${t.taskId}, ${t.goalId}) = 1`),
    uniqueIndex("queue_items_task_uq").on(t.tenantId, t.taskId).where(sql`removed_at is null and task_id is not null`),
    uniqueIndex("queue_items_goal_uq").on(t.tenantId, t.goalId).where(sql`removed_at is null and goal_id is not null`),
    foreignKey({ name: "queue_items_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }).onDelete("cascade"),
    foreignKey({ name: "queue_items_task_fk", columns: [t.tenantId, t.taskId], foreignColumns: [tasks.tenantId, tasks.id] }),
    foreignKey({ name: "queue_items_goal_fk", columns: [t.tenantId, t.goalId], foreignColumns: [goals.tenantId, goals.id] }),
    foreignKey({ name: "queue_items_agent_fk", columns: [t.tenantId, t.assignedAgentId], foreignColumns: [agents.tenantId, agents.id] }),
    index("queue_items_queue_idx").on(t.tenantId, t.queueId),
  ],
);

/** One planning pass: what the orchestrator changed, in its words and in counts. */
export const queuePasses = pgTable(
  "queue_passes",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    queueId: text("queue_id").notNull(),
    agentId: text("agent_id").notNull(),
    agentName: text("agent_name").notNull(),
    reasons: jsonb("reasons").$type<PlanReason[]>().notNull().default(sql`'[]'::jsonb`),
    summary: text("summary").notNull(),
    counts: jsonb("counts").$type<PassCounts>().notNull().default(sql`'{}'::jsonb`),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "queue_passes_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }).onDelete("cascade"),
    index("queue_passes_queue_idx").on(t.tenantId, t.queueId, t.createdAt),
  ],
);

/** One change to how a queue runs, by a person or an agent: which parts, why, and the guidance it replaced, so a person can bring that back. */
export const queueEdits = pgTable(
  "queue_edits",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    queueId: text("queue_id").notNull(),
    changed: jsonb("changed").$type<QueuePart[]>().notNull(),
    reason: text("reason").notNull().default(""),
    previousGuidance: text("previous_guidance"),
    ...createdBy,
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "queue_edits_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }).onDelete("cascade"),
    index("queue_edits_queue_idx").on(t.tenantId, t.queueId, t.createdAt),
  ],
);

/** A review the orchestrator wrote: a status, a retro or a strategy (docs/queues/REVIEWS.md). */
export const queueRecords = pgTable(
  "queue_records",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    queueId: text("queue_id").notNull(),
    kind: text("kind", { enum: RECORD_KINDS }).notNull(),
    headline: text("headline").notNull(),
    /** Shaped by its kind (`RecordBodies`). */
    body: jsonb("body").$type<RecordBodies[RecordKind]>().notNull(),
    agentId: text("agent_id").notNull(),
    agentName: text("agent_name").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("queue_records_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "queue_records_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }).onDelete("cascade"),
    index("queue_records_queue_idx").on(t.tenantId, t.queueId, t.kind, t.createdAt),
  ],
);

/** What a retro taught, applied from then on: read by the orchestrator, or handed to workers with each task, until someone ends it. */
export const queueLessons = pgTable(
  "queue_lessons",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    queueId: text("queue_id").notNull(),
    recordId: text("record_id").notNull(),
    audience: text("audience", { enum: LESSON_AUDIENCES }).notNull(),
    /** The worker it is for, when it is for one. */
    agentId: text("agent_id"),
    text: text("text").notNull(),
    because: text("because").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
    endedAt: timestampTz("ended_at"),
    /** What a person takes off, the orchestrator does not bring back. */
    endedByType: actorTypeEnum("ended_by_type"),
    endedByName: text("ended_by_name"),
    endedReason: text("ended_reason").notNull().default(""),
  },
  (t) => [
    check("queue_lessons_worker_ck", sql`(${t.audience} = 'worker') = (${t.agentId} is not null)`),
    foreignKey({ name: "queue_lessons_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }).onDelete("cascade"),
    foreignKey({ name: "queue_lessons_record_fk", columns: [t.tenantId, t.recordId], foreignColumns: [queueRecords.tenantId, queueRecords.id] }).onDelete("cascade"),
    foreignKey({ name: "queue_lessons_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
    index("queue_lessons_queue_idx").on(t.tenantId, t.queueId, t.createdAt),
  ],
);

/** The conversation between a queue's people and its orchestrator. */
export const queueMessages = pgTable(
  "queue_messages",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    queueId: text("queue_id").notNull(),
    ...createdBy,
    text: text("text").notNull(),
    /** Whether its author could change the queue then: what others write is a request to weigh. */
    mayChange: boolean("may_change").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "queue_messages_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }).onDelete("cascade"),
    index("queue_messages_queue_idx").on(t.tenantId, t.queueId, t.createdAt),
  ],
);

/** What one piece of work cost, as the agent that did it reported. What it did not know is null, never zero. */
export const usageReports = pgTable(
  "usage_reports",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    /** The queue the task was on then; null for work outside any queue. */
    queueId: text("queue_id"),
    taskId: text("task_id"),
    agentId: text("agent_id").notNull(),
    agentName: text("agent_name").notNull(),
    model: text("model"),
    inputTokens: amount("input_tokens"),
    outputTokens: amount("output_tokens"),
    /** Every token, however the agent counts them. */
    tokens: amount("tokens"),
    costMicros: amount("cost_micros"),
    minutes: integer("minutes"),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "usage_reports_queue_fk", columns: [t.tenantId, t.queueId], foreignColumns: [queues.tenantId, queues.id] }),
    foreignKey({ name: "usage_reports_task_fk", columns: [t.tenantId, t.taskId], foreignColumns: [tasks.tenantId, tasks.id] }),
    foreignKey({ name: "usage_reports_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
    index("usage_reports_queue_idx").on(t.tenantId, t.queueId, t.createdAt),
    index("usage_reports_task_idx").on(t.tenantId, t.taskId),
    index("usage_reports_recent_idx").on(t.tenantId, t.createdAt),
  ],
);

/**
 * What an agent last said of one of its plans (Claude Max, a Codex plan, an API budget): how much of
 * each limit is used, when each renews, and what it may spend past them. Each report replaces the last.
 */
export const usagePlans = pgTable(
  "usage_plans",
  {
    tenantId: tenantId(),
    agentId: text("agent_id").notNull(),
    /** Empty for an agent that named none. */
    name: text("name").notNull().default(""),
    limits: jsonb("limits").$type<PlanLimit[]>().notNull(),
    beyond: jsonb("beyond").$type<BeyondPlan>(),
    reportedAt: timestampTz("reported_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "usage_plans_pk", columns: [t.tenantId, t.agentId, t.name] }),
    foreignKey({ name: "usage_plans_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
  ],
);

/** An agent's usage reporting: when it last reported or was reminded, and what a person asked of it alone. */
export const usageReporters = pgTable(
  "usage_reporters",
  {
    tenantId: tenantId(),
    agentId: text("agent_id").notNull(),
    /** Null follows the workspace (`workspace_settings.usage_reporting`). */
    every: text("every", { enum: USAGE_CADENCES }),
    note: text("note").notNull().default(""),
    lastReportedAt: timestampTz("last_reported_at"),
    remindedAt: timestampTz("reminded_at"),
  },
  (t) => [
    primaryKey({ name: "usage_reporters_pk", columns: [t.tenantId, t.agentId] }),
    foreignKey({ name: "usage_reporters_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
  ],
);

export type QueueRow = typeof queues.$inferSelect;
export type QueueWorkerRow = typeof queueWorkers.$inferSelect;
export type QueueItemRow = typeof queueItems.$inferSelect;
export type QueuePassRow = typeof queuePasses.$inferSelect;
export type QueueEditRow = typeof queueEdits.$inferSelect;
export type QueueRecordRow = typeof queueRecords.$inferSelect;
export type QueueLessonRow = typeof queueLessons.$inferSelect;
export type QueueMessageRow = typeof queueMessages.$inferSelect;
export type UsageReportRow = typeof usageReports.$inferSelect;

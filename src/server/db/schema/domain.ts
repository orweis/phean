import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import type { AgentSession, InputAnswer, InputRequest, TaskLink } from "../../../lib/agent-sessions";
import { DOCUMENT_FORMATS } from "../../../lib/documents";
import {
  DELEGATION_STATES,
  GOAL_STATUSES,
  MEMORY_KINDS,
  PRIORITIES,
  SOURCES,
  TASK_STATUSES,
  WEBHOOK_TOPICS,
} from "../../../lib/domain";
import type { CommsPolicy } from "../../../lib/comms";
import type { MessagingSettings } from "../../../lib/agent-messaging";
import type { UsageReporting } from "../../../lib/usage";

import {
  agentAccessLevelEnum,
  agentAuthKindEnum,
  agents,
  actorTypeEnum,
  createdBy,
  documentBlobs,
  events,
  realtimeStreams,
  searchVector,
  tenantId,
  timestamps,
  timestampTz,
  TITLE_DESCRIPTION_SEARCH,
  watches,
  webhookDeliveries,
  webhooks,
} from "@byo/core/schema";

import { organization, session, user } from "./auth";

/**
 * The framework's tables. Phean's migrations own them like its own: `pnpm db:generate` reads this
 * file, so a framework update that changes one shows up as a migration here.
 */
export {
  agentAccessLevelEnum,
  agentAuthKindEnum,
  agents,
  actorTypeEnum,
  documentBlobs,
  events,
  realtimeStreams,
  watches,
  webhookDeliveries,
  webhooks,
};

export const taskStatusEnum = pgEnum("task_status", TASK_STATUSES);
export const goalStatusEnum = pgEnum("goal_status", GOAL_STATUSES);
export const priorityEnum = pgEnum("priority", PRIORITIES);
export const sourceEnum = pgEnum("task_source", SOURCES);
export const memoryKindEnum = pgEnum("memory_kind", MEMORY_KINDS);
export const delegationEnum = pgEnum("task_delegation", DELEGATION_STATES);

export const goals = pgTable(
  "goals",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    parentId: text("parent_id"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: goalStatusEnum("status").notNull().default("proposed"),
    approvedById: text("approved_by_id"),
    approvedByName: text("approved_by_name"),
    approvedAt: timestampTz("approved_at"),
    ...createdBy,
    ...timestamps,
    search: searchVector(TITLE_DESCRIPTION_SEARCH),
  },
  (t) => [
    unique("goals_tenant_id_uq").on(t.tenantId, t.id),
    // Composite FK keeps every parent inside the same tenant.
    foreignKey({
      name: "goals_parent_fk",
      columns: [t.tenantId, t.parentId],
      foreignColumns: [t.tenantId, t.id],
    }),
    index("goals_tenant_status_idx").on(t.tenantId, t.status),
    index("goals_parent_idx").on(t.tenantId, t.parentId),
    index("goals_search_idx").using("gin", t.search),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    goalId: text("goal_id"),
    /** The task this one is a step of. One level only: a subtask has no subtasks of its own. */
    parentTaskId: text("parent_task_id"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: taskStatusEnum("status").notNull().default("inbox"),
    /** The workspace stage within the status, when it is not the status's own (built-in) stage. */
    stage: text("stage"),
    priority: priorityEnum("priority").notNull().default("medium"),
    source: sourceEnum("source").notNull().default("manual"),
    sourceRef: text("source_ref").notNull().default(""),
    dueDate: date("due_date", { mode: "string" }),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** The agent working on it right now: its claim. A task has one operator at most, this or `operatorUserId`. */
    claimedByAgentId: text("claimed_by_agent_id"),
    /** The person working on it right now, when its operator is a person rather than an agent. */
    operatorUserId: text("operator_user_id").references(() => user.id, { onDelete: "set null" }),
    /** When its current operator took it on. */
    claimedAt: timestampTz("claimed_at"),
    /** The handover around the operator, if one is under way (`DELEGATION_STATES`). */
    delegation: delegationEnum("delegation"),
    /** Who a handoff is meant for: an agent, a person, or neither (anyone may pick it up). */
    delegateToAgentId: text("delegate_to_agent_id"),
    delegateToUserId: text("delegate_to_user_id").references(() => user.id, { onDelete: "set null" }),
    /** What the last operator said when handing it off or letting it go, for whoever picks it up. */
    delegationNote: text("delegation_note").notNull().default(""),
    /** When the delegation last changed. */
    delegatedAt: timestampTz("delegated_at"),
    /**
     * Who last handed it off: an agent or a person, at most one. Kept through the pick-up and the work
     * until the next handoff replaces it, so the new operator can hand it back when it is done.
     */
    handedOffByAgentId: text("handed_off_by_agent_id"),
    handedOffByUserId: text("handed_off_by_user_id").references(() => user.id, { onDelete: "set null" }),
    completedAt: timestampTz("completed_at"),
    /** Set when a finished (done or dropped) task is filed away, off the board; reopening it clears it. */
    archivedAt: timestampTz("archived_at"),
    /** Where people can resume the work with each agent, newest first. */
    agentSessions: jsonb("agent_sessions")
      .$type<AgentSession[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** The question an agent is waiting on a person to answer, if any. */
    inputRequest: jsonb("input_request").$type<InputRequest>(),
    /** Closed questions and decisions, newest first, with each person's answer. */
    inputAnswers: jsonb("input_answers")
      .$type<InputAnswer[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** References agents left for people: the conversation, the source message, docs. */
    links: jsonb("links")
      .$type<TaskLink[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    ...createdBy,
    ...timestamps,
    search: searchVector(TITLE_DESCRIPTION_SEARCH),
  },
  (t) => [
    unique("tasks_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({
      name: "tasks_goal_fk",
      columns: [t.tenantId, t.goalId],
      foreignColumns: [goals.tenantId, goals.id],
    }),
    foreignKey({
      name: "tasks_parent_fk",
      columns: [t.tenantId, t.parentTaskId],
      foreignColumns: [t.tenantId, t.id],
    }),
    foreignKey({
      name: "tasks_claimed_by_fk",
      columns: [t.tenantId, t.claimedByAgentId],
      foreignColumns: [agents.tenantId, agents.id],
    }),
    foreignKey({
      name: "tasks_delegate_to_agent_fk",
      columns: [t.tenantId, t.delegateToAgentId],
      foreignColumns: [agents.tenantId, agents.id],
    }),
    foreignKey({
      name: "tasks_handed_off_by_agent_fk",
      columns: [t.tenantId, t.handedOffByAgentId],
      foreignColumns: [agents.tenantId, agents.id],
    }),
    // One operator at most: an agent's claim or a person, never both.
    check("tasks_one_operator_ck", sql`num_nonnulls(${t.claimedByAgentId}, ${t.operatorUserId}) <= 1`),
    check("tasks_one_delegate_ck", sql`num_nonnulls(${t.delegateToAgentId}, ${t.delegateToUserId}) <= 1`),
    check("tasks_one_hander_ck", sql`num_nonnulls(${t.handedOffByAgentId}, ${t.handedOffByUserId}) <= 1`),
    // Several agents scanning the same inbox must not capture the same item twice.
    uniqueIndex("tasks_source_ref_uq")
      .on(t.tenantId, t.source, t.sourceRef)
      .where(sql`source_ref <> ''`),
    index("tasks_tenant_status_idx").on(t.tenantId, t.status),
    index("tasks_tenant_goal_idx").on(t.tenantId, t.goalId),
    index("tasks_tenant_parent_idx").on(t.tenantId, t.parentTaskId),
    index("tasks_search_idx").using("gin", t.search),
  ],
);

export const memories = pgTable(
  "memories",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    kind: memoryKindEnum("kind").notNull().default("note"),
    content: text("content").notNull(),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    goalId: text("goal_id"),
    taskId: text("task_id"),
    ...createdBy,
    ...timestamps,
    search: searchVector("to_tsvector('english', coalesce(content, ''))"),
  },
  (t) => [
    foreignKey({
      name: "memories_goal_fk",
      columns: [t.tenantId, t.goalId],
      foreignColumns: [goals.tenantId, goals.id],
    }),
    foreignKey({
      name: "memories_task_fk",
      columns: [t.tenantId, t.taskId],
      foreignColumns: [tasks.tenantId, tasks.id],
    }),
    index("memories_tenant_kind_idx").on(t.tenantId, t.kind),
    index("memories_search_idx").using("gin", t.search),
  ],
);

/** Per-workspace settings people edit on the Settings page; one row per workspace, made on first save. */
export const workspaceSettings = pgTable("workspace_settings", {
  tenantId: text("tenant_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** The board's stages, in flow order (see `lib/workflow.ts`); empty means the defaults. */
  workflow: jsonb("workflow").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
  /** The comms filter prompt and its earlier versions (`CommsPolicy` in `lib/comms.ts`); null until first saved. */
  commsPolicy: jsonb("comms_policy").$type<CommsPolicy>(),
  /** Agent messaging: retention, guests, the guardian prompt and topics (`MessagingSettings` in `lib/agent-messaging.ts`); null until first saved. */
  agentMessaging: jsonb("agent_messaging").$type<Partial<MessagingSettings>>(),
  /** When agents report their usage and limits, unless one was asked otherwise (`usage_reporters`); null until a person says. */
  usageReporting: jsonb("usage_reporting").$type<UsageReporting>(),
  ...timestamps,
});

/**
 * A person's morning digest for one workspace: emailed at `hour` in their `timeZone` once a day.
 * `lastSentAt` is also the claim that stops two cron runs sending the same morning twice.
 */
export const digestSubscriptions = pgTable(
  "digest_subscriptions",
  {
    tenantId: tenantId(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** 0 to 23, in `timeZone`. */
    hour: integer("hour").notNull(),
    /** An IANA zone, such as Europe/Berlin, read from the person's browser when they subscribed. */
    timeZone: text("time_zone").notNull(),
    lastSentAt: timestampTz("last_sent_at"),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] })],
);

/**
 * Files attached to tasks and goals: drafts, handoff notes, reports, diagrams. The row holds what
 * lists and search need; the bytes live in the blob store under `storageKey`.
 */
export const documents = pgTable(
  "documents",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    taskId: text("task_id"),
    goalId: text("goal_id"),
    title: text("title").notNull(),
    format: text("format", { enum: DOCUMENT_FORMATS }).notNull(),
    /** What is in it and why it matters, for agents deciding whether to fetch it. */
    summary: text("summary").notNull().default(""),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    storageKey: text("storage_key").notNull(),
    /** Goes up by one on every edit, so an agent can tell a document changed since it read it. */
    version: integer("version").notNull().default(1),
    ...createdBy,
    updatedByName: text("updated_by_name").notNull(),
    ...timestamps,
    search: searchVector(
      "setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '')), 'B')",
    ),
  },
  (t) => [
    unique("documents_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "documents_task_fk", columns: [t.tenantId, t.taskId], foreignColumns: [tasks.tenantId, tasks.id] }).onDelete("cascade"),
    foreignKey({ name: "documents_goal_fk", columns: [t.tenantId, t.goalId], foreignColumns: [goals.tenantId, goals.id] }).onDelete("cascade"),
    index("documents_task_idx").on(t.tenantId, t.taskId),
    index("documents_goal_idx").on(t.tenantId, t.goalId),
    index("documents_search_idx").using("gin", t.search),
  ],
);

export type AgentRow = typeof agents.$inferSelect;
export type GoalRow = typeof goals.$inferSelect;
export type TaskRow = typeof tasks.$inferSelect;
export type MemoryRow = typeof memories.$inferSelect;
export type EventRow = typeof events.$inferSelect;
export type DocumentRow = typeof documents.$inferSelect;

/**
 * One email address per agent, beside its webhook or instead of it: what the agent hears about is
 * emailed there. Nothing but a confirmation is ever sent to an address before whoever reads it
 * confirmed it (`status` leaves `pending`), with the code or the link in that email.
 */
export const agentEmails = pgTable(
  "agent_emails",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    agentId: text("agent_id").notNull(),
    /** Trimmed and lowercased. */
    address: text("address").notNull(),
    topics: text("topics", { enum: WEBHOOK_TOPICS }).array().notNull(),
    scope: text("scope", { enum: ["related", "all"] }).notNull().default("related"),
    status: text("status", { enum: ["pending", "active", "disabled"] }).notNull().default("pending"),
    disabledReason: text("disabled_reason"),
    /** SHA-256 of the confirmation code; null once confirmed. */
    codeHash: text("code_hash"),
    codeExpiresAt: timestampTz("code_expires_at"),
    codeAttempts: integer("code_attempts").notNull().default(0),
    /**
     * The secret in the links of every email to this address: whoever holds it confirms or stops the
     * mail, and nothing else. Never returned to agents or people in the app, or an agent could confirm
     * an address it cannot read.
     */
    linkToken: text("link_token").notNull(),
    confirmedAt: timestampTz("confirmed_at"),
    /** Failed sends in a row; resets on success. Drives the backoff. */
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    /** Earliest time the dispatcher may send again: the gap between emails, or the backoff after a failure. */
    nextAttemptAt: timestampTz("next_attempt_at").notNull().defaultNow(),
    leaseUntil: timestampTz("lease_until"),
    /** The running day's emails, for the daily limit. */
    dayStartedAt: timestampTz("day_started_at"),
    dayCount: integer("day_count").notNull().default(0),
    lastSuccessAt: timestampTz("last_success_at"),
    lastFailureAt: timestampTz("last_failure_at"),
    lastError: text("last_error"),
    ...timestamps,
  },
  (t) => [
    unique("agent_emails_agent_uq").on(t.agentId),
    unique("agent_emails_link_uq").on(t.linkToken),
    foreignKey({
      name: "agent_emails_agent_fk",
      columns: [t.tenantId, t.agentId],
      foreignColumns: [agents.tenantId, agents.id],
    }).onDelete("cascade"),
    index("agent_emails_tenant_idx").on(t.tenantId, t.status),
    // A bounce names only the address.
    index("agent_emails_address_idx").on(t.address),
  ],
);

/** The email outbox, like `webhook_deliveries`: one row per (address, event), written with the event. */
export const emailDeliveries = pgTable(
  "email_deliveries",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    tenantId: tenantId(),
    emailId: text("email_id")
      .notNull()
      .references(() => agentEmails.id, { onDelete: "cascade" }),
    eventId: bigint("event_id", { mode: "number" })
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    reasons: text("reasons").array().notNull(),
    forAgents: jsonb("for_agents").$type<{ id: string; name: string }[]>(),
    status: text("status", { enum: ["pending", "delivered", "dead"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
    deliveredAt: timestampTz("delivered_at"),
  },
  (t) => [
    unique("email_deliveries_event_uq").on(t.emailId, t.eventId),
    index("email_deliveries_pending_idx").on(t.emailId, t.status, t.id),
  ],
);

export type AgentEmailRow = typeof agentEmails.$inferSelect;
export type WatchRow = typeof watches.$inferSelect;
export type WebhookRow = typeof webhooks.$inferSelect;
export type WebhookDeliveryRow = typeof webhookDeliveries.$inferSelect;

/**
 * A browser or installed app a person gets Decision notifications on. Person-level, like `user`:
 * one device hears every workspace its person is a member of (unless muted there), so this is not
 * a tenant table. Subscribing again from the same browser (its keys, not only its endpoint) moves
 * the row onto the person signed in now, so a shared browser never notifies the one before.
 * Signing out, revoking the session, a password reset, or the push service refusing it (401, 403,
 * 404, 410, or `PUSH_MAX_FAILURES` failures in a row) deletes it; a session's expiry does not.
 */
export const pushDevices = pgTable(
  "push_devices",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The push service's URL for this subscription. */
    endpoint: text("endpoint").notNull().unique(),
    /** The subscription's keys (RFC 8291), encrypted with the server's webhook key like webhook secrets. */
    p256dhCiphertext: text("p256dh_ciphertext").notNull(),
    authCiphertext: text("auth_ciphertext").notNull(),
    /** What the person reads on the Account page, e.g. "Chrome on Android". */
    label: text("label").notNull(),
    /** Show a request's options as buttons on the notification; a lock screen may show them too. */
    answerFromNotification: boolean("answer_from_notification").notNull().default(false),
    /** Say only that a decision waits, and in which workspace: nothing an agent wrote. */
    private: boolean("private").notNull().default(false),
    /** The session that turned it on, for display only (signing that session out deletes the device). */
    sessionId: text("session_id").references(() => session.id, { onDelete: "set null" }),
    lastSuccessAt: timestampTz("last_success_at"),
    /** Failed sends in a row; resets on success, and the device goes after `PUSH_MAX_FAILURES`. */
    failures: integer("failures").notNull().default(0),
    /** When the browser last turned it on: the person's oldest goes past `PUSH_MAX_DEVICES`, and recent ones count against the rate limit. */
    registeredAt: timestampTz("registered_at").notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [index("push_devices_user_idx").on(t.userId, t.registeredAt), index("push_devices_session_idx").on(t.sessionId)],
);

/** A person's "no notifications from this workspace". A tenant table: written and read through `inTenant`. */
export const pushMutes = pgTable(
  "push_mutes",
  {
    tenantId: tenantId(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId] })],
);

/**
 * The push outbox, like `webhook_deliveries`: one row per (device, event, kind), written by
 * `recordEvents` in the caller's transaction. A `request` row tells a device an agent asked; a
 * `resolved` row replaces that notification once the request is closed elsewhere. An agent asking
 * again on the same task does both in one event (the old request resolved, the new one asked), hence
 * the kind in the key. The payload is built at send time, from the task as it is then, and never stored.
 */
export const pushDeliveries = pgTable(
  "push_deliveries",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    tenantId: tenantId(),
    deviceId: text("device_id")
      .notNull()
      .references(() => pushDevices.id, { onDelete: "cascade" }),
    eventId: bigint("event_id", { mode: "number" })
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** A `notice` says a Smart Queue stands still: its `requestId` is the queue's id, and it has no task. */
    kind: text("kind", { enum: ["request", "resolved", "notice"] }).notNull(),
    taskId: text("task_id").notNull(),
    requestId: text("request_id").notNull(),
    status: text("status", { enum: ["pending", "sent", "dead"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    /** Earliest time the dispatcher may send it (backoff after a failure). */
    nextAttemptAt: timestampTz("next_attempt_at").notNull().defaultNow(),
    /** Held by the dispatcher sending it, so two never send the same row. */
    leaseUntil: timestampTz("lease_until"),
    /** Names the sender holding the lease: it renews before sending and writes the outcome only while it still holds it. */
    leaseToken: text("lease_token"),
    lastError: text("last_error"),
    /** On a `request` row: when its request was answered or closed, so it is resolved only once. */
    closedAt: timestampTz("closed_at"),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
    sentAt: timestampTz("sent_at"),
  },
  (t) => [
    unique("push_deliveries_event_uq").on(t.deviceId, t.eventId, t.kind),
    index("push_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    // Closing a request finds the devices that were told about it.
    index("push_deliveries_task_idx").on(t.tenantId, t.taskId),
  ],
);

export type PushDeviceRow = typeof pushDevices.$inferSelect;
export type PushDeliveryRow = typeof pushDeliveries.$inferSelect;

import { sql } from "drizzle-orm";
import { boolean, customType, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";

import {
  ACCOUNT_STATUSES,
  ACCOUNT_VISIBILITIES,
  COMMS_LINK_RELATIONS,
  COMMS_LINK_TARGETS,
  CONVERSATION_LAYOUTS,
  CONVERSATION_STATES,
  FIDELITIES,
  MESSAGE_DIRECTIONS,
  VERDICTS,
} from "../../../lib/comms";

import { organization, user } from "./auth";
import { actorTypeEnum, agents } from "./domain";

/**
 * The comms inbox (see `lib/comms.ts` and `domain/comms.ts`): accounts a comms agent reports, and
 * the conversations and messages in them. Every table is a tenant table, tied to its account and
 * conversation by keys that include the tenant. Phean stores what agents report; it never fetches
 * or sends a message itself.
 */
const timestampTz = (name: string) => timestamp(name, { withTimezone: true });

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const tenantId = () =>
  text("tenant_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

const timestamps = {
  createdAt: timestampTz("created_at").notNull().defaultNow(),
  updatedAt: timestampTz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** One mailbox, phone number or Slack workspace that one agent reports, once a person allows it. */
export const commsAccounts = pgTable(
  "comms_accounts",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    /** The comms agent that reads it and reports it. One live account per channel and handle. */
    agentId: text("agent_id").notNull(),
    /** The person whose account it is: whoever allowed it. Null while proposed, or once they leave. */
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    channel: text("channel").notNull(),
    handle: text("handle").notNull(),
    label: text("label").notNull().default(""),
    visibility: text("visibility", { enum: ACCOUNT_VISIBILITIES }).notNull().default("private"),
    /** The most of a message the agent may send: full text, its summary, or who and when. */
    ingestMode: text("ingest_mode", { enum: FIDELITIES }).notNull().default("summary"),
    canSend: boolean("can_send").notNull().default(false),
    /** How the agent keeps it in sync, in its words ("every 15 minutes", "pushed as they arrive"). */
    syncNote: text("sync_note").notNull().default(""),
    /** How often it promised to sync, in minutes; an account three times late shows stale. */
    syncMinutes: integer("sync_minutes"),
    status: text("status", { enum: ACCOUNT_STATUSES }).notNull().default("proposed"),
    /** Why it is paused or removed, for the person and the agent. */
    statusReason: text("status_reason"),
    /** The agent's own position in the source, stored so a new session carries on from it. */
    syncCursor: text("sync_cursor"),
    lastSyncAt: timestampTz("last_sync_at"),
    /** What the filter skipped on the last day it reported: `{ day, counts: { category: n } }`. */
    skipped: jsonb("skipped").$type<{ day: string; counts: Record<string, number> }>(),
    decidedByUserId: text("decided_by_user_id").references(() => user.id, { onDelete: "set null" }),
    decidedAt: timestampTz("decided_at"),
    ...timestamps,
  },
  (t) => [
    unique("comms_accounts_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "comms_accounts_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
    // One reporter per account: a second agent asking for the same one is told who holds it.
    uniqueIndex("comms_accounts_live_uq")
      .on(t.tenantId, t.channel, sql`lower(${t.handle})`)
      .where(sql`${t.status} <> 'revoked'`),
    index("comms_accounts_agent_idx").on(t.tenantId, t.agentId),
  ],
);

/** One email thread, chat, or channel thread in an account. */
export const conversations = pgTable(
  "conversations",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    accountId: text("account_id").notNull(),
    /** The source's own id for it (a Gmail thread id, a chat id, a Slack channel and thread ts). */
    externalRef: text("external_ref").notNull(),
    layout: text("layout", { enum: CONVERSATION_LAYOUTS }).notNull(),
    title: text("title").notNull().default(""),
    /** Everyone in it but the person, by name or handle. */
    participants: text("participants")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Opens the whole conversation in its own app (Phean's own link to it is its `url` in tool results). */
    sourceUrl: text("source_url"),
    state: text("state", { enum: CONVERSATION_STATES }).notNull().default("needs_you"),
    urgent: boolean("urgent").notNull().default(false),
    /** The agent's two lines on where it stands, kept current as messages arrive. */
    summary: text("summary").notNull().default(""),
    /** True while every message in it is low priority, so the feed can keep it out of the way. */
    lowPriority: boolean("low_priority").notNull().default(true),
    lastMessageAt: timestampTz("last_message_at").notNull().defaultNow(),
    /** The latest message's sender and first words, for the feed. */
    lastSender: text("last_sender").notNull().default(""),
    lastPreview: text("last_preview").notNull().default(""),
    messageCount: integer("message_count").notNull().default(0),
    ...timestamps,
    search: tsvector("search").generatedAlwaysAs(
      sql.raw(
        "setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(last_preview, '') || ' ' || coalesce(last_sender, '')), 'B')",
      ),
    ),
  },
  (t) => [
    unique("conversations_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "conversations_account_fk", columns: [t.tenantId, t.accountId], foreignColumns: [commsAccounts.tenantId, commsAccounts.id] }).onDelete("cascade"),
    unique("conversations_source_uq").on(t.tenantId, t.accountId, t.externalRef),
    index("conversations_feed_idx").on(t.tenantId, t.lastMessageAt.desc()),
    index("conversations_search_idx").using("gin", t.search),
  ],
);

/** One message, in or out, as the agent reported it. */
export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    conversationId: text("conversation_id").notNull(),
    accountId: text("account_id").notNull(),
    externalRef: text("external_ref").notNull(),
    /** The message it replies to, by the source's id, when the channel threads (a forum, a Slack thread). */
    parentRef: text("parent_ref"),
    direction: text("direction", { enum: MESSAGE_DIRECTIONS }).notNull(),
    senderName: text("sender_name").notNull().default(""),
    senderHandle: text("sender_handle").notNull().default(""),
    /** To and Cc, for a channel that has them. */
    recipients: text("recipients")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    cc: text("cc")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    subject: text("subject").notNull().default(""),
    sentAt: timestampTz("sent_at").notNull(),
    fidelity: text("fidelity", { enum: FIDELITIES }).notNull(),
    /** The whole text (fidelity full), or empty. Text or Markdown, never HTML. */
    body: text("body").notNull().default(""),
    /** The agent's few lines: always for summary, optional otherwise. */
    summary: text("summary").notNull().default(""),
    /** Attachments by name only; the files stay in the source. */
    attachments: jsonb("attachments")
      .$type<{ name: string; size?: number }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Opens this message in its own app. */
    sourceUrl: text("source_url"),
    verdict: text("verdict", { enum: VERDICTS }).notNull().default("surface"),
    /** Why the agent showed it, in ten words or fewer. */
    reason: text("reason").notNull().default(""),
    intents: text("intents")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    urgent: boolean("urgent").notNull().default(false),
    /** The filter prompt's version the agent judged it by. */
    policyVersion: integer("policy_version"),
    reportedByAgentId: text("reported_by_agent_id"),
    ...timestamps,
    search: tsvector("search").generatedAlwaysAs(
      sql.raw(
        "setweight(to_tsvector('english', coalesce(subject, '') || ' ' || coalesce(sender_name, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(body, '')), 'B')",
      ),
    ),
  },
  (t) => [
    unique("messages_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "messages_conversation_fk", columns: [t.tenantId, t.conversationId], foreignColumns: [conversations.tenantId, conversations.id] }).onDelete("cascade"),
    // Reporting the same message again updates it: an edit, a later summary, or the full text.
    unique("messages_source_uq").on(t.tenantId, t.accountId, t.externalRef),
    index("messages_conversation_idx").on(t.tenantId, t.conversationId, t.sentAt),
    index("messages_search_idx").using("gin", t.search),
  ],
);

/** A link from a conversation, or one message in it, to a task, goal, memory, document or another conversation. */
export const commsLinks = pgTable(
  "comms_links",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    conversationId: text("conversation_id").notNull(),
    /** The message it is about, or empty when it is about the whole conversation. */
    messageId: text("message_id").notNull().default(""),
    targetType: text("target_type", { enum: COMMS_LINK_TARGETS }).notNull(),
    targetId: text("target_id").notNull(),
    relation: text("relation", { enum: COMMS_LINK_RELATIONS }).notNull().default("related"),
    createdByType: actorTypeEnum("created_by_type").notNull(),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "comms_links_conversation_fk", columns: [t.tenantId, t.conversationId], foreignColumns: [conversations.tenantId, conversations.id] }).onDelete("cascade"),
    unique("comms_links_uq").on(t.tenantId, t.conversationId, t.messageId, t.targetType, t.targetId),
    // A task's page finds the conversations it came from.
    index("comms_links_target_idx").on(t.tenantId, t.targetType, t.targetId),
  ],
);

export type CommsAccountRow = typeof commsAccounts.$inferSelect;
export type ConversationRow = typeof conversations.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type CommsLinkRow = typeof commsLinks.$inferSelect;

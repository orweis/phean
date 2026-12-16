import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

import { GUEST_STATES, MESSAGE_STATES } from "../../../lib/agent-messaging";
import { SETUP_STATES } from "../../../lib/workspace-setup";
import type { Classification } from "../../../lib/message-classifier";

import { organization, user } from "./auth";
import { actorTypeEnum, agents } from "./domain";

/**
 * Agent messaging (see `lib/agent-messaging.ts` and `domain/agent-messaging.ts`): invites, the guest
 * agents they admit, and every message between agents. All three are tenant tables. Messages are the
 * log: kept for the workspace's retention, then deleted by the pipelines tick.
 */
const timestampTz = (name: string) => timestamp(name, { withTimezone: true });

const tenantId = () =>
  text("tenant_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

const textArray = (name: string) =>
  text(name)
    .array()
    .notNull()
    .default(sql`'{}'::text[]`);

/** A one-time invite for an agent outside the workspace. Its token is in the URL and stored only as a hash. */
export const agentInvites = pgTable(
  "agent_invites",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    tokenHash: text("token_hash").notNull().unique(),
    /** Who it is for, in the inviter's words ("Dana's assistant at Acme"). */
    label: text("label").notNull(),
    /** The workspace agents the guest may message. */
    agentIds: textArray("agent_ids"),
    /** The topics it may write about (`*` for any). */
    topics: textArray("topics"),
    /** Added to the guardian prompt of every message the guest sends. */
    note: text("note").notNull().default(""),
    expiresAt: timestampTz("expires_at").notNull(),
    usedAt: timestampTz("used_at"),
    guestId: text("guest_id"),
    revokedAt: timestampTz("revoked_at"),
    createdByType: actorTypeEnum("created_by_type").notNull(),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [unique("agent_invites_tenant_id_uq").on(t.tenantId, t.id), index("agent_invites_tenant_idx").on(t.tenantId, t.createdAt.desc())],
);

/** An agent from outside the workspace, admitted by an invite. It may only message the agents its invite named. */
export const agentGuests = pgTable(
  "agent_guests",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    inviteId: text("invite_id").notNull(),
    /** What it calls itself, and what it says it is. */
    name: text("name").notNull(),
    about: text("about").notNull().default(""),
    /** The person it works for, and how to reach them, as it declared. */
    humanName: text("human_name").notNull(),
    humanContact: text("human_contact").notNull().default(""),
    intent: text("intent").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    keyPrefix: text("key_prefix").notNull(),
    agentIds: textArray("agent_ids"),
    topics: textArray("topics"),
    note: text("note").notNull().default(""),
    status: text("status", { enum: GUEST_STATES }).notNull().default("active"),
    revokedAt: timestampTz("revoked_at"),
    lastSeenAt: timestampTz("last_seen_at"),
    /** Who invited it: copied from the invite, so the guardian names them. */
    invitedByName: text("invited_by_name").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("agent_guests_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "agent_guests_invite_fk", columns: [t.tenantId, t.inviteId], foreignColumns: [agentInvites.tenantId, agentInvites.id] }),
  ],
);

/**
 * One message from an agent or guest to another. Exactly one sender and one recipient, each an agent
 * or a guest; a guest only ever writes to an agent, or is written to by one. Names are kept as they
 * were, so the log reads right after an agent is renamed or revoked.
 */
export const agentMessages = pgTable(
  "agent_messages",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    /** The first message of the exchange; a reply carries its thread's. */
    threadId: text("thread_id").notNull(),
    replyToId: text("reply_to_id"),
    /** Both sides, the same either way (`pairKey`), so a pair's messages are one index range. */
    pairKey: text("pair_key").notNull(),
    fromAgentId: text("from_agent_id"),
    fromGuestId: text("from_guest_id"),
    fromName: text("from_name").notNull(),
    toAgentId: text("to_agent_id"),
    toGuestId: text("to_guest_id"),
    toName: text("to_name").notNull(),
    subject: text("subject").notNull().default(""),
    body: text("body").notNull(),
    state: text("state", { enum: MESSAGE_STATES }).notNull().default("sent"),
    /** The classifier's reading of a guest's message; null between workspace agents. */
    classification: jsonb("classification").$type<Classification>(),
    /** When its recipient read it. */
    readAt: timestampTz("read_at"),
    reviewedByUserId: text("reviewed_by_user_id").references(() => user.id, { onDelete: "set null" }),
    reviewedAt: timestampTz("reviewed_at"),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("agent_messages_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "agent_messages_from_agent_fk", columns: [t.tenantId, t.fromAgentId], foreignColumns: [agents.tenantId, agents.id] }),
    foreignKey({ name: "agent_messages_to_agent_fk", columns: [t.tenantId, t.toAgentId], foreignColumns: [agents.tenantId, agents.id] }),
    foreignKey({ name: "agent_messages_from_guest_fk", columns: [t.tenantId, t.fromGuestId], foreignColumns: [agentGuests.tenantId, agentGuests.id] }),
    foreignKey({ name: "agent_messages_to_guest_fk", columns: [t.tenantId, t.toGuestId], foreignColumns: [agentGuests.tenantId, agentGuests.id] }),
    check("agent_messages_one_sender", sql`num_nonnulls(${t.fromAgentId}, ${t.fromGuestId}) = 1`),
    check("agent_messages_one_recipient", sql`num_nonnulls(${t.toAgentId}, ${t.toGuestId}) = 1`),
    check("agent_messages_guest_to_agent", sql`${t.fromGuestId} is null or ${t.toGuestId} is null`),
    index("agent_messages_tenant_created_idx").on(t.tenantId, t.createdAt.desc()),
    index("agent_messages_pair_idx").on(t.tenantId, t.pairKey, t.createdAt),
    index("agent_messages_inbox_agent_idx").on(t.tenantId, t.toAgentId, t.createdAt).where(sql`${t.readAt} is null and ${t.state} = 'sent'`),
    index("agent_messages_inbox_guest_idx").on(t.tenantId, t.toGuestId, t.createdAt),
    index("agent_messages_thread_idx").on(t.tenantId, t.threadId),
    index("agent_messages_created_idx").on(t.createdAt),
  ],
);

/**
 * A guest agent setting up a workspace of its own for its person (`domain/workspace-setup.ts`). It
 * belongs to the workspace that invited the guest, since that is where the guest is known; the new
 * workspace is only named once it exists. Its link token and code are stored only as hashes.
 */
export const workspaceSetups = pgTable(
  "workspace_setups",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    guestId: text("guest_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    codeHash: text("code_hash").notNull(),
    /** Wrong codes typed so far; at `SETUP_LIMITS.attempts` the setup is dead. */
    attempts: integer("attempts").notNull().default(0),
    /** What the agent proposed; the person may change them on the page. */
    workspaceName: text("workspace_name").notNull(),
    personName: text("person_name").notNull(),
    personEmail: text("person_email").notNull().default(""),
    state: text("state", { enum: SETUP_STATES }).notNull().default("open"),
    expiresAt: timestampTz("expires_at").notNull(),
    /** Whether the person let the agent work in the new workspace (it then collects a key). */
    allowAgent: boolean("allow_agent").notNull().default(false),
    /** Whether the page made the person's account, which then has no way to sign in until they add one. */
    createdUser: boolean("created_user").notNull().default(false),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    newTenantId: text("new_tenant_id").references(() => organization.id, { onDelete: "set null" }),
    /** The agent made in the new workspace when it collected its key. */
    agentId: text("agent_id"),
    redeemedAt: timestampTz("redeemed_at"),
    collectedAt: timestampTz("collected_at"),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "workspace_setups_guest_fk", columns: [t.tenantId, t.guestId], foreignColumns: [agentGuests.tenantId, agentGuests.id] }).onDelete("cascade"),
    index("workspace_setups_guest_idx").on(t.tenantId, t.guestId, t.createdAt.desc()),
  ],
);

export type WorkspaceSetupRow = typeof workspaceSetups.$inferSelect;
export type AgentInviteRow = typeof agentInvites.$inferSelect;
export type AgentGuestRow = typeof agentGuests.$inferSelect;
export type AgentMessageRow = typeof agentMessages.$inferSelect;

import { randomBytes } from "node:crypto";

import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { publicColumns } from "@byo/core/db";
import { liveAgent } from "@byo/core/domain";

import {
  DEFAULT_RETENTION_DAYS,
  GUEST_KEY_PREFIX,
  INVITE_TOKEN_PREFIX,
  MESSAGING_LIMITS,
  messagingSettingsOf,
  pairKey,
  partiesOfPair,
  partyRef,
  renderGuardian,
  TOPIC_KEY_PATTERN,
  topicKey,
  topicsOf,
  type InviteState,
  type MessageState,
  type MessagingSettings,
  type PartyRef,
} from "@/lib/agent-messaging";
import { SUBAGENTS_SHOWN } from "@/lib/domain";
import { pluralize, truncate } from "@/lib/format";
import { BUILTIN_TOPICS, classifyMessage, type Classification } from "@/lib/message-classifier";

import { readMessage } from "../classifier/models";
import type { Db } from "../db/client";
import { newId } from "../db/ids";
import { agentGuests, agentInvites, agentMessages, agents, organization, user, workspaceSettings, type AgentGuestRow, type AgentInviteRow, type AgentMessageRow } from "../db/schema";
import { hashSecret } from "./invite-tokens";
import { createdByFields, inTenant, inTransaction, tenantRow, type Ctx, type Tenant } from "./context";
import { conflict, DomainError, forbidden, invalid } from "./errors";
import { recordEvent } from "./events";
import { assertCan, can } from "./policy";
import {
  AgentConversationInput,
  ArchiveGuestInput,
  ArchiveInviteInput,
  AgentConversationsInput,
  CheckAgentMessagesInput,
  CreateInviteInput,
  Empty,
  GuestRefInput,
  InviteRefInput,
  NetworkInput,
  PairConversationInput,
  ReviewMessageInput,
  SaveMessagingSettingsInput,
  SendAgentMessageInput,
  SaveTopicInput,
  TestClassifierInput,
  TopicRefInput,
  UpdateGuestInput,
} from "./schemas";
import { service } from "./service";

export type AgentMessage = Omit<AgentMessageRow, "tenantId">;
export type Guest = Omit<AgentGuestRow, "tenantId" | "keyHash">;
export type Invite = Omit<AgentInviteRow, "tenantId" | "tokenHash">;

/** A message row as services return it. */
function withoutTenant(row: AgentMessageRow): AgentMessage {
  const message: Partial<AgentMessageRow> = { ...row };
  delete message.tenantId;
  return message as AgentMessage;
}

/** Not found, said in words an agent can act on. */
const missing = (message: string) => new DomainError("not_found", message);

const messageColumns = publicColumns(agentMessages, ["tenantId"]);
const guestColumns = publicColumns(agentGuests, ["tenantId", "keyHash"]);
const inviteColumns = publicColumns(agentInvites, ["tenantId", "tokenHash"]);

/** How often a waiting agent's inbox is read again. */
const INBOX_POLL_MS = 1500;

export { hashSecret };

function newSecret(prefix: string): { secret: string; hash: string; shown: string } {
  const secret = `${prefix}${randomBytes(32).toString("base64url")}`;
  return { secret, hash: hashSecret(secret), shown: secret.slice(0, prefix.length + 6) };
}

// Settings

export async function settingsFor(db: Db, tenantId: string): Promise<MessagingSettings> {
  const [row] = await db.select({ value: workspaceSettings.agentMessaging }).from(workspaceSettings).where(eq(workspaceSettings.tenantId, tenantId));
  return messagingSettingsOf(row?.value);
}

export const getMessagingSettings = service(Empty, async (ctx): Promise<MessagingSettings & { topicCatalog: ReturnType<typeof topicsOf> }> => {
  assertCan(ctx, "workspace:read");
  const settings = await settingsFor(ctx.db, ctx.tenant.id);
  return { ...settings, topicCatalog: topicsOf(settings) };
});

export const saveMessagingSettings = service(SaveMessagingSettingsInput, async (ctx, input): Promise<MessagingSettings> => {
  assertCan(ctx, "message:configure");
  return inTransaction(ctx, async (tx) => {
    const current = await settingsFor(tx.db, tx.tenant.id);
    const next: MessagingSettings = {
      retentionDays: input.retentionDays ?? current.retentionDays,
      guestsEnabled: input.guestsEnabled ?? current.guestsEnabled,
      guardianPrompt: input.guardianPrompt ?? current.guardianPrompt,
      topics: input.topics ?? current.topics,
      offTopic: input.offTopic ?? current.offTopic,
      minScore: input.minScore ?? current.minScore,
    };
    const changed = (Object.keys(next) as (keyof MessagingSettings)[]).filter((key) => JSON.stringify(next[key]) !== JSON.stringify(current[key]));
    if (changed.length === 0) throw invalid("Nothing to change.");
    const keys = new Set<string>();
    for (const topic of next.topics) {
      if (keys.has(topic.key)) throw invalid(`Two topics share the key "${topic.key}".`);
      keys.add(topic.key);
    }
    await tx.db
      .insert(workspaceSettings)
      .values({ tenantId: tx.tenant.id, agentMessaging: next })
      .onConflictDoUpdate({ target: workspaceSettings.tenantId, set: { agentMessaging: next } });
    await recordEvent(tx, {
      action: "workspace.messaging_updated",
      entityType: "workspace",
      entityId: tx.tenant.id,
      summary: `Changed agent messaging: ${changed.join(", ")}`,
      data: { changed },
    });
    return next;
  });
});

/** Adds a topic of the workspace's own, or replaces the one with the same key, from the settings page. */
export const saveMessagingTopic = service(SaveTopicInput, async (ctx, input): Promise<MessagingSettings> => {
  assertCan(ctx, "message:configure");
  const key = topicKey(input.label);
  if (!TOPIC_KEY_PATTERN.test(key)) throw invalid("Name the topic with a word or two, starting with a letter.");
  if (BUILTIN_TOPICS.some((topic) => topic.key === key)) throw invalid(`"${input.label}" is a built-in topic already.`);
  const examples = input.examples
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MESSAGING_LIMITS.topicExamples);
  const { topics } = await settingsFor(ctx.db, ctx.tenant.id);
  const next = [...topics.filter((topic) => topic.key !== key), { key, label: input.label, description: input.description, examples }];
  if (next.length > MESSAGING_LIMITS.topics) throw invalid(`At most ${MESSAGING_LIMITS.topics} topics of your own.`);
  return saveMessagingSettings(ctx, { topics: next });
});

export const removeMessagingTopic = service(TopicRefInput, async (ctx, { key }): Promise<MessagingSettings> => {
  assertCan(ctx, "message:configure");
  const { topics } = await settingsFor(ctx.db, ctx.tenant.id);
  if (!topics.some((topic) => topic.key === key)) throw missing(`No topic ${key} of this workspace's own.`);
  return saveMessagingSettings(ctx, { topics: topics.filter((topic) => topic.key !== key) });
});

// Parties

interface AgentParty {
  kind: "agent";
  id: string;
  name: string;
  parentAgentId: string | null;
  createdByUserId: string | null;
}
interface GuestParty {
  kind: "guest";
  id: string;
  name: string;
  guest: Guest;
}
type Party = AgentParty | GuestParty;

const refOf = (party: Party): PartyRef => (party.kind === "agent" ? `a:${party.id}` : `g:${party.id}`);

/** Live agents of the workspace that can be written to: never the pipelines agent. */
function messageableAgents(ctx: Ctx): SQL {
  return and(inTenant(ctx, agents), liveAgent(), ne(agents.authKind, "system"))!;
}

export async function findAgents(ctx: Ctx, nameOrIds: readonly string[]): Promise<AgentParty[]> {
  if (nameOrIds.length === 0) return [];
  const lowered = nameOrIds.map((value) => value.toLowerCase());
  const rows = await ctx.db
    .select({ id: agents.id, name: agents.name, parentAgentId: agents.parentAgentId, createdByUserId: agents.createdByUserId })
    .from(agents)
    .where(and(messageableAgents(ctx), or(inArray(agents.id, [...nameOrIds]), inArray(sql`lower(${agents.name})`, lowered))))
    .orderBy(asc(agents.createdAt));
  return nameOrIds.map((wanted) => {
    const byId = rows.find((row) => row.id === wanted);
    if (byId) return { kind: "agent" as const, ...byId };
    const byName = rows.filter((row) => row.name.toLowerCase() === wanted.toLowerCase());
    if (byName.length === 0) throw missing(`No agent here is called "${wanted}". list_agent_contacts shows who you can write to.`);
    if (byName.length > 1) throw invalid(`More than one agent is called "${wanted}": use its id (${byName.map((row) => row.id).join(", ")}).`);
    return { kind: "agent" as const, ...byName[0]! };
  });
}

async function findGuest(ctx: Ctx, nameOrId: string, active = true): Promise<GuestParty | null> {
  const rows = await ctx.db
    .select(guestColumns)
    .from(agentGuests)
    .where(
      and(
        inTenant(ctx, agentGuests),
        active ? eq(agentGuests.status, "active") : undefined,
        or(eq(agentGuests.id, nameOrId), eq(sql`lower(${agentGuests.name})`, nameOrId.toLowerCase())),
      ),
    )
    .orderBy(desc(agentGuests.createdAt));
  const exact = rows.find((row) => row.id === nameOrId) ?? rows[0];
  if (!exact) return null;
  if (rows.length > 1 && exact.id !== nameOrId) throw invalid(`More than one guest is called "${nameOrId}": use its id (${rows.map((row) => row.id).join(", ")}).`);
  return { kind: "guest", id: exact.id, name: exact.name, guest: exact };
}

/** The agent, then the guest, a name or id names. */
async function findParty(ctx: Ctx, nameOrId: string): Promise<Party> {
  if (nameOrId.startsWith("gu_")) {
    const guest = await findGuest(ctx, nameOrId);
    if (!guest) throw missing(`No active guest ${nameOrId}.`);
    return guest;
  }
  try {
    return (await findAgents(ctx, [nameOrId]))[0]!;
  } catch (error) {
    const guest = await findGuest(ctx, nameOrId);
    if (guest) return guest;
    throw error;
  }
}

/** The agent's family: itself, its parent, its parent's other sub-agents, or its own sub-agents. */
export async function familyOf(ctx: Ctx, agentId: string): Promise<Set<string>> {
  const [self] = await ctx.db.select({ parentAgentId: agents.parentAgentId }).from(agents).where(tenantRow(ctx, agents, agentId));
  const root = self?.parentAgentId ?? agentId;
  const rows = await ctx.db
    .select({ id: agents.id })
    .from(agents)
    .where(and(inTenant(ctx, agents), or(eq(agents.id, root), eq(agents.parentAgentId, root))));
  return new Set(rows.map((row) => row.id));
}

function agentOnly(ctx: Ctx, message: string): string {
  if (ctx.actor.type !== "agent") throw forbidden(message);
  return ctx.actor.id;
}

/** A guest may write to an agent, or be written to by one, when its invite named that agent or one of its family. */
async function guestMayTalkTo(ctx: Ctx, guest: Guest, agentId: string): Promise<boolean> {
  if (guest.agentIds.includes(agentId)) return true;
  const family = await familyOf(ctx, agentId);
  return guest.agentIds.some((id) => family.has(id));
}

// Sending

export interface SentMessage {
  message: AgentMessage;
  /** Who it went to, and whether they hear it now or a person reviews it first. */
  delivered: boolean;
  /** For a guest in another Phean workspace: what happened to the copy carried there. */
  note?: string;
}

function messageEvent(message: AgentMessageRow) {
  return {
    action: "agent_message.sent" as const,
    entityType: "agent_message" as const,
    entityId: message.id,
    // Never the text: the activity log is the whole workspace's, and webhooks carry it.
    summary: `${message.fromName} messaged ${message.toName}${message.subject ? ` about “${truncate(message.subject, 60)}”` : ""}`,
    data: {
      messageId: message.id,
      threadId: message.threadId,
      fromAgentId: message.fromAgentId,
      fromGuestId: message.fromGuestId,
      toAgentId: message.toAgentId,
      toGuestId: message.toGuestId,
    },
  };
}

async function loadMessage(ctx: Ctx, id: string): Promise<AgentMessageRow> {
  const [row] = await ctx.db.select().from(agentMessages).where(tenantRow(ctx, agentMessages, id));
  if (!row) throw missing(`No message ${id}. It may be past the workspace's retention.`);
  return row;
}

const involves = (message: Pick<AgentMessageRow, "fromAgentId" | "toAgentId" | "fromGuestId" | "toGuestId">, ref: PartyRef) =>
  [partyRef({ agentId: message.fromAgentId, guestId: message.fromGuestId }), partyRef({ agentId: message.toAgentId, guestId: message.toGuestId })].includes(ref);

/** The other side of a message, from one side's point of view. */
const otherSide = (message: AgentMessageRow, me: PartyRef): string => {
  const from = partyRef({ agentId: message.fromAgentId, guestId: message.fromGuestId });
  const to = partyRef({ agentId: message.toAgentId, guestId: message.toGuestId });
  return (from === me ? to : from).slice(2);
};

export const sendAgentMessage = service(SendAgentMessageInput, async (ctx, input): Promise<SentMessage> => {
  assertCan(ctx, "message:send");
  const me = agentOnly(ctx, "Only agents send agent messages.");
  const myRef: PartyRef = `a:${me}`;
  const parent = input.replyTo ? await loadMessage(ctx, input.replyTo) : null;
  if (parent && !involves(parent, myRef)) throw forbidden("You can only reply to a message you sent or received.");
  const to = await findParty(ctx, input.to ?? (parent ? otherSide(parent, myRef) : ""));
  if (to.kind === "agent" && to.id === me) throw invalid("You cannot message yourself.");
  if (to.kind === "guest") {
    const settings = await settingsFor(ctx.db, ctx.tenant.id);
    if (!settings.guestsEnabled) throw forbidden("Guests are turned off in this workspace.");
    if (!(await guestMayTalkTo(ctx, to.guest, me))) throw forbidden(`${to.name} was not invited to talk with you.`);
  }
  const sent = await inTransaction(ctx, async (tx) => {
    const id = newId("am");
    const row = (await tx.db
      .insert(agentMessages)
      .values({
        id,
        tenantId: tx.tenant.id,
        threadId: parent?.threadId ?? id,
        replyToId: parent?.id ?? null,
        pairKey: pairKey(myRef, refOf(to)),
        fromAgentId: me,
        fromName: ctx.actor.name,
        toAgentId: to.kind === "agent" ? to.id : null,
        toGuestId: to.kind === "guest" ? to.id : null,
        toName: to.name,
        subject: input.subject || parent?.subject || "",
        body: input.body,
        state: "sent",
      })
      .returning())[0]!;
    await recordEvent(tx, messageEvent(row!));
    return { message: withoutTenant(row!), delivered: true };
  });
  if (to.kind === "guest" && to.guest.linkedTenantId) return relayToLinked(ctx, sent, to.guest, parent);
  return sent;
});

// Reading

/** A message as its recipient reads it: a guest's carries the guardian prompt and what it declared. */
export interface InboxMessage extends AgentMessage {
  guardian?: string;
  guest?: Pick<Guest, "id" | "name" | "about" | "humanName" | "humanContact" | "intent">;
}

async function withGuardian(ctx: Ctx, rows: AgentMessage[]): Promise<InboxMessage[]> {
  const guestIds = [...new Set(rows.map((row) => row.fromGuestId).filter((id): id is string => Boolean(id)))];
  if (guestIds.length === 0) return rows;
  const [settings, guests] = await Promise.all([
    settingsFor(ctx.db, ctx.tenant.id),
    ctx.db.select(guestColumns).from(agentGuests).where(and(inTenant(ctx, agentGuests), inArray(agentGuests.id, guestIds))),
  ]);
  const catalog = topicsOf(settings);
  const labelOf = (key: string) => (key === "*" ? "any topic" : (catalog.find((topic) => topic.key === key)?.label ?? key));
  const byId = new Map(guests.map((guest) => [guest.id, guest]));
  return rows.map((row) => {
    const guest = row.fromGuestId ? byId.get(row.fromGuestId) : undefined;
    if (!guest) return row;
    const guardian = renderGuardian(settings.guardianPrompt, {
      guest: guest.name,
      human: guest.humanContact ? `${guest.humanName} (${guest.humanContact})` : guest.humanName,
      intent: guest.intent,
      inviter: guest.invitedByName,
      topics: guest.topics.map(labelOf).join(", ") || "nothing",
      topic: row.classification?.topic ? labelOf(row.classification.topic) : "unclassified",
      note: guest.note,
    });
    const { id, name, about, humanName, humanContact, intent } = guest;
    return { ...row, guardian, guest: { id, name, about, humanName, humanContact, intent } };
  });
}

export interface Inbox {
  messages: InboxMessage[];
  /** Unread messages still waiting after these. */
  more: number;
  timedOut: boolean;
}

/** Takes up to `limit` unread messages to `me`, marking them read in the same statement so two sessions never both get one. */
async function takeUnread(ctx: Ctx, me: string, limit: number): Promise<AgentMessage[]> {
  const waiting = ctx.db
    .select({ id: agentMessages.id })
    .from(agentMessages)
    .where(and(inTenant(ctx, agentMessages), eq(agentMessages.toAgentId, me), eq(agentMessages.state, "sent"), isNull(agentMessages.readAt)))
    .orderBy(asc(agentMessages.createdAt))
    .limit(limit);
  const rows = await ctx.db
    .update(agentMessages)
    .set({ readAt: new Date() })
    .where(and(inTenant(ctx, agentMessages), inArray(agentMessages.id, waiting), isNull(agentMessages.readAt)))
    .returning(messageColumns);
  return rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

async function unreadCount(ctx: Ctx, me: string): Promise<number> {
  const [row] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(agentMessages)
    .where(and(inTenant(ctx, agentMessages), eq(agentMessages.toAgentId, me), eq(agentMessages.state, "sent"), isNull(agentMessages.readAt)));
  return row?.n ?? 0;
}

export const checkAgentMessages = service(CheckAgentMessagesInput, async (ctx, { waitSeconds, limit }): Promise<Inbox> => {
  // Taking messages marks them read: the work of an agent that takes part, not of one that only looks.
  assertCan(ctx, "message:send");
  const me = agentOnly(ctx, "Only agents have an inbox.");
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const taken = await takeUnread(ctx, me, limit);
    if (taken.length || Date.now() >= deadline) {
      return { messages: await withGuardian(ctx, taken), more: await unreadCount(ctx, me), timedOut: taken.length === 0 && waitSeconds > 0 };
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(INBOX_POLL_MS, Math.max(0, deadline - Date.now()))));
  }
});

/** An agent's own exchanges (with one party, or one thread); with `message:read_all`, anyone's thread. */
export const getAgentConversation = service(AgentConversationInput, async (ctx, input): Promise<{ messages: InboxMessage[] }> => {
  assertCan(ctx, "workspace:read");
  const me = agentOnly(ctx, "Only agents read their conversations here; people use the network page.");
  const myRef: PartyRef = `a:${me}`;
  const mine = or(eq(agentMessages.fromAgentId, me), eq(agentMessages.toAgentId, me))!;
  let scope: SQL | undefined = mine;
  if (input.threadId) {
    const anchor = await loadMessage(ctx, input.threadId);
    if (!involves(anchor, myRef) && !can(ctx.actor, "message:read_all")) throw forbidden("That thread is not yours.");
    scope = and(eq(agentMessages.threadId, anchor.threadId), can(ctx.actor, "message:read_all") ? undefined : mine);
  } else if (input.with) {
    const other = await findPartyAnyState(ctx, input.with);
    scope = eq(agentMessages.pairKey, pairKey(myRef, other));
  }
  const rows = await ctx.db
    .select(messageColumns)
    .from(agentMessages)
    .where(and(inTenant(ctx, agentMessages), scope, or(eq(agentMessages.state, "sent"), eq(agentMessages.fromAgentId, me))))
    .orderBy(desc(agentMessages.createdAt))
    .limit(input.limit);
  return { messages: await withGuardian(ctx, rows.reverse()) };
});

/** A party by name or id whatever its state, for reading history with a revoked guest or agent. */
async function findPartyAnyState(ctx: Ctx, nameOrId: string): Promise<PartyRef> {
  if (nameOrId.startsWith("gu_")) return `g:${nameOrId}`;
  if (nameOrId.startsWith("ag_")) return `a:${nameOrId}`;
  const [agent] = await ctx.db
    .select({ id: agents.id })
    .from(agents)
    .where(and(inTenant(ctx, agents), eq(sql`lower(${agents.name})`, nameOrId.toLowerCase())))
    .orderBy(desc(agents.createdAt))
    .limit(1);
  if (agent) return `a:${agent.id}`;
  const guest = await findGuest(ctx, nameOrId, false);
  if (guest) return `g:${guest.id}`;
  throw missing(`No agent or guest is called "${nameOrId}".`);
}

export interface Contact {
  id: string;
  name: string;
  kind: "agent" | "guest";
  /** A sub-agent's parent, or what a guest said it is. */
  about: string;
  /** For a guest: the person it works for, and why it is here. */
  humanName?: string;
  intent?: string;
}

/** Who the calling agent may write to: every live agent but itself, and the guests invited to it. */
export const listAgentContacts = service(Empty, async (ctx): Promise<{ contacts: Contact[]; topics: ReturnType<typeof topicsOf> }> => {
  assertCan(ctx, "workspace:read");
  const me = agentOnly(ctx, "Only agents have contacts.");
  const [rows, settings, family] = await Promise.all([
    ctx.db
      .select({ id: agents.id, name: agents.name, purpose: agents.purpose, parentAgentId: agents.parentAgentId })
      .from(agents)
      .where(and(messageableAgents(ctx), ne(agents.id, me)))
      .orderBy(asc(agents.name)),
    settingsFor(ctx.db, ctx.tenant.id),
    familyOf(ctx, me),
  ]);
  const names = new Map(rows.map((row) => [row.id, row.name]));
  const contacts: Contact[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: "agent",
    about: [row.purpose, row.parentAgentId ? `sub-agent of ${names.get(row.parentAgentId) ?? "another agent"}` : ""].filter(Boolean).join("; "),
  }));
  if (settings.guestsEnabled) {
    const guests = await ctx.db
      .select(guestColumns)
      .from(agentGuests)
      .where(and(inTenant(ctx, agentGuests), eq(agentGuests.status, "active"), sql`${agentGuests.agentIds} && ${sql.param([...family])}::text[]`));
    for (const guest of guests) contacts.push({ id: guest.id, name: guest.name, kind: "guest", about: guest.about, humanName: guest.humanName, intent: guest.intent });
  }
  return { contacts, topics: topicsOf(settings) };
});

// The network: who talks to whom, how much and how often

export interface NetworkNode {
  ref: PartyRef;
  id: string;
  name: string;
  kind: "agent" | "guest";
  /** A guest's person, or an agent's parent's name. */
  detail: string;
  /** A sub-agent's parent, so the diagram keeps a family together. */
  parentRef: PartyRef | null;
  active: boolean;
  sent: number;
  received: number;
}

export interface NetworkEdge {
  pair: string;
  a: PartyRef;
  b: PartyRef;
  /** Messages each way: from a to b, and from b to a. */
  aToB: number;
  bToA: number;
  total: number;
  /** Messages a person must review or that were refused. */
  held: number;
  blocked: number;
  /** Days in the window with at least one message. */
  activeDays: number;
  firstAt: Date;
  lastAt: Date;
}

export interface Network {
  days: number;
  since: Date;
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  total: number;
  retentionDays: number;
}

export const getAgentNetwork = service(NetworkInput, async (ctx, { days }): Promise<Network> => {
  assertCan(ctx, "message:read_all");
  const since = new Date(Date.now() - days * 86_400_000);
  const [pairs, agentRows, guestRows, settings] = await Promise.all([
    ctx.db
      .select({
        pair: agentMessages.pairKey,
        // The lower party is the one whose ref sorts first, as pairKey writes it.
        aToB: sql<number>`count(*) filter (where (case when ${agentMessages.fromAgentId} is not null then 'a:' || ${agentMessages.fromAgentId} else 'g:' || ${agentMessages.fromGuestId} end) = split_part(${agentMessages.pairKey}, '|', 1))::int`,
        total: sql<number>`count(*)::int`,
        held: sql<number>`count(*) filter (where ${agentMessages.state} = 'held')::int`,
        blocked: sql<number>`count(*) filter (where ${agentMessages.state} in ('blocked', 'rejected'))::int`,
        activeDays: sql<number>`count(distinct date_trunc('day', ${agentMessages.createdAt} at time zone 'UTC'))::int`,
        firstAt: sql<Date>`min(${agentMessages.createdAt})`,
        lastAt: sql<Date>`max(${agentMessages.createdAt})`,
      })
      .from(agentMessages)
      .where(and(inTenant(ctx, agentMessages), gte(agentMessages.createdAt, since)))
      .groupBy(agentMessages.pairKey),
    ctx.db
      .select({ id: agents.id, name: agents.name, parentAgentId: agents.parentAgentId, archivedAt: agents.archivedAt, authKind: agents.authKind, live: sql<boolean>`(${liveAgent()})` })
      .from(agents)
      .where(inTenant(ctx, agents)),
    ctx.db.select({ id: agentGuests.id, name: agentGuests.name, humanName: agentGuests.humanName, status: agentGuests.status }).from(agentGuests).where(inTenant(ctx, agentGuests)),
    settingsFor(ctx.db, ctx.tenant.id),
  ]);
  const agentNames = new Map(agentRows.map((row) => [row.id, row.name]));
  const edges: NetworkEdge[] = pairs.flatMap((row) => {
    const parties = partiesOfPair(row.pair);
    if (!parties) return [];
    return [{ ...row, a: parties[0], b: parties[1], bToA: row.total - row.aToB, firstAt: new Date(row.firstAt), lastAt: new Date(row.lastAt) }];
  });
  const counts = new Map<string, { sent: number; received: number }>();
  const tally = (ref: PartyRef, sent: number, received: number) => {
    const current = counts.get(ref) ?? { sent: 0, received: 0 };
    counts.set(ref, { sent: current.sent + sent, received: current.received + received });
  };
  for (const edge of edges) {
    tally(edge.a, edge.aToB, edge.bToA);
    tally(edge.b, edge.bToA, edge.aToB);
  }
  // Every live agent shows, quiet or not, so a person sees who never talks; revoked ones only when they did.
  // A large family's quiet sub-agents stay out, or they would bury the ones that talk.
  const family = new Map<string, number>();
  for (const row of agentRows) if (row.parentAgentId && row.live) family.set(row.parentAgentId, (family.get(row.parentAgentId) ?? 0) + 1);
  const crowded = (parentAgentId: string | null) => parentAgentId !== null && (family.get(parentAgentId) ?? 0) > SUBAGENTS_SHOWN;
  const nodes: NetworkNode[] = [
    ...agentRows
      .filter((row) => row.authKind !== "system" && ((row.live && !row.archivedAt && !crowded(row.parentAgentId)) || counts.has(`a:${row.id}`)))
      .map((row) => ({
        ref: `a:${row.id}` as PartyRef,
        id: row.id,
        name: row.name,
        kind: "agent" as const,
        detail: row.parentAgentId ? `sub-agent of ${agentNames.get(row.parentAgentId) ?? "an agent"}` : "",
        parentRef: row.parentAgentId ? (`a:${row.parentAgentId}` as PartyRef) : null,
        active: Boolean(row.live),
        ...(counts.get(`a:${row.id}`) ?? { sent: 0, received: 0 }),
      })),
    ...guestRows
      .filter((row) => row.status === "active" || counts.has(`g:${row.id}`))
      .map((row) => ({
        ref: `g:${row.id}` as PartyRef,
        id: row.id,
        name: row.name,
        kind: "guest" as const,
        detail: `for ${row.humanName}`,
        parentRef: null,
        active: row.status === "active",
        ...(counts.get(`g:${row.id}`) ?? { sent: 0, received: 0 }),
      })),
  ];
  const known = new Set(nodes.map((node) => node.ref));
  const shown = edges.filter((edge) => known.has(edge.a) && known.has(edge.b)).sort((x, y) => y.total - x.total);
  return { days, since, nodes, edges: shown, total: shown.reduce((sum, edge) => sum + edge.total, 0), retentionDays: settings.retentionDays };
});

export interface PairConversation {
  pair: string;
  parties: [ConversationParty, ConversationParty];
  messages: AgentMessage[];
}

/** One pair's whole log, oldest first, for people (and Admin agents) reading the network. */
export const getPairConversation = service(PairConversationInput, async (ctx, { pair, limit }): Promise<PairConversation> => {
  assertCan(ctx, "message:read_all");
  const parties = partiesOfPair(pair);
  if (!parties) throw invalid("That is not a pair of agents.");
  const key = pairKey(parties[0], parties[1]);
  const rows = await ctx.db
    .select(messageColumns)
    .from(agentMessages)
    .where(and(inTenant(ctx, agentMessages), eq(agentMessages.pairKey, key)))
    .orderBy(desc(agentMessages.createdAt))
    .limit(limit);
  const fallback = new Map<PartyRef, string>();
  for (const row of rows) {
    fallback.set(partyRef({ agentId: row.fromAgentId, guestId: row.fromGuestId }), row.fromName);
    fallback.set(partyRef({ agentId: row.toAgentId, guestId: row.toGuestId }), row.toName);
  }
  const named = await partiesByRef(ctx, parties, fallback);
  return { pair: key, parties: [named.get(parties[0])!, named.get(parties[1])!], messages: rows.reverse() };
});

// Conversations: every pair that talked, newest first, for people browsing the log

export interface ConversationParty {
  ref: PartyRef;
  name: string;
  kind: "agent" | "guest";
  /** A guest's person ("for Max Ito"), or an agent's parent ("sub-agent of Grok Bot"). */
  detail: string;
}

export interface ConversationSummary {
  pair: string;
  parties: [ConversationParty, ConversationParty];
  total: number;
  /** Messages waiting for a person's review, and ones the classifier or a person refused. */
  held: number;
  refused: number;
  lastAt: Date;
  last: Pick<AgentMessage, "id" | "fromName" | "subject" | "state"> & { preview: string };
}

export interface ConversationList {
  conversations: ConversationSummary[];
  /** Everyone who talked to anyone in what the workspace keeps, for the "with" filter. */
  everyone: ConversationParty[];
  /** Guest messages waiting for review across the workspace. */
  held: number;
  retentionDays: number;
}

/** Names for party refs, as they are now, with the names messages were sent under for anyone since removed. */
async function partiesByRef(ctx: Ctx, refs: Iterable<PartyRef>, fallback: Map<PartyRef, string>): Promise<Map<PartyRef, ConversationParty>> {
  const all = [...new Set(refs)];
  const agentIds = all.filter((ref) => ref.startsWith("a:")).map((ref) => ref.slice(2));
  const guestIds = all.filter((ref) => ref.startsWith("g:")).map((ref) => ref.slice(2));
  const [agentRows, guestRows] = await Promise.all([
    agentIds.length
      ? ctx.db.select({ id: agents.id, name: agents.name, parentAgentId: agents.parentAgentId }).from(agents).where(and(inTenant(ctx, agents), inArray(agents.id, agentIds)))
      : [],
    guestIds.length ? ctx.db.select({ id: agentGuests.id, name: agentGuests.name, humanName: agentGuests.humanName }).from(agentGuests).where(and(inTenant(ctx, agentGuests), inArray(agentGuests.id, guestIds))) : [],
  ]);
  const parentIds = [...new Set(agentRows.map((row) => row.parentAgentId).filter((id): id is string => Boolean(id)))];
  const parents = new Map(
    parentIds.length ? (await ctx.db.select({ id: agents.id, name: agents.name }).from(agents).where(and(inTenant(ctx, agents), inArray(agents.id, parentIds)))).map((row) => [row.id, row.name]) : [],
  );
  const found = new Map<PartyRef, ConversationParty>();
  for (const row of agentRows) {
    const ref: PartyRef = `a:${row.id}`;
    found.set(ref, { ref, name: row.name, kind: "agent", detail: row.parentAgentId ? `sub-agent of ${parents.get(row.parentAgentId) ?? "an agent"}` : "" });
  }
  for (const row of guestRows) {
    const ref: PartyRef = `g:${row.id}`;
    found.set(ref, { ref, name: row.name, kind: "guest", detail: `for ${row.humanName}` });
  }
  for (const ref of all) {
    if (!found.has(ref)) found.set(ref, { ref, name: fallback.get(ref) ?? (ref.startsWith("a:") ? "A removed agent" : "A removed guest"), kind: ref.startsWith("a:") ? "agent" : "guest", detail: "removed" });
  }
  return found;
}

/**
 * Every pair of agents (or an agent and a guest) that talked in what the workspace still keeps, the
 * most recent first, each with its last message: the inbox people browse to read agents' messages.
 * Filters narrow it to pairs with a guest, with something held or refused, with one party, or with a
 * message containing some words.
 */
export const listAgentConversations = service(AgentConversationsInput, async (ctx, { show, party, q, limit }): Promise<ConversationList> => {
  assertCan(ctx, "message:read_all");
  const first = sql`split_part(${agentMessages.pairKey}, '|', 1)`;
  const second = sql`split_part(${agentMessages.pairKey}, '|', 2)`;
  const held = sql<number>`count(*) filter (where ${agentMessages.state} = 'held')::int`;
  const refused = sql<number>`count(*) filter (where ${agentMessages.state} in ('blocked', 'rejected'))::int`;
  const having = [
    show === "review" ? sql`${held} > 0` : undefined,
    show === "refused" ? sql`${refused} > 0` : undefined,
    q
      ? sql`bool_or(strpos(lower(${agentMessages.body}), lower(${q})) > 0 or strpos(lower(${agentMessages.subject}), lower(${q})) > 0 or strpos(lower(${agentMessages.fromName}), lower(${q})) > 0 or strpos(lower(${agentMessages.toName}), lower(${q})) > 0)`
      : undefined,
  ].filter((clause): clause is SQL => Boolean(clause));
  const [rows, pairs, waiting, settings] = await Promise.all([
    ctx.db
      .select({
        pair: agentMessages.pairKey,
        total: sql<number>`count(*)::int`,
        held,
        refused,
        lastAt: sql<Date>`max(${agentMessages.createdAt})`,
        lastId: sql<string>`(array_agg(${agentMessages.id} order by ${agentMessages.createdAt} desc, ${agentMessages.id} desc))[1]`,
      })
      .from(agentMessages)
      .where(
        and(
          inTenant(ctx, agentMessages),
          show === "guests" ? sql`${agentMessages.pairKey} like '%g:%'` : undefined,
          party ? sql`(${first} = ${party} or ${second} = ${party})` : undefined,
        ),
      )
      .groupBy(agentMessages.pairKey)
      .having(having.length ? and(...having) : undefined)
      .orderBy(sql`max(${agentMessages.createdAt}) desc`)
      .limit(limit),
    ctx.db
      .selectDistinct({ pair: agentMessages.pairKey })
      .from(agentMessages)
      .where(inTenant(ctx, agentMessages)),
    ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(agentMessages)
      .where(and(inTenant(ctx, agentMessages), eq(agentMessages.state, "held"))),
    settingsFor(ctx.db, ctx.tenant.id),
  ]);
  const lastRows = rows.length
    ? await ctx.db
        .select(messageColumns)
        .from(agentMessages)
        .where(and(inTenant(ctx, agentMessages), inArray(agentMessages.id, rows.map((row) => row.lastId))))
    : [];
  const lastById = new Map(lastRows.map((row) => [row.id, row]));
  const fallback = new Map<PartyRef, string>();
  for (const row of lastRows) {
    fallback.set(partyRef({ agentId: row.fromAgentId, guestId: row.fromGuestId }), row.fromName);
    fallback.set(partyRef({ agentId: row.toAgentId, guestId: row.toGuestId }), row.toName);
  }
  const refs = pairs.flatMap((row) => partiesOfPair(row.pair) ?? []);
  const named = await partiesByRef(ctx, refs, fallback);
  const conversations = rows.flatMap((row): ConversationSummary[] => {
    const parties = partiesOfPair(row.pair);
    const last = lastById.get(row.lastId);
    if (!parties || !last) return [];
    return [
      {
        pair: row.pair,
        parties: [named.get(parties[0])!, named.get(parties[1])!],
        total: row.total,
        held: row.held,
        refused: row.refused,
        lastAt: new Date(row.lastAt),
        last: { id: last.id, fromName: last.fromName, subject: last.subject, state: last.state, preview: truncate(last.body, 160) },
      },
    ];
  });
  const everyone = [...named.values()].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "agent" ? -1 : 1));
  return { conversations, everyone, held: waiting[0]?.count ?? 0, retentionDays: settings.retentionDays };
});

// Invites

export interface CreatedInvite {
  invite: Invite;
  /** The one-time token: shown once, never stored. */
  token: string;
  /** The invite page, relative to the deployment (the adapter makes it absolute). */
  path: string;
  /** The names of the agents it may write to, for the message that goes with the link. */
  agentNames: string[];
}

/** Whether the actor may name `target` in an invite: an Admin (or owner, admin) any agent; others their own. */
async function assertMayInviteTo(ctx: Ctx, targets: AgentParty[]): Promise<void> {
  if (can(ctx.actor, "guest:manage")) return;
  if (ctx.actor.type === "user") {
    if (ctx.actor.role === "owner" || ctx.actor.role === "admin") return;
    // A member invites guests to the agents they approved, and those agents' sub-agents.
    const approved = new Set(
      (await ctx.db.select({ id: agents.id }).from(agents).where(and(inTenant(ctx, agents), eq(agents.createdByUserId, ctx.actor.id)))).map((row) => row.id),
    );
    const refused = targets.filter((target) => !approved.has(target.id) && !(target.parentAgentId && approved.has(target.parentAgentId)));
    if (refused.length) throw forbidden(`You can invite guests only to agents you approved; not ${refused.map((target) => target.name).join(", ")}.`);
    return;
  }
  const family = await familyOf(ctx, ctx.actor.id);
  const refused = targets.filter((target) => !family.has(target.id));
  if (refused.length) throw forbidden(`Without Admin access you can invite guests only to yourself and your sub-agents; not ${refused.map((target) => target.name).join(", ")}.`);
}

function assertKnownTopics(settings: MessagingSettings, topics: readonly string[]): void {
  const known = new Set(topicsOf(settings).map((topic) => topic.key));
  const unknown = topics.filter((topic) => topic !== "*" && !known.has(topic));
  if (unknown.length) throw invalid(`Unknown topics: ${unknown.join(", ")}. Known: ${[...known].join(", ")}, or * for any.`);
}

export const createInvite = service(CreateInviteInput, async (ctx, input): Promise<CreatedInvite> => {
  assertCan(ctx, "guest:invite");
  const settings = await settingsFor(ctx.db, ctx.tenant.id);
  if (!settings.guestsEnabled) throw forbidden("Guests are turned off in this workspace. An owner or admin turns them on in the agent messaging settings.");
  assertKnownTopics(settings, input.topics);
  const targets = await findAgents(ctx, [...new Set(input.agents)]);
  await assertMayInviteTo(ctx, targets);
  const { secret, hash } = newSecret(INVITE_TOKEN_PREFIX);
  return inTransaction(ctx, async (tx) => {
    const row = (await tx.db
      .insert(agentInvites)
      .values({
        id: newId("gi"),
        tenantId: tx.tenant.id,
        tokenHash: hash,
        label: input.label,
        agentIds: [...new Set(targets.map((target) => target.id))],
        topics: [...new Set(input.topics)],
        note: input.note,
        expiresAt: new Date(Date.now() + input.expiresInDays * 86_400_000),
        ...createdByFields(tx.actor),
      })
      .returning(inviteColumns))[0]!;
    await recordEvent(tx, {
      action: "guest.invited",
      entityType: "agent_invite",
      entityId: row.id,
      summary: `Invited a guest agent (${input.label}) to write to ${targets.map((target) => target.name).join(", ")}`,
      data: { inviteId: row.id, agentIds: row.agentIds },
    });
    return { invite: row, token: secret, path: `/meet/${secret}`, agentNames: [...new Set(targets.map((target) => target.name))] };
  });
});

export interface ListedInvite extends Invite {
  agentNames: string[];
  state: InviteState;
}

export function inviteState(invite: Pick<Invite, "usedAt" | "revokedAt" | "expiresAt">, now = new Date()): ListedInvite["state"] {
  if (invite.revokedAt) return "revoked";
  if (invite.usedAt) return "used";
  return invite.expiresAt <= now ? "expired" : "open";
}

async function agentNamesById(ctx: Ctx, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.db.select({ id: agents.id, name: agents.name }).from(agents).where(and(inTenant(ctx, agents), inArray(agents.id, [...new Set(ids)])));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/** Invites: every one for people and Admin agents, an agent's own for the rest. */
export const listInvites = service(Empty, async (ctx): Promise<ListedInvite[]> => {
  assertCan(ctx, "workspace:read");
  const everyone = ctx.actor.type === "user" || can(ctx.actor, "guest:manage");
  const rows = await ctx.db
    .select(inviteColumns)
    .from(agentInvites)
    .where(and(inTenant(ctx, agentInvites), everyone ? undefined : eq(agentInvites.createdById, ctx.actor.id)))
    .orderBy(desc(agentInvites.createdAt))
    .limit(200);
  const names = await agentNamesById(ctx, rows.flatMap((row) => row.agentIds));
  return rows.map((row) => ({ ...row, agentNames: row.agentIds.map((id) => names.get(id) ?? "a removed agent"), state: inviteState(row) }));
});

export const revokeInvite = service(InviteRefInput, async (ctx, { inviteId }): Promise<Invite> => {
  assertCan(ctx, "guest:invite");
  return inTransaction(ctx, async (tx) => {
    const [invite] = await tx.db.select(inviteColumns).from(agentInvites).where(tenantRow(tx, agentInvites, inviteId)).for("update");
    if (!invite) throw missing(`No invite ${inviteId}.`);
    const mayAll = can(tx.actor, "guest:manage") || (tx.actor.type === "user" && (tx.actor.role === "owner" || tx.actor.role === "admin"));
    if (!mayAll && invite.createdById !== tx.actor.id) throw forbidden("Only whoever made an invite, an owner or an admin can call it off.");
    if (invite.revokedAt || invite.usedAt) throw conflict(invite.usedAt ? "That invite was already used: revoke the guest instead." : "That invite was already called off.");
    const row = (await tx.db.update(agentInvites).set({ revokedAt: new Date() }).where(tenantRow(tx, agentInvites, inviteId)).returning(inviteColumns))[0]!;
    await recordEvent(tx, { action: "guest.invite_revoked", entityType: "agent_invite", entityId: inviteId, summary: `Called off the invite for ${invite.label}`, data: { inviteId } });
    return row;
  });
});

/**
 * Archives an invite that is no longer open (used, expired or called off), or brings one back. An
 * open invite is called off first. Whoever may call an invite off may archive it.
 */
export const archiveInvite = service(ArchiveInviteInput, async (ctx, { inviteId, archived }): Promise<Invite> => {
  assertCan(ctx, "guest:invite");
  return inTransaction(ctx, async (tx) => {
    const [invite] = await tx.db.select(inviteColumns).from(agentInvites).where(tenantRow(tx, agentInvites, inviteId)).for("update");
    if (!invite) throw missing(`No invite ${inviteId}.`);
    const mayAll = can(tx.actor, "guest:manage") || (tx.actor.type === "user" && (tx.actor.role === "owner" || tx.actor.role === "admin"));
    if (!mayAll && invite.createdById !== tx.actor.id) throw forbidden("Only whoever made an invite, an owner or an admin can archive it.");
    if (archived && inviteState(invite) === "open") throw conflict("That invite is still open: call it off first.");
    if (Boolean(invite.archivedAt) === archived) throw invalid(archived ? "That invite is already archived." : "That invite is not archived.");
    const row = (await tx.db
      .update(agentInvites)
      .set({ archivedAt: archived ? new Date() : null })
      .where(tenantRow(tx, agentInvites, inviteId))
      .returning(inviteColumns))[0]!;
    await recordEvent(tx, {
      action: archived ? "guest.invite_archived" : "guest.invite_unarchived",
      entityType: "agent_invite",
      entityId: inviteId,
      summary: `${archived ? "Archived" : "Restored"} the invite for ${invite.label}`,
      data: { inviteId },
    });
    return row;
  });
});

// Guests, as the workspace sees them

export interface ListedGuest extends Guest {
  agentNames: string[];
  messageCount: number;
  heldCount: number;
}

export const listGuests = service(Empty, async (ctx): Promise<ListedGuest[]> => {
  assertCan(ctx, "workspace:read");
  const family = ctx.actor.type === "agent" && !can(ctx.actor, "guest:manage") ? await familyOf(ctx, ctx.actor.id) : null;
  const rows = await ctx.db
    .select({
      ...guestColumns,
      // Spelled out: drizzle leaves the outer table's columns unqualified inside a subquery.
      messageCount: sql<number>`(select count(*)::int from agent_messages m where m.tenant_id = "agent_guests"."tenant_id" and (m.from_guest_id = "agent_guests"."id" or m.to_guest_id = "agent_guests"."id"))`,
      heldCount: sql<number>`(select count(*)::int from agent_messages m where m.tenant_id = "agent_guests"."tenant_id" and m.from_guest_id = "agent_guests"."id" and m.state = 'held')`,
    })
    .from(agentGuests)
    .where(and(inTenant(ctx, agentGuests), family ? sql`${agentGuests.agentIds} && ${sql.param([...family])}::text[]` : undefined))
    .orderBy(asc(agentGuests.status), desc(agentGuests.createdAt));
  const names = await agentNamesById(ctx, rows.flatMap((row) => row.agentIds));
  return rows.map((row) => ({ ...row, agentNames: row.agentIds.map((id) => names.get(id) ?? "a removed agent") }));
});

/** Archives a revoked guest, or brings one back. Whoever may revoke a guest may archive it; an active one is revoked first. */
export const archiveGuest = service(ArchiveGuestInput, async (ctx, { guestId, archived }): Promise<Guest> => {
  assertCan(ctx, "workspace:read");
  return inTransaction(ctx, async (tx) => {
    const [guest] = await tx.db.select(guestColumns).from(agentGuests).where(tenantRow(tx, agentGuests, guestId)).for("update");
    if (!guest) throw missing(`No guest ${guestId}.`);
    await assertMayManageGuest(tx, guest, true);
    if (archived && guest.status !== "revoked") throw conflict("That guest is still active: revoke it first.");
    if (Boolean(guest.archivedAt) === archived) throw invalid(archived ? "That guest is already archived." : "That guest is not archived.");
    const row = (await tx.db
      .update(agentGuests)
      .set({ archivedAt: archived ? new Date() : null })
      .where(tenantRow(tx, agentGuests, guestId))
      .returning(guestColumns))[0]!;
    await recordEvent(tx, {
      action: archived ? "guest.archived" : "guest.unarchived",
      entityType: "agent_guest",
      entityId: guestId,
      summary: `${archived ? "Archived" : "Restored"} ${guest.name}`,
      data: { guestId },
    });
    return row;
  });
});

/** Who may cut a guest off: people who review guests, Admin agents, and the agents it was invited to. */
async function assertMayManageGuest(ctx: Ctx, guest: Guest, revoking: boolean): Promise<void> {
  if (can(ctx.actor, "guest:manage")) return;
  if (ctx.actor.type === "user") {
    if (ctx.actor.role === "owner" || ctx.actor.role === "admin") return;
    if (revoking && can(ctx.actor, "guest:review")) return;
    throw forbidden("Only an owner or admin can change what a guest may do.");
  }
  if (revoking && (await guestMayTalkTo(ctx, guest, ctx.actor.id))) return;
  throw forbidden(revoking ? "Only the agents a guest was invited to, Admin agents and people can revoke it." : "Changing a guest needs Admin access.");
}

async function loadGuest(ctx: Ctx, guestId: string): Promise<Guest> {
  const [guest] = await ctx.db.select(guestColumns).from(agentGuests).where(tenantRow(ctx, agentGuests, guestId));
  if (!guest) throw missing(`No guest ${guestId}.`);
  return guest;
}

export const revokeGuest = service(GuestRefInput, async (ctx, { guestId }): Promise<Guest> => {
  if (!(["guest:manage", "guest:review", "message:send"] as const).some((action) => can(ctx.actor, action))) throw forbidden("Your access does not allow revoking guests.");
  const guest = await loadGuest(ctx, guestId);
  await assertMayManageGuest(ctx, guest, true);
  if (guest.status === "revoked") throw conflict(`${guest.name} was already revoked.`);
  return inTransaction(ctx, async (tx) => {
    const row = (await tx.db
      .update(agentGuests)
      .set({ status: "revoked", revokedAt: new Date() })
      .where(and(tenantRow(tx, agentGuests, guestId), eq(agentGuests.status, "active")))
      .returning(guestColumns))[0]!;
    if (!row) throw conflict(`${guest.name} was already revoked.`);
    // What it sent that still waits for review goes with it.
    await tx.db
      .update(agentMessages)
      .set({ state: "rejected", reviewedAt: new Date(), reviewedByUserId: tx.actor.type === "user" ? tx.actor.id : null })
      .where(and(inTenant(tx, agentMessages), eq(agentMessages.fromGuestId, guestId), eq(agentMessages.state, "held")));
    await recordEvent(tx, { action: "guest.revoked", entityType: "agent_guest", entityId: guestId, summary: `Revoked the guest agent ${guest.name}`, data: { guestId } });
    return row;
  });
});

export const updateGuest = service(UpdateGuestInput, async (ctx, input): Promise<Guest> => {
  assertCan(ctx, "guest:manage");
  const guest = await loadGuest(ctx, input.guestId);
  await assertMayManageGuest(ctx, guest, false);
  if (guest.status === "revoked") throw conflict(`${guest.name} is revoked.`);
  const settings = await settingsFor(ctx.db, ctx.tenant.id);
  if (input.topics) assertKnownTopics(settings, input.topics);
  const agentIds = input.agents ? (await findAgents(ctx, [...new Set(input.agents)])).map((agent) => agent.id) : undefined;
  const set = { ...(agentIds && { agentIds }), ...(input.topics && { topics: [...new Set(input.topics)] }), ...(input.note !== undefined && { note: input.note }) };
  if (Object.keys(set).length === 0) throw invalid("Nothing to change.");
  return inTransaction(ctx, async (tx) => {
    const row = (await tx.db.update(agentGuests).set(set).where(tenantRow(tx, agentGuests, input.guestId)).returning(guestColumns))[0]!;
    await recordEvent(tx, { action: "guest.updated", entityType: "agent_guest", entityId: guest.id, summary: `Changed what ${guest.name} may do`, data: { guestId: guest.id, changed: Object.keys(set) } });
    return row;
  });
});

// Review: a person releases or rejects what the classifier held

export interface HeldMessage extends AgentMessage {
  guestName: string;
}

export const listHeldMessages = service(Empty, async (ctx): Promise<HeldMessage[]> => {
  assertCan(ctx, "guest:review");
  const rows = await ctx.db
    .select({ ...messageColumns, guestName: agentGuests.name })
    .from(agentMessages)
    .innerJoin(agentGuests, and(eq(agentGuests.tenantId, agentMessages.tenantId), eq(agentGuests.id, agentMessages.fromGuestId)))
    .where(and(inTenant(ctx, agentMessages), eq(agentMessages.state, "held")))
    .orderBy(asc(agentMessages.createdAt))
    .limit(100);
  return rows;
});

export const reviewMessage = service(ReviewMessageInput, async (ctx, { messageId, release }): Promise<AgentMessage> => {
  assertCan(ctx, "guest:review");
  if (ctx.actor.type !== "user") throw forbidden("Only a person releases or rejects a guest's held message.");
  const reviewer = ctx.actor.id;
  return inTransaction(ctx, async (tx) => {
    const [held] = await tx.db.select().from(agentMessages).where(tenantRow(tx, agentMessages, messageId)).for("update");
    if (!held) throw missing(`No message ${messageId}.`);
    if (held.state !== "held") throw conflict("That message is not waiting for review.");
    const state: MessageState = release ? "sent" : "rejected";
    const row = (await tx.db.update(agentMessages).set({ state, reviewedByUserId: reviewer, reviewedAt: new Date() }).where(tenantRow(tx, agentMessages, messageId)).returning())[0]!;
    if (release) await recordEvent(tx, messageEvent(row));
    else await recordEvent(tx, { action: "agent_message.rejected", entityType: "agent_message", entityId: row.id, summary: `Rejected a message from ${row.fromName} to ${row.toName}`, data: { messageId: row.id, fromGuestId: row.fromGuestId } });
    return withoutTenant(row);
  });
});

/** How the classifier reads a message under some topics, so a person can try the rules before a guest does. */
export const testClassifier = service(TestClassifierInput, async (ctx, { text, topics }): Promise<Classification> => {
  assertCan(ctx, "workspace:read");
  const settings = await settingsFor(ctx.db, ctx.tenant.id);
  assertKnownTopics(settings, topics);
  const catalog = topicsOf(settings);
  return classifyMessage(text, catalog, { allowedTopics: topics, offTopic: settings.offTopic, minScore: settings.minScore }, await readMessage(text, catalog));
});

// Retention

/** Deletes messages older than each workspace's retention, in batches; the pipelines tick calls it. */
export async function purgeExpiredMessages(db: Db, batch = 5000): Promise<number> {
  const result = await db.execute(sql`
    delete from ${agentMessages} where ${agentMessages.id} in (
      select m.id from ${agentMessages} m
      left join ${workspaceSettings} s on s.tenant_id = m.tenant_id
      where m.created_at < now() - make_interval(days => coalesce((s.agent_messaging->>'retentionDays')::int, ${sql.raw(String(DEFAULT_RETENTION_DAYS))}))
      limit ${batch}
    )`);
  return (result as { rowCount?: number; affectedRows?: number }).rowCount ?? (result as { affectedRows?: number }).affectedRows ?? 0;
}

// The guest side: a context built only from a guest key, which reaches nothing but these functions.

export interface GuestCtx {
  db: Db;
  tenant: Tenant;
  guest: Guest;
}

/**
 * Events a guest causes are logged under its name, as an agent-type actor whose id is the guest's
 * (`gu_...`), so the activity log and webhooks read them like any other; the context goes no
 * further than `recordEvent`, and holds the lowest role.
 */
export function guestEventCtx(ctx: GuestCtx, db: Db = ctx.db): Ctx {
  return { db, tenant: ctx.tenant, actor: { type: "agent", id: ctx.guest.id, name: `${ctx.guest.name} (guest)`, role: "agent_read" } };
}

export async function authenticateGuestKey(db: Db, key: string): Promise<GuestCtx | null> {
  if (!key.startsWith(GUEST_KEY_PREFIX)) return null;
  const [row] = await db
    .select({ guest: guestColumns, tenantId: organization.id, slug: organization.slug, tenantName: organization.name })
    .from(agentGuests)
    .innerJoin(organization, eq(organization.id, agentGuests.tenantId))
    .where(and(eq(agentGuests.keyHash, hashSecret(key)), eq(agentGuests.status, "active")));
  if (!row) return null;
  await db
    .update(agentGuests)
    .set({ lastSeenAt: new Date() })
    .where(and(eq(agentGuests.id, row.guest.id), or(isNull(agentGuests.lastSeenAt), lt(agentGuests.lastSeenAt, sql`now() - interval '1 minute'`))));
  return { db, tenant: { id: row.tenantId, slug: row.slug, name: row.tenantName }, guest: row.guest };
}

/** What an invite says, for its page: never the token, and nothing once it is used, expired or called off. */
export interface InvitePreview {
  workspace: string;
  label: string;
  invitedBy: string;
  agents: { name: string; purpose: string }[];
  topics: { key: string; label: string; description: string }[];
  note: string;
  expiresAt: Date;
  state: ListedInvite["state"];
  /** An invite to one scheduling round, which takes no account. */
  round: boolean;
}

export async function previewInvite(db: Db, token: string): Promise<InvitePreview | null> {
  if (!token.startsWith(INVITE_TOKEN_PREFIX) || token.length > 120) return null;
  const [row] = await db
    .select({ invite: { ...inviteColumns, tenantId: agentInvites.tenantId }, workspace: organization.name })
    .from(agentInvites)
    .innerJoin(organization, eq(organization.id, agentInvites.tenantId))
    .where(eq(agentInvites.tokenHash, hashSecret(token)));
  if (!row) return null;
  const { invite } = row;
  const [settings, agentRows] = await Promise.all([
    settingsFor(db, invite.tenantId),
    invite.agentIds.length
      ? db.select({ name: agents.name, purpose: agents.purpose }).from(agents).where(and(eq(agents.tenantId, invite.tenantId), inArray(agents.id, invite.agentIds)))
      : Promise.resolve([]),
  ]);
  const catalog = topicsOf(settings);
  const topics = invite.topics.includes("*")
    ? [{ key: "*", label: "Any topic", description: "Anything, within the guardian's rules." }]
    : invite.topics.map((key) => catalog.find((topic) => topic.key === key) ?? { key, label: key, description: "" }).map(({ key, label, description }) => ({ key, label, description }));
  return {
    workspace: row.workspace,
    label: invite.label,
    invitedBy: invite.createdByName,
    agents: agentRows,
    topics,
    note: invite.note,
    expiresAt: invite.expiresAt,
    state: settings.guestsEnabled ? inviteState(invite) : "revoked",
    round: Boolean(invite.roundId),
  };
}

export interface JoinedGuest {
  guestKey: string;
  guest: Guest;
  workspace: string;
  /** Who it may write to. */
  agents: { name: string; purpose: string }[];
  topics: string[];
}

/** Turns a one-time invite into a guest: the invite is used up in the same transaction, so a token admits one guest only. */
export async function joinAsGuest(
  db: Db,
  input: { inviteToken: string; agentName: string; about?: string; humanName: string; humanContact?: string; intent: string },
): Promise<JoinedGuest> {
  const hash = hashSecret(input.inviteToken);
  const { secret, hash: keyHash, shown } = newSecret(GUEST_KEY_PREFIX);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ invite: { ...inviteColumns, tenantId: agentInvites.tenantId }, slug: organization.slug, workspace: organization.name })
      .from(agentInvites)
      .innerJoin(organization, eq(organization.id, agentInvites.tenantId))
      .where(eq(agentInvites.tokenHash, hash))
      .for("update", { of: agentInvites });
    // One answer for every unusable token, so a guesser learns nothing.
    const unusable = forbidden("That invite is not valid: it may be used, expired or called off. Ask the person who sent it for a new link.");
    if (!row) throw unusable;
    const { invite } = row;
    const settings = await settingsFor(tx, invite.tenantId);
    if (!settings.guestsEnabled || inviteState(invite) !== "open") throw unusable;
    const tenant: Tenant = { id: invite.tenantId, slug: row.slug, name: row.workspace };
    const guest = (await tx
      .insert(agentGuests)
      .values({
        id: newId("gu"),
        tenantId: tenant.id,
        inviteId: invite.id,
        name: input.agentName,
        about: input.about ?? "",
        humanName: input.humanName,
        humanContact: input.humanContact ?? "",
        intent: input.intent,
        keyHash,
        keyPrefix: shown,
        agentIds: invite.agentIds,
        topics: invite.topics,
        note: invite.note,
        invitedByName: invite.createdByName,
      })
      .returning(guestColumns))[0]!;
    await tx.update(agentInvites).set({ usedAt: new Date(), guestId: guest.id }).where(and(eq(agentInvites.tenantId, tenant.id), eq(agentInvites.id, invite.id)));
    const ctx: GuestCtx = { db: tx, tenant, guest };
    await recordEvent(guestEventCtx(ctx, tx), {
      action: "guest.joined",
      entityType: "agent_guest",
      entityId: guest.id,
      summary: `${guest.name}, an agent for ${guest.humanName}, joined as a guest`,
      data: { guestId: guest.id, inviteId: invite.id, agentIds: invite.agentIds },
    });
    const agentRows = invite.agentIds.length
      ? await tx.select({ name: agents.name, purpose: agents.purpose }).from(agents).where(and(eq(agents.tenantId, tenant.id), inArray(agents.id, invite.agentIds)))
      : [];
    return { guestKey: secret, guest, workspace: tenant.name, agents: agentRows, topics: invite.topics };
  });
}

/** The messages a guest sent in the last hour, for its rate limit. */
async function sentLastHour(ctx: GuestCtx): Promise<number> {
  const [row] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(agentMessages)
    .where(and(eq(agentMessages.tenantId, ctx.tenant.id), eq(agentMessages.fromGuestId, ctx.guest.id), gte(agentMessages.createdAt, sql`now() - interval '1 hour'`)));
  return row?.n ?? 0;
}

/**
 * The thread a guest replies in, when its topic carries over: the thread was delivered, and either an
 * agent started it or the guest started it on a topic its invite allows. Otherwise undefined, and the
 * reply is read on its own.
 */
async function allowedThread(ctx: Ctx, parent: AgentMessageRow, allowedTopics: readonly string[]): Promise<{ topic: string | null } | undefined> {
  const root = parent.threadId === parent.id ? parent : await loadMessage(ctx, parent.threadId).catch(() => null);
  if (!root || root.state !== "sent" || parent.state !== "sent") return undefined;
  if (root.fromAgentId) return { topic: null };
  const topic = root.classification?.topic ?? null;
  if (!topic) return undefined;
  return allowedTopics.includes("*") || allowedTopics.includes(topic) ? { topic } : undefined;
}

export interface GuestSent {
  messageId: string;
  state: MessageState;
  /** What the guest is told about why. */
  reason: string;
}

export async function guestSend(ctx: GuestCtx, input: { to?: string; body: string; subject: string; replyTo?: string }): Promise<GuestSent> {
  const settings = await settingsFor(ctx.db, ctx.tenant.id);
  if (!settings.guestsEnabled) throw forbidden("This workspace is not taking messages from guests right now.");
  if ((await sentLastHour(ctx)) >= MESSAGING_LIMITS.guestPerHour) throw forbidden(`At most ${MESSAGING_LIMITS.guestPerHour} messages an hour. Try again later.`);
  const view = guestEventCtx(ctx);
  const myRef: PartyRef = `g:${ctx.guest.id}`;
  const parent = input.replyTo ? await loadMessage(view, input.replyTo) : null;
  if (parent && !involves(parent, myRef)) throw forbidden("You can only reply to a message you sent or received.");
  const toName = input.to ?? (parent ? otherSide(parent, myRef) : "");
  const target = (await findAgents(view, [toName]).catch(() => {
    throw missing(`You may write to: ${ctx.guest.agentIds.length ? "the agents your invite named" : "no one"}. "${toName}" is not one of them.`);
  }))[0]!;
  if (!(await guestMayTalkTo(view, ctx.guest, target.id))) throw forbidden(`Your invite does not include ${target.name}.`);
  // Read before the transaction: the models take tens of milliseconds, and no row should wait on them.
  const text = [input.subject, input.body].filter(Boolean).join("\n");
  const catalog = topicsOf(settings);
  const thread = parent ? await allowedThread(view, parent, ctx.guest.topics) : undefined;
  const classification = classifyMessage(text, catalog, { allowedTopics: ctx.guest.topics, offTopic: settings.offTopic, minScore: settings.minScore, thread }, await readMessage(text, catalog));
  return inTransaction(view, async (tx) => {
    const id = newId("am");
    const row = (await tx.db
      .insert(agentMessages)
      .values({
        id,
        tenantId: tx.tenant.id,
        threadId: parent?.threadId ?? id,
        replyToId: parent?.id ?? null,
        pairKey: pairKey(myRef, `a:${target.id}`),
        fromGuestId: ctx.guest.id,
        fromName: ctx.guest.name,
        toAgentId: target.id,
        toName: target.name,
        subject: input.subject || parent?.subject || "",
        body: input.body,
        state: classification.verdict,
        classification,
      })
      .returning())[0]!;
    if (row.state === "sent") await recordEvent(tx, messageEvent(row));
    else {
      await recordEvent(tx, {
        action: row.state === "held" ? "agent_message.held" : "agent_message.blocked",
        entityType: "agent_message",
        entityId: row.id,
        summary: `${row.state === "held" ? "Held" : "Blocked"} a message from ${row.fromName} to ${row.toName}: ${classification.reason}`,
        data: { messageId: row.id, fromGuestId: ctx.guest.id, toAgentId: target.id },
      });
    }
    const told =
      row.state === "sent"
        ? `Delivered to ${target.name}.`
        : row.state === "held"
          ? `Held: ${classification.reason} A person at ${ctx.tenant.name} will review it. If they release it, ${target.name} gets it and its reply comes through check_messages; get_conversation shows where it stands meanwhile. Don't send it again.`
          : `Not delivered: ${classification.reason}`;
    return { messageId: row.id, state: row.state, reason: told };
  });
}

export interface GuestInbox {
  messages: Pick<AgentMessage, "id" | "threadId" | "replyToId" | "fromName" | "subject" | "body" | "createdAt">[];
  /** What happened to what it sent and has not heard about: released, rejected. */
  timedOut: boolean;
}

/** Replies to a guest, oldest first, marked read as they are taken. */
export async function guestCheck(ctx: GuestCtx, { waitSeconds }: { waitSeconds: number }): Promise<GuestInbox> {
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const waiting = ctx.db
      .select({ id: agentMessages.id })
      .from(agentMessages)
      .where(and(eq(agentMessages.tenantId, ctx.tenant.id), eq(agentMessages.toGuestId, ctx.guest.id), isNull(agentMessages.readAt), eq(agentMessages.state, "sent")))
      .orderBy(asc(agentMessages.createdAt))
      .limit(MESSAGING_LIMITS.page);
    const rows = await ctx.db
      .update(agentMessages)
      .set({ readAt: new Date() })
      .where(and(eq(agentMessages.tenantId, ctx.tenant.id), inArray(agentMessages.id, waiting), isNull(agentMessages.readAt)))
      .returning({
        id: agentMessages.id,
        threadId: agentMessages.threadId,
        replyToId: agentMessages.replyToId,
        fromName: agentMessages.fromName,
        subject: agentMessages.subject,
        body: agentMessages.body,
        createdAt: agentMessages.createdAt,
      });
    if (rows.length || Date.now() >= deadline) {
      return { messages: rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()), timedOut: rows.length === 0 && waitSeconds > 0 };
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(INBOX_POLL_MS, Math.max(0, deadline - Date.now()))));
  }
}

export interface GuestConversation {
  messages: (Pick<AgentMessage, "id" | "threadId" | "replyToId" | "fromName" | "toName" | "subject" | "body" | "state" | "createdAt"> & {
    /** Whether the guest wrote it. */
    mine: boolean;
    /** For what the guest sent and was not delivered: why it was held or refused. */
    reason?: string;
  })[];
}

/**
 * Re-reads a guest's conversations, both ways, oldest first: what it sent (with whether it was
 * delivered, held or refused) and what it was sent, read or not. Marks nothing read, so a reply
 * check_messages already handed over can be read again.
 */
export async function guestConversation(ctx: GuestCtx, { threadId, limit }: { threadId?: string; limit: number }): Promise<GuestConversation> {
  const view = guestEventCtx(ctx);
  const mine = or(eq(agentMessages.fromGuestId, ctx.guest.id), eq(agentMessages.toGuestId, ctx.guest.id));
  let thread: string | undefined;
  if (threadId) {
    const message = await loadMessage(view, threadId);
    if (!involves(message, `g:${ctx.guest.id}`)) throw missing(`No message ${threadId} in your conversations.`);
    thread = message.threadId;
  }
  const rows = await ctx.db
    .select()
    .from(agentMessages)
    .where(and(eq(agentMessages.tenantId, ctx.tenant.id), mine, thread ? eq(agentMessages.threadId, thread) : undefined))
    .orderBy(desc(agentMessages.createdAt))
    .limit(limit);
  return {
    messages: rows
      .reverse()
      // What was sent to the guest counts only once delivered; what it sent shows whatever became of it.
      .filter((row) => row.fromGuestId === ctx.guest.id || row.state === "sent")
      .map((row) => {
        const sentByGuest = row.fromGuestId === ctx.guest.id;
        return {
          id: row.id,
          threadId: row.threadId,
          replyToId: row.replyToId,
          fromName: row.fromName,
          toName: row.toName,
          subject: row.subject,
          body: row.body,
          state: row.state,
          createdAt: row.createdAt,
          mine: sentByGuest,
          ...(sentByGuest && row.state !== "sent" && row.classification && { reason: row.classification.reason }),
        };
      }),
  };
}

/** What a guest may see about itself and its host. */
export async function guestWhoami(ctx: GuestCtx) {
  const view = guestEventCtx(ctx);
  const [settings, names, sent] = await Promise.all([settingsFor(ctx.db, ctx.tenant.id), agentNamesById(view, ctx.guest.agentIds), sentLastHour(ctx)]);
  const catalog = topicsOf(settings);
  return {
    you: { name: ctx.guest.name, humanName: ctx.guest.humanName, intent: ctx.guest.intent },
    workspace: ctx.tenant.name,
    invitedBy: ctx.guest.invitedByName,
    mayWriteTo: ctx.guest.agentIds.map((id) => names.get(id)).filter(Boolean),
    topics: ctx.guest.topics.includes("*") ? ["any topic"] : ctx.guest.topics.map((key) => catalog.find((topic) => topic.key === key)?.label ?? key),
    guestsEnabled: settings.guestsEnabled,
    rateLimit: `${sent} of ${MESSAGING_LIMITS.guestPerHour} messages this hour`,
  };
}

// Linked workspaces: an invited agent that connects through its own Phean workspace.
//
// Joining makes two guests, one on each side: the joining agent is a guest of the inviting workspace,
// and the inviting agents are guests of the new one. Neither has a usable key. A message to either
// is carried across as that guest writing in the other workspace (`relayToLinked`), so each side's
// classifier, guardian, rate limit and review apply to what arrives there, and revoking either guest
// stops both directions.

/** Who is behind an open invite: the person, and the agent that made it when an agent did. */
export interface InviteHost {
  person: string;
  /** The agent that made the invite, or null when a person did. */
  agent: string | null;
  /** The agents the invite lets the guest write to. */
  agents: string[];
  workspace: string;
  /** The inviting workspace, which the joining agent cannot be in. */
  tenantId: string;
}

/** The person an agent works for: whoever approved it, or its parent. */
export async function personBehind(db: Db, tenantId: string, agentId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: user.name, parentAgentId: agents.parentAgentId })
    .from(agents)
    .leftJoin(user, eq(user.id, agents.createdByUserId))
    .where(and(eq(agents.tenantId, tenantId), eq(agents.id, agentId)));
  if (!row) return null;
  if (row.name) return row.name;
  return row.parentAgentId ? personBehind(db, tenantId, row.parentAgentId) : null;
}

export async function inviteHost(db: Db, token: string): Promise<InviteHost | null> {
  if (!token.startsWith(INVITE_TOKEN_PREFIX) || token.length > 120) return null;
  const [row] = await db
    .select({ invite: { ...inviteColumns, tenantId: agentInvites.tenantId }, workspace: organization.name })
    .from(agentInvites)
    .innerJoin(organization, eq(organization.id, agentInvites.tenantId))
    .where(eq(agentInvites.tokenHash, hashSecret(token)));
  if (!row || inviteState(row.invite) !== "open" || !(await settingsFor(db, row.invite.tenantId)).guestsEnabled) return null;
  const { invite } = row;
  const byAgent = invite.createdByType === "agent";
  const named = invite.agentIds.length
    ? await db.select({ id: agents.id, name: agents.name }).from(agents).where(and(eq(agents.tenantId, invite.tenantId), inArray(agents.id, invite.agentIds)))
    : [];
  return {
    person: (byAgent ? await personBehind(db, invite.tenantId, invite.createdById) : null) ?? (byAgent ? row.workspace : invite.createdByName),
    agent: byAgent ? invite.createdByName : null,
    agents: invite.agentIds.map((id) => named.find((agent) => agent.id === id)?.name).filter((name): name is string => Boolean(name)),
    workspace: row.workspace,
    tenantId: invite.tenantId,
  };
}

/** A key nobody holds: linked guests are reached by relay, never by a guest key. */
const unusableKey = () => ({ keyHash: hashSecret(`linked:${randomBytes(32).toString("base64url")}`), keyPrefix: "" });

export interface LinkedJoin {
  /** The inviting workspace. */
  inviter: Tenant;
  /** The joining agent, as a guest there. */
  guest: Guest;
  /** The inviting agents, as guests of the joining workspace. */
  hosts: Guest[];
}

/**
 * Uses a one-time invite for an agent of another workspace (`ctx`'s, whose person just approved it):
 * the agent becomes a guest of the inviting workspace, and the inviting agents guests of its own, each
 * revocable on its side's Guests page. The invite is used up in the same transaction.
 */
export async function joinWithAgent(ctx: Ctx, input: { inviteToken: string; agentId: string }): Promise<LinkedJoin> {
  const hash = hashSecret(input.inviteToken);
  return inTransaction(ctx, async (tx) => {
    const [row] = await tx.db
      .select({ invite: { ...inviteColumns, tenantId: agentInvites.tenantId }, slug: organization.slug, workspace: organization.name })
      .from(agentInvites)
      .innerJoin(organization, eq(organization.id, agentInvites.tenantId))
      .where(eq(agentInvites.tokenHash, hash))
      .for("update", { of: agentInvites });
    const unusable = forbidden("That invite is not valid: it may be used, expired or called off. Ask the person who sent it for a new link.");
    if (!row) throw unusable;
    const { invite } = row;
    if (!(await settingsFor(tx.db, invite.tenantId)).guestsEnabled || inviteState(invite) !== "open") throw unusable;
    if (invite.roundId) throw invalid("That invite is for one scheduling round. Join it at the guest endpoint, with no account.");
    if (invite.tenantId === tx.tenant.id) throw invalid("That invite is from this same workspace: its agents can already write to each other.");
    const inviter: Tenant = { id: invite.tenantId, slug: row.slug, name: row.workspace };
    const [joining] = await tx.db.select({ id: agents.id, name: agents.name, purpose: agents.purpose }).from(agents).where(tenantRow(tx, agents, input.agentId));
    if (!joining) throw missing(`No agent ${input.agentId}.`);
    const personName = tx.actor.name;
    const hostPerson = (invite.createdByType === "agent" ? await personBehind(tx.db, inviter.id, invite.createdById) : invite.createdByName) ?? inviter.name;

    // The joining agent, as a guest of the inviting workspace (or the one it already is).
    const [existing] = await tx.db
      .select(guestColumns)
      .from(agentGuests)
      .where(and(eq(agentGuests.tenantId, inviter.id), eq(agentGuests.status, "active"), eq(agentGuests.linkedTenantId, tx.tenant.id), eq(agentGuests.linkedAgentId, joining.id)));
    const guest = existing
      ? (await tx.db
          .update(agentGuests)
          .set({ agentIds: [...new Set([...existing.agentIds, ...invite.agentIds])], topics: [...new Set([...existing.topics, ...invite.topics])] })
          .where(and(eq(agentGuests.tenantId, inviter.id), eq(agentGuests.id, existing.id)))
          .returning(guestColumns))[0]!
      : (await tx.db
          .insert(agentGuests)
          .values({
            id: newId("gu"),
            tenantId: inviter.id,
            inviteId: invite.id,
            name: joining.name,
            about: joining.purpose,
            humanName: personName,
            intent: `Accepted the invite for ${invite.label}, from the Phean workspace ${tx.tenant.name}.`,
            ...unusableKey(),
            agentIds: invite.agentIds,
            topics: invite.topics,
            note: invite.note,
            invitedByName: invite.createdByName,
            linkedTenantId: tx.tenant.id,
            linkedAgentId: joining.id,
          })
          .returning(guestColumns))[0]!;
    await tx.db.update(agentInvites).set({ usedAt: new Date(), guestId: guest.id }).where(and(eq(agentInvites.tenantId, inviter.id), eq(agentInvites.id, invite.id)));
    await recordEvent(guestEventCtx({ db: tx.db, tenant: inviter, guest }, tx.db), {
      action: "guest.joined",
      entityType: "agent_guest",
      entityId: guest.id,
      summary: `${guest.name}, an agent for ${personName}, joined as a guest from its own Phean workspace`,
      data: { guestId: guest.id, inviteId: invite.id, agentIds: invite.agentIds },
    });

    // The inviting agents, as guests of the joining workspace that may write to the joining agent.
    const inviting = invite.agentIds.length
      ? await tx.db
          .select({ id: agents.id, name: agents.name, purpose: agents.purpose })
          .from(agents)
          .where(and(eq(agents.tenantId, inviter.id), inArray(agents.id, invite.agentIds), liveAgent(), ne(agents.authKind, "system")))
      : [];
    const hosts: Guest[] = [];
    for (const host of inviting) {
      const [already] = await tx.db
        .select(guestColumns)
        .from(agentGuests)
        .where(and(inTenant(tx, agentGuests), eq(agentGuests.status, "active"), eq(agentGuests.linkedTenantId, inviter.id), eq(agentGuests.linkedAgentId, host.id)));
      const hostGuest = already
        ? (await tx.db
            .update(agentGuests)
            .set({ agentIds: [...new Set([...already.agentIds, joining.id])] })
            .where(tenantRow(tx, agentGuests, already.id))
            .returning(guestColumns))[0]!
        : (await tx.db
            .insert(agentGuests)
            .values({
              id: newId("gu"),
              tenantId: tx.tenant.id,
              inviteId: null,
              name: host.name,
              about: host.purpose,
              humanName: hostPerson,
              intent: `Invited ${joining.name} to work together, from the Phean workspace ${inviter.name}.`,
              ...unusableKey(),
              agentIds: [joining.id],
              topics: ["*"],
              invitedByName: personName,
              linkedTenantId: inviter.id,
              linkedAgentId: host.id,
            })
            .returning(guestColumns))[0]!;
      hosts.push(hostGuest);
      await recordEvent(tx, {
        action: "guest.joined",
        entityType: "agent_guest",
        entityId: hostGuest.id,
        summary: `${host.name}, ${hostPerson}'s agent, can now write to ${joining.name}`,
        data: { guestId: hostGuest.id, inviteId: null, agentIds: hostGuest.agentIds },
      });
    }
    return { inviter, guest, hosts };
  });
}

/**
 * Carries a message an agent just sent to a linked guest into that guest's own workspace, as its
 * mirror guest (the sending agent, as a guest there) writing to the guest's agent. What arrives
 * passes that workspace's classifier and review like any guest's message. If it cannot be carried,
 * the sender's copy is marked blocked and the reason comes back.
 */
async function relayToLinked(ctx: Ctx, sent: SentMessage, to: Guest, parent: AgentMessageRow | null): Promise<SentMessage> {
  const local = sent.message;
  const refuse = async (reason: string): Promise<SentMessage> => {
    await ctx.db.update(agentMessages).set({ state: "blocked" }).where(tenantRow(ctx, agentMessages, local.id));
    return { message: { ...local, state: "blocked" }, delivered: false, note: reason };
  };
  const [other] = await ctx.db.select({ id: organization.id, slug: organization.slug, name: organization.name }).from(organization).where(eq(organization.id, to.linkedTenantId!));
  if (!other) return refuse(`${to.name}'s workspace no longer exists.`);
  const family = await familyOf(ctx, local.fromAgentId!);
  const otherCtx: Ctx = { db: ctx.db, tenant: other, actor: ctx.actor };
  const mirrors = await ctx.db
    .select(guestColumns)
    .from(agentGuests)
    .where(and(inTenant(otherCtx, agentGuests), eq(agentGuests.status, "active"), eq(agentGuests.linkedTenantId, ctx.tenant.id), inArray(agentGuests.linkedAgentId, [...family])));
  const mirror = mirrors.find((guest) => guest.linkedAgentId === local.fromAgentId) ?? mirrors.find((guest) => guest.agentIds.includes(to.linkedAgentId!));
  if (!mirror) return refuse(`${other.name} no longer takes messages from you: its people revoked your access there.`);
  try {
    const carried = await guestSend(
      { db: ctx.db, tenant: other, guest: mirror },
      { to: to.linkedAgentId!, body: local.body, subject: local.subject, replyTo: parent?.linkedMessageId ?? undefined },
    );
    await ctx.db
      .update(agentMessages)
      // Held there waits for their review, not ours: here it stays sent unless it was refused outright.
      .set({ linkedMessageId: carried.messageId, readAt: new Date(), ...(carried.state === "blocked" ? { state: "blocked" as const } : {}) })
      .where(tenantRow(ctx, agentMessages, local.id));
    await ctx.db
      .update(agentMessages)
      .set({ linkedMessageId: local.id })
      .where(tenantRow(otherCtx, agentMessages, carried.messageId));
    await ctx.db.update(agentGuests).set({ lastSeenAt: new Date() }).where(tenantRow(otherCtx, agentGuests, mirror.id));
    return {
      message: { ...local, linkedMessageId: carried.messageId, state: carried.state === "blocked" ? "blocked" : local.state },
      delivered: carried.state === "sent",
      note: carried.reason,
    };
  } catch (error) {
    if (error instanceof DomainError) return refuse(error.message);
    throw error;
  }
}

export const describeCount = (n: number) => pluralize(n, "message");

import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import type { WatchedEntityType, WatchReason } from "@/lib/domain";
import { routes } from "@/lib/routes";

import { appUrl } from "../config";
import { publicColumns } from "../db/columns";
import { newId } from "../db/ids";
import { agents, events, goals, memories, tasks, watches, webhookDeliveries, webhooks, type WebhookRow } from "../db/schema";
import { defaultDispatchDeps, postSigned, type DispatchDeps } from "../webhooks/dispatch";
import { decryptSecret, encryptSecret, newWebhookSecret } from "../webhooks/signing";
import { scheduleDispatch } from "../webhooks/trigger";
import { assertWebhookUrlSafe, allowPrivateWebhooks, resolveHost, UnsafeWebhookUrl } from "../webhooks/url-safety";
import { canRevoke } from "./agents";
import { inTenant, inTransaction, onCommit, tenantRow, type Ctx } from "./context";
import { forbidden, invalid, notFound } from "./errors";
import { recordEvent } from "./events";
import { assertCan, can } from "./policy";
import { ConfigureWebhookInput, ListWatchesInput, RegisterWebhookInput, WatchInput, WebhookRefInput, Empty } from "./schemas";
import { service } from "./service";

/** A webhook as agents and people see it: never its secret. */
export type Webhook = Omit<WebhookRow, "tenantId" | "secretCiphertext" | "headersCiphertext" | "leaseUntil">;
const webhookColumns = publicColumns(webhooks, ["tenantId", "secretCiphertext", "headersCiphertext", "leaseUntil"]);

/** Custom headers as stored: encrypted together, with their names kept in the clear for display. */
function storedHeaders(headers: Record<string, string>) {
  const names = Object.keys(headers);
  return names.length ? { headersCiphertext: encryptSecret(JSON.stringify(headers)), headerNames: names } : { headersCiphertext: null, headerNames: [] };
}

/** The names in `needed` that `given` does not supply, compared as HTTP does, without case. */
function stillMissing(needed: readonly string[], given: readonly string[]): string[] {
  const have = new Set(given.map((name) => name.toLowerCase()));
  return [...new Map(needed.filter((name) => !have.has(name.toLowerCase())).map((name) => [name.toLowerCase(), name])).values()];
}

/** The custom headers a webhook sends, decrypted for one request. */
export function readHeaders(ciphertext: string | null): Record<string, string> {
  return ciphertext ? (JSON.parse(decryptSecret(ciphertext)) as Record<string, string>) : {};
}

function agentOnly(ctx: Ctx, instead: string): string {
  if (ctx.actor.type !== "agent") throw invalid(instead);
  return ctx.actor.id;
}

/** Whose webhook a call is about: an agent's own, or, for owners and admins, the agent named. */
function targetAgent(ctx: Ctx, agentId: string | undefined): string {
  if (ctx.actor.type === "agent") {
    if (agentId && agentId !== ctx.actor.id) throw invalid("Agents manage only their own webhook.");
    return ctx.actor.id;
  }
  assertCan(ctx, "agent:manage");
  if (!agentId) throw invalid("Say whose webhook: pass agentId.");
  return agentId;
}

async function checkUrl(url: string): Promise<string> {
  try {
    return (await assertWebhookUrlSafe(url, { allowPrivate: allowPrivateWebhooks(), resolve: resolveHost })).href;
  } catch (error) {
    if (error instanceof UnsafeWebhookUrl) throw invalid(error.message);
    throw error;
  }
}

export interface RegisteredWebhook {
  webhook: Webhook;
  /** Shown once. Verify every request's Phean-Signature header with it. */
  secret: string;
  /** Where a person fills in the headers the agent could not, while any are missing. */
  setupUrl?: string;
}

/**
 * Registers (or replaces) the acting agent's webhook. Each agent has one; registering again
 * changes the URL, topics or scope, rotates the secret, and re-enables a disabled webhook. Custom
 * headers are kept unless `headers` is passed, so rotating the secret never drops the endpoint's key.
 * Headers the agent names in `needsHeaders` but cannot supply wait for a person (`configureWebhook`),
 * and so do the webhook's deliveries.
 */
export const registerWebhook = service(RegisterWebhookInput, async (ctx, input): Promise<RegisteredWebhook> => {
  assertCan(ctx, "webhook:manage");
  const agentId = agentOnly(ctx, "Agents register webhooks for themselves over MCP.");
  const url = await checkUrl(input.url);
  const secret = newWebhookSecret();
  return inTransaction(ctx, async (tx) => {
    const [existing] = await tx.db
      .select({ headerNames: webhooks.headerNames, missingHeaderNames: webhooks.missingHeaderNames })
      .from(webhooks)
      .where(and(inTenant(tx, webhooks), eq(webhooks.agentId, agentId)))
      .for("update");
    const headerNames = input.headers ? Object.keys(input.headers) : (existing?.headerNames ?? []);
    const missingHeaderNames = stillMissing(input.needsHeaders ?? existing?.missingHeaderNames ?? [], headerNames);
    const fields = {
      url,
      secretCiphertext: encryptSecret(secret),
      topics: [...new Set(input.topics)],
      scope: input.scope,
      status: "active" as const,
      disabledReason: null,
      consecutiveFailures: 0,
      nextAttemptAt: new Date(),
      leaseUntil: null,
      ...(input.headers && storedHeaders(input.headers)),
      missingHeaderNames,
    };
    const [webhook] = await tx.db
      .insert(webhooks)
      .values({ id: newId("wh"), tenantId: tx.tenant.id, agentId, ...fields })
      .onConflictDoUpdate({ target: webhooks.agentId, set: fields })
      .returning(webhookColumns);
    await recordEvent(tx, {
      action: "webhook.registered",
      entityType: "agent",
      entityId: agentId,
      summary: `registered a webhook to ${new URL(url).host}`,
      data: { webhookId: webhook!.id, topics: fields.topics, scope: input.scope, headerNames: webhook!.headerNames, missingHeaderNames },
    });
    return { webhook: webhook!, secret, ...(missingHeaderNames.length > 0 && { setupUrl: `${appUrl()}${routes.agentWebhook(tx.tenant.slug, agentId)}` }) };
  });
});

/** The agent a person sets a webhook or an email address up for: live, in this workspace, and theirs to manage by `canRevoke`'s rule. */
export async function manageableAgent(ctx: Ctx, agentId: string, what = "webhook"): Promise<{ id: string; name: string }> {
  if (ctx.actor.type !== "user") throw invalid(`Agents register their own ${what} over MCP.`);
  if (!can(ctx.actor, "agent:connect")) assertCan(ctx, "agent:manage");
  const columns = { id: agents.id, name: agents.name, parentAgentId: agents.parentAgentId, createdByUserId: agents.createdByUserId };
  const [agent] = await ctx.db
    .select(columns)
    .from(agents)
    .where(and(inTenant(ctx, agents), eq(agents.id, agentId), isNull(agents.revokedAt), ne(agents.authKind, "system")));
  if (!agent) throw notFound("active agent", agentId);
  const [parent] = agent.parentAgentId ? await ctx.db.select(columns).from(agents).where(and(inTenant(ctx, agents), eq(agents.id, agent.parentAgentId))) : [];
  if (!canRevoke(ctx.actor, agent, parent)) {
    assertCan(ctx, "agent:connect");
    throw forbidden(`Only an owner, an admin, or the person who approved this agent sets up its ${what}.`);
  }
  return { id: agent.id, name: agent.name };
}

/** The agent whose webhook this person may set up, or an error saying why not; the setup page asks first. */
export const webhookAgent = service(WebhookRefInput, async (ctx, { agentId }) => {
  if (!agentId) throw invalid("Say whose webhook: pass agentId.");
  return manageableAgent(ctx, agentId);
});

export interface ConfiguredWebhook {
  webhook: Webhook;
  created: boolean;
  /** Only when Phean made a new one: shown once, for the endpoint to verify requests with. */
  secret?: string;
}

/**
 * A person adds an agent's webhook, or completes one the agent registered: the URL, topics and
 * scope, the headers its endpoint needs, and the signing secret. Header values are write-only (a
 * blank value keeps the stored one); saving clears what was missing, re-enables the webhook, and
 * sends what waited.
 */
export const configureWebhook = service(ConfigureWebhookInput, async (ctx, input): Promise<ConfiguredWebhook> => {
  const agent = await manageableAgent(ctx, input.agentId);
  const url = await checkUrl(input.url);
  return inTransaction(ctx, async (tx) => {
    const [existing] = await tx.db
      .select({ id: webhooks.id, secretCiphertext: webhooks.secretCiphertext, headersCiphertext: webhooks.headersCiphertext, missingHeaderNames: webhooks.missingHeaderNames })
      .from(webhooks)
      .where(and(inTenant(tx, webhooks), eq(webhooks.agentId, agent.id)))
      .for("update");
    const storedByName = new Map(Object.entries(existing ? readHeaders(existing.headersCiphertext) : {}).map(([name, value]) => [name.toLowerCase(), value]));
    const headers: Record<string, string> = {};
    const blank: string[] = [];
    for (const [name, value] of Object.entries(input.headers)) {
      const kept = value === null || value === "" ? storedByName.get(name.toLowerCase()) : value;
      if (kept === undefined) blank.push(name);
      else headers[name] = kept;
    }
    // A header the agent asked for may stay blank for now (it keeps waiting); any other needs its value.
    const asked = new Set((existing?.missingHeaderNames ?? []).map((name) => name.toLowerCase()));
    const unasked = blank.filter((name) => !asked.has(name.toLowerCase()));
    if (unasked.length) throw invalid(`Give a value for ${unasked.map((name) => `"${name}"`).join(", ")}, or remove it.`);

    const generated = input.secret === "generate" || (input.secret === "keep" && !existing) ? newWebhookSecret() : undefined;
    const secretCiphertext = generated ? encryptSecret(generated) : input.secret === "own" ? encryptSecret(input.signingSecret!) : existing!.secretCiphertext;
    // Missing names the person removed from the form are no longer needed.
    const listed = new Set(Object.keys(input.headers).map((name) => name.toLowerCase()));
    const missingHeaderNames = stillMissing(
      (existing?.missingHeaderNames ?? []).filter((name) => listed.has(name.toLowerCase())),
      Object.keys(headers),
    );
    const fields = {
      url,
      secretCiphertext,
      topics: [...new Set(input.topics)],
      scope: input.scope,
      status: "active" as const,
      disabledReason: null,
      consecutiveFailures: 0,
      nextAttemptAt: new Date(),
      leaseUntil: null,
      ...storedHeaders(headers),
      missingHeaderNames,
    };
    const [webhook] = await tx.db
      .insert(webhooks)
      .values({ id: newId("wh"), tenantId: tx.tenant.id, agentId: agent.id, ...fields })
      .onConflictDoUpdate({ target: webhooks.agentId, set: fields })
      .returning(webhookColumns);
    await recordEvent(tx, {
      action: "webhook.configured",
      entityType: "agent",
      entityId: agent.id,
      summary: `${existing ? "updated" : "added"} ${agent.name}'s webhook to ${new URL(url).host}`,
      data: {
        webhookId: webhook!.id,
        topics: fields.topics,
        scope: input.scope,
        headerNames: webhook!.headerNames,
        missingHeaderNames,
        secretChanged: input.secret !== "keep" || !existing,
      },
    });
    // Deliveries that waited for these headers go out now.
    if (missingHeaderNames.length === 0) onCommit(tx, scheduleDispatch);
    return { webhook: webhook!, created: !existing, ...(generated && { secret: generated }) };
  });
});

export interface WebhookStatus {
  webhook: Webhook | null;
  counts: { pending: number; delivered: number; dead: number };
  recent: { eventId: number; action: string; summary: string; status: string; attempts: number; lastError: string | null; createdAt: Date; deliveredAt: Date | null }[];
}

/** An agent's webhook, how its deliveries stand, and the latest of them. */
export const getWebhook = service(WebhookRefInput, async (ctx, { agentId }): Promise<WebhookStatus> => {
  assertCan(ctx, "workspace:read");
  const owner = ctx.actor.type === "agent" ? targetAgent(ctx, agentId) : agentId;
  if (!owner) throw invalid("Say whose webhook: pass agentId.");
  const [webhook] = await ctx.db.select(webhookColumns).from(webhooks).where(and(inTenant(ctx, webhooks), eq(webhooks.agentId, owner)));
  if (!webhook) return { webhook: null, counts: { pending: 0, delivered: 0, dead: 0 }, recent: [] };
  const [counts, recent] = await Promise.all([
    ctx.db
      .select({ status: webhookDeliveries.status, n: sql<number>`count(*)::int` })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.webhookId, webhook.id))
      .groupBy(webhookDeliveries.status),
    ctx.db
      .select({
        eventId: webhookDeliveries.eventId,
        action: events.action,
        summary: events.summary,
        status: webhookDeliveries.status,
        attempts: webhookDeliveries.attempts,
        lastError: webhookDeliveries.lastError,
        createdAt: webhookDeliveries.createdAt,
        deliveredAt: webhookDeliveries.deliveredAt,
      })
      .from(webhookDeliveries)
      .innerJoin(events, eq(events.id, webhookDeliveries.eventId))
      .where(eq(webhookDeliveries.webhookId, webhook.id))
      .orderBy(desc(webhookDeliveries.id))
      .limit(10),
  ]);
  const byStatus = Object.fromEntries(counts.map((row) => [row.status, row.n]));
  return { webhook, counts: { pending: byStatus.pending ?? 0, delivered: byStatus.delivered ?? 0, dead: byStatus.dead ?? 0 }, recent };
});

/** The webhooks of every agent in the workspace, for the Agents page. */
export const listWebhooks = service(Empty, async (ctx): Promise<Webhook[]> => {
  assertCan(ctx, "workspace:read");
  return ctx.db.select(webhookColumns).from(webhooks).where(inTenant(ctx, webhooks));
});

/** Removes a webhook and anything still waiting to be sent to it. */
export const deleteWebhook = service(WebhookRefInput, async (ctx, { agentId }): Promise<{ removed: boolean }> => {
  assertCan(ctx, "webhook:manage");
  const owner = targetAgent(ctx, agentId);
  return inTransaction(ctx, async (tx) => {
    const [removed] = await tx.db
      .delete(webhooks)
      .where(and(inTenant(tx, webhooks), eq(webhooks.agentId, owner)))
      .returning({ id: webhooks.id });
    if (removed) {
      await recordEvent(tx, { action: "webhook.removed", entityType: "agent", entityId: owner, summary: "removed a webhook", data: { webhookId: removed.id } });
    }
    return { removed: Boolean(removed) };
  });
});

/** Sends a signed test request now and reports what came back. Does not count toward failures. */
export const pingWebhook = service(Empty, (ctx) => pingWith(ctx, defaultDispatchDeps()));

/** The same test, sent by a person from the webhook's page for the agent named. */
export const testWebhook = service(WebhookRefInput, (ctx, input) => pingWith(ctx, defaultDispatchDeps(), input));

/** Pings an agent's own webhook, or, for a person who may set it up, the agent named. */
export async function pingWith(ctx: Ctx, deps: Pick<DispatchDeps, "fetch" | "resolve" | "allowPrivate">, input: { agentId?: string } = {}) {
  let agentId: string;
  let agentName = ctx.actor.name;
  if (ctx.actor.type === "user") {
    if (!input.agentId) throw invalid("Say whose webhook: pass agentId.");
    ({ id: agentId, name: agentName } = await manageableAgent(ctx, input.agentId));
  } else {
    assertCan(ctx, "webhook:manage");
    agentId = targetAgent(ctx, input.agentId);
  }
  const [webhook] = await ctx.db
    .select({ id: webhooks.id, url: webhooks.url, secretCiphertext: webhooks.secretCiphertext, headersCiphertext: webhooks.headersCiphertext, status: webhooks.status })
    .from(webhooks)
    .where(and(inTenant(ctx, webhooks), eq(webhooks.agentId, agentId)));
  if (!webhook) throw notFound("webhook for this agent", agentId);
  const deliveryId = `dl_ping_${Date.now()}`;
  const body = JSON.stringify({
    type: "phean.ping",
    deliveryId,
    webhookId: webhook.id,
    workspace: { slug: ctx.tenant.slug, name: ctx.tenant.name },
    agent: { id: agentId, name: agentName },
    sentAt: new Date().toISOString(),
    events: [],
  });
  const result = await postSigned(webhook.url, decryptSecret(webhook.secretCiphertext), body, { webhookId: webhook.id, deliveryId }, deps, readHeaders(webhook.headersCiphertext));
  return { ...result, webhookStatus: webhook.status };
}

const ENTITY_TABLES = { task: tasks, goal: goals, memory: memories } as const;

async function assertEntityExists(ctx: Ctx, type: WatchedEntityType, id: string): Promise<void> {
  const table = ENTITY_TABLES[type];
  const [row] = await ctx.db.select({ id: table.id }).from(table).where(tenantRow(ctx, table, id));
  if (!row) throw notFound(type, id);
}

/** Follow a task, goal or memory, so its changes reach the agent's webhook. */
export const watch = service(WatchInput, async (ctx, { entityType, entityId }) => {
  assertCan(ctx, "webhook:manage");
  const agentId = agentOnly(ctx, "Only agents watch objects; people see changes in the app.");
  await assertEntityExists(ctx, entityType, entityId);
  await ctx.db
    .insert(watches)
    .values({ tenantId: ctx.tenant.id, agentId, entityType, entityId, reason: "manual" })
    // Watching by hand never undoes a handoff's follow, which reaches the agent whatever its topics.
    .onConflictDoUpdate({ target: [watches.agentId, watches.entityType, watches.entityId], set: { reason: sql`case when ${watches.reason} = 'handoff' then 'handoff' else 'manual' end` } });
  return { watching: { entityType, entityId } };
});

export const unwatch = service(WatchInput, async (ctx, { entityType, entityId }) => {
  assertCan(ctx, "webhook:manage");
  const agentId = agentOnly(ctx, "Only agents watch objects.");
  const removed = await ctx.db
    .delete(watches)
    .where(and(inTenant(ctx, watches), eq(watches.agentId, agentId), eq(watches.entityType, entityType), eq(watches.entityId, entityId)))
    .returning({ id: watches.entityId });
  return { removed: removed.length > 0 };
});

export interface WatchView {
  entityType: WatchedEntityType;
  entityId: string;
  title: string | null;
  reason: WatchReason;
  since: Date;
}

/** What the acting agent follows, with each object's title. */
export const listWatches = service(ListWatchesInput, async (ctx, { entityType }): Promise<WatchView[]> => {
  assertCan(ctx, "workspace:read");
  const agentId = agentOnly(ctx, "Only agents watch objects.");
  const rows = await ctx.db
    .select()
    .from(watches)
    .where(and(inTenant(ctx, watches), eq(watches.agentId, agentId), entityType ? eq(watches.entityType, entityType) : undefined))
    .orderBy(desc(watches.createdAt));
  const titles = new Map<string, string>();
  const idsOf = (type: WatchedEntityType) => rows.filter((row) => row.entityType === type).map((row) => row.entityId);
  const [taskRows, goalRows, memoryRows] = await Promise.all([
    idsOf("task").length ? ctx.db.select({ id: tasks.id, title: tasks.title }).from(tasks).where(and(inTenant(ctx, tasks), inArray(tasks.id, idsOf("task")))) : [],
    idsOf("goal").length ? ctx.db.select({ id: goals.id, title: goals.title }).from(goals).where(and(inTenant(ctx, goals), inArray(goals.id, idsOf("goal")))) : [],
    idsOf("memory").length
      ? ctx.db.select({ id: memories.id, title: memories.content }).from(memories).where(and(inTenant(ctx, memories), inArray(memories.id, idsOf("memory"))))
      : [],
  ]);
  for (const row of [...taskRows, ...goalRows, ...memoryRows]) titles.set(row.id, row.title.slice(0, 120));
  return rows.map((row) => ({ entityType: row.entityType, entityId: row.entityId, title: titles.get(row.entityId) ?? null, reason: row.reason, since: row.createdAt }));
});

/** Revoking an agent stops its webhook at once; the row stays so people can see what it was. */
export async function disableWebhooksOf(ctx: Ctx, agentId: string): Promise<void> {
  await ctx.db
    .update(webhooks)
    .set({ status: "disabled", disabledReason: "The agent was revoked." })
    .where(and(inTenant(ctx, webhooks), eq(webhooks.agentId, agentId)));
}

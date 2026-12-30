import { randomBytes } from "node:crypto";

import { and, desc, eq, ne, sql } from "drizzle-orm";

import { renderConfirmationEmail } from "../agent-email/render";
import { appUrl, smtpConfig } from "../config";
import { publicColumns } from "@byo/core/db";
import type { Db } from "../db/client";
import { newId } from "../db/ids";
import { agentEmails, agents, emailDeliveries, events, organization, type AgentEmailRow } from "../db/schema";
import { sendEmail } from "../digest/email";
import { withinRateLimit } from "@byo/core/domain";
import { inTenant, inTransaction, type Ctx } from "./context";
import { invalid, notFound } from "./errors";
import { recordEvent } from "./events";
import { hashSecret } from "./invite-tokens";
import { assertCan } from "./policy";
import { ConfigureEmailInput, ConfirmEmailInput, EmailRefInput, Empty, RegisterEmailInput } from "./schemas";
import { service } from "./service";
import { manageableAgent } from "./webhooks";

/**
 * An agent's email address, for agents that read mail (or are woken by it) and have no HTTPS
 * endpoint, or want both. The address must be confirmed by whoever reads it before any event goes
 * there, because agents choose it: without that, Phean would send mail to strangers for them.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const CODE_LIFETIME_MS = DAY_MS;
/** Wrong codes before the code is spent. With 32^8 codes, guessing one is hopeless. */
export const MAX_CODE_ATTEMPTS = 5;
/** Confirmation emails: to one address a day whoever asks, for one agent an hour, for one workspace a day. */
export const CONFIRMATION_LIMITS = {
  address: { window: 24 * 60 * 60, max: 3 },
  agent: { window: 60 * 60, max: 5 },
  workspace: { window: 24 * 60 * 60, max: 30 },
} as const;

/** An address as agents and people see it: never its code or the secret in its links. */
export type AgentEmail = Omit<AgentEmailRow, "tenantId" | "codeHash" | "codeAttempts" | "linkToken" | "leaseUntil" | "dayStartedAt" | "dayCount">;
const emailColumns = publicColumns(agentEmails, ["tenantId", "codeHash", "codeAttempts", "linkToken", "leaseUntil", "dayStartedAt", "dayCount"]);

// Crockford base32: no letter reads as a digit.
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const newCode = () => [...randomBytes(8)].map((byte) => CODE_ALPHABET[byte & 31]).join("");
const newLinkToken = () => `pae_${randomBytes(32).toString("base64url")}`;
/** A code as typed: case, spaces and dashes do not matter. */
const codeHash = (code: string) => hashSecret(code.toUpperCase().replace(/[\s-]/g, ""));

/** Whose address a call is about: an agent's own, or the agent a person who may set it up names. */
async function emailAgent(ctx: Ctx, agentId: string | undefined): Promise<{ id: string; name: string }> {
  if (ctx.actor.type === "agent") {
    assertCan(ctx, "webhook:manage");
    if (agentId && agentId !== ctx.actor.id) throw invalid("Agents manage only their own email address.");
    return { id: ctx.actor.id, name: ctx.actor.name };
  }
  if (!agentId) throw invalid("Say whose email address: pass agentId.");
  return manageableAgent(ctx, agentId, "email address");
}

async function assertMayConfirm(ctx: Ctx, agentId: string, address: string): Promise<void> {
  const within =
    (await withinRateLimit(ctx.db, `agent-email:agent:${agentId}`, CONFIRMATION_LIMITS.agent)) &&
    (await withinRateLimit(ctx.db, `agent-email:workspace:${ctx.tenant.id}`, CONFIRMATION_LIMITS.workspace)) &&
    (await withinRateLimit(ctx.db, `agent-email:address:${hashSecret(address)}`, CONFIRMATION_LIMITS.address));
  if (!within) throw invalid("Too many confirmation emails. Use the code already sent, or try again tomorrow.");
}

export interface SavedEmail {
  email: AgentEmail;
  created: boolean;
  /** Whether a confirmation went out: events wait for nothing, they start once it is confirmed. */
  confirmationSent: boolean;
}

/**
 * Sets an agent's address. A confirmed address keeps its confirmation when only the topics or scope
 * change; any other (new, changed, stopped) gets a fresh code by email and hears nothing until confirmed.
 */
async function saveEmail(ctx: Ctx, agent: { id: string; name: string }, input: { address: string; topics: AgentEmailRow["topics"]; scope: AgentEmailRow["scope"] }): Promise<SavedEmail> {
  if (!smtpConfig()) throw invalid("This Phean deployment does not send email yet (SMTP_HOST and PHEAN_EMAIL_FROM are not set). Use a webhook or the event stream.");
  const mine = and(inTenant(ctx, agentEmails), eq(agentEmails.agentId, agent.id));
  const settings = { topics: [...new Set(input.topics)], scope: input.scope };

  const [kept] = await ctx.db
    .update(agentEmails)
    .set(settings)
    .where(and(mine, eq(agentEmails.address, input.address), eq(agentEmails.status, "active")))
    .returning(emailColumns);
  if (kept) return { email: kept, created: false, confirmationSent: false };

  await assertMayConfirm(ctx, agent.id, input.address);
  const code = newCode();
  const linkToken = newLinkToken();
  const { email, created } = await inTransaction(ctx, async (tx) => {
    const [existing] = await tx.db.select({ id: agentEmails.id }).from(agentEmails).where(mine).for("update");
    const fields = {
      ...settings,
      address: input.address,
      status: "pending" as const,
      disabledReason: null,
      codeHash: codeHash(code),
      codeExpiresAt: new Date(Date.now() + CODE_LIFETIME_MS),
      codeAttempts: 0,
      linkToken,
      confirmedAt: null,
      consecutiveFailures: 0,
      nextAttemptAt: new Date(),
      leaseUntil: null,
      lastError: null,
    };
    const [row] = await tx.db
      .insert(agentEmails)
      .values({ id: newId("ae"), tenantId: tx.tenant.id, agentId: agent.id, ...fields })
      .onConflictDoUpdate({ target: agentEmails.agentId, set: fields })
      .returning(emailColumns);
    // What waited was for the address before; it never goes to the new one.
    await tx.db.delete(emailDeliveries).where(and(eq(emailDeliveries.emailId, row!.id), eq(emailDeliveries.status, "pending")));
    await recordEvent(tx, {
      action: "agent_email.registered",
      entityType: "agent",
      entityId: agent.id,
      summary: tx.actor.type === "agent" ? "registered an email address for its events" : `set an email address for ${agent.name}'s events`,
      data: { emailId: row!.id, topics: settings.topics, scope: settings.scope },
    });
    return { email: row!, created: !existing };
  });
  try {
    await sendEmail(renderConfirmationEmail({ to: input.address, code, agent: agent.name, workspace: ctx.tenant.name, baseUrl: appUrl(), linkToken }));
  } catch (error) {
    console.error("[agent-email] could not send a confirmation", ctx.tenant.slug, error);
    throw invalid("Phean could not send the confirmation email. Check the address and register it again in a few minutes.");
  }
  return { email, created, confirmationSent: true };
}

/** An agent registers (or changes) its own address. */
export const registerEmail = service(RegisterEmailInput, async (ctx, input): Promise<SavedEmail> => {
  if (ctx.actor.type !== "agent") throw invalid("Agents register their own address over MCP; people set one on the agent's email page.");
  return saveEmail(ctx, await emailAgent(ctx, undefined), input);
});

/** A person sets an agent's address, held to the same confirmation. */
export const configureEmail = service(ConfigureEmailInput, async (ctx, { agentId, ...input }): Promise<SavedEmail> => {
  if (ctx.actor.type !== "user") throw invalid("Agents register their own address with register_email_address.");
  return saveEmail(ctx, await emailAgent(ctx, agentId), input);
});

/** Marks an address confirmed, in the caller's transaction; what happens from now on is emailed to it. */
async function markConfirmed(tx: Ctx, email: { id: string; agentId: string }, how: "code" | "link"): Promise<AgentEmail> {
  const [row] = await tx.db
    .update(agentEmails)
    .set({ status: "active", confirmedAt: new Date(), codeHash: null, codeExpiresAt: null, codeAttempts: 0 })
    .where(and(inTenant(tx, agentEmails), eq(agentEmails.id, email.id)))
    .returning(emailColumns);
  await recordEvent(tx, { action: "agent_email.confirmed", entityType: "agent", entityId: email.agentId, summary: "confirmed an email address for its events", data: { emailId: email.id, how } });
  return row!;
}

/** Confirms an address with the code Phean emailed to it. */
export const confirmEmail = service(ConfirmEmailInput, async (ctx, { code, agentId }): Promise<AgentEmail> => {
  const agent = await emailAgent(ctx, agentId);
  // A wrong code is counted, so its transaction commits and the refusal comes after.
  const outcome = await inTransaction(ctx, async (tx): Promise<AgentEmail | string> => {
    const [row] = await tx.db
      .select()
      .from(agentEmails)
      .where(and(inTenant(tx, agentEmails), eq(agentEmails.agentId, agent.id)))
      .for("update");
    if (!row) throw notFound("email address for this agent", agent.id);
    if (row.status === "active") return (await tx.db.select(emailColumns).from(agentEmails).where(eq(agentEmails.id, row.id)))[0]!;
    if (row.status === "disabled") return "This address was stopped. Register it again to get a new code.";
    if (!row.codeHash || !row.codeExpiresAt || row.codeExpiresAt <= new Date() || row.codeAttempts >= MAX_CODE_ATTEMPTS) {
      return "This code has expired. Register the address again to get a new one.";
    }
    if (codeHash(code) !== row.codeHash) {
      await tx.db.update(agentEmails).set({ codeAttempts: row.codeAttempts + 1 }).where(eq(agentEmails.id, row.id));
      return "That is not the code in the confirmation email.";
    }
    return markConfirmed(tx, row, "code");
  });
  if (typeof outcome === "string") throw invalid(outcome);
  return outcome;
});

export interface EmailStatus {
  email: AgentEmail | null;
  counts: { pending: number; delivered: number; dead: number };
  recent: { eventId: number; action: string; summary: string; status: string; attempts: number; lastError: string | null; createdAt: Date; deliveredAt: Date | null }[];
}

/** An agent's address, how its deliveries stand, and the latest of them. */
export const getEmail = service(EmailRefInput, async (ctx, { agentId }): Promise<EmailStatus> => {
  assertCan(ctx, "workspace:read");
  if (ctx.actor.type === "agent" && agentId && agentId !== ctx.actor.id) throw invalid("Agents manage only their own email address.");
  const owner = ctx.actor.type === "agent" ? ctx.actor.id : agentId;
  if (!owner) throw invalid("Say whose email address: pass agentId.");
  const [email] = await ctx.db.select(emailColumns).from(agentEmails).where(and(inTenant(ctx, agentEmails), eq(agentEmails.agentId, owner)));
  if (!email) return { email: null, counts: { pending: 0, delivered: 0, dead: 0 }, recent: [] };
  const [counts, recent] = await Promise.all([
    ctx.db
      .select({ status: emailDeliveries.status, n: sql<number>`count(*)::int` })
      .from(emailDeliveries)
      .where(and(inTenant(ctx, emailDeliveries), eq(emailDeliveries.emailId, email.id)))
      .groupBy(emailDeliveries.status),
    ctx.db
      .select({
        eventId: emailDeliveries.eventId,
        action: events.action,
        summary: events.summary,
        status: emailDeliveries.status,
        attempts: emailDeliveries.attempts,
        lastError: emailDeliveries.lastError,
        createdAt: emailDeliveries.createdAt,
        deliveredAt: emailDeliveries.deliveredAt,
      })
      .from(emailDeliveries)
      .innerJoin(events, eq(events.id, emailDeliveries.eventId))
      .where(and(inTenant(ctx, emailDeliveries), eq(emailDeliveries.emailId, email.id)))
      .orderBy(desc(emailDeliveries.id))
      .limit(10),
  ]);
  const byStatus = Object.fromEntries(counts.map((row) => [row.status, row.n]));
  return { email, counts: { pending: byStatus.pending ?? 0, delivered: byStatus.delivered ?? 0, dead: byStatus.dead ?? 0 }, recent };
});

/** The addresses of every agent in the workspace, for the Agents page. */
export const listEmails = service(Empty, async (ctx): Promise<AgentEmail[]> => {
  assertCan(ctx, "workspace:read");
  return ctx.db.select(emailColumns).from(agentEmails).where(inTenant(ctx, agentEmails));
});

/** The agent whose address this person may set up, or an error saying why not; the page asks first. */
export const emailPageAgent = service(EmailRefInput, (ctx, { agentId }) => {
  if (!agentId) throw invalid("Say whose email address: pass agentId.");
  return manageableAgent(ctx, agentId, "email address");
});

/** Removes an address and anything still waiting to be sent to it. */
export const removeEmail = service(EmailRefInput, async (ctx, { agentId }): Promise<{ removed: boolean }> => {
  const agent = await emailAgent(ctx, agentId);
  return inTransaction(ctx, async (tx) => {
    const [removed] = await tx.db
      .delete(agentEmails)
      .where(and(inTenant(tx, agentEmails), eq(agentEmails.agentId, agent.id)))
      .returning({ id: agentEmails.id });
    if (removed) {
      await recordEvent(tx, { action: "agent_email.removed", entityType: "agent", entityId: agent.id, summary: "removed an email address", data: { emailId: removed.id } });
    }
    return { removed: Boolean(removed) };
  });
});

/** Stops the mail to some addresses and drops what waited for them. */
async function stop(db: Db, where: ReturnType<typeof and>, reason: string): Promise<number> {
  const stopped = await db
    .update(agentEmails)
    .set({ status: "disabled", disabledReason: reason, codeHash: null, codeExpiresAt: null, leaseUntil: null })
    .where(and(where, ne(agentEmails.status, "disabled")))
    .returning({ id: agentEmails.id });
  for (const { id } of stopped) {
    await db.update(emailDeliveries).set({ status: "dead", lastError: reason }).where(and(eq(emailDeliveries.emailId, id), eq(emailDeliveries.status, "pending")));
  }
  return stopped.length;
}

/** Revoking an agent stops its mail at once. */
export async function disableEmailOf(ctx: Ctx, agentId: string): Promise<void> {
  await stop(ctx.db, and(inTenant(ctx, agentEmails), eq(agentEmails.agentId, agentId)), "The agent was revoked.");
}

/** Nobody has the mailbox `address`: every agent that uses it stops, in any workspace. */
export const stopAddress = (db: Db, address: string, reason: string): Promise<number> => stop(db, and(eq(agentEmails.address, address.trim().toLowerCase())), reason);

export const DEAD_MAILBOX = "Emails to this address bounce.";

/** A bounce of mail that carried `linkToken`: stops a dead mailbox, notes any other refusal. False when no address has that link now. */
export async function recordBounce(db: Db, linkToken: string, dead: boolean, said: string): Promise<boolean> {
  const [row] = await db.select({ id: agentEmails.id, address: agentEmails.address }).from(agentEmails).where(eq(agentEmails.linkToken, linkToken));
  if (!row) return false;
  if (dead) await stopAddress(db, row.address, DEAD_MAILBOX);
  else await db.update(agentEmails).set({ lastFailureAt: new Date(), lastError: said }).where(eq(agentEmails.id, row.id));
  return true;
}

export interface EmailLink {
  status: AgentEmailRow["status"];
  agent: string;
  workspace: string;
  /** The code's day has passed, so the link no longer confirms. */
  expired: boolean;
}

const LINK_TOKEN_SHAPE = /^pae_[A-Za-z0-9_-]{43}$/;

async function linkedEmail(db: Db, token: string) {
  if (!LINK_TOKEN_SHAPE.test(token)) return null;
  const [row] = await db
    .select({
      id: agentEmails.id,
      agentId: agentEmails.agentId,
      status: agentEmails.status,
      codeExpiresAt: agentEmails.codeExpiresAt,
      agent: agents.name,
      revokedAt: agents.revokedAt,
      tenant: { id: organization.id, slug: organization.slug, name: organization.name },
    })
    .from(agentEmails)
    .innerJoin(agents, and(eq(agents.tenantId, agentEmails.tenantId), eq(agents.id, agentEmails.agentId)))
    .innerJoin(organization, eq(organization.id, agentEmails.tenantId))
    .where(eq(agentEmails.linkToken, token));
  return row ?? null;
}

const viewOf = (row: NonNullable<Awaited<ReturnType<typeof linkedEmail>>>): EmailLink => ({
  status: row.status,
  agent: row.agent,
  workspace: row.tenant.name,
  expired: row.status === "pending" && (!row.codeExpiresAt || row.codeExpiresAt <= new Date()),
});

/** What the link in an email is about, for whoever received it: no sign-in, the token is the proof. */
export async function readEmailLink(db: Db, token: string): Promise<EmailLink | null> {
  const row = await linkedEmail(db, token);
  return row && viewOf(row);
}

/** Whoever received an email confirms the address or stops the mail, by its link. */
export async function useEmailLink(db: Db, token: string, action: "confirm" | "stop"): Promise<EmailLink | null> {
  const row = await linkedEmail(db, token);
  if (!row) return null;
  if (action === "stop") {
    await stop(db, and(eq(agentEmails.id, row.id)), "Whoever reads this address stopped the emails.");
  } else if (row.status === "pending" && !viewOf(row).expired && !row.revokedAt) {
    // The holder acts for the agent whose address it is, on this one row and nothing else.
    const ctx: Ctx = { db, tenant: row.tenant, actor: { type: "agent", id: row.agentId, name: row.agent, role: "agent_write" } };
    await inTransaction(ctx, async (tx) => {
      const [pending] = await tx.db
        .select({ id: agentEmails.id })
        .from(agentEmails)
        .where(and(inTenant(tx, agentEmails), eq(agentEmails.linkToken, token), eq(agentEmails.status, "pending")))
        .for("update");
      if (pending) await markConfirmed(tx, row, "link");
    });
  }
  return readEmailLink(db, token);
}

import { and, asc, eq, inArray, lt, not, sql } from "drizzle-orm";

import { appUrl, smtpConfig } from "../config";
import type { Db } from "../db/client";
import { queryRows } from "../db/raw";
import { agentEmails, agents, emailDeliveries, events, organization } from "../db/schema";
import { NoSuchMailboxError, sendEmail, type SendEmail } from "../digest/email";
import { DEAD_MAILBOX, stopAddress } from "../domain/agent-emails";
import { liveAgent } from "../domain/agent-liveness";
import { AGENT_INACTIVE, backoffSeconds, eventPayload, RETENTION_DAYS, type DispatchReport, type WebhookPayload } from "../webhooks/dispatch";
import { renderEventsEmail } from "./render";

/** Events per email. */
export const EMAIL_BATCH_SIZE = 50;
/** After an email, the next to the same address waits this long, so a burst arrives as one or two rather than one each. */
export const EMAIL_GAP_SECONDS = 60;
/** Emails to one address a day; past it, events wait for the next day's. */
export const EMAIL_DAILY_MAX = 50;
const SEND_CONCURRENCY = 10;
const LEASE_SECONDS = 60;
const DAY_SECONDS = 24 * 60 * 60;

export interface EmailDispatchDeps {
  /** Null when this deployment sends no email: what is queued waits. */
  send: SendEmail | null;
  baseUrl: string;
  budgetMs: number;
}

export const defaultEmailDeps = (): EmailDispatchDeps => ({ send: smtpConfig() ? sendEmail : null, baseUrl: appUrl(), budgetMs: 25_000 });

interface Claimed {
  id: string;
  agent_id: string;
  address: string;
  link_token: string;
  consecutive_failures: number;
}

/** Takes the lease on confirmed addresses with something due, as the webhook dispatcher does on webhooks. */
async function claimEmails(db: Db, limit: number): Promise<Claimed[]> {
  const live = db.select({ id: agents.id }).from(agents).where(liveAgent());
  return queryRows<Claimed>(
    db,
    sql`
      UPDATE agent_emails SET lease_until = now() + make_interval(secs => ${LEASE_SECONDS})
      WHERE id IN (
        SELECT e.id FROM agent_emails e
        WHERE e.status = 'active' AND e.agent_id IN (${live}) AND e.next_attempt_at <= now() AND (e.lease_until IS NULL OR e.lease_until < now())
          AND EXISTS (SELECT 1 FROM email_deliveries d WHERE d.email_id = e.id AND d.status = 'pending')
        ORDER BY e.next_attempt_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, agent_id, address, link_token, consecutive_failures`,
  );
}

/** What was queued before an agent lost its access is dropped rather than sent when it comes back. */
async function dropForInactiveAgents(db: Db): Promise<void> {
  const paused = db
    .select({ id: agentEmails.id })
    .from(agentEmails)
    .innerJoin(agents, and(eq(agents.tenantId, agentEmails.tenantId), eq(agents.id, agentEmails.agentId)))
    .where(and(eq(agentEmails.status, "active"), not(liveAgent())));
  await db
    .update(emailDeliveries)
    .set({ status: "dead", lastError: AGENT_INACTIVE })
    .where(and(eq(emailDeliveries.status, "pending"), inArray(emailDeliveries.emailId, paused)));
}

async function buildBatch(db: Db, email: Claimed, baseUrl: string): Promise<{ payload: WebhookPayload; deliveryIds: number[] } | null> {
  const rows = await db
    .select({
      deliveryId: emailDeliveries.id,
      reasons: emailDeliveries.reasons,
      forAgents: emailDeliveries.forAgents,
      event: events,
      slug: organization.slug,
      workspaceName: organization.name,
      agentName: agents.name,
    })
    .from(emailDeliveries)
    .innerJoin(events, eq(events.id, emailDeliveries.eventId))
    .innerJoin(organization, eq(organization.id, emailDeliveries.tenantId))
    .innerJoin(agents, eq(agents.id, email.agent_id))
    .where(and(eq(emailDeliveries.emailId, email.id), eq(emailDeliveries.status, "pending")))
    .orderBy(asc(emailDeliveries.eventId))
    .limit(EMAIL_BATCH_SIZE);
  if (rows.length === 0) return null;
  const first = rows[0]!;
  const last = rows.at(-1)!;
  return {
    payload: {
      type: "phean.events",
      // The whole batch is in the id, and nothing here changes between tries, so a mailbox can tell a repeat by its Message-ID.
      deliveryId: `dl_${email.id.slice(3)}_${first.deliveryId}_${last.deliveryId}`,
      webhookId: email.id,
      workspace: { slug: first.slug, name: first.workspaceName },
      agent: { id: email.agent_id, name: first.agentName },
      sentAt: last.event.createdAt.toISOString(),
      events: rows.map((row) => eventPayload(row, baseUrl)),
    },
    deliveryIds: rows.map((row) => row.deliveryId),
  };
}

async function sendOne(db: Db, email: Claimed, send: SendEmail, baseUrl: string): Promise<"delivered" | "failed" | "empty"> {
  const mine = eq(agentEmails.id, email.id);
  const batch = await buildBatch(db, email, baseUrl);
  if (!batch) {
    await db.update(agentEmails).set({ leaseUntil: null }).where(mine);
    return "empty";
  }
  let error: string | null = null;
  try {
    await send(renderEventsEmail({ to: email.address, payload: batch.payload, baseUrl, linkToken: email.link_token }));
  } catch (caught) {
    if (caught instanceof NoSuchMailboxError) {
      await stopAddress(db, email.address, DEAD_MAILBOX);
      return "failed";
    }
    error = (caught instanceof Error ? caught.message : String(caught)).slice(0, 300);
  }
  await db.transaction(async (tx) => {
    await tx
      .update(emailDeliveries)
      .set({ attempts: sql`${emailDeliveries.attempts} + 1`, lastError: error, ...(error === null && { status: "delivered" as const, deliveredAt: new Date() }) })
      // Stopped while this was going out: what it dropped stays dropped.
      .where(and(inArray(emailDeliveries.id, batch.deliveryIds), eq(emailDeliveries.status, "pending")));
    if (error !== null) {
      // Any other failure is the mail server's or this deployment's, never proof the address is bad.
      const failures = email.consecutive_failures + 1;
      await tx
        .update(agentEmails)
        .set({ consecutiveFailures: failures, lastFailureAt: new Date(), lastError: error, leaseUntil: null, nextAttemptAt: sql`now() + make_interval(secs => ${backoffSeconds(failures)})` })
        .where(mine);
      return;
    }
    const newDay = sql`(${agentEmails.dayStartedAt} is null or ${agentEmails.dayStartedAt} <= now() - make_interval(secs => ${DAY_SECONDS}))`;
    await tx
      .update(agentEmails)
      .set({
        consecutiveFailures: 0,
        lastSuccessAt: new Date(),
        lastError: null,
        leaseUntil: null,
        dayStartedAt: sql`case when ${newDay} then now() else ${agentEmails.dayStartedAt} end`,
        dayCount: sql`case when ${newDay} then 1 else ${agentEmails.dayCount} + 1 end`,
        nextAttemptAt: sql`case when not ${newDay} and ${agentEmails.dayCount} + 1 >= ${EMAIL_DAILY_MAX}
          then ${agentEmails.dayStartedAt} + make_interval(secs => ${DAY_SECONDS}) else now() + make_interval(secs => ${EMAIL_GAP_SECONDS}) end`,
      })
      .where(mine);
  });
  return error === null ? "delivered" : "failed";
}

/** Sends every email that is due, one per address, until nothing is left or the time budget runs out. */
export async function dispatchEmailsDue(db: Db, deps: EmailDispatchDeps = defaultEmailDeps()): Promise<DispatchReport> {
  const report: DispatchReport = { batches: 0, delivered: 0, failed: 0 };
  const { send } = deps;
  if (!send) return report;
  const deadline = Date.now() + deps.budgetMs;
  await dropForInactiveAgents(db);
  while (Date.now() < deadline) {
    // Each is a connection to the mail server, which takes only so many at once.
    const claimed = await claimEmails(db, SEND_CONCURRENCY);
    if (claimed.length === 0) break;
    for (const result of await Promise.all(claimed.map((email) => sendOne(db, email, send, deps.baseUrl)))) {
      if (result === "empty") continue;
      report.batches += 1;
      report[result] += 1;
    }
  }
  return report;
}

/** Drops deliveries past the retention window, those that never got out included: week-old news wakes no one usefully. */
export async function pruneEmailDeliveries(db: Db): Promise<void> {
  await db.delete(emailDeliveries).where(lt(emailDeliveries.createdAt, sql`now() - make_interval(days => ${RETENTION_DAYS})`));
}

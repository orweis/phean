import { readFileSync } from "node:fs";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { dispatchEmailsDue, EMAIL_BATCH_SIZE, EMAIL_DAILY_MAX, EMAIL_GAP_SECONDS, pruneEmailDeliveries, type EmailDispatchDeps } from "@/server/agent-email/dispatch";
import { handleBounce, handleEmailLink } from "@/server/agent-email/http";
import { agentEmails, agents, emailDeliveries, events, webhookDeliveries } from "@/server/db/schema";
import { NoSuchMailboxError, type Email } from "@/server/digest/email";
import { CONFIRMATION_LIMITS, configureEmail, confirmEmail, getEmail, listEmails, MAX_CODE_ATTEMPTS, registerEmail, removeEmail } from "@/server/domain/agent-emails";
import { revokeAgent } from "@/server/domain/agents";
import type { Ctx } from "@/server/domain/context";
import { answerInput, captureTasks, handOffTask, requestInput, updateTask } from "@/server/domain/tasks";
import { registerWebhook } from "@/server/domain/webhooks";

import { codeIn, confirmedEmail, fakeSmtp, linkTokenIn, type SentMail } from "./support/agent-email";
import { addMember, asUser, createTestDb, seedUser, seedWorkspace, type TestDb, type Workspace } from "./support/db";

let testDb: TestDb;
let ws: Workspace;
let human: Ctx;
let scout: Ctx;
let address: string;
let sent: SentMail[];

beforeAll(async () => {
  testDb = await createTestDb();
});

beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  human = ws.human;
  scout = ws.scout.ctx;
  address = `scout@${ws.tenant.slug}.example.com`;
  sent = fakeSmtp();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(() => testDb.close());

const row = async (ctx = scout) => (await testDb.db.select().from(agentEmails).where(eq(agentEmails.agentId, ctx.actor.id)))[0]!;
const queued = async () => testDb.db.select().from(emailDeliveries).where(eq(emailDeliveries.tenantId, ws.tenant.id)).orderBy(emailDeliveries.id);

/** Catches this workspace's mail; `fail` makes the provider refuse it. */
function mailbox(fail: () => boolean = () => false) {
  const mail: Email[] = [];
  const deps: EmailDispatchDeps = {
    send: async (email) => {
      if (email.to === address) mail.push(email);
      if (fail()) throw new Error("The mail server refused the email");
    },
    baseUrl: "https://phean.test",
    budgetMs: 5_000,
  };
  return { mail, deps };
}

async function askAndAnswer(answer = "Yes") {
  const { created } = await captureTasks(scout, { tasks: [{ title: "Pick the auditor", status: "todo" }] });
  await requestInput(scout, { taskId: created[0]!.id, kind: "decision", question: "Deloitte?", options: ["Yes", "No"] });
  await answerInput(human, { taskId: created[0]!.id, answer });
  return created[0]!.id;
}

describe("confirming an address", () => {
  it("sends a code first, queues nothing before it is confirmed, and never shows the code or the link", async () => {
    const saved = await registerEmail(scout, { address: ` ${address.toUpperCase()} ` });
    expect(saved).toMatchObject({ created: true, confirmationSent: true, email: { address, status: "pending" } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: { address }, headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });

    await askAndAnswer();
    expect(await queued()).toEqual([]);

    const shown = JSON.stringify([saved, await getEmail(scout, {}), await listEmails(human, {}), await testDb.db.select().from(events).where(eq(events.tenantId, ws.tenant.id))]);
    for (const secret of [codeIn(sent[0]!), linkTokenIn(sent[0]!)]) expect(shown).not.toContain(secret);

    const code = codeIn(sent[0]!);
    expect(await confirmEmail(scout, { code: `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}` })).toMatchObject({ status: "active" });
    await askAndAnswer();
    expect(await queued()).not.toEqual([]);
  });

  it("spends a code after too many wrong tries, or a day", async () => {
    await registerEmail(scout, { address });
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) await expect(confirmEmail(scout, { code: "WRONG" })).rejects.toThrow(/not the code/);
    await expect(confirmEmail(scout, { code: codeIn(sent[0]!) })).rejects.toThrow(/expired/);

    await registerEmail(scout, { address });
    await testDb.db.update(agentEmails).set({ codeExpiresAt: new Date(Date.now() - 1000) }).where(eq(agentEmails.agentId, scout.actor.id));
    await expect(confirmEmail(scout, { code: codeIn(sent[1]!) })).rejects.toThrow(/expired/);
    expect(await (await handleEmailLink(new Request("https://phean.test/x"), testDb.db, linkTokenIn(sent[1]!))).text()).toContain("expired");
  });

  it("limits confirmations to one address, whichever workspace asks", async () => {
    const other = await seedWorkspace(testDb.db);
    for (let i = 0; i < CONFIRMATION_LIMITS.address.max; i++) await registerEmail(scout, { address });
    await expect(registerEmail(other.scout.ctx, { address })).rejects.toThrow(/Too many confirmation emails/);
    expect(sent).toHaveLength(CONFIRMATION_LIMITS.address.max);
  });

  it("keeps a confirmed address when only its topics change, and confirms a new one again without sending it the old one's mail", async () => {
    await confirmedEmail(scout, address);
    expect(await registerEmail(scout, { address, topics: ["decisions"] })).toMatchObject({ confirmationSent: false, email: { status: "active", topics: ["decisions"] } });
    await askAndAnswer();
    expect((await queued()).map((delivery) => delivery.status)).toEqual(["pending"]);
    expect(await registerEmail(scout, { address: `new.${address}` })).toMatchObject({ created: false, confirmationSent: true, email: { status: "pending" } });
    expect(await queued()).toEqual([]);
  });

  it("says so when the deployment sends no email, or the provider refuses", async () => {
    vi.stubEnv("SMTP_HOST", "");
    await expect(registerEmail(scout, { address })).rejects.toThrow(/does not send email/);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fakeSmtp(() => new Error("connect ECONNREFUSED"));
    await expect(registerEmail(scout, { address })).rejects.toThrow(/could not send the confirmation/);
    expect((await row()).status).toBe("pending");
  });
});

describe("emailing events", () => {
  it("emails what a webhook would carry, beside the webhook", async () => {
    vi.stubEnv("PHEAN_WEBHOOK_ALLOW_PRIVATE", "1");
    await registerWebhook(scout, { url: "https://hooks.example.com/scout" });
    await confirmedEmail(scout, address);
    const taskId = await askAndAnswer("No");
    const viaHook = await testDb.db.select({ eventId: webhookDeliveries.eventId, reasons: webhookDeliveries.reasons }).from(webhookDeliveries).where(eq(webhookDeliveries.tenantId, ws.tenant.id));
    expect((await queued()).map(({ eventId, reasons }) => ({ eventId, reasons }))).toEqual(viaHook);

    const { mail, deps } = mailbox();
    await dispatchEmailsDue(testDb.db, deps);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.subject).toMatch(/^\[Phean\] Dana answered/);
    for (const part of [mail[0]!.text, mail[0]!.html]) {
      expect(part).toContain("asked_by_you");
      expect(part).toContain(`https://phean.test/w/${ws.tenant.slug}/decisions`);
      expect(part).toContain((await row()).linkToken);
    }
    expect(mail[0]!.text).toContain(`"entityId":"${taskId}"`);
    expect(await getEmail(scout, {})).toMatchObject({ counts: { pending: 0, delivered: 1, dead: 0 } });
  });

  it("escapes what people wrote and keeps the subject to one line", async () => {
    await confirmedEmail(scout, address);
    const { created } = await captureTasks(human, { tasks: [{ title: "<img src=x>\r\nBcc: all@example.com", status: "todo" }] });
    await handOffTask(human, { taskId: created[0]!.id, toAgent: "Scout", note: "Go" });
    const { mail, deps } = mailbox();
    await dispatchEmailsDue(testDb.db, deps);
    expect(mail[0]!.html).not.toContain("<img");
    expect(mail[0]!.subject).not.toMatch(/[\r\n]/);
  });

  it("waits a minute between emails, batches what came meanwhile, and stops for the day at the limit", async () => {
    await confirmedEmail(scout, address);
    const { mail, deps } = mailbox();
    const taskId = await askAndAnswer();
    await dispatchEmailsDue(testDb.db, deps);
    await updateTask(human, { taskId, priority: "high" });
    await updateTask(human, { taskId, priority: "low" });
    await dispatchEmailsDue(testDb.db, deps);
    expect(mail).toHaveLength(1);

    const due = (set: Partial<typeof agentEmails.$inferInsert> = {}) => testDb.db.update(agentEmails).set({ nextAttemptAt: new Date(Date.now() - 1000), ...set }).where(eq(agentEmails.agentId, scout.actor.id));
    await due({ dayCount: EMAIL_DAILY_MAX - 1 });
    await dispatchEmailsDue(testDb.db, deps);
    expect(mail).toHaveLength(2);
    expect(mail[1]!.subject).toBe("[Phean] 2 changes for Scout in Acme");
    // That was the day's last: the next waits for the day to pass, then counts from one.
    const full = await row();
    expect(full.dayCount).toBe(EMAIL_DAILY_MAX);
    expect(full.nextAttemptAt.getTime()).toBe(full.dayStartedAt!.getTime() + 24 * 60 * 60 * 1000);
    await updateTask(human, { taskId, priority: "urgent" });
    await due({ dayStartedAt: sql`now() - interval '25 hours'` as unknown as Date });
    await dispatchEmailsDue(testDb.db, deps);
    expect(mail).toHaveLength(3);
    const fresh = await row();
    expect(fresh.dayCount).toBe(1);
    expect(fresh.nextAttemptAt.getTime() - fresh.dayStartedAt!.getTime()).toBe(EMAIL_GAP_SECONDS * 1000);
  });

  it("retries the same batch under the same id, and never stops an address over a failed send", async () => {
    await confirmedEmail(scout, address);
    await askAndAnswer();
    let down = true;
    const { mail, deps } = mailbox(() => down);
    await dispatchEmailsDue(testDb.db, deps);
    expect(await row()).toMatchObject({ status: "active", consecutiveFailures: 1, lastError: expect.stringContaining("refused") });
    down = false;
    await testDb.db.update(agentEmails).set({ nextAttemptAt: new Date(Date.now() - 1000), consecutiveFailures: 50 }).where(eq(agentEmails.agentId, scout.actor.id));
    await dispatchEmailsDue(testDb.db, deps);
    expect(mail).toHaveLength(2);
    expect(mail[1]).toEqual(mail[0]);
    expect(mail[0]!.messageId).toBeTruthy();
    expect(await row()).toMatchObject({ status: "active", consecutiveFailures: 0, lastError: null });
  });

  it("holds the mail while email is off, drops it for an agent without access, and prunes what is a week old", async () => {
    await confirmedEmail(scout, address);
    await askAndAnswer();
    const { mail, deps } = mailbox();
    await dispatchEmailsDue(testDb.db, { ...deps, send: null });
    expect((await queued())[0]!.status).toBe("pending");
    await testDb.db.update(agents).set({ accessExpiresAt: new Date(Date.now() - 1000) }).where(eq(agents.id, scout.actor.id));
    await dispatchEmailsDue(testDb.db, deps);
    expect(mail).toEqual([]);
    expect((await queued())[0]).toMatchObject({ status: "dead", lastError: "agent_inactive" });
    await testDb.db.update(emailDeliveries).set({ status: "pending", createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) }).where(eq(emailDeliveries.tenantId, ws.tenant.id));
    await pruneEmailDeliveries(testDb.db);
    expect(await queued()).toEqual([]);
  });

  it("stops at once when the agent is revoked", async () => {
    await confirmedEmail(scout, address);
    await askAndAnswer();
    await revokeAgent(human, { agentId: scout.actor.id });
    expect(await row()).toMatchObject({ status: "disabled", disabledReason: "The agent was revoked." });
    expect((await queued()).every((delivery) => delivery.status === "dead")).toBe(true);
  });
});

describe("the link in every email", () => {
  const open = (token: string, body?: string) => handleEmailLink(new Request("https://phean.test/x", body === undefined ? {} : { method: "POST", body }), testDb.db, token);

  it("changes nothing when opened, confirms on the button, and stops on one-click unsubscribe", async () => {
    await registerEmail(scout, { address });
    const token = linkTokenIn(sent[0]!);
    const page = await open(token);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Confirm this address");
    expect((await row()).status).toBe("pending");

    await open(token, "action=confirm");
    expect((await row()).status).toBe("active");
    const logged = await testDb.db.select().from(events).where(and(eq(events.tenantId, ws.tenant.id), eq(events.action, "agent_email.confirmed")));
    expect(logged).toHaveLength(1);

    await askAndAnswer();
    await open(token, "List-Unsubscribe=One-Click");
    expect((await row()).status).toBe("disabled");
    expect((await queued()).every((delivery) => delivery.status === "dead")).toBe(true);
    // Stopped by its reader: neither the old link nor the old code turns it back on.
    await open(token, "action=confirm");
    await expect(confirmEmail(scout, { code: codeIn(sent[0]!) })).rejects.toThrow(/stopped/);
    expect((await row()).status).toBe("disabled");
  });

  it("answers 404 for a link that names nothing", async () => {
    for (const token of ["nope", `pae_${"a".repeat(43)}`]) {
      expect((await open(token)).status).toBe(404);
      expect((await open(token, "action=stop")).status).toBe(404);
    }
  });
});

describe("bounces", () => {
  const secret = "bounce-secret";
  const report = (token: string, status: string, action = "failed") =>
    [
      "From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
      "Content-Type: multipart/report; report-type=delivery-status; boundary=b",
      "",
      `Final-Recipient: rfc822; ${address}`,
      `Action: ${action}`,
      `Status: ${status}`,
      "Diagnostic-Code: smtp; 550-5.7.1 Our system has detected",
      " unusual mail from this sender",
      "",
      `List-Unsubscribe: <https://phean.test/api/agent-email/${token}>`,
    ].join("\r\n");
  const bounce = (body: string, authorization = `Bearer ${secret}`, set: string | null = secret) =>
    handleBounce(new Request("https://phean.test/api/agent-email/bounces", { method: "POST", body, headers: { authorization } }), testDb.db, set);

  it("stops an address nobody has, and only notes a delay or a refusal that is about the sender", async () => {
    await confirmedEmail(scout, address);
    const token = (await row()).linkToken;
    expect(await (await bounce(report(token, "4.2.2", "delayed"))).json()).toEqual({ matched: false });
    expect((await row()).lastError).toBeNull();
    expect(await (await bounce(report(token, "5.7.1"))).json()).toEqual({ matched: true });
    expect(await row()).toMatchObject({ status: "active", lastError: "550-5.7.1 Our system has detected unusual mail from this sender" });
    await askAndAnswer();
    expect(await (await bounce(report(token, "5.1.1"))).json()).toEqual({ matched: true });
    expect(await row()).toMatchObject({ status: "disabled", disabledReason: "Emails to this address bounce." });
    expect((await queued()).every((delivery) => delivery.status === "dead")).toBe(true);
  });

  it("takes only what carries the secret, and only for the address whose own link it quotes", async () => {
    await confirmedEmail(scout, address);
    const real = report((await row()).linkToken, "5.1.1");
    expect((await bounce(real, "Bearer nope")).status).toBe(401);
    expect((await bounce(real, `Bearer ${secret}`, null)).status).toBe(404);
    expect(await (await bounce(report(`pae_${"a".repeat(43)}`, "5.1.1"))).json()).toEqual({ matched: false });
    expect((await row()).status).toBe("active");
  });

  it("stops an address the mail server itself says nobody has", async () => {
    await confirmedEmail(scout, address);
    await askAndAnswer();
    const { deps } = mailbox();
    await dispatchEmailsDue(testDb.db, {
      ...deps,
      send: async (email) => {
        if (email.to === address) throw new NoSuchMailboxError("550 5.1.1 No such user");
      },
    });
    expect((await row()).status).toBe("disabled");
  });
});

describe("who may set an address", () => {
  it("lets the agent, its owners and admins, and nobody else", async () => {
    const lee = await seedUser(testDb.db, "Lee");
    await addMember(testDb.db, ws.tenant, lee, "member");
    const member = asUser(testDb.db, ws.tenant, lee, "member");
    const other = await seedWorkspace(testDb.db);
    const agentId = scout.actor.id;
    const input = { agentId, address, topics: ["decisions" as const] };
    await expect(configureEmail(member, input)).rejects.toMatchObject({ code: "forbidden" });
    await expect(configureEmail(other.human, input)).rejects.toMatchObject({ code: "not_found" });
    await expect(confirmEmail(ws.closer.ctx, { agentId, code: "X" })).rejects.toMatchObject({ code: "invalid" });
    await expect(removeEmail(member, { agentId })).rejects.toMatchObject({ code: "forbidden" });
    expect(sent).toEqual([]);

    expect(await configureEmail(human, input)).toMatchObject({ created: true, email: { status: "pending" } });
    expect(await confirmEmail(human, { agentId, code: codeIn(sent[0]!) })).toMatchObject({ status: "active" });
    expect(await getEmail(other.human, { agentId })).toMatchObject({ email: null });
    expect(await listEmails(other.human, {})).toEqual([]);
    await expect(removeEmail(other.human, { agentId })).rejects.toMatchObject({ code: "not_found" });
    expect(await removeEmail(human, { agentId })).toEqual({ removed: true });
  });
});

it("quotes its limits as they are in the docs and the skill", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  expect(EMAIL_GAP_SECONDS).toBe(60);
  expect(read("content/docs/webhooks.md")).toContain(`up to ${EMAIL_BATCH_SIZE} events. After an email, the next to the same address waits a minute`);
  expect(read("content/docs/webhooks.md")).toContain(`at most ${EMAIL_DAILY_MAX} emails a day`);
  expect(read("skills/phean-webhooks/SKILL.md")).toContain(`Up to ${EMAIL_BATCH_SIZE} events an email, at most one email a minute and ${EMAIL_DAILY_MAX} a day`);
  expect(read("content/docs/security.md")).toContain(`${CONFIRMATION_LIMITS.address.max} a day per address across all workspaces, ${CONFIRMATION_LIMITS.agent.max} an hour per agent and ${CONFIRMATION_LIMITS.workspace.max} a day per workspace`);
  expect(read("content/docs/security.md")).toContain(`allows ${MAX_CODE_ATTEMPTS} tries`);
});

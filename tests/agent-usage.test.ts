import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { agents, events } from "@/server/db/schema";
import { getUsage, myUsageReporting, remindReporters, reportUsage, saveUsageReporting, sweepUsageReports } from "@/server/domain/agent-usage";
import { agentContext, approveAgent, createSubagent, resolveOAuthAgent, revokeAgent } from "@/server/domain/agents";
import type { Ctx } from "@/server/domain/context";
import { systemContext } from "@/server/domain/pipeline-engine";
import { captureTasks, claimTask, completeTask } from "@/server/domain/tasks";

import { addMember, asUser, createTestDb, seedUser, seedWorkspace, type TestDb, type Workspace } from "./support/db";

/** Dana owns the workspace; Scout and Closer are its agents, on no queue. */
let testDb: TestDb;
let ws: Workspace;
let human: Ctx;
let scout: Ctx;

/** How a person connects an agent of their own. */
const GRANT = { lifetimeDays: 30, oauthClientId: "client_1" } as const;
const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR);
const weekly = (usedPercent: number) => ({ name: "Weekly", usedPercent, windowMinutes: 10_080, resetsAt: inHours(48).toISOString() });

beforeAll(async () => {
  testDb = await createTestDb();
});
afterAll(() => testDb.close());

beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  human = ws.human;
  scout = ws.scout.ctx;
});

const reporter = async (name: string, ctx = human) => (await getUsage(ctx, {})).reporters.find((one) => one.name === name)!;
const seen = (agentId: string, when: Date) => testDb.db.update(agents).set({ lastSeenAt: when }).where(eq(agents.id, agentId));
const reminders = async () => (await testDb.db.select({ data: events.data }).from(events).where(and(eq(events.tenantId, ws.tenant.id), eq(events.action, "usage.report_due")))).map((row) => row.data);

describe("reporting", () => {
  it("takes usage and limits from any agent, a Read one too, on no task and no queue", async () => {
    const { agent } = await approveAgent(human, { ...GRANT, name: "Reader", level: "read" });
    const reader = agentContext(testDb.db, (await resolveOAuthAgent(testDb.db, agent.id))!);
    expect(reader.actor.role).toBe("agent_read");
    const { report } = await reportUsage(reader, { usage: { model: "grok-4", inputTokens: 900, outputTokens: 100, costUsd: 0.5 }, plans: [{ name: "SuperGrok", limits: [weekly(40)] }] });
    expect(report).toMatchObject({ taskId: null, queueId: null, tokens: 1000 });
    const usage = await getUsage(human, {});
    expect(usage.spend).toMatchObject({ total: { tokens: 1000, costMicros: 500_000, tasks: 0 }, byAgent: [{ agentName: "Reader" }] });
    expect(usage.plans).toMatchObject([{ name: "SuperGrok", agents: ["Reader"], limits: [{ usedPercent: 40 }], beyond: null }]);
    expect((await reporter("Reader")).standing).toBe("reported");
  });

  it("adds usage up, and puts the latest word on a plan in place of the one before", async () => {
    await reportUsage(scout, { usage: { tokens: 10 }, plans: [{ name: "Claude Max", limits: [weekly(40), { name: "5-hour", usedPercent: 10 }] }] });
    await reportUsage(scout, {
      usage: { tokens: 5 },
      plans: [{ name: "Claude Max", limits: [{ name: "Monthly spend", used: 30, limit: 40, unit: "usd" }], beyond: { enabled: true, used: 4.5, limit: 20 } }],
    });
    const { spend, plans } = await getUsage(human, {});
    expect(spend.total.tokens).toBe(15);
    expect(plans).toHaveLength(1);
    expect(plans[0]!.limits).toMatchObject([{ name: "Monthly spend", usedPercent: 75, used: 30, limit: 40, unit: "usd" }]);
    expect(plans[0]!.beyond).toMatchObject({ enabled: true, used: 4.5, limit: 20, unit: "usd" });
  });

  it("counts work on tasks with the rest, and what finished without a report", async () => {
    const { created } = await captureTasks(scout, { tasks: [{ title: "Reported" }, { title: "Not reported" }] });
    for (const [index, { id: taskId }] of created.entries()) {
      await claimTask(scout, { taskId });
      await completeTask(scout, { taskId, ...(index === 0 && { usage: { tokens: 7 } }) });
    }
    expect((await getUsage(human, {})).spend).toMatchObject({ total: { tokens: 7, tasks: 1 }, done: 2, doneReported: 1 });
  });

  it("shows a plan two agents share once, and drops it when its agents are gone", async () => {
    await reportUsage(ws.closer.ctx, { plans: [{ name: "Claude Max", limits: [weekly(40)] }] });
    await reportUsage(scout, { plans: [{ name: "Claude Max", limits: [weekly(55)] }] });
    expect((await getUsage(human, {})).plans).toMatchObject([{ agents: ["Scout", "Closer"], limits: [{ usedPercent: 55 }] }]);
    for (const agentId of [ws.scout.agentId, ws.closer.agentId]) await revokeAgent(human, { agentId });
    expect((await getUsage(human, {})).plans).toEqual([]);
  });

  it("refuses an empty report, one from a person, and a limit with no numbers", async () => {
    await expect(reportUsage(scout, {})).rejects.toThrow(/usage, plans or both/);
    await expect(reportUsage(human, { plans: [{ name: "Claude Max", limits: [] }] })).rejects.toMatchObject({ code: expect.stringMatching(/forbidden|invalid/) });
    await expect(reportUsage(scout, { plans: [{ limits: [{ name: "Weekly" }] }] })).rejects.toThrow(/usedPercent/);
  });
});

describe("when agents report", () => {
  it("is nothing until a person says, then what everyone is asked, or an agent alone", async () => {
    expect(await myUsageReporting(scout, {})).toBeNull();
    await saveUsageReporting(human, { every: "daily", note: "Dollars only." });
    expect(await myUsageReporting(scout, {})).toMatchObject({ every: "daily", instruction: expect.stringMatching(/once a day.*Dollars only\./) });
    expect((await reportUsage(scout, { usage: { tokens: 1 } })).reporting).toMatchObject({ every: "daily", lastReportedAt: expect.any(Date) });

    await saveUsageReporting(human, { agentId: ws.scout.agentId, every: "hourly" });
    expect(await myUsageReporting(scout, {})).toMatchObject({ every: "hourly" });
    expect(await myUsageReporting(ws.closer.ctx, {})).toMatchObject({ every: "daily" });
    // One can be left out of what everyone is asked, and put back.
    await saveUsageReporting(human, { agentId: ws.scout.agentId, every: "off" });
    expect(await myUsageReporting(scout, {})).toBeNull();
    await saveUsageReporting(human, { agentId: ws.scout.agentId, every: null });
    expect(await reporter("Scout")).toMatchObject({ every: "daily", note: "Dollars only.", own: false });
  });

  it("goes for a sub-agent as for the agent it works for", async () => {
    const { agent: worker } = await createSubagent(scout, { name: "Worker" });
    await saveUsageReporting(human, { agentId: ws.scout.agentId, every: "session" });
    expect(await reporter("Worker")).toMatchObject({ every: "session", own: false, parentName: "Scout" });
    await saveUsageReporting(human, { agentId: worker.id, every: "task" });
    expect(await reporter("Worker")).toMatchObject({ every: "task", own: true });
  });

  it("is a person's to say: owners and admins for all, a member for the agents they approved", async () => {
    await expect(saveUsageReporting(scout, { agentId: ws.scout.agentId, every: "daily" })).rejects.toThrow(/Only a person/);
    const eli = await seedUser(testDb.db, "Eli");
    await addMember(testDb.db, ws.tenant, eli, "member");
    const member = asUser(testDb.db, ws.tenant, eli, "member");
    await expect(saveUsageReporting(member, { every: "daily" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(saveUsageReporting(member, { agentId: ws.scout.agentId, every: "daily" })).rejects.toMatchObject({ code: "forbidden" });
    const { agent } = await approveAgent(member, { ...GRANT, name: "Eli's agent", level: "write" });
    await saveUsageReporting(member, { agentId: agent.id, every: "daily" });
    expect(await reporter("Eli's agent", member)).toMatchObject({ every: "daily", canChange: true });
    expect(await reporter("Scout", member)).toMatchObject({ canChange: false });
  });
});

describe("reminding", () => {
  const remind = (hours: number) => remindReporters(systemContext(testDb.db, ws.tenant), inHours(hours));

  it("asks an agent that worked past its time, once per interval, with the person's words", async () => {
    await saveUsageReporting(human, { agentId: ws.scout.agentId, every: "hourly", note: "Dollars only." });
    await reportUsage(scout, { usage: { tokens: 1 } });
    await seen(ws.scout.agentId, inHours(0.9));
    expect(await remind(0.95)).toEqual([]);
    expect(await remind(1.1)).toEqual([ws.scout.agentId]);
    expect(await reminders()).toEqual([{ toAgentId: ws.scout.agentId, instruction: expect.stringContaining("Dollars only.") }]);
    // Not again while it does nothing, nor before another hour.
    expect(await remind(3)).toEqual([]);
    await seen(ws.scout.agentId, inHours(1.5));
    expect(await remind(1.6)).toEqual([]);
    expect(await remind(2.2)).toEqual([ws.scout.agentId]);
  });

  it("sweeps only workspaces that asked for an interval", async () => {
    await seen(ws.scout.agentId, new Date());
    await saveUsageReporting(human, { every: "session" });
    await sweepUsageReports(testDb.db);
    expect(await reminders()).toEqual([]);
    await saveUsageReporting(human, { every: "daily" });
    await sweepUsageReports(testDb.db);
    expect((await reminders()).map((data) => data.toAgentId)).toContain(ws.scout.agentId);
  });
});

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { addDays } from "@/lib/dates";
import { agents, member, tasks } from "@/server/db/schema";
import { reportUsage } from "@/server/domain/agent-usage";
import { agentContext, approveAgent, createSubagent, resolveOAuthAgent, revokeAgent } from "@/server/domain/agents";
import type { Ctx } from "@/server/domain/context";
import { getFleet } from "@/server/domain/fleet";
import { captureTasks, claimTask, completeTask, handOffTask, listUpNext, requestInput, updateTask } from "@/server/domain/tasks";

import { addMember, asUser, createTestDb, seedUser, seedWorkspace, type TestDb, type Workspace } from "./support/db";

/** Dana owns the workspace; Scout and Closer are its agents, on fixed keys. */
let testDb: TestDb;
let ws: Workspace;
let scout: Ctx;

beforeAll(async () => {
  testDb = await createTestDb();
});
afterAll(() => testDb.close());
beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  scout = ws.scout.ctx;
  await seen(ws.scout.agentId, 0);
  await seen(ws.closer.agentId, 0);
});

const seen = (agentId: string, daysAgo: number) => testDb.db.update(agents).set({ lastSeenAt: addDays(new Date(), -daysAgo) }).where(eq(agents.id, agentId));
const row = async (name: string, ctx: Ctx = ws.human) => (await getFleet(ctx, {})).find((agent) => agent.name === name);

async function capture(ctx: Ctx, title: string) {
  const { created } = await captureTasks(ctx, { tasks: [{ title }] });
  return created[0]!.id;
}
async function hold(ctx: Ctx, title: string) {
  const taskId = await capture(ctx, title);
  await claimTask(ctx, { taskId });
  return taskId;
}

it("says what each agent is on: a question first, then its work, then the last thing it finished", async () => {
  expect(await row("Scout")).toMatchObject({ state: "free", asks: [], holding: [], finished: null, plan: null, accessEndsAt: null });

  const done = await hold(scout, "Sort the inbox");
  await completeTask(scout, { taskId: done });
  expect(await row("Scout")).toMatchObject({ state: "free", finished: { id: done, title: "Sort the inbox" } });

  const held = await hold(scout, "Chase the invoice");
  expect(await row("Scout")).toMatchObject({ state: "working", finished: null, holding: [{ id: held, title: "Chase the invoice" }] });

  await requestInput(scout, { taskId: held, question: "Offer 5%?", title: "Discount or not", options: ["Yes", "No"] });
  expect(await row("Scout")).toMatchObject({ state: "needs_you", asks: [{ taskId: held, words: "Discount or not" }] });
  expect((await getFleet(ws.human, {})).map((agent) => agent.name)).toEqual(["Scout", "Closer"]);
});

it("notices an agent that holds work and went quiet", async () => {
  await hold(scout, "Chase the invoice");
  await seen(ws.scout.agentId, 2);
  expect((await row("Scout"))?.state).toBe("quiet");
});

it("keeps idle sub-agents on their parent's row, and gives one that holds work its own", async () => {
  await createSubagent(scout, { name: "Reader" });
  const { agent } = await createSubagent(scout, { name: "Writer" });
  const writing = await capture(scout, "Write the brief");
  await claimTask(scout, { taskId: writing });
  expect(await row("Scout")).toMatchObject({ subagents: 2 });
  expect(await row("Reader")).toBeUndefined();

  await testDb.db.update(tasks).set({ claimedByAgentId: agent.id }).where(eq(tasks.id, writing));
  expect(await row("Scout")).toMatchObject({ subagents: 1, state: "free" });
  expect(await row("Writer")).toMatchObject({ parentName: "Scout", holding: [{ id: writing }] });
});

it("shows how far access goes, who may extend it, and lets go of agents long gone", async () => {
  const { agent } = await approveAgent(ws.human, { name: "Visitor", level: "read", lifetimeDays: 30, oauthClientId: "client_1" });
  const other = await seedUser(testDb.db, "Omar");
  await addMember(testDb.db, ws.tenant, other, "member");
  const omar = asUser(testDb.db, ws.tenant, other, "member");
  expect(await row("Visitor")).toMatchObject({ state: "unstarted", level: "read", extendFrom: expect.any(Date) });
  expect((await row("Visitor", omar))?.extendFrom).toBeNull();

  const ends = (daysAgo: number) => testDb.db.update(agents).set({ accessExpiresAt: addDays(new Date(), -daysAgo) }).where(eq(agents.id, agent.id));
  await ends(1);
  expect((await row("Visitor"))?.state).toBe("ended");
  await ends(8);
  expect(await row("Visitor")).toBeUndefined();
});

it("says an agent is cut off once its approver has left, and offers no extension", async () => {
  const gone = await seedUser(testDb.db, "Gail");
  await addMember(testDb.db, ws.tenant, gone, "admin");
  const { agent } = await approveAgent(asUser(testDb.db, ws.tenant, gone, "admin"), { name: "Orphan", level: "write", lifetimeDays: 30, oauthClientId: "client_1" });
  const orphan = agentContext(testDb.db, (await resolveOAuthAgent(testDb.db, agent.id))!);
  const taskId = await hold(orphan, "Send the contract");
  await testDb.db.delete(member).where(eq(member.userId, gone.id));
  expect(await row("Orphan")).toMatchObject({ state: "approver_left", approverLeft: true, extendFrom: null });
  // A question it left open comes first, and never hides that it was cut off.
  await requestInput(orphan, { taskId, question: "Send it?" });
  expect(await row("Orphan")).toMatchObject({ state: "needs_you", approverLeft: true, extendFrom: null });
});

it("repeats what an agent last said of its plan, and drops revoked agents", async () => {
  await reportUsage(scout, { plans: [{ name: "Max", limits: [{ name: "Weekly", usedPercent: 88, windowMinutes: 10_080, resetsAt: addDays(new Date(), 2).toISOString() }] }] });
  expect((await row("Scout"))?.plan).toMatchObject({ state: "near", plan: "Max", limit: { name: "Weekly", usedPercent: 88 } });
  expect((await row("Closer"))?.plan).toBeNull();
  await revokeAgent(ws.human, { agentId: ws.scout.agentId });
  expect(await row("Scout")).toBeUndefined();
});

it("lists as up next only work ready to start that no agent holds, asks about or is being handed", async () => {
  const ids: Record<string, string> = {};
  for (const title of ["Ready", "Held", "Handed", "Returned"]) {
    ids[title] = await capture(scout, title);
    await updateTask(scout, { taskId: ids[title]!, status: "todo" });
  }
  await capture(scout, "Still in the inbox");
  await updateTask(scout, { taskId: await capture(scout, "Under way"), status: "in_progress" });
  await claimTask(scout, { taskId: ids.Held! });
  await handOffTask(ws.human, { taskId: ids.Handed!, toAgent: "Closer", note: "Yours" });
  await testDb.db.update(tasks).set({ delegation: "returned" }).where(eq(tasks.id, ids.Returned!));
  expect((await listUpNext(ws.human, {})).map((task) => task.title)).toEqual(["Ready"]);
});

import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { COMMS_ENABLED } from "@/lib/features";
import { agents, events, pushDeliveries, pushDevices, queueItems, queues, queueWorkers, realtimeStreams, tasks } from "@/server/db/schema";
import { reportUsage } from "@/server/domain/agent-usage";
import { agentContext, authenticateAgentToken, createSubagent, revokeAgent } from "@/server/domain/agents";
import { decideCommsAccount, linkMessage, registerCommsAccount, reportMessages } from "@/server/domain/comms";
import type { Ctx } from "@/server/domain/context";
import { getDigest } from "@/server/domain/digest";
import { listActivity, recordEvents } from "@/server/domain/events";
import { createGoal, setGoalStatus } from "@/server/domain/goals";
import { pulseQueue, pulseWorkspace, sweepQueues } from "@/server/domain/queue-engine";
import { systemContext } from "@/server/domain/pipeline-engine";
import { definePipeline } from "@/server/domain/pipelines";
import {
  addQueueTask,
  addToQueue,
  changeQueueItem,
  defineQueue,
  editQueue,
  getQueue,
  listQueueEdits,
  listQueues,
  nextFromQueue,
  planQueue,
  queuePlace,
  queueUsage,
  removeFromQueue,
  requestPlan,
  restoreQueueItem,
  saveQueueWorker,
  setQueueStatus,
  updateQueue,
} from "@/server/domain/queues";
import { answerInput, captureTasks, claimTask, collectAnswers, completeTask, getTask, releaseTask, requestInput, retractAnswer, takeBackTask, updateTask } from "@/server/domain/tasks";
import { setQueueScheduler } from "@/server/queues/trigger";

import { addMember, asUser, connectAgent, createTestDb, seedUser, seedWorkspace, type TestDb, type Workspace } from "./support/db";

/** Scout orchestrates, Closer and Grok work, Dana owns the workspace. */
let testDb: TestDb;
let ws: Workspace;
let human: Ctx;
let scout: Ctx;
let closer: Ctx;
let grok: Ctx;
let queueId: string;

beforeAll(async () => {
  testDb = await createTestDb();
});

beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  human = ws.human;
  scout = ws.scout.ctx;
  closer = ws.closer.ctx;
  grok = (await connectAgent(human, "Grok")).ctx;
  const queue = await defineQueue(human, {
    name: "Ship the beta",
    guidance: "Fix what blocks sign-up first.",
    orchestrator: "Scout",
    workers: [
      { agent: "Closer", skills: ["code", "writing"] },
      { agent: "Grok", skills: ["code"] },
    ],
  });
  queueId = queue.id;
  // The reviews have tests of their own (goal-records.test.ts).
  await testDb.db.update(queues).set({ statusEvery: "off", retroEvery: "off", strategyEvery: "off" }).where(eq(queues.id, queueId));
  await listen(ws.scout.agentId, ws.closer.agentId, grok.actor.id);
});

/** Opens a stream for each agent, so Phean can wake it; `deafen` closes them. */
const listen = (...agentIds: string[]) => testDb.db.insert(realtimeStreams).values(agentIds.map((id) => ({ id: `rs_${id}`, tenantId: ws.tenant.id, rootAgentId: id })));
const deafen = (...agentIds: string[]) => testDb.db.delete(realtimeStreams).where(inArray(realtimeStreams.rootAgentId, agentIds));
const news = async () => (await getQueue(human, { queueId })).news;

const pulse = (minutes = 0) => pulseQueue(systemContext(testDb.db, ws.tenant), queueId, new Date(Date.now() + minutes * 60_000));
const plan = (input: Partial<Parameters<typeof planQueue>[1]> = {}, by = scout) => planQueue(by, { queueId, summary: "Tidied up.", ...input });
const wakes = async (action: "queue.plan_requested" | "queue.work_ready") =>
  (await testDb.db.select().from(events).where(and(eq(events.tenantId, ws.tenant.id), eq(events.action, action))).orderBy(events.id)).map((event) => event.data);
/** As if the last pass was long ago, so gaps between passes do not hide what a test looks for. */
const longAgo = () => testDb.db.update(queues).set({ lastPlannedAt: new Date(Date.now() - 6 * 60_000) }).where(eq(queues.id, queueId));
async function queued(title: string, placing: Record<string, unknown> = {}): Promise<string> {
  const { created } = await plan({ create: [{ title, ...placing }] });
  return created[0]!.taskId;
}
const viewOf = async (taskId: string) => (await getQueue(human, { queueId })).tasks.find((task) => task.taskId === taskId);

describe("defining a queue", () => {
  it("runs a person's queue at once and an agent's only when a person starts it", async () => {
    expect((await getQueue(human, { queueId })).queue.status).toBe("active");
    const proposed = await defineQueue(closer, { name: "Docs" });
    expect(proposed.status).toBe("proposed");
    await expect(setQueueStatus(closer, { queueId: proposed.id, status: "active" })).rejects.toThrow(/Only a person/);
    expect((await setQueueStatus(human, { queueId: proposed.id, status: "active" })).status).toBe("active");
  });

  it("is changed by its owner and the workspace's owners and admins only", async () => {
    const lee = await seedUser(testDb.db, "Lee");
    await addMember(testDb.db, ws.tenant, lee, "member");
    const leeCtx = asUser(testDb.db, ws.tenant, lee, "member");
    await expect(updateQueue(leeCtx, { queueId, guidance: "Mine now" })).rejects.toThrow(/Only a person/);
    await expect(updateQueue(scout, { queueId, answers: "decisions" })).rejects.toThrow(/Only a person/);
    const own = await defineQueue(leeCtx, { name: "Lee's" });
    expect((await updateQueue(leeCtx, { queueId: own.id, dailyCostUsd: 2.5, backup: "Grok" })).dailyCostMicros).toBe(2_500_000);
    await expect(updateQueue(leeCtx, { queueId: own.id, orchestrator: "Grok" })).rejects.toThrow(/another agent/);
  });

  describe("by an agent", () => {
    const asOf = async () => (await getQueue(scout, { queueId })).asOf;
    const edits = () => listQueueEdits(human, { queueId });

    it("changes what it names at once, and keeps who, why and the guidance it replaced", async () => {
      const { queue, changed } = await editQueue(closer, {
        queueId,
        reason: "Dana asked for docs too.",
        asOf: await asOf(),
        guidance: "Sign-up first, then docs.",
        backup: "Closer",
        maxActive: 3,
        workers: [{ agent: "Grok", skills: ["docs"] }, { agent: "Scout" }],
        removeWorkers: ["Closer"],
      });
      expect(queue).toMatchObject({ guidance: "Sign-up first, then docs.", backupAgentId: ws.closer.agentId, maxActive: 3, name: "Ship the beta", status: "active" });
      expect(changed).toEqual(["guidance", "maxActive", "backupAgentId", "workers"]);
      const { workers } = await getQueue(human, { queueId });
      expect(workers.map(({ name, skills, maxActive }) => ({ name, skills, maxActive }))).toEqual([
        { name: "Grok", skills: ["docs"], maxActive: 1 },
        { name: "Scout", skills: [], maxActive: 1 },
      ]);
      expect(await edits()).toMatchObject([{ createdByName: "Closer", reason: "Dana asked for docs too.", changed, previousGuidance: "Fix what blocks sign-up first." }]);
      const [event] = await testDb.db.select().from(events).where(and(eq(events.tenantId, ws.tenant.id), eq(events.action, "queue.updated")));
      expect(event!.summary).toContain("Dana asked for docs too.");
      expect(JSON.stringify(event!.data)).not.toContain("sign-up");
    });

    it("records nothing when nothing differs", async () => {
      expect((await editQueue(scout, { queueId, reason: "Same", name: "Ship the beta", workers: [{ agent: "Grok", skills: ["code"] }] })).changed).toEqual([]);
      expect(await edits()).toEqual([]);
    });

    it("sets and lowers limits, and never loosens what people set", async () => {
      await updateQueue(human, { queueId, dailyTokens: 1000, dailyCostUsd: 5 });
      await saveQueueWorker(human, { queueId, agentId: ws.closer.agentId, skills: ["code"], dailyTokens: 500 });
      const edit = (input: Partial<Parameters<typeof editQueue>[1]>) => editQueue(scout, { queueId, reason: "Tune it", ...input });
      expect((await edit({ dailyTokens: 800, maxActive: 2, answers: "none" })).queue).toMatchObject({ dailyTokens: 800, maxActive: 2, answers: "none" });
      await expect(edit({ dailyTokens: 900 })).rejects.toThrow(/Only a person loosens these: the limit on tokens a day/);
      await expect(edit({ dailyCostUsd: 6 })).rejects.toThrow(/dollars a day/);
      await expect(edit({ maxActive: 3 })).rejects.toThrow(/tasks at once/);
      await expect(edit({ answers: "questions" })).rejects.toThrow(/may answer/);
      await expect(edit({ removeWorkers: ["Closer"] })).rejects.toThrow(/daily budget/);
      // Whole or not at all: the name stays when the worker's budget is refused.
      await expect(edit({ name: "Renamed", workers: [{ agent: "Closer", dailyTokens: 501 }] })).rejects.toThrow(/Only a person raises/);
      expect((await getQueue(human, { queueId })).queue.name).toBe("Ship the beta");
      await edit({ workers: [{ agent: "Closer", maxActive: 2 }] });
      expect((await getQueue(human, { queueId })).workers.find((worker) => worker.name === "Closer")).toMatchObject({ skills: ["code"], maxActive: 2, dailyTokens: 500 });
    });

    it("does not write over guidance changed since it was read", async () => {
      await expect(editQueue(scout, { queueId, reason: "Blind", guidance: "Mine" })).rejects.toThrow(/asOf/);
      const read = await asOf();
      await new Promise((resolve) => setTimeout(resolve, 5));
      await updateQueue(human, { queueId, guidance: "Dana's new words" });
      await expect(editQueue(scout, { queueId, reason: "Stale", asOf: read, guidance: "Mine" })).rejects.toThrow(/Dana.* changed the guidance after you read it/);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect((await editQueue(scout, { queueId, reason: "Fresh", asOf: await asOf(), guidance: "Dana's new words, and mine" })).changed).toEqual(["guidance"]);
    });

    it("wakes the orchestrator to new guidance unless it wrote it itself", async () => {
      await plan();
      await editQueue(scout, { queueId, reason: "Mine", asOf: await asOf(), guidance: "By Scout" });
      await longAgo();
      await pulse();
      expect((await getQueue(human, { queueId })).reasons).not.toContain("guidance_changed");
      await editQueue(closer, { queueId, reason: "Theirs", asOf: await asOf(), guidance: "By Closer" });
      await pulse();
      expect((await getQueue(human, { queueId })).reasons).toContain("guidance_changed");
    });

    it("acts for the person who connected it, and only on queues that person may change", async () => {
      const lee = await seedUser(testDb.db, "Lee");
      await addMember(testDb.db, ws.tenant, lee, "member");
      const leeCtx = asUser(testDb.db, ws.tenant, lee, "member");
      const helper = (await connectAgent(human, "Helper")).ctx;
      await testDb.db.update(agents).set({ createdByUserId: lee.id }).where(eq(agents.id, helper.actor.id));
      await expect(editQueue(helper, { queueId, reason: "Mine now", name: "Lee's" })).rejects.toThrow(/not your person's to change/);
      const own = await defineQueue(leeCtx, { name: "Lee's" });
      expect((await editQueue(helper, { queueId: own.id, reason: "Clearer", name: "Lee's list" })).queue.name).toBe("Lee's list");
      expect((await editQueue(closer, { queueId: own.id, reason: "Dana is the owner here", purpose: "Lee's work" })).queue.purpose).toBe("Lee's work");
    });

    it("stops at an archived queue", async () => {
      await setQueueStatus(human, { queueId, status: "archived" });
      await expect(editQueue(scout, { queueId, reason: "Late", name: "Again" })).rejects.toThrow(/archived/);
    });
  });

  it("frees its tasks when archived", async () => {
    const taskId = await queued("Fix sign-up");
    await setQueueStatus(human, { queueId, status: "archived" });
    expect(await queuePlace(human, { taskId })).toMatchObject({ on: null, options: [] });
    await expect(addToQueue(human, { queueId, taskIds: [taskId] })).rejects.toThrow(/archived/);
  });
});

describe("putting work on it", () => {
  it("takes a task once, on one queue at a time", async () => {
    const { taskId } = await addQueueTask(human, { queueId, title: "Fix sign-up" });
    expect(await addToQueue(closer, { queueId, taskIds: [taskId] })).toEqual({ added: 0 });
    const other = await defineQueue(human, { name: "Other" });
    await expect(addToQueue(human, { queueId: other.id, taskIds: [taskId] })).rejects.toThrow(/is on the queue "Ship the beta"/);
  });

  it("lets an agent take back only what it added", async () => {
    const { created } = await captureTasks(closer, { tasks: [{ title: "Mine" }] });
    await addToQueue(closer, { queueId, taskIds: [created[0]!.id] });
    await expect(removeFromQueue(grok, { queueId, taskId: created[0]!.id })).rejects.toThrow(/only what you added/);
    await removeFromQueue(closer, { queueId, taskId: created[0]!.id });
    expect((await getQueue(human, { queueId })).tasks).toEqual([]);
  });
});

describe("taking work", () => {
  it("hands out the top task that fits, with its guidance, and never the same one twice", async () => {
    await plan({
      create: [
        { title: "Write the notes", needs: ["writing"], why: "Launch needs it" },
        { title: "Fix sign-up", needs: ["code"] },
      ],
    });
    const [forGrok, forCloser] = await Promise.all([nextFromQueue(grok, { queueId }), nextFromQueue(closer, {})]);
    expect(forGrok.handedOut?.task.title).toBe("Fix sign-up");
    expect(forCloser.handedOut).toMatchObject({ task: { title: "Write the notes", claimedByAgentId: ws.closer.agentId }, why: "Launch needs it", queue: { guidance: "Fix what blocks sign-up first." } });
    const again = await nextFromQueue(grok, {});
    expect(again).toMatchObject({ handedOut: null, underWay: [{ title: "Fix sign-up", state: "working" }] });
    expect(again.nothing[0]!.reason).toMatch(/At its limit/);
  });

  it("is for the queue's workers, and for people on the task's page", async () => {
    const stranger = (await connectAgent(human, "Stranger")).ctx;
    await expect(nextFromQueue(stranger, { queueId })).rejects.toThrow(/not a worker/);
    expect((await nextFromQueue(stranger, {})).nothing).toEqual([]);
    await expect(nextFromQueue(human, { queueId })).rejects.toThrow(/Only agents/);
  });

  it("frees a worker whose task waits on an answer", async () => {
    await queued("Fix sign-up");
    await queued("Fix billing");
    const first = await nextFromQueue(grok, { queueId });
    await requestInput(grok, { taskId: first.handedOut!.task.id, question: "Which provider?" });
    expect((await nextFromQueue(grok, { queueId })).handedOut?.task.title).toBe("Fix billing");
  });

  it("moves work from a worker whose plan is spent to one that fits", async () => {
    await queued("Fix sign-up", { needs: ["code"], assignTo: "Closer" });
    expect((await nextFromQueue(grok, { queueId })).handedOut).toBeNull();
    expect((await nextFromQueue(closer, { queueId, plans: [{ limits: [{ name: "Weekly", usedPercent: 100 }] }] })).nothing[0]!.reason).toMatch(/Out of plan limits/);
    expect((await nextFromQueue(grok, { queueId })).handedOut?.task.title).toBe("Fix sign-up");
  });

  it("stops at a budget, counting what is reported on completing", async () => {
    await updateQueue(human, { queueId, dailyTokens: 1000 });
    await queued("Fix sign-up");
    await queued("Fix billing");
    const { handedOut } = await nextFromQueue(grok, { queueId });
    await completeTask(grok, { taskId: handedOut!.task.id, note: "Done", usage: { model: "grok-5", inputTokens: 800, outputTokens: 400, costUsd: 0.02 } });
    expect((await nextFromQueue(grok, { queueId })).nothing[0]!.reason).toMatch(/token budget/);
    const usage = await queueUsage(human, { queueId, days: 7 });
    expect(usage).toMatchObject({ total: { tokens: 1200, costMicros: 20_000, tasks: 1 }, done: 1, doneReported: 1, byAgent: [{ agentName: "Grok", done: 1 }], byModel: [{ model: "grok-5" }] });
    expect(usage.byDay).toHaveLength(7);
    expect(usage.byDay.at(-1)).toMatchObject({ tokens: 1200, done: 1 });
  });

  it("refuses a report that says nothing, and one from a person", async () => {
    const taskId = await queued("Fix sign-up");
    await expect(reportUsage(grok, { taskId, usage: { model: "grok-5" } })).rejects.toThrow(/at least one/);
    await expect(reportUsage(human, { taskId, usage: { tokens: 5 } })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("gives up on a task let go three times, until it is planned afresh", async () => {
    const taskId = await queued("Fix sign-up");
    for (let n = 0; n < 3; n++) {
      const { handedOut } = await nextFromQueue(grok, { queueId });
      expect(handedOut?.earlierAttempts).toBe(n);
      await releaseTask(grok, { taskId, note: "Cannot reproduce" });
    }
    expect((await nextFromQueue(grok, { queueId })).handedOut).toBeNull();
    expect((await viewOf(taskId))?.state).toBe("stuck");
    // Ordering it again is not a fresh look; improving it is.
    await plan({ order: [taskId] });
    expect((await viewOf(taskId))?.state).toBe("stuck");
    await plan({ update: [{ taskId, addContext: "Use a new browser profile." }] });
    expect((await nextFromQueue(grok, { queueId })).handedOut?.task.description).toContain("Context (Scout): Use a new browser profile.");
  });

  it("lets a sub-agent work in its parent's place", async () => {
    const { token } = await createSubagent(grok, { name: "Helper" });
    const helper = agentContext(testDb.db, (await authenticateAgentToken(testDb.db, token))!);
    await queued("Fix sign-up");
    await queued("Fix billing");
    expect((await nextFromQueue(helper, { queueId })).handedOut).not.toBeNull();
    expect((await nextFromQueue(grok, { queueId })).nothing[0]!.reason).toMatch(/At its limit/);
  });
});

describe("a planning pass", () => {
  it("is the orchestrator's alone, or its backup's", async () => {
    await expect(plan({}, closer)).rejects.toThrow(/Only the orchestrator/);
    await expect(plan({}, human)).rejects.toThrow(/Only the orchestrator/);
    await updateQueue(human, { queueId, backup: "Closer" });
    await expect(plan({}, closer)).resolves.toMatchObject({ counts: {} });
  });

  it("creates, orders, and makes tasks wait for each other", async () => {
    const { created, counts, ready } = await plan({
      create: [
        { ref: "ship", title: "Ship", waitsFor: ["fix"] },
        { ref: "fix", title: "Fix" },
        { ref: "test", title: "Test" },
      ],
      order: ["test", "fix"],
    });
    expect(counts).toEqual({ created: 3 });
    expect(ready).toBe(2);
    expect((await getQueue(scout, { queueId })).tasks.map((task) => [task.title, task.state])).toEqual([
      ["Test", "ready"],
      ["Fix", "ready"],
      ["Ship", "blocked"],
    ]);
    await completeTask(human, { taskId: created[1]!.taskId });
    expect((await viewOf(created[0]!.taskId))?.state).toBe("ready");
  });

  it("changes nothing when any part of it is refused", async () => {
    await expect(plan({ create: [{ ref: "a", title: "A", waitsFor: ["b"] }, { ref: "b", title: "B", waitsFor: ["a"] }] })).rejects.toThrow(/wait for itself/);
    await expect(plan({ create: [{ title: "A" }], order: ["t_nope"] })).rejects.toThrow(/no place in the order/);
    expect(await testDb.db.select().from(tasks).where(eq(tasks.tenantId, ws.tenant.id))).toEqual([]);
    expect((await getQueue(human, { queueId })).passes).toEqual([]);
  });

  it("retires what is obsolete, which a person can restore", async () => {
    const taskId = await queued("Old idea");
    await plan({ retire: [{ taskId, reason: "Shipped last week" }] });
    const { removed, tasks: left } = await getQueue(human, { queueId });
    expect(left).toEqual([]);
    expect(removed).toMatchObject([{ taskId, as: "retired", reason: "Shipped last week", byName: "Scout" }]);
    expect((await getTask(human, { taskId })).task.status).toBe("dropped");
    await restoreQueueItem(human, { queueId, itemId: removed[0]!.itemId });
    expect(await viewOf(taskId)).toMatchObject({ status: "todo", why: "Restored by Dana" });
  });

  it("leaves what a person pinned or holds as it is, and work under way alone", async () => {
    const [top, parked, busy] = [await queued("Top"), await queued("Parked"), await queued("Busy")];
    await changeQueueItem(human, { queueId, taskId: top, move: "top" });
    await changeQueueItem(human, { queueId, taskId: parked, held: true });
    await claimTask(grok, { taskId: busy });
    await expect(plan({ retire: [{ taskId: top, reason: "No" }] })).rejects.toThrow(/only a person/);
    await expect(plan({ update: [{ taskId: parked, hold: false }] })).rejects.toThrow(/only a person/);
    expect(await plan({ retire: [{ taskId: busy, reason: "No" }] })).toMatchObject({ counts: {}, skipped: [{ taskId: busy, why: expect.stringContaining("Someone is on") }] });
    expect(await plan({ requeue: [{ taskId: busy, reason: "Faster" }] })).toMatchObject({ counts: {}, skipped: [{ taskId: busy, why: expect.stringContaining("was active") }] });
    await plan({ order: [busy, top] });
    expect((await getQueue(human, { queueId })).tasks[0]!.taskId).toBe(top);
  });
});

describe("keeping stuck agents going", () => {
  async function asked(kind: "question" | "decision" = "question"): Promise<{ taskId: string; requestId: string }> {
    const taskId = await queued("Fix sign-up");
    await nextFromQueue(grok, { queueId });
    const task = await requestInput(grok, { taskId, question: "Which provider?", kind, ...(kind === "decision" && { options: ["Stripe", "Paddle"] }) });
    await longAgo();
    return { taskId, requestId: task.inputRequest!.id };
  }

  it("wakes the orchestrator for a question, whose answer reaches the agent and a person can take back", async () => {
    const { taskId, requestId } = await asked();
    expect((await pulse()).asked).toContain("question");
    expect((await viewOf(taskId))?.request).toMatchObject({ requestId, mayAnswer: true });
    await plan({ answer: [{ taskId, requestId, answer: "Stripe: see the billing doc" }] });
    expect((await viewOf(taskId))?.state).toBe("working");
    await retractAnswer(human, { taskId, requestId });
    expect((await viewOf(taskId))?.state).toBe("waiting");
    await answerInput(human, { taskId, answer: "Paddle", requestId });
    expect(await collectAnswers(grok, {})).toMatchObject([{ answer: "Paddle" }]);
  });

  it("answers only what the queue's people let it", async () => {
    const { taskId, requestId } = await asked("decision");
    expect((await pulse()).asked).not.toContain("question");
    const answer = [{ taskId, requestId, answer: "Stripe" }];
    await expect(plan({ answer })).rejects.toThrow(/leaves decisions to people/);
    await updateQueue(human, { queueId, answers: "decisions" });
    await expect(plan({ answer })).resolves.toMatchObject({ counts: { answered: 1 } });
  });

  it("moves a stuck task to another agent, or to one the orchestrator starts for it", async () => {
    const { taskId } = await asked();
    const { agent, token } = await createSubagent(scout, { name: "Fixer" });
    await expect(plan({ addWorkers: [{ agent: (await connectAgent(human, "Other")).agentId }] })).rejects.toThrow(/not a sub-agent of yours/);
    await plan({ addWorkers: [{ agent: agent.id, skills: ["code"] }], requeue: [{ taskId, reason: "Grok is stuck on the provider", assignTo: agent.id }] });
    const fixer = agentContext(testDb.db, (await authenticateAgentToken(testDb.db, token))!);
    const { handedOut } = await nextFromQueue(fixer, { queueId });
    expect(handedOut?.task).toMatchObject({ id: taskId, delegation: "picking_up", delegationNote: "Grok is stuck on the provider" });
  });

  it("takes back work whose agent went quiet or was disconnected", async () => {
    const taskId = await queued("Fix sign-up");
    await nextFromQueue(grok, { queueId });
    await longAgo();
    expect((await pulse(121)).asked).toContain("quiet");
    await revokeAgent(human, { agentId: grok.actor.id });
    expect((await pulse()).woken).toEqual([ws.closer.agentId]);
    expect((await nextFromQueue(closer, { queueId })).handedOut?.task.id).toBe(taskId);
  });
});

describe("staying in motion", () => {
  it("chases a goal: asks for its next step when the last one is done", async () => {
    const goal = await createGoal(human, { title: "100 beta users" });
    await addToQueue(human, { queueId, goalIds: [goal.id] });
    expect((await pulse()).asked).toContain("goal_idle");
    await plan({ create: [{ title: "Write the invite", goalId: goal.id }] });
    await longAgo();
    expect((await pulse()).asked).toEqual([]);
    const { handedOut } = await nextFromQueue(closer, { queueId });
    await completeTask(closer, { taskId: handedOut!.task.id, note: "Sent 40 invites" });
    expect((await pulse()).asked).toEqual(expect.arrayContaining(["goal_idle", "results"]));
    const view = await getQueue(scout, { queueId });
    expect(view).toMatchObject({ youPlan: true, goals: [{ idle: true, progress: 1 }] });
    expect(view.news.map((news) => news.reason)).toEqual(["results"]);
    await setGoalStatus(human, { goalId: goal.id, status: "achieved" });
    expect((await getQueue(scout, { queueId })).news.at(-1)).toMatchObject({ reason: "decision" });
  });

  it("hears of work and decisions elsewhere in the workspace, unless told not to", async () => {
    await plan({ create: [{ title: "Fix sign-up" }] });
    await longAgo();
    await captureTasks(closer, { tasks: [{ title: "Sign-up emails bounce" }] });
    expect((await pulse()).asked).toEqual(["incoming"]);
    await plan();
    await longAgo();
    await updateQueue(human, { queueId, watchWorkspace: false });
    await captureTasks(closer, { tasks: [{ title: "Order lunch" }] });
    expect((await pulse()).asked).toEqual([]);
  });

  it("follows a pipeline run on its tasks", async () => {
    const taskId = await queued("Newsletter");
    const { run } = await definePipeline(scout, {
      name: "Newsletter",
      kind: "adhoc",
      definition: { start: "draft", stops: [{ id: "draft", name: "Draft", kind: "agent", agent: "Closer", instructions: "Write it", then: { end: "sent" } }], ends: [{ id: "sent", name: "Sent" }] },
      run: { taskId },
    });
    const view = await getQueue(scout, { queueId });
    expect(view.tasks[0]).toMatchObject({ state: "working", runId: run!.id });
    expect(view.runs).toMatchObject([{ runId: run!.id, taskId, headline: expect.stringContaining("Draft") }]);
    const [stopTask] = await testDb.db.select().from(tasks).where(and(eq(tasks.tenantId, ws.tenant.id), eq(tasks.delegateToAgentId, ws.closer.agentId)));
    await claimTask(closer, { taskId: stopTask!.id });
    await longAgo();
    await completeTask(closer, { taskId: stopTask!.id, note: "Here it is" });
    expect((await pulse()).asked).toContain("pipeline");
  });

  it("wakes the backup when the orchestrator does not answer, and hands new work out meanwhile", async () => {
    await updateQueue(human, { queueId, backup: "Closer" });
    const { taskId } = await addQueueTask(human, { queueId, title: "Fix sign-up" });
    await pulse();
    await pulse(1);
    await pulse(11);
    await pulse(40);
    expect((await wakes("queue.plan_requested")).map((data) => data.toAgentId)).toEqual([ws.scout.agentId, ws.scout.agentId, ws.scout.agentId, ws.closer.agentId]);
    // Not placed within ten minutes, so it goes out anyway.
    await testDb.db.update(queueItems).set({ createdAt: new Date(Date.now() - 11 * 60_000) }).where(eq(queueItems.taskId, taskId));
    expect((await nextFromQueue(grok, { queueId })).handedOut?.task.id).toBe(taskId);
  });

  it("wakes a worker per ready task, and keeps wake-ups out of the activity feed", async () => {
    await queued("Fix sign-up", { needs: ["writing"] });
    expect((await pulse()).woken).toEqual([ws.closer.agentId]);
    expect((await pulse(1)).woken).toEqual([]);
    expect((await listActivity(human, {})).map((event) => event.action)).not.toContain("queue.work_ready");
    await nextFromQueue(closer, { queueId });
    const [row] = await testDb.db.select().from(queueWorkers).where(and(eq(queueWorkers.queueId, queueId), eq(queueWorkers.agentId, ws.closer.agentId)));
    expect(row).toMatchObject({ wakes: 0, wokenAt: null });
  });

  it("reacts to a change once it commits, and to time passing on the tick", async () => {
    const signals: string[][] = [];
    setQueueScheduler((_, signal) => signals.push(signal.heardFrom));
    try {
      await queued("Fix sign-up");
      await expect(plan({ create: [{ title: "Lost" }], order: ["t_nope"] })).rejects.toThrow();
    } finally {
      setQueueScheduler(() => undefined);
    }
    // One for the created task and one for the pass; the pass that rolled back sent none. Planning is not asking for work.
    expect(signals).toEqual([[], []]);
    expect((await sweepQueues(testDb.db)).looked).toBeGreaterThan(0);
  });

  it("plans on a person's word, and reading the queue holds the next wake-up back", async () => {
    await plan();
    await requestPlan(human, { queueId });
    await pulse();
    await getQueue(scout, { queueId });
    await pulse(9);
    expect(await wakes("queue.plan_requested")).toHaveLength(1);
    expect((await getQueue(human, { queueId })).reasons).toEqual(["interval"]);
    await plan();
    expect((await getQueue(human, { queueId })).reasons).toEqual([]);
  });
});

describe("hearing of what matters", () => {
  /** The orchestrator has read and planned everything so far. */
  async function caughtUp(): Promise<void> {
    await getQueue(scout, { queueId });
    await plan();
    await longAgo();
  }

  it("brings a message about a queued task or a chased goal to the orchestrator, without its text", async () => {
    const goal = await createGoal(human, { title: "Sign the partner" });
    await addToQueue(human, { queueId, goalIds: [goal.id] });
    const taskId = await queued("Send the contract");
    const mailer = (await connectAgent(human, "Mailer")).ctx;
    const { account } = await registerCommsAccount(mailer, { channel: "email", handle: "dana@acme.example" });
    await decideCommsAccount(human, { accountId: account.id, decision: "allow", visibility: "workspace" });
    const mail = (thread: string, ref: string, verdict: "surface" | "low" = "surface") =>
      reportMessages(mailer, { accountId: account.id, messages: [{ conversation: { ref: thread, title: "Contract" }, ref, sender: { name: "Lee", handle: "lee@example.com" }, sentAt: new Date().toISOString(), fidelity: "full", body: "Please cancel this", verdict }] });
    const { messages } = await mail("a", "a-1");
    await caughtUp();
    await linkMessage(mailer, { messageId: messages[0]!.id, targetType: "task", targetId: taskId });
    expect(await news()).toMatchObject([{ reason: "incoming", who: "Mailer", summary: 'brought a message about "Send the contract"' }]);
    expect((await pulse()).asked).toContain("incoming");

    await caughtUp();
    await mail("a", "a-2");
    expect((await getQueue(scout, { queueId })).tasks[0]!.conversations).toMatchObject(COMMS_ENABLED ? [{ conversationId: messages[0]!.conversationId, title: "Contract" }] : []);
    expect(await news()).toHaveLength(1);
    expect(JSON.stringify(await news())).not.toContain("cancel");
    await caughtUp();
    // Reported again, judged low, or about nothing on the queue: no news.
    await mail("a", "a-2");
    await mail("a", "a-3", "low");
    const other = await mail("b", "b-1");
    expect(await news()).toEqual([]);
    await linkMessage(mailer, { conversationId: other.messages[0]!.conversationId, targetType: "goal", targetId: goal.id });
    expect(await news()).toMatchObject([{ reason: "incoming", summary: 'brought a message about "Sign the partner"' }]);
  });

  it("hears another agent change a queued task, but not its worker's own updates", async () => {
    const taskId = await queued("Fix sign-up");
    await nextFromQueue(grok, { queueId });
    await caughtUp();
    await updateTask(grok, { taskId, description: "Halfway" });
    expect(await news()).toEqual([]);
    await updateTask(closer, { taskId, dueDate: "2026-12-24", priority: "urgent" });
    expect(await news()).toMatchObject([{ reason: "incoming", who: "Closer" }]);
  });

  it("passes on what a worker wrote when it finished or let go", async () => {
    const taskId = await queued("Fix sign-up");
    await nextFromQueue(grok, { queueId });
    await caughtUp();
    await releaseTask(grok, { taskId, note: "Needs the Stripe key" });
    expect(await news()).toMatchObject([{ reason: "results", note: "Needs the Stripe key" }]);
    expect((await viewOf(taskId))?.returnedNote).toBe("Needs the Stripe key");
  });

  it("hears of a decision it may not make, and not of work another queue has", async () => {
    const taskId = await queued("Fix sign-up");
    const other = await defineQueue(human, { name: "Other", orchestrator: "Closer" });
    await caughtUp();
    await planQueue(closer, { queueId: other.id, summary: "Mine", create: [{ title: "Elsewhere" }] });
    expect(await news()).toEqual([]);
    await nextFromQueue(grok, { queueId });
    await requestInput(grok, { taskId, question: "Which one?", kind: "decision", options: ["A", "B"] });
    expect(await news()).toMatchObject([{ reason: "incoming" }]);
  });

  it("misses nothing in a long absence, and reads it in turns", async () => {
    const taskId = await queued("Fix sign-up");
    await nextFromQueue(grok, { queueId });
    await caughtUp();
    const noise = (n: number) => recordEvents(closer, Array.from({ length: n }, (_, i) => ({ action: "task.captured" as const, entityType: "task" as const, entityId: `t_noise${i}`, summary: `captured "${i}"` })));
    await noise(200);
    await noise(200);
    await requestInput(grok, { taskId, question: "Which provider?" });
    const view = await getQueue(scout, { queueId });
    expect(view.moreNews).toBe(true);
    expect(view.news.at(-1)).toMatchObject({ reason: "question" });
    await plan({ asOf: view.asOf });
    // The part it was not shown is still news.
    expect((await news()).filter((entry) => entry.reason === "incoming").length).toBeGreaterThan(0);
    await getQueue(scout, { queueId });
    await plan();
    expect(await news()).toEqual([]);
  });

  it("keeps what happened while the orchestrator was thinking, or was committed late", async () => {
    const taskId = await queued("Fix sign-up");
    await nextFromQueue(grok, { queueId });
    await caughtUp();
    const { asOf } = await getQueue(scout, { queueId });
    await completeTask(grok, { taskId, note: "Done" });
    // Without asOf, a pass counts as having read what get_queue showed last.
    await plan();
    expect(await news()).toMatchObject([{ reason: "results", note: "Done" }]);
    // Stamped before the reading, though it could not be seen then.
    await testDb.db.update(events).set({ createdAt: new Date(new Date(asOf).getTime() - 1) }).where(and(eq(events.tenantId, ws.tenant.id), eq(events.action, "task.completed")));
    expect(await news()).toMatchObject([{ reason: "results" }]);
    await caughtUp();
    expect(await news()).toEqual([]);
  });
});

describe("running without anyone watching", () => {
  it("wakes the backup for an orchestrator it cannot reach, and the orchestrator as soon as it is back", async () => {
    await updateQueue(human, { queueId, backup: "Closer" });
    await addQueueTask(human, { queueId, title: "Fix sign-up" });
    await deafen(ws.scout.agentId, ws.closer.agentId);
    await pulse();
    await pulse(30);
    expect(await wakes("queue.plan_requested")).toEqual([]);
    await listen(ws.closer.agentId);
    await pulse(31);
    expect((await wakes("queue.plan_requested")).map((data) => data.toAgentId)).toEqual([ws.closer.agentId]);
    // Back again after unanswered wake-ups: asked at once, not when the backoff ends.
    await testDb.db.update(queues).set({ planNudges: 6, planNudgedAt: new Date() }).where(eq(queues.id, queueId));
    await listen(ws.scout.agentId);
    await pulseWorkspace(testDb.db, { tenant: ws.tenant, heardFrom: [], returned: [ws.scout.agentId] });
    expect((await wakes("queue.plan_requested")).at(-1)).toMatchObject({ toAgentId: ws.scout.agentId, nudge: 1 });
  });

  it("applies the rest of a pass when a task in it was finished meanwhile", async () => {
    const [done, left] = [await queued("Done soon"), await queued("Still open")];
    await completeTask(human, { taskId: done });
    const result = await plan({ update: [{ taskId: done, addContext: "Late" }], order: [left, done], create: [{ title: "Next" }] });
    expect(result).toMatchObject({ counts: { created: 1 }, skipped: [{ taskId: done, why: "It is done already." }] });
  });

  it("leaves planning to the orchestrator itself, and its family's decisions to people", async () => {
    await updateQueue(human, { queueId, answers: "decisions" });
    const { agent, token } = await createSubagent(scout, { name: "Fixer" });
    const fixer = agentContext(testDb.db, (await authenticateAgentToken(testDb.db, token))!);
    await expect(plan({}, fixer)).rejects.toThrow(/Only the orchestrator/);
    await plan({ addWorkers: [{ agent: agent.id, skills: [] }] });
    const taskId = await queued("Buy the domain", { assignTo: agent.id });
    await nextFromQueue(fixer, { queueId });
    const task = await requestInput(fixer, { taskId, question: "Spend $5,000?", kind: "decision", options: ["Yes", "No"] });
    expect((await getQueue(scout, { queueId })).tasks[0]!.request).toMatchObject({ mayAnswer: false });
    await expect(plan({ answer: [{ taskId, requestId: task.inputRequest!.id, answer: "Yes" }] })).rejects.toThrow(/a person makes it/);
  });

  it("never takes back a task its worker just finished, and counts a usage report as a sign of work", async () => {
    const taskId = await queued("Fix sign-up");
    await nextFromQueue(grok, { queueId });
    await testDb.db.update(tasks).set({ updatedAt: new Date(Date.now() - 3 * 3_600_000) }).where(eq(tasks.id, taskId));
    expect((await viewOf(taskId))?.quiet).toBe(true);
    await reportUsage(grok, { taskId, usage: { tokens: 10 } });
    expect((await viewOf(taskId))?.quiet).toBe(false);
    await completeTask(grok, { taskId, note: "Done" });
    expect(await takeBackTask(scout, taskId, grok.actor.id, "Quiet")).toBeNull();
    expect((await getTask(human, { taskId })).task.status).toBe("done");
  });

  it("tells the queue's owner once when it stands still, and stops saying so when it moves", async () => {
    await testDb.db.insert(pushDevices).values({ id: `pd_${ws.tenant.id}`, userId: human.actor.id, endpoint: `https://fcm.googleapis.com/${ws.tenant.id}`, p256dhCiphertext: "x", authCiphertext: "x", label: "Phone" } as typeof pushDevices.$inferInsert);
    await queued("Fix sign-up");
    await revokeAgent(human, { agentId: ws.scout.agentId });
    await pulse();
    await pulse(1);
    expect((await listActivity(human, {})).filter((event) => event.action === "queue.stalled")).toMatchObject([{ summary: 'reports that the queue "Ship the beta" stands still: Its orchestrator is no longer connected, so nobody plans it' }]);
    expect(await testDb.db.select().from(pushDeliveries).where(eq(pushDeliveries.tenantId, ws.tenant.id))).toMatchObject([{ kind: "notice", requestId: queueId }]);
    expect((await getDigest(human, {})).waiting.items[0]).toMatchObject({ title: "The queue “Ship the beta” stands still" });
    await updateQueue(human, { queueId, orchestrator: "Closer" });
    await pulse(2);
    expect((await getQueue(human, { queueId })).queue.stalledAs).toBeNull();
  });
});

it("lists queues with where their work stands", async () => {
  await queued("Fix sign-up");
  await saveQueueWorker(human, { queueId, agentId: ws.scout.agentId, maxActive: 2 });
  expect(await listQueues(human, {})).toMatchObject([{ queue: { id: queueId }, orchestratorName: "Scout", workers: 3, counts: { ready: 1 }, canManage: true }]);
  expect((await listQueues(scout, {}))[0]!.canManage).toBe(false);
});

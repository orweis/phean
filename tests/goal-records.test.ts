import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { dueRecords, recordsToAsk, type RecordClock } from "@/lib/goal-records";
import { events, queueRecords, queues, realtimeStreams } from "@/server/db/schema";
import type { Ctx } from "@/server/domain/context";
import { pulseQueue } from "@/server/domain/queue-engine";
import { listRecords, messageOrchestrator, progressOver, readRecords, replyInChat, setLesson, writeRecord } from "@/server/domain/queue-records";
import { addQueueTask, defineQueue, editQueue, getQueue, listQueues, nextFromQueue, planQueue, updateQueue } from "@/server/domain/queues";
import { completeTask, releaseTask } from "@/server/domain/tasks";
import { setQueueScheduler } from "@/server/queues/trigger";

import { addMember, asUser, createTestDb, seedUser, seedWorkspace, type TestDb, type Workspace } from "./support/db";

const now = new Date("2026-12-31T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

describe("when a review is due", () => {
  const clock = (set: Partial<RecordClock> = {}): RecordClock => ({ every: { status: "every_run", retro: "day", strategy: "day" }, last: {}, asked: {}, lastPlannedAt: ago(1), createdAt: ago(100), ...set });

  it("waits for the first run, and a first retro for a whole interval", () => {
    expect(dueRecords(clock({ lastPlannedAt: null }), now)).toEqual([]);
    expect(dueRecords(clock({ createdAt: ago(2) }), now)).toEqual(["status", "strategy"]);
    expect(dueRecords(clock(), now)).toEqual(["status", "retro", "strategy"]);
  });

  it("owes a status after every run, and once a day without one", () => {
    const written = { retro: ago(1), strategy: ago(1) };
    expect(dueRecords(clock({ last: { ...written, status: ago(2) } }), now)).toEqual(["status"]);
    expect(dueRecords(clock({ last: { ...written, status: ago(1) } }), now)).toEqual([]);
    expect(dueRecords(clock({ lastPlannedAt: ago(30), last: { ...written, status: ago(25) } }), now)).toEqual(["status"]);
  });

  it("keeps to each review's own frequency", () => {
    const last = { status: ago(13), retro: ago(13), strategy: ago(80) };
    expect(dueRecords(clock({ every: { status: "12h", retro: "day", strategy: "3d" }, last }), now)).toEqual(["status", "strategy"]);
    expect(dueRecords(clock({ every: { status: "off", retro: "off", strategy: "week" }, last }), now)).toEqual([]);
  });

  it("asks again hourly for one that was not written", () => {
    const at = (asked: Date, status?: Date) => recordsToAsk(clock({ every: { status: "every_run", retro: "off", strategy: "off" }, asked: { status: asked }, last: { status } }), now);
    expect(at(ago(0.5))).toEqual([]);
    expect(at(ago(1.1))).toEqual(["status"]);
    // Written since it was asked for, so the next one is a new request.
    expect(at(ago(2), ago(1.5))).toEqual(["status"]);
    expect(at(ago(0.9), ago(1.5))).toEqual([]);
  });
});

const STATUS = { headline: "Sign-up works", outlook: "on_track", progress: 40 } as const;
const STRATEGY = { headline: "Go by hand first", vision: "Partners are paid the day they join." };
const retro = (set: Record<string, unknown> = {}) => ({ headline: "Clearer tasks", scores: { orchestrator: { score: 5, why: "Two came back" }, team: { score: 7, why: "Nine done" } }, ...set });

/** Scout orchestrates, Closer works, the human owns the goal. */
describe("a goal's reviews", () => {
  let testDb: TestDb;
  let ws: Workspace;
  let human: Ctx;
  let scout: Ctx;
  let closer: Ctx;
  let queueId: string;

  beforeAll(async () => {
    testDb = await createTestDb();
  });
  beforeEach(async () => {
    setQueueScheduler(() => {});
    ws = await seedWorkspace(testDb.db);
    human = ws.human;
    scout = ws.scout.ctx;
    closer = ws.closer.ctx;
    queueId = (await defineQueue(human, { name: "Ship the beta", orchestrator: "Scout", workers: [{ agent: "Closer" }] })).id;
    await testDb.db.insert(realtimeStreams).values([ws.scout.agentId, ws.closer.agentId].map((id) => ({ id: `rs_${id}`, tenantId: ws.tenant.id, rootAgentId: id })));
    await addQueueTask(human, { queueId, title: "Fix the login loop" });
  });

  const row = async () => (await testDb.db.select().from(queues).where(eq(queues.id, queueId)))[0]!;
  /** A member who neither owns the goal nor runs the workspace. */
  const colleague = async () => {
    const lee = await seedUser(testDb.db, "Lee");
    await addMember(testDb.db, ws.tenant, lee, "member");
    return asUser(testDb.db, ws.tenant, lee, "member");
  };
  const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000);

  it("asks for a status after a run that brought none, and takes it as the answer", async () => {
    await planQueue(scout, { queueId, summary: "Login first." });
    const { asked } = await pulseQueue(human, queueId, inMinutes(6));
    expect(asked).toEqual(expect.arrayContaining(["status_due", "strategy_due"]));
    expect(asked).not.toContain("retro_due");
    const { owed } = await getQueue(scout, { queueId });
    expect(owed.map((entry) => entry.kind)).toEqual(["status", "strategy"]);
    expect(owed[0]!.how).toContain("never invent a date");

    await writeRecord(scout, { queueId, status: STATUS });
    expect((await row()).planReasons).not.toContain("status_due");
    await writeRecord(scout, { queueId, strategy: STRATEGY });
    expect((await row()).planReasons.filter((reason) => reason.endsWith("_due"))).toEqual([]);
  });

  it("does not nag an orchestrator that plans without writing one", async () => {
    await planQueue(scout, { queueId, summary: "First." });
    expect((await pulseQueue(human, queueId, inMinutes(6))).asked).toContain("status_due");
    await planQueue(scout, { queueId, summary: "Second." });
    expect((await pulseQueue(human, queueId, inMinutes(15))).asked).not.toContain("status_due");
    expect((await pulseQueue(human, queueId, inMinutes(70))).asked).toContain("status_due");
  });

  it("takes the status with the run, so nothing more is asked", async () => {
    await writeRecord(scout, { queueId, strategy: STRATEGY });
    await planQueue(scout, { queueId, summary: "Login first.", status: STATUS });
    expect((await pulseQueue(human, queueId, inMinutes(6))).asked).toEqual([]);
    const view = await getQueue(human, { queueId });
    expect(view.records.status).toMatchObject({ kind: "status", headline: "Sign-up works", agentName: "Scout", body: { progress: 40, swot: { strengths: [] }, estimate: null } });
    // The prompts are for the one who writes them.
    expect(view.owed).toEqual([]);
  });

  it("lets each goal set how often, and turn one off", async () => {
    await updateQueue(human, { queueId, statusEvery: "off", strategyEvery: "off", retroEvery: "week" });
    await planQueue(scout, { queueId, summary: "Login first." });
    expect((await pulseQueue(human, queueId, inMinutes(6))).asked).toEqual([]);
    expect((await editQueue(scout, { queueId, reason: "You asked for a daily retro", retroEvery: "day" })).changed).toEqual(["retroEvery"]);
    await expect(updateQueue(human, { queueId, retroEvery: "every_run" } as never)).rejects.toMatchObject({ code: "invalid" });
  });

  it("applies a retro's lessons to the orchestrator and to workers' next tasks", async () => {
    await writeRecord(scout, {
      queueId,
      retro: retro({
        scores: { orchestrator: { score: 5, why: "a" }, team: { score: 6, why: "b" }, workers: [{ agent: "closer", score: 8, why: "c" }] },
        lessons: [
          { for: "orchestrator", text: "Say how to check a task.", because: "Two came back." },
          { for: "team", text: "Link the pull request.", because: "Reviews took a search." },
          { for: "Closer", text: "Run the tests first.", because: "One broke main." },
        ],
      }),
    } as never);
    const view = await getQueue(scout, { queueId });
    expect(view.lessons.map((lesson) => [lesson.audience, lesson.agentName])).toEqual(expect.arrayContaining([["orchestrator", null], ["team", null], ["worker", "Closer"]]));
    await planQueue(scout, { queueId, summary: "Go.", order: [view.tasks[0]!.taskId] });
    const { handedOut } = await nextFromQueue(closer, { queueId });
    expect([...handedOut!.lessons].sort()).toEqual(["Link the pull request.", "Run the tests first."]);
  });

  it("drops lessons, holds each audience to its limit, and refuses a retro with a mistake whole", async () => {
    const twelve = (n: number) => Array.from({ length: n }, (_, index) => ({ for: "team", text: `Lesson ${index}`, because: "x" }));
    const first = await writeRecord(scout, { queueId, retro: retro({ lessons: twelve(8) }) } as never);
    await expect(writeRecord(scout, { queueId, retro: retro({ lessons: twelve(5) }) } as never)).rejects.toMatchObject({ code: "conflict" });
    await expect(writeRecord(scout, { queueId, retro: retro({ lessons: [{ for: "Nobody", text: "x", because: "y" }] }) } as never)).rejects.toMatchObject({ code: "not_found" });
    expect(await listRecords(human, { queueId })).toHaveLength(1);
    const second = await writeRecord(scout, { queueId, retro: retro({ lessons: twelve(5), dropLessons: [{ lessonId: first.lessons[0]!.id, reason: "Done" }] }) } as never);
    expect(second.lessons).toHaveLength(12);
    expect((await listRecords(human, { queueId, kind: "retro" }))[0]!.body).toMatchObject({ dropped: [{ reason: "Done" }] });
  });

  it("gives the goal's progress as the last status of each day, and where it stands in the list", async () => {
    const at = async (progress: number, daysAgo: number) => {
      await writeRecord(scout, { queueId, status: { headline: `At ${progress}`, outlook: "on_track", progress } } as never);
      const [latest] = await listRecords(human, { queueId, kind: "status", limit: 1 });
      await testDb.db.update(queueRecords).set({ createdAt: new Date(Date.UTC(2026, 0, 10 - daysAgo, 8, progress)) }).where(eq(queueRecords.id, latest!.id));
    };
    expect((await listQueues(human, {}))[0]!.standing).toBeNull();
    await at(10, 2);
    await at(30, 0);
    await at(35, 0);
    expect((await progressOver(human, { queueId })).map((point) => point.progress)).toEqual([10, 35]);
    expect((await listQueues(human, {}))[0]!.standing).toEqual({ outlook: "on_track", progress: 35 });
  });

  it("lets a person take a lesson off and put it back, and tells the orchestrator", async () => {
    const { lessons } = await writeRecord(scout, { queueId, retro: retro({ lessons: [{ for: "team", text: "Work at night.", because: "x" }] }) } as never);
    const lessonId = lessons[0]!.id;
    await expect(setLesson(scout, { queueId, lessonId, active: false })).rejects.toMatchObject({ code: "invalid" });
    const member = await colleague();
    await expect(setLesson(member, { queueId, lessonId, active: false })).rejects.toMatchObject({ code: "forbidden" });
    await setLesson(human, { queueId, lessonId, active: false });
    expect(await getQueue(scout, { queueId })).toMatchObject({ lessons: [], lessonsTakenOff: [{ text: "Work at night." }] });
    await setLesson(human, { queueId, lessonId, active: true });
    expect(await getQueue(scout, { queueId })).toMatchObject({ lessons: [{ id: lessonId }], lessonsTakenOff: [] });
  });

  it("counts what a retro rests on", async () => {
    await addQueueTask(human, { queueId, title: "Write the email" });
    const { tasks } = await getQueue(scout, { queueId });
    await planQueue(scout, { queueId, summary: "Go.", order: tasks.map((task) => task.taskId) });
    const one = await nextFromQueue(closer, { queueId });
    await completeTask(closer, { taskId: one.handedOut!.task.id, note: "Done", usage: { tokens: 500 } });
    const two = await nextFromQueue(closer, { queueId });
    await releaseTask(closer, { taskId: two.handedOut!.task.id, note: "No access" });
    const { facts } = await readRecords(scout, { queueId });
    expect(facts.orchestrator).toMatchObject({ runs: 1, overruled: 0 });
    expect(facts.workers).toMatchObject([{ name: "Closer", done: 1, letGo: 1, takenBack: 0, tokens: 500 }]);
  });

  it("wakes the orchestrator for a message and closes the request with its answer", async () => {
    await planQueue(scout, { queueId, summary: "Go.", status: STATUS });
    await writeRecord(scout, { queueId, strategy: STRATEGY });
    await messageOrchestrator(human, { queueId, text: "Put the invite first, please." });
    expect((await pulseQueue(human, queueId, inMinutes(2))).asked).toEqual(["message"]);
    expect((await getQueue(scout, { queueId })).chat).toMatchObject([{ from: "person", mayChange: true, text: "Put the invite first, please." }]);
    await replyInChat(scout, { queueId, text: "Done: it is on top." });
    expect(await row()).toMatchObject({ planRequestedAt: null, planReasons: [] });
    expect((await pulseQueue(human, queueId, inMinutes(4))).asked).toEqual([]);
    expect((await getQueue(human, { queueId })).chat.map((message) => message.from)).toEqual(["person", "orchestrator"]);
    const logged = await testDb.db.select().from(events).where(eq(events.action, "queue.messaged"));
    expect(JSON.stringify(logged)).not.toContain("invite");
  });

  it("says when the writer cannot change the goal, and keeps the pen with its orchestrator", async () => {
    const member = await colleague();
    expect(await messageOrchestrator(member, { queueId, text: "Double the budget" })).toMatchObject({ mayChange: false });
    for (const call of [writeRecord(closer, { queueId, status: STATUS }), replyInChat(closer, { queueId, text: "Hi" })]) await expect(call).rejects.toMatchObject({ code: "forbidden" });
    await expect(messageOrchestrator(closer, { queueId, text: "Hi" })).rejects.toMatchObject({ code: "invalid" });
    expect(await testDb.db.select().from(queueRecords).where(eq(queueRecords.queueId, queueId))).toEqual([]);
  });
});

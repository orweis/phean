import { describe, expect, it } from "vitest";

import {
  canTake,
  formatCost,
  formatTokens,
  isOffered,
  itemState,
  makesCircle,
  MAX_ATTEMPTS,
  nextFor,
  nudgeDue,
  passCountsLabel,
  planReasons,
  queueBlock,
  queueOrder,
  stallOf,
  wakeBackoffMinutes,
  workerBlock,
  workersToWake,
  type PoolWorker,
  type QueuedTask,
  type QueueState,
} from "@/lib/queues";

const now = new Date("2026-12-23T12:00:00Z");
const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const task = (taskId: string, set: Partial<QueuedTask> = {}): QueuedTask => ({
  taskId,
  status: "todo",
  priority: "medium",
  dueDate: null,
  workerId: null,
  busy: false,
  waitsOnPerson: false,
  touchedAt: ago(60),
  position: 0,
  needs: [],
  assignedAgentId: null,
  openBlockers: [],
  held: false,
  pinnedAt: null,
  plannedAt: ago(60),
  attempts: 0,
  takenAt: null,
  addedAt: ago(60),
  ...set,
});

const worker = (agentId: string, set: Partial<PoolWorker> = {}): PoolWorker => ({
  agentId,
  live: true,
  skills: [],
  maxActive: 1,
  active: 0,
  dailyTokens: null,
  tokensToday: 0,
  allowance: null,
  lastHeardAt: null,
  wokenAt: null,
  wakes: 0,
  ...set,
});

/** A plan with nothing left for another hour. */
const spent = { left: 0, resetsAt: ago(-60), beyond: false };

const queue = (set: Partial<QueueState> = {}): QueueState => ({
  status: "active",
  orchestrated: true,
  reviewMinutes: 60,
  quietMinutes: 120,
  maxActive: null,
  dailyTokens: null,
  dailyCostMicros: null,
  tokensToday: 0,
  costMicrosToday: 0,
  createdAt: ago(1000),
  guidanceChangedAt: null,
  lastPlannedAt: ago(10),
  plannedThrough: ago(10),
  lastServedAt: ago(1),
  tasks: [],
  workers: [],
  goals: [],
  news: new Set(),
  records: { every: { status: "off", retro: "off", strategy: "off" }, last: {}, asked: {} },
  messagedAt: null,
  ...set,
});

describe("where a task stands", () => {
  it.each([
    ["ready once placed", {}, "ready"],
    ["new until then", { plannedAt: null }, "new"],
    ["ready when a person put it on top", { plannedAt: null, pinnedAt: ago(1) }, "ready"],
    ["working while someone is on it", { busy: true }, "working"],
    ["waiting while its question is open", { busy: true, waitsOnPerson: true }, "waiting"],
    ["held", { held: true }, "held"],
    ["blocked", { openBlockers: ["t_1"] }, "blocked"],
    ["stuck after too many attempts", { attempts: MAX_ATTEMPTS }, "stuck"],
    ["done", { status: "done", busy: true }, "done"],
  ] as const)("is %s", (_, set, state) => {
    expect(itemState(task("t", set as Partial<QueuedTask>))).toBe(state);
  });

  it("goes out pinned first, latest pin on top, then as planned, then new work by urgency", () => {
    const list = [
      task("new-low", { plannedAt: null, priority: "low" }),
      task("second", { position: 2 }),
      task("new-urgent", { plannedAt: null, priority: "urgent" }),
      task("first", { position: 1 }),
      task("old-pin", { pinnedAt: ago(9) }),
      task("new-pin", { pinnedAt: ago(1), position: 99 }),
    ];
    expect(list.sort(queueOrder).map((entry) => entry.taskId)).toEqual(["new-pin", "old-pin", "first", "second", "new-urgent", "new-low"]);
  });

  it("offers new work without waiting for an orchestrator that is not there or does not come", () => {
    const fresh = task("t", { plannedAt: null, addedAt: ago(1) });
    expect(isOffered(fresh, true, now)).toBe(false);
    expect(isOffered(fresh, false, now)).toBe(true);
    expect(isOffered({ ...fresh, addedAt: ago(11) }, true, now)).toBe(true);
  });
});

describe("who takes what", () => {
  it("matches skills, and moves work meant for a worker that cannot take it", () => {
    const grok = worker("grok", { skills: ["code"] });
    const claude = worker("claude", { skills: ["code", "writing"] });
    const coding = task("t", { needs: ["code"], assignedAgentId: "claude" });
    expect(canTake(grok, coding, [grok, claude], now)).toBe(false);
    // Busy passes by itself, so its work waits for it.
    expect(canTake(grok, coding, [grok, { ...claude, active: 1 }], now)).toBe(false);
    expect(canTake(grok, coding, [grok, { ...claude, allowance: spent }], now)).toBe(true);
    expect(canTake(grok, coding, [grok, { ...claude, dailyTokens: 10, tokensToday: 10 }], now)).toBe(true);
    expect(canTake(grok, { ...coding, needs: ["writing"] }, [grok, { ...claude, live: false }], now)).toBe(false);
  });

  it("stops a worker whose plan is spent, unless the plan pays for more", () => {
    expect(workerBlock(worker("a", { allowance: spent }), now)).toBe("quota");
    expect(workerBlock(worker("a", { allowance: { ...spent, beyond: true } }), now)).toBeNull();
    expect(workerBlock(worker("a", { allowance: { ...spent, left: 1 } }), now)).toBeNull();
  });

  it("hands nothing out over a budget or past the queue's own limit", () => {
    const tasks = [task("busy", { busy: true, workerId: "b" }), task("t")];
    const me = worker("a");
    expect(nextFor(queue({ tasks, workers: [me] }), me, now)?.taskId).toBe("t");
    expect(queueBlock(queue({ tasks, maxActive: 1 }))).toBe("busy");
    expect(queueBlock(queue({ tasks, dailyTokens: 5, tokensToday: 5 }))).toBe("token_budget");
    expect(queueBlock(queue({ tasks, dailyCostMicros: 5, costMicrosToday: 6 }))).toBe("cost_budget");
    expect(nextFor(queue({ status: "paused", tasks, workers: [me] }), me, now)).toBeNull();
  });

  it("wakes one worker per task, never one that is awake or was just woken", () => {
    const workers = [worker("awake", { lastHeardAt: ago(1) }), worker("woken", { wokenAt: ago(5), wakes: 1 }), worker("asleep"), worker("spare")];
    const three = [task("1"), task("2"), task("3")];
    expect(workersToWake(queue({ tasks: three, workers }), now).map((one) => one.agentId)).toEqual(["asleep"]);
    expect(workersToWake(queue({ tasks: three, workers, maxActive: 2 }), now)).toEqual([]);
    // Between agents that fit alike, the one with more to spare gets it.
    const pair = [worker("grok", { tokensToday: 900 }), worker("claude", { tokensToday: 100 }), worker("low", { allowance: { ...spent, left: 20 } })];
    expect(workersToWake(queue({ tasks: [task("1")], workers: pair }), now).map((one) => one.agentId)).toEqual(["claude"]);
    // One that cannot be woken, or does not answer, keeps no work from the others.
    const silent = [worker("deaf", { reachable: false }), worker("silent", { wokenAt: ago(15), wakes: 2 }), worker("there", { tokensToday: 900 })];
    expect(workersToWake(queue({ tasks: [task("1")], workers: silent }), now).map((one) => one.agentId)).toEqual(["there"]);
    expect(workersToWake(queue({ tasks: [task("1")], workers: [worker("woken", { wokenAt: ago(11), wakes: 1 })] }), now)).toHaveLength(1);
  });
});

describe("when the orchestrator plans", () => {
  it("asks for what holds work up a minute after the last pass, and for the rest after five", () => {
    const recent = { lastPlannedAt: ago(2), plannedThrough: ago(2) };
    expect(planReasons(queue({ ...recent, news: new Set(["question"]) }), now)).toEqual(["question"]);
    expect(planReasons(queue({ ...recent, news: new Set(["incoming"]) }), now)).toEqual([]);
    expect(planReasons(queue({ news: new Set(["incoming"]) }), now)).toEqual(["incoming"]);
  });

  it("asks for a goal's next step once its last task is done, but not again and again", () => {
    const goals = [{ goalId: "g", openTasks: 0 }];
    expect(planReasons(queue({ goals, news: new Set(["results"]) }), now)).toEqual(["goal_idle", "results"]);
    expect(planReasons(queue({ goals }), now)).toEqual([]);
    expect(planReasons(queue({ goals, lastPlannedAt: ago(61), plannedThrough: ago(61) }), now)).toContain("interval");
  });

  it("notices new, stuck and quiet work once each", () => {
    expect(planReasons(queue({ tasks: [task("t", { plannedAt: null, addedAt: ago(6) })] }), now)).toEqual(["new_work"]);
    expect(planReasons(queue({ tasks: [task("t", { attempts: MAX_ATTEMPTS, takenAt: ago(6) })] }), now)).toEqual(["stuck"]);
    const quiet = task("t", { busy: true, workerId: "a", touchedAt: ago(121) });
    expect(planReasons(queue({ tasks: [quiet] }), now)).toEqual(["quiet"]);
    expect(planReasons(queue({ tasks: [{ ...quiet, touchedAt: ago(200) }] }), now)).toEqual([]);
  });

  it("asks about ready work nobody takes, but not while its worker is only busy", () => {
    const left = { tasks: [task("t", { needs: ["code"], touchedAt: ago(35), plannedAt: ago(35) })], lastServedAt: ago(40) };
    expect(planReasons(queue({ ...left, workers: [worker("a", { skills: ["code"] })] }), now)).toEqual(["untaken"]);
    expect(planReasons(queue({ ...left, workers: [worker("a")] }), now)).toEqual(["untaken"]);
    expect(planReasons(queue({ ...left, workers: [worker("a", { skills: ["code"], active: 1 })] }), now)).toEqual([]);
    expect(planReasons(queue({ ...left, lastPlannedAt: ago(4), plannedThrough: ago(4), workers: [] }), now)).toEqual([]);
  });

  it("asks when a due date comes within a day, and when it has passed", () => {
    const due = (dueDate: string, plannedThrough: Date) => planReasons(queue({ tasks: [task("t", { dueDate })], plannedThrough, reviewMinutes: 1440 }), now);
    expect(due("2026-12-24", ago(13 * 60))).toEqual(["due"]);
    expect(due("2026-12-24", ago(10))).toEqual([]);
    expect(due("2026-12-22", ago(13 * 60))).toEqual(["due"]);
    expect(due("2026-12-30", ago(13 * 60))).toEqual([]);
  });

  it("does not hurry for a shortage that only news from elsewhere brought up again", () => {
    const short = { goals: [{ goalId: "g", openTasks: 0 }], lastPlannedAt: ago(2), plannedThrough: ago(2) };
    expect(planReasons(queue({ ...short, news: new Set(["incoming"]) }), now)).toEqual([]);
    expect(planReasons(queue({ ...short, news: new Set(["results"]) }), now)).toEqual(["goal_idle", "results"]);
  });

  it("says why a queue stands still until a person acts", () => {
    const tasks = [task("t", { plannedAt: ago(100), touchedAt: ago(100) })];
    const asked = { requestedAt: null, readAt: null };
    const at = (set: Partial<QueueState>, request: { requestedAt: Date | null; readAt: Date | null } = asked, planners = 1) => stallOf(queue({ tasks, lastServedAt: ago(100), ...set }), request, planners, now);
    expect(at({ orchestrated: false })).toBe("no_orchestrator");
    expect(at({ orchestrated: false, lastServedAt: ago(5) }, asked, 0)).toBeNull();
    expect(at({ dailyTokens: 5, tokensToday: 5 })).toBe("budget");
    expect(at({ lastServedAt: ago(5) }, { requestedAt: ago(95), readAt: ago(200) })).toBe("silent_orchestrator");
    expect(at({ lastServedAt: ago(5) }, { requestedAt: ago(95), readAt: ago(20) })).toBeNull();
    expect(at({})).toBe("untaken");
    expect(at({ tasks: [], orchestrated: false })).toBeNull();
  });

  it("asks nothing of a queue that is paused, empty or has no orchestrator", () => {
    const news = new Set(["question"] as const);
    expect(planReasons(queue({ status: "paused", news }), now)).toEqual([]);
    expect(planReasons(queue({ orchestrated: false, news }), now)).toEqual([]);
    expect(planReasons(queue({ lastPlannedAt: null, plannedThrough: null }), now)).toEqual([]);
  });

  it("repeats an unanswered wake-up less and less often", () => {
    expect([1, 2, 3, 9].map((sent) => wakeBackoffMinutes(sent))).toEqual([10, 20, 40, 360]);
    const request = { nudges: 2, nudgedAt: ago(19), requestedAt: ago(50), readAt: null, reasons: ["incoming"] } as const;
    expect(nudgeDue({ ...request, nudges: 0, nudgedAt: null }, [], now)).toBe(true);
    expect(nudgeDue(request, ["incoming"], now)).toBe(false);
    expect(nudgeDue({ ...request, nudgedAt: ago(20) }, [], now)).toBe(true);
    // Never quieter than once an hour.
    expect(nudgeDue({ ...request, nudges: 9, nudgedAt: ago(60) }, [], now)).toBe(true);
    // A question on top of old news does not wait its turn, unless the orchestrator is reading already.
    expect(nudgeDue(request, ["question"], now)).toBe(true);
    expect(nudgeDue({ ...request, nudgedAt: ago(0.5) }, ["question"], now)).toBe(false);
    expect(nudgeDue({ ...request, readAt: ago(2) }, ["question"], now)).toBe(false);
    expect(nudgeDue({ ...request, readAt: ago(12) }, ["question"], now)).toBe(true);
  });
});

it("finds tasks that would wait for each other", () => {
  expect(makesCircle(new Map([["a", ["b"]], ["b", ["c"]], ["c", ["a"]]]), "a")).toBe(true);
  expect(makesCircle(new Map([["a", ["b", "c"]], ["b", ["c"]]]), "a")).toBe(false);
});

it("writes tokens, costs and counts the way people read them", () => {
  expect([900, 48_200, 999_600, 1_240_000, 120_000_000].map(formatTokens)).toEqual(["900", "48.2K", "1M", "1.2M", "120M"]);
  expect([0, 3000, 1_240_000].map(formatCost)).toEqual(["$0.00", "$0.003", "$1.24"]);
  expect(passCountsLabel({ created: 3, retired: 2 })).toBe("3 created, 2 retired");
  expect(passCountsLabel({})).toBe("No changes");
});

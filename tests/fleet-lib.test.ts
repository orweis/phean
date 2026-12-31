import { describe, expect, it } from "vitest";

import { accessLeft, byFleetOrder, fleetPlan, fleetState, foldedLabel, inTrouble, planWorries, roughly, type FleetPlan, type FleetState } from "@/lib/fleet";
import { unsettled } from "@/lib/goal-tree";
import type { PlanLimit, SharedPlan } from "@/lib/usage";

const NOW = new Date("2026-12-31T12:00:00Z");
const HOUR = 3_600_000;
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const WEEK = 7 * 24 * 60;

const limit = (usedPercent: number, over: Partial<PlanLimit> = {}): PlanLimit => ({ name: "Weekly", usedPercent, used: null, limit: null, unit: null, windowMinutes: WEEK, resetsAt: at(24).toISOString(), only: null, ...over });
const plan = (limits: PlanLimit[], over: Partial<SharedPlan> = {}): SharedPlan => ({ name: "Max", limits, beyond: null, reportedAt: at(-1), key: "k", reportedBy: "a", agentIds: ["a"], ...over });

describe("where an agent stands", () => {
  it("puts a question before everything else, then access, then silence", () => {
    expect(fleetState({ status: "expired", asks: 1, holding: 1, seen: true })).toBe("needs_you");
    expect(fleetState({ status: "expired", asks: 0, holding: 1, seen: true })).toBe("ended");
    expect(fleetState({ status: "approver_left", asks: 0, holding: 0, seen: true })).toBe("approver_left");
    expect(fleetState({ status: "idle", asks: 0, holding: 2, seen: true })).toBe("quiet");
    expect(fleetState({ status: "active", asks: 0, holding: 2, seen: true })).toBe("working");
    expect(fleetState({ status: "idle", asks: 0, holding: 0, seen: true })).toBe("free");
    expect(fleetState({ status: "idle", asks: 0, holding: 0, seen: false })).toBe("unstarted");
  });

  it("lists askers, then trouble with a spent plan last of it, then who works, the last seen first", () => {
    const spent = fleetPlan([plan([limit(100)])], NOW);
    const row = (name: string, state: FleetState, seen: number, plan: FleetPlan | null = null) => ({ name, state, plan, lastSeenAt: at(seen) });
    const rows = [row("free", "free", 0), row("early", "working", -5), row("late", "working", -1), row("spent", "working", 0, spent), row("quiet", "quiet", -40), row("ended", "ended", -50), row("asks", "needs_you", -90)];
    expect(rows.sort(byFleetOrder).map(({ name }) => name)).toEqual(["asks", "ended", "quiet", "spent", "late", "early", "free"]);
  });

  it("says what is folded away, and only that", () => {
    const rows = (["needs_you", "needs_you", "ended", "quiet", "working"] as const).map((state) => ({ state, plan: null }));
    expect(foldedLabel(rows, 1)).toBe("Show all 5 agents: 1 more needs you, 2 more in trouble");
    expect(foldedLabel(rows, 4)).toBe("Show all 5 agents");
    expect(foldedLabel(rows, 5)).toBe("");
    const extra = fleetPlan([plan([limit(100)], { beyond: { enabled: true, used: null, limit: null, balance: null, unit: "usd", resetsAt: null } })], NOW);
    expect(foldedLabel([rows[4]!, { state: "working", plan: extra }], 1)).toBe("Show all 2 agents: 1 more on extra usage");
  });
});

describe("an agent's plan", () => {
  it("shows the limit that should worry a person most, not only the fullest", () => {
    // 60% used with 90% of the window gone is fine; 50% used halfway through a window that just began is not.
    const fine = limit(60, { name: "5-hour", windowMinutes: 300, resetsAt: at(0.4).toISOString() });
    const fast = limit(50, { resetsAt: at(140).toISOString() });
    expect(fleetPlan([plan([fine, fast])], NOW)).toMatchObject({ state: "fast", limit: { name: "Weekly" }, sharedWith: 0 });
  });

  it("works on the plan with the most left, and leaves out limits on one model", () => {
    const shown = fleetPlan([plan([limit(95)], { name: "Full" }), plan([limit(85.7), limit(99, { only: "Opus" })], { name: "Roomy", agentIds: ["a", "b"] })], NOW);
    expect(shown).toMatchObject({ plan: "Roomy", state: "near", sharedWith: 1 });
    expect(planWorries(shown)).toBe(true);
  });

  it("never passes an old word off as a new one", () => {
    expect(fleetPlan([], NOW)).toBeNull();
    expect(fleetPlan([plan([limit(40, { resetsAt: at(-1).toISOString() })])], NOW)).toMatchObject({ state: "renewed", limit: null });
    expect(fleetPlan([plan([limit(40, { resetsAt: null })], { reportedAt: at(-48) })], NOW)).toEqual({ state: "stale", reportedAt: at(-48) });
  });

  it("counts a spent plan as trouble, unless the agent already asks", () => {
    const spent = fleetPlan([plan([limit(100)])], NOW);
    expect(inTrouble({ state: "working", plan: spent })).toBe(true);
    expect(inTrouble({ state: "needs_you", plan: spent })).toBe(false);
    expect(inTrouble({ state: "working", plan: fleetPlan([plan([limit(100)], { beyond: { enabled: true, used: null, limit: null, balance: null, unit: "usd", resetsAt: null } })], NOW) })).toBe(false);
  });
});

it("says how long access goes on, and when that is worth a look", () => {
  expect(accessLeft(null, NOW)).toEqual({ words: "no end date", soon: false });
  expect(accessLeft(at(24 * 12 + 1), NOW)).toEqual({ words: "for 12 more days", soon: false });
  expect(accessLeft(at(25), NOW)).toEqual({ words: "for 1 more day", soon: true });
  expect(accessLeft(at(5), NOW)).toEqual({ words: "ends in 5 hours", soon: true });
  expect(accessLeft(at(-24), NOW)).toEqual({ words: "ended yesterday", soon: true });
});

it("shortens a stretch of time to its largest unit", () => {
  expect([10_000, 40 * 60_000, 5 * HOUR, 80 * HOUR].map(roughly)).toEqual(["1 min", "40 min", "5 h", "3 d"]);
});

it("keeps goals being worked on, and a settled parent only for a goal under it", () => {
  const goal = (id: string, status: "active" | "achieved", parentId: string | null = null) => ({ id, status, parentId });
  const goals = [goal("done", "achieved"), goal("done-child", "achieved", "done"), goal("shell", "achieved"), goal("live", "active", "shell"), goal("top", "active")];
  expect(unsettled(goals).map(({ id }) => id)).toEqual(["shell", "live", "top"]);
});

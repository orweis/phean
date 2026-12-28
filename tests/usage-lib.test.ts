import { describe, expect, it } from "vitest";

import {
  allowanceOf,
  limitState,
  reminderDue,
  reportingInstruction,
  reportStanding,
  runsOutAt,
  sharedPlans,
  windowPassed,
  type BeyondPlan,
  type PlanLimit,
  type ReportedPlan,
  type ReporterState,
} from "@/lib/usage";

const now = new Date("2026-12-28T12:00:00Z");
const HOUR = 3_600_000;
const at = (hours: number) => new Date(now.getTime() + hours * HOUR);

/** A five-hour limit, two hours into its window. */
const limit = (usedPercent: number, set: Partial<PlanLimit> = {}): PlanLimit => ({
  name: "5-hour",
  usedPercent,
  used: null,
  limit: null,
  unit: null,
  windowMinutes: 300,
  resetsAt: at(3).toISOString(),
  only: null,
  ...set,
});
const beyond = (set: Partial<BeyondPlan> = {}): BeyondPlan => ({ enabled: true, used: null, limit: null, balance: null, unit: "usd", resetsAt: null, ...set });
const plan = (limits: PlanLimit[], set: Partial<ReportedPlan> = {}): ReportedPlan => ({ name: "Claude Max", limits, beyond: null, reportedAt: now, ...set });

describe("a limit that renews", () => {
  it("knows how much of its window passed, and when it runs out at this pace", () => {
    expect(windowPassed(limit(0), now)).toBeCloseTo(0.4);
    // 60% in two hours: the rest lasts another 80 minutes.
    expect(runsOutAt(limit(60), now)).toEqual(new Date(now.getTime() + 80 * 60_000));
    expect(runsOutAt(limit(40), now)).toBeNull();
    // Too early in the window to tell, or no window to tell by.
    expect(runsOutAt(limit(9, { resetsAt: at(4.8).toISOString() }), now)).toBeNull();
    expect(runsOutAt(limit(60, { windowMinutes: null }), now)).toBeNull();
  });

  it("is judged by what is used, the pace, and what the plan pays for beyond it", () => {
    const state = (one: PlanLimit, set?: Partial<ReportedPlan>, when = now) => limitState(one, plan([one], set), when);
    expect(state(limit(30))).toBe("ok");
    expect(state(limit(60))).toBe("fast");
    expect(state(limit(80))).toBe("near");
    expect(state(limit(100))).toBe("spent");
    expect(state(limit(100), { beyond: beyond() })).toBe("beyond");
    for (const closed of [{ enabled: false }, { used: 50, limit: 50 }, { balance: 0 }]) expect(state(limit(100), { beyond: beyond(closed) })).toBe("spent");
    // Once its window ends, the report says nothing about the new one.
    expect(state(limit(100), {}, at(4))).toBe("renewed");
  });
});

describe("what an agent has left", () => {
  it("is its tightest limit, until the last of the spent ones renews", () => {
    const weekly = limit(100, { name: "Weekly", windowMinutes: 10_080, resetsAt: at(50).toISOString() });
    expect(allowanceOf([plan([limit(30), limit(75)])], now)).toEqual({ left: 25, resetsAt: at(3), beyond: false });
    expect(allowanceOf([plan([limit(100), weekly])], now)).toEqual({ left: 0, resetsAt: at(50), beyond: false });
    expect(allowanceOf([plan([limit(130)], { beyond: beyond() })], now)).toEqual({ left: 0, resetsAt: at(3), beyond: true });
  });

  it("takes the plan with the most left, and passes over limits on one model", () => {
    expect(allowanceOf([plan([limit(100)]), plan([limit(20)], { name: "Codex" })], now)?.left).toBe(80);
    expect(allowanceOf([plan([limit(10), limit(100, { only: "Opus" })])], now)?.left).toBe(90);
    expect(allowanceOf([plan([limit(100, { only: "Opus" })])], now)).toBeNull();
  });

  it("is whole again once a limit renews, and unknown six hours after a report that never said when", () => {
    expect(allowanceOf([plan([limit(100)])], at(4))?.left).toBe(100);
    const undated = plan([limit(100, { resetsAt: null })]);
    expect(allowanceOf([undated], at(5))?.left).toBe(0);
    expect(allowanceOf([undated], at(7))).toBeNull();
    expect(allowanceOf([], now)).toBeNull();
  });
});

describe("a plan several agents share", () => {
  const row = (agentId: string, ownerId: string | null, name: string, hours: number) => ({ ...plan([limit(10 - hours)], { name, reportedAt: at(hours) }), agentId, ownerId });

  it("shows once per person and name, with the latest report", () => {
    const plans = sharedPlans([row("a", "dana", "Claude Max", -2), row("b", "dana", "claude max", -1), row("c", "eli", "Claude Max", -3), row("d", "dana", "", -4), row("e", "dana", "", -5)]);
    expect(plans.map((one) => one.agentIds)).toEqual([["b", "a"], ["c"], ["d"], ["e"]]);
    expect(plans[0]).toMatchObject({ reportedBy: "b", limits: [{ usedPercent: 11 }] });
  });
});

describe("asking for reports", () => {
  const reporter = (set: Partial<ReporterState> = {}): ReporterState => ({ every: "hourly", note: "", live: true, lastSeenAt: now, lastReportedAt: at(-2), remindedAt: null, ...set });

  it("puts the person's own words after the time", () => {
    expect(reportingInstruction({ every: "daily", note: "Dollars only." })).toMatch(/once a day.* Dollars only\.$/);
    expect(reportingInstruction({ every: "off", note: "Dollars only." })).toBe("");
  });

  it("says who is late, and never of one that did nothing since", () => {
    expect(reportStanding(reporter(), now)).toBe("late");
    expect(reportStanding(reporter({ lastReportedAt: at(-0.5) }), now)).toBe("reported");
    expect(reportStanding(reporter({ lastSeenAt: at(-2) }), now)).toBe("reported");
    expect(reportStanding(reporter({ every: "session" }), now)).toBe("reported");
    expect(reportStanding(reporter({ lastReportedAt: null }), now)).toBe("never");
    expect(reportStanding(reporter({ every: "off", lastReportedAt: null }), now)).toBe("not_asked");
  });

  it("reminds once per interval, and only an agent that worked", () => {
    expect(reminderDue(reporter(), now)).toBe(true);
    expect(reminderDue(reporter({ remindedAt: at(-0.5) }), now)).toBe(false);
    expect(reminderDue(reporter({ remindedAt: at(-1.5) }), now)).toBe(true);
    expect(reminderDue(reporter({ remindedAt: at(-1.5), lastSeenAt: at(-1.5) }), now)).toBe(false);
    for (const set of [{ every: "off" }, { every: "task" }, { live: false }, { lastSeenAt: at(-2) }] as const) expect(reminderDue(reporter(set), now)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { dayOf } from "@/lib/dates";
import { estimateDays, goalJourney, hasArrived } from "@/lib/goal-journey";
import type { StatusBody } from "@/lib/goal-records";

const now = new Date("2026-06-15T12:00:00Z");
const body = (over: Partial<StatusBody> = {}): Pick<StatusBody, "progress" | "estimate" | "milestones" | "outlook"> => ({ outlook: "on_track", progress: 40, milestones: [], estimate: null, ...over });
const estimate = (earliest: string | null, likely: string | null, latest: string | null): StatusBody["estimate"] => ({ earliest, likely, latest, confidence: "medium", basis: "" });
const history = [
  { at: new Date("2026-06-10T09:00:00Z"), progress: 30 },
  { at: new Date("2026-06-01T09:00:00Z"), progress: 10 },
];

describe("a goal's journey on its axis", () => {
  it("runs from the first status to the latest day it may arrive, in order", () => {
    const plot = goalJourney({ history, body: body({ estimate: estimate("2026-06-20", "2026-06-25", "2026-07-05") }), now });
    expect(plot.points.map((point) => point.progress)).toEqual([10, 30]);
    expect(plot.points[0]!.x).toBe(0);
    const { earliest, likely, latest } = plot.arrival!;
    expect([plot.points[1]!.x, plot.now, earliest, likely!, latest]).toEqual([plot.points[1]!.x, plot.now, earliest, likely!, latest].sort((a, b) => a - b));
    expect(latest).toBeLessThan(1);
    expect(plot.xOf(dayOf("2026-07-05"))).toBe(latest);
  });

  it("keeps only the days still open once the likely one has passed", () => {
    const plot = goalJourney({ history, body: body({ estimate: estimate("2026-06-08", "2026-06-12", "2026-06-30") }), now });
    expect(plot.arrival).toMatchObject({ earliest: plot.now, likely: null });
    expect(plot.arrival!.latest).toBeGreaterThan(plot.now);
    expect(goalJourney({ history, body: body({ estimate: estimate(null, "2026-06-12", null) }), now }).arrival).toBeNull();
  });

  it("puts days given out of order back in order", () => {
    expect(estimateDays(estimate("2026-07-01", "2026-06-25", "2026-06-20"))).toEqual({ earliest: "2026-06-20", likely: "2026-06-25", latest: "2026-07-01" });
    expect(estimateDays(estimate(null, null, "2026-06-20"))).toEqual({ earliest: "2026-06-20", likely: "2026-06-20", latest: "2026-06-20" });
    expect(estimateDays(estimate(null, null, null))).toBeNull();
  });

  it("still arrives on its own day, today", () => {
    expect(goalJourney({ history, body: body({ estimate: estimate(null, "2026-06-15", null) }), now }).arrival).toEqual({ earliest: expect.any(Number), likely: expect.any(Number), latest: expect.any(Number) });
  });

  it("forecasts nothing for a goal that is reached", () => {
    const reached = body({ outlook: "reached", progress: 95, estimate: estimate(null, "2026-06-25", null) });
    expect(hasArrived(reached)).toBe(true);
    expect(goalJourney({ history, body: reached, now }).arrival).toBeNull();
    expect(hasArrived(body({ progress: 100 }))).toBe(true);
  });

  it("spans a week at least, and ends at now when nothing is ahead", () => {
    const alone = goalJourney({ history: [{ at: now, progress: 40 }], body: body(), now });
    expect(alone.end.getTime() - alone.start.getTime()).toBeGreaterThanOrEqual(7 * 86_400_000);
    expect(alone.now).toBeGreaterThan(0.9);
  });

  it("labels a handful of days, none under the now line", () => {
    for (const until of ["2026-06-20", "2026-08-01", "2027-06-01", "2031-01-01"]) {
      const { ticks, now: at } = goalJourney({ history, body: body({ milestones: [{ title: "Last", by: until, done: false }] }), now });
      expect(ticks.length).toBeGreaterThan(0);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(ticks.every((tick) => Math.abs(tick.x - at) > 0.09)).toBe(true);
    }
  });
});

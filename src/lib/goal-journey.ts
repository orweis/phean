import { DAY_MS, dayOf } from "./dates";
import type { StatusBody } from "./goal-records";

/**
 * The geometry of a goal's journey (`GoalJourney` in components/charts): how far it had come at each
 * status, when it is expected to arrive, and its milestones, all on one time axis. Pure and
 * client-safe; every x is a fraction of the axis and every progress a percentage.
 */

/** How far along a goal was when one status was written. */
export interface ProgressPoint {
  at: Date;
  progress: number;
}

export interface JourneyPlot {
  start: Date;
  end: Date;
  /** Where the status shown was written: today for the latest one. */
  now: number;
  points: { x: number; progress: number; at: Date }[];
  /** When it arrives: the likely day and the days either side of it. Null when reached or with no date. */
  arrival: { earliest: number; likely: number; latest: number } | null;
  /** Day labels, clear of the now line and the axis's ends. */
  ticks: { x: number; at: Date }[];
  /** Where a date falls on the axis. */
  xOf: (date: Date) => number;
}

const TICK_STEPS = [1, 2, 7, 14, 28, 56, 91, 182, 364, 728, 1820];
/** The axis never spans less, so a goal in its first hours is not drawn as a wall. */
const MIN_SPAN_DAYS = 7;
/** Room after the last date, for its mark. */
const PAD = 0.05;
const MAX_TICKS = 5;
/** How near a tick's label may come to the now line, as a fraction of the axis. */
const TICK_CLEARANCE = 0.09;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function goalJourney({ history, body, now }: { history: readonly ProgressPoint[]; body: Pick<StatusBody, "progress" | "estimate" | "milestones" | "outlook">; now: Date }): JourneyPlot {
  const { estimate, milestones, progress, outlook } = body;
  const dates = milestones.flatMap(({ by }) => (by ? [dayOf(by)] : []));
  // A day that has passed without the goal being reached cannot be when it arrives: today is the soonest.
  const ahead = (iso: string | null | undefined) => (iso ? new Date(Math.max(dayOf(iso).getTime(), now.getTime())) : null);
  const likely = outlook === "reached" || progress >= 100 ? null : (ahead(estimate?.likely) ?? ahead(estimate?.latest) ?? ahead(estimate?.earliest));
  const earliest = likely && (ahead(estimate?.earliest) ?? likely);
  const latest = likely && (ahead(estimate?.latest) ?? likely);

  const all = [now, ...history.map(({ at }) => at), ...dates, ...(latest ? [latest] : [])].map((date) => date.getTime());
  const first = Math.min(...all);
  const span = Math.max(Math.max(...all) - first, MIN_SPAN_DAYS * DAY_MS);
  const total = span * (1 + PAD);
  const xOf = (date: Date) => clamp((date.getTime() - first) / total);

  const step = TICK_STEPS.find((days) => total / (days * DAY_MS) <= MAX_TICKS) ?? TICK_STEPS.at(-1)!;
  const ticks: JourneyPlot["ticks"] = [];
  for (let at = Math.ceil(first / DAY_MS) * DAY_MS; at <= first + total; at += step * DAY_MS) {
    const x = xOf(new Date(at));
    if (x <= 1 - PAD) ticks.push({ x, at: new Date(at) });
  }
  const nowX = xOf(now);
  return {
    start: new Date(first),
    end: new Date(first + total),
    now: nowX,
    points: [...history].sort((a, b) => a.at.getTime() - b.at.getTime()).map(({ at, progress: value }) => ({ at, progress: value, x: xOf(at) })),
    arrival: likely && { earliest: xOf(earliest!), likely: xOf(likely), latest: xOf(latest!) },
    ticks: ticks.filter(({ x }) => Math.abs(x - nowX) > TICK_CLEARANCE),
    xOf,
  };
}

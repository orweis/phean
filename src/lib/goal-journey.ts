import { DAY_MS, dayOf, isoDate, isPastDue } from "./dates";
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
  /** The days it may still arrive between, and the likely one, null once that has passed. Null when reached, with no date, or when every date has passed. */
  arrival: { earliest: number; likely: number | null; latest: number } | null;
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

/** Whether the goal is reached, so that nothing is left to forecast. */
export const hasArrived = ({ outlook, progress }: Pick<StatusBody, "outlook" | "progress">) => outlook === "reached" || progress >= 100;

/** Whether there is anything to put on a time axis: two statuses, a forecast or a dated milestone. */
export const hasJourney = (history: readonly ProgressPoint[], body: Pick<StatusBody, "estimate" | "milestones" | "outlook" | "progress">) =>
  history.length > 1 || body.milestones.some(({ by }) => by) || (!hasArrived(body) && Boolean(body.estimate?.likely ?? body.estimate?.latest ?? body.estimate?.earliest));

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function goalJourney({ history, body, now }: { history: readonly ProgressPoint[]; body: Pick<StatusBody, "progress" | "estimate" | "milestones" | "outlook">; now: Date }): JourneyPlot {
  const { estimate, milestones } = body;
  const dates = milestones.flatMap(({ by }) => (by ? [dayOf(by)] : []));
  const day = (iso: string | null | undefined) => (iso ? dayOf(iso) : null);
  const likely = hasArrived(body) ? null : (day(estimate?.likely) ?? day(estimate?.latest) ?? day(estimate?.earliest));
  const latest = likely && (day(estimate?.latest) ?? likely);
  // Days that have passed without the goal being reached are no longer when it arrives.
  const open = latest !== null && !isPastDue(isoDate(latest), now);

  const all = [now, ...history.map(({ at }) => at), ...dates, ...(open ? [latest] : [])].map((date) => date.getTime());
  const last = Math.max(...all);
  // With nothing ahead of today the spare room goes before it, so the axis ends at now.
  const spare = Math.max(0, MIN_SPAN_DAYS * DAY_MS - (last - Math.min(...all)));
  const first = Math.min(...all) - (last <= now.getTime() ? spare : 0);
  const span = Math.max(last - first, MIN_SPAN_DAYS * DAY_MS);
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
    arrival: open ? { earliest: Math.max(nowX, xOf(day(estimate?.earliest) ?? likely!)), likely: isPastDue(isoDate(likely!), now) ? null : Math.max(nowX, xOf(likely!)), latest: Math.max(nowX, xOf(latest)) } : null,
    ticks: ticks.filter(({ x }) => Math.abs(x - nowX) > TICK_CLEARANCE),
    xOf,
  };
}

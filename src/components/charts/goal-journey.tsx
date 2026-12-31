import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { dayOf, isPastDue } from "@/lib/dates";
import { formatDay, formatFarDate } from "@/lib/format";
import { goalJourney, hasArrived, type JourneyPlot, type ProgressPoint } from "@/lib/goal-journey";
import type { StatusBody } from "@/lib/goal-records";

import { ProgressBar } from "../ui/stat";

const at = (fraction: number) => `${fraction * 100}%`;

/** Figures or a name beside what is drawn; on a phone, above it. */
const ROW = "grid gap-x-4 sm:grid-cols-[var(--label)_minmax(0,1fr)]";
/** The axis's left edge, clear of the percentages. */
const AXIS = "ml-9 sm:ml-8";

/** More statuses than this are a line alone; each still says its figure on hover. */
const MAX_DOTS = 14;

/** Room a milestone's date needs beside its station, as a fraction of the axis at its narrowest with dates on it (a tablet). */
const DATE_ROOM = 0.22;

interface Moment {
  plot: JourneyPlot;
  /** Whether now is today, or the day an earlier status was written. */
  latest: boolean;
}

/** The days ahead and the now line through one row of the figure, so the rows read as one drawing. Red is today's alone. */
function NowLine({ plot, latest }: Moment) {
  return (
    <>
      <span aria-hidden className="absolute inset-y-0 right-0 bg-fill/60" style={{ left: at(plot.now) }} />
      <span aria-hidden className={cx("absolute inset-y-0 -ml-px w-0.5", latest ? "bg-late" : "bg-edge")} style={{ left: at(plot.now) }} />
    </>
  );
}

function NowLabel({ plot, latest, now, className }: Moment & { now: Date; className: string }) {
  return (
    <span className={cx("absolute -translate-x-1/2 text-2xs font-bold whitespace-nowrap", latest ? "text-late-ink" : "text-ink-2", className)} style={{ left: at(plot.now) }}>
      {latest ? "Now" : formatDay(now)}
    </span>
  );
}

/** Progress at each status as a line to now, and the days it may arrive between as a widening band. */
function Plot({ plot, latest, now, body }: Moment & { now: Date; body: StatusBody }) {
  const { arrival, points } = plot;
  const y = (progress: number) => 100 - progress;
  const from = `${plot.now * 100},${y(body.progress)}`;
  // The last status holds until today.
  const line = [...points.map((point) => `${point.x * 100},${y(point.progress)}`), from].join("L");
  const likely = arrival?.likely ?? null;
  return (
    <div aria-hidden className={cx("relative mt-5 h-40 sm:h-48", AXIS)}>
      {[0, 50, 100].map((share) => (
        <div key={share} className="absolute inset-x-0 border-t border-rule" style={{ top: `${y(share)}%` }}>
          <span className="absolute right-full mr-1.5 -translate-y-1/2 text-2xs text-muted">{share}%</span>
        </div>
      ))}
      <NowLine plot={plot} latest={latest} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        {arrival && <path d={`M${from}L${arrival.earliest * 100},0L${arrival.latest * 100},0Z`} className="fill-accent/15" />}
        <path d={`M${line}L${plot.now * 100},100L${(points[0]?.x ?? plot.now) * 100},100Z`} className="fill-accent/15" />
        {likely !== null && <path d={`M${from}L${likely * 100},0`} className="fill-none stroke-accent" strokeWidth={2} strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
        <path d={`M${line}`} className="fill-none stroke-accent" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <NowLabel plot={plot} latest={latest} now={now} className="-top-6" />
      {points.map((point) => (
        <span
          key={point.at.toISOString()}
          title={`${formatDay(point.at)}: ${point.progress}%`}
          className="group/point absolute flex size-6 -translate-1/2 items-center justify-center"
          style={{ left: at(point.x), top: `${y(point.progress)}%` }}
        >
          <span className={cx("size-1.5 rounded-full bg-accent transition-transform duration-(--dur-micro) group-hover/point:scale-200", points.length > MAX_DOTS && "opacity-0 group-hover/point:opacity-100")} />
        </span>
      ))}
      {hasArrived(body) ? (
        <span className="absolute flex size-5 -translate-1/2 items-center justify-center rounded-full bg-station-done text-panel ring-2 ring-panel" style={{ left: at(plot.now), top: `${y(body.progress)}%` }}>
          <Check className="size-3" strokeWidth={4} />
        </span>
      ) : (
        <span className="absolute size-3.5 -translate-1/2 rounded-full border-3 border-accent bg-panel" style={{ left: at(plot.now), top: `${y(body.progress)}%` }} />
      )}
      {likely !== null && <span className="absolute size-3.5 -translate-1/2 rounded-xs border-3 border-accent bg-panel" style={{ left: at(likely), top: 0 }} />}
    </div>
  );
}

/** One milestone as a station on its own track: travelled is solid green, ahead is dashed, and the days it is late are red. */
function Milestone({ milestone, plot, latest, now }: Moment & { milestone: StatusBody["milestones"][number]; now: Date }) {
  const { title, by, done } = milestone;
  const due = by ? plot.xOf(dayOf(by)) : null;
  // Reached ahead of its day, it is behind the now line all the same.
  const x = due !== null && done ? Math.min(due, plot.now) : due;
  const late = !done && isPastDue(by, now);
  const date = by ? `${due !== x ? "Due " : ""}${formatFarDate(by, now)}` : "No date";
  // A late one's date follows its red stretch. Where there is no room before the now line or the edge, the date sits over the track instead, before its
  // station when the stretch is too short to carry it.
  const crowded = late && plot.now > 1 - DATE_ROOM && plot.now - x! < DATE_ROOM;
  const from = late && !crowded ? plot.now : (x ?? 1);
  const over = from > 1 - DATE_ROOM || (!late && from > DATE_ROOM && from <= plot.now && plot.now - from < DATE_ROOM);
  return (
    <li className={ROW}>
      <span className={cx("flex min-w-0 items-center justify-between gap-3 pt-2 text-sm wrap-anywhere sm:py-1.5", done ? "text-muted" : "text-ink")}>
        <span className="min-w-0">
          {title}
          <span className="sr-only">{done ? " (reached)" : late ? " (late)" : " (ahead)"}</span>
        </span>
        {/* A phone's track is too short to carry its date. */}
        <span className={cx("shrink-0 text-xs sm:hidden", late ? "font-semibold text-late-ink" : "text-ink-2")}>{date}</span>
      </span>
      <span className={cx("relative flex min-h-7 items-center sm:min-h-10", AXIS)}>
        <NowLine plot={plot} latest={latest} />
        <span aria-hidden className={cx("absolute left-0 border-t-2", done ? "border-station-done" : "border-dashed border-edge")} style={{ width: at(x ?? 1) }} />
        {late && <span aria-hidden className="absolute border-t-2 border-late" style={{ left: at(x!), width: at(plot.now - x!) }} />}
        {x !== null && (
          <span
            aria-hidden
            className={cx("absolute flex size-4 -translate-x-1/2 items-center justify-center rounded-full border-2 ring-2 ring-panel", done ? "border-station-done bg-station-done text-panel" : late ? "border-late bg-panel" : "border-edge bg-panel")}
            style={{ left: at(x) }}
          >
            {done && <Check className="size-2.5" strokeWidth={4} />}
          </span>
        )}
        <span
          className={cx("absolute text-xs whitespace-nowrap max-sm:hidden", late ? "font-semibold text-late-ink" : "text-ink-2", over ? "bottom-1/2 mb-px -translate-x-full pr-1" : "rounded-xs bg-panel px-1")}
          style={{ left: over ? `calc(${at(from)} - ${x === null ? "0rem" : "0.5rem"})` : `calc(${at(from)} + 0.875rem)` }}
        >
          {date}
        </span>
      </span>
    </li>
  );
}

/**
 * A goal's journey on one time axis: how far it had come at each status, the days it may arrive
 * between, and its milestones as stations under it. The drawing is decorative; the milestones are a
 * list in words and the caption says the rest. With one status and nothing to forecast there is no
 * line to draw, so a bar stands in for it.
 */
export function GoalJourney({ history, body, now, latest, children }: { history: readonly ProgressPoint[]; body: StatusBody; now: Date; latest: boolean; /** The figures beside the chart. */ children: ReactNode }) {
  const plot = goalJourney({ history, body, now });
  const { points, arrival } = plot;
  const moment = { plot, latest };
  const plotted = points.length > 1 || arrival !== null;
  const dated = body.milestones.some(({ by }) => by);
  return (
    <figure className="min-w-0 [--label:13.5rem]" data-chart="goal-journey">
      <div className={cx(plotted ? cx(ROW, "gap-y-6") : "space-y-4")}>
        <div className={cx("grid gap-x-10 gap-y-4 max-sm:grid-cols-2", plotted ? "sm:content-center sm:gap-y-8" : "sm:flex")}>{children}</div>
        {plotted ? <Plot {...moment} now={now} body={body} /> : <ProgressBar value={body.progress / 100} label={`${body.progress}% of the goal reached`} />}
      </div>
      {body.milestones.length > 0 && (
        <>
          <div className={cx(ROW, plotted ? "mt-3 sm:mt-0" : "mt-6")}>
            <h3 className={cx("text-md font-semibold text-ink sm:pb-1", plotted && "sm:pt-5")}>Milestones</h3>
            <span aria-hidden className={cx("relative max-sm:hidden", AXIS)}>
              {plotted ? <NowLine {...moment} /> : <NowLabel {...moment} now={now} className="bottom-0" />}
            </span>
          </div>
          <ol aria-label="Milestones">
            {body.milestones.map((milestone) => (
              <Milestone key={milestone.title} {...moment} milestone={milestone} now={now} />
            ))}
          </ol>
        </>
      )}
      {(plotted || dated) && (
        <div aria-hidden className={ROW}>
          <span className="max-sm:hidden" />
          <div className={cx("relative h-6 border-t border-rule pt-1 text-2xs text-muted", AXIS)}>
            {plot.ticks.map((tick) => (
              <span key={tick.at.toISOString()} className={cx("absolute whitespace-nowrap", tick.x > 0.04 && "-translate-x-1/2")} style={{ left: at(tick.x) }}>
                {formatFarDate(tick.at, now)}
              </span>
            ))}
          </div>
        </div>
      )}
      <figcaption className="sr-only">
        {points.length > 1 && `${points[0]!.progress}% done on ${formatDay(points[0]!.at)}, `}
        {body.progress}% {latest ? "now" : `on ${formatDay(now)}`}.
      </figcaption>
    </figure>
  );
}

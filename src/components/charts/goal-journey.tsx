import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { dayOf, isPastDue } from "@/lib/dates";
import { formatDay, formatDueDate } from "@/lib/format";
import { goalJourney, type ProgressPoint } from "@/lib/goal-journey";
import type { StatusBody } from "@/lib/goal-records";

const at = (fraction: number) => `${fraction * 100}%`;

/** The now line through one row of the figure, so the rows read as one drawing. Red is today's alone. */
const NowLine = ({ x, latest }: { x: number; latest: boolean }) => <span className={cx("absolute inset-y-0 -ml-px w-0.5", latest ? "bg-late" : "bg-edge")} style={{ left: at(x) }} />;

/** More statuses than this are a line alone; each still says its figure on hover. */
const MAX_DOTS = 14;

/** Room a milestone's date needs beside its station, on the narrowest axis. */
const DATE_ROOM = 0.2;

/**
 * A goal's journey on one time axis: how far it had come at each status, the days it may arrive
 * between, and its milestones as stations under it. The drawing is decorative; the milestones are a
 * list in words and the caption says the rest.
 */
export function GoalJourney({ history, body, now, latest, children }: { history: readonly ProgressPoint[]; body: StatusBody; now: Date; /** Whether `now` is today, or the day an earlier status was written. */ latest: boolean; /** The figures beside the chart. */ children: ReactNode }) {
  const plot = goalJourney({ history, body, now });
  const { arrival, points } = plot;
  const y = (progress: number) => 100 - progress;
  const from = `${plot.now * 100},${y(body.progress)}`;
  // The last status holds until today.
  const line = [...points.map((point) => `${point.x * 100},${y(point.progress)}`), from];
  const nowLabel = latest ? "Now" : formatDay(now);
  return (
    <figure className="min-w-0 [--label:13.5rem]" data-chart="goal-journey">
      <div className="grid gap-x-4 gap-y-6 sm:grid-cols-[var(--label)_minmax(0,1fr)]">
        <div className="flex flex-wrap gap-x-10 gap-y-4 max-sm:grid max-sm:grid-cols-2 sm:flex-col sm:justify-center sm:gap-y-8">{children}</div>
        <div aria-hidden className="relative mt-5 ml-9 h-40 sm:ml-8 sm:h-48">
          <div className="absolute inset-y-0 right-0 bg-fill/60" style={{ left: at(plot.now) }} />
          {[0, 50, 100].map((share) => (
            <div key={share} className="absolute inset-x-0 border-t border-rule" style={{ top: `${y(share)}%` }}>
              <span className="absolute right-full mr-1.5 -translate-y-1/2 text-2xs text-muted">{share}%</span>
            </div>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {arrival && <path d={`M${from}L${arrival.earliest * 100},0L${arrival.latest * 100},0Z`} className="fill-accent/15" />}
            <path d={`M${line.join("L")}L${plot.now * 100},100L${(points[0]?.x ?? plot.now) * 100},100Z`} className="fill-accent/15" />
            {arrival && arrival.likely !== null && <path d={`M${from}L${arrival.likely * 100},0`} className="fill-none stroke-accent" strokeWidth={2} strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
            <path d={`M${line.join("L")}`} className="fill-none stroke-accent" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <NowLine x={plot.now} latest={latest} />
          <span className={cx("absolute -top-6 -translate-x-1/2 text-2xs font-bold whitespace-nowrap", latest ? "text-late-ink" : "text-ink-2")} style={{ left: at(plot.now) }}>
            {nowLabel}
          </span>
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
          <span className="absolute size-3.5 -translate-1/2 rounded-full border-3 border-accent bg-panel" style={{ left: at(plot.now), top: `${y(body.progress)}%` }} />
          {arrival && arrival.likely !== null && <span className="absolute size-3.5 -translate-1/2 rounded-xs border-3 border-accent bg-panel" style={{ left: at(arrival.likely), top: 0 }} />}
        </div>
      </div>
      {body.milestones.length > 0 && (
        <>
          <div className="mt-3 grid items-end gap-x-4 sm:mt-0 sm:grid-cols-[var(--label)_minmax(0,1fr)]">
            <h3 className="text-md font-semibold text-ink sm:pt-5 sm:pb-1">Milestones</h3>
            <span aria-hidden className="relative ml-8 h-full max-sm:hidden">
              <span className="absolute inset-y-0 right-0 bg-fill/60" style={{ left: at(plot.now) }} />
              <NowLine x={plot.now} latest={latest} />
            </span>
          </div>
        <ol aria-label="Milestones">
          {body.milestones.map((milestone) => {
            const due = milestone.by ? plot.xOf(dayOf(milestone.by)) : null;
            // Reached ahead of its day: it is behind the now line all the same.
            const x = due !== null && milestone.done ? Math.min(due, plot.now) : due;
            const late = !milestone.done && isPastDue(milestone.by, now);
            const early = due !== null && x !== null && x < due;
            const date = milestone.by ? `${early ? "Due " : ""}${formatDueDate(milestone.by)}` : "No date";
            // The date goes on the side of its station with room for it, clear of the now line.
            // A late one's date follows its red stretch, past the now line.
            const labelAt = late ? plot.now : x;
            const flip = !late && x !== null && (x > 1 - DATE_ROOM || (x > DATE_ROOM && x <= plot.now && plot.now - x < DATE_ROOM));
            return (
              <li key={milestone.title} className="grid gap-x-4 sm:grid-cols-[var(--label)_minmax(0,1fr)]">
                <span className={cx("flex min-w-0 items-center justify-between gap-3 pt-2 text-sm wrap-anywhere sm:py-1.5", milestone.done ? "text-muted" : "text-ink")}>
                  <span className="min-w-0">
                    {milestone.title}
                    <span className="sr-only">{milestone.done ? " (reached)" : late ? " (late)" : " (ahead)"}</span>
                  </span>
                  {/* A phone's track is too short to carry its date. */}
                  <span className={cx("shrink-0 text-xs sm:hidden", late ? "font-semibold text-late-ink" : "text-ink-2")}>{date}</span>
                </span>
                <span className="relative ml-9 flex min-h-7 items-center sm:min-h-8 sm:ml-8">
                  <span aria-hidden className="absolute inset-y-0 right-0 bg-fill/60" style={{ left: at(plot.now) }} />
                  <NowLine x={plot.now} latest={latest} />
                  <span aria-hidden className={cx("absolute left-0 border-t-2", milestone.done ? "border-station-done" : "border-dashed border-edge")} style={{ width: at(x ?? 1) }} />
                  {late && <span aria-hidden className="absolute border-t-2 border-late" style={{ left: at(x!), width: at(plot.now - x!) }} />}
                  {x === null ? (
                    <span className="absolute right-0 bg-panel pl-1.5 text-xs text-muted max-sm:hidden">{date}</span>
                  ) : (
                    <>
                      <span
                        aria-hidden
                        className={cx(
                          "absolute flex size-4 -translate-x-1/2 items-center justify-center rounded-full border-2 ring-2 ring-panel",
                          milestone.done ? "border-station-done bg-station-done text-panel" : late ? "border-late bg-panel" : "border-edge bg-panel",
                        )}
                        style={{ left: at(x) }}
                      >
                        {milestone.done && <Check className="size-2.5" strokeWidth={4} />}
                      </span>
                      <span className={cx("absolute rounded-xs bg-panel px-1 text-xs whitespace-nowrap max-sm:hidden", late ? "font-semibold text-late-ink" : "text-ink-2", flip && "-translate-x-full pr-1.5")} style={{ left: `calc(${at(labelAt!)} ${flip ? "- 0.5rem" : "+ 0.875rem"})` }}>
                        {date}
                      </span>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        </>
      )}
      <div aria-hidden className="grid gap-x-4 sm:grid-cols-[var(--label)_minmax(0,1fr)]">
        <span className="max-sm:hidden" />
        <div className="relative ml-9 h-6 border-t border-rule pt-1 text-2xs text-muted sm:ml-8">
          {plot.ticks.map((tick) => (
            <span key={tick.at.toISOString()} className={cx("absolute whitespace-nowrap", tick.x > 0.04 && "-translate-x-1/2")} style={{ left: at(tick.x) }}>
              {formatDay(tick.at)}
            </span>
          ))}
        </div>
      </div>
      <figcaption className="sr-only">
        {points.length > 1 && `${points[0]!.progress}% done on ${formatDay(points[0]!.at)}, `}
        {body.progress}% {latest ? "now" : `on ${formatDay(now)}`}.
      </figcaption>
    </figure>
  );
}

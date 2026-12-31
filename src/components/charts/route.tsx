import { Check, Flag } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "@/lib/cx";

/** Where a stop on a route stands: behind, ahead, or the end of the line. */
export type RouteStop = "done" | "ahead" | "end";

const DOT: Record<RouteStop, string> = {
  done: "border-station-done bg-station-done text-panel",
  ahead: "border-edge bg-panel",
  end: "rounded-sm border-accent bg-accent text-on-accent",
};

function StopDot({ stop }: { stop: RouteStop }) {
  return (
    <span aria-hidden className={cx("relative flex size-5 shrink-0 items-center justify-center border-2", stop !== "end" && "rounded-full", DOT[stop])}>
      {stop === "done" && <Check className="size-3" strokeWidth={3} />}
      {stop === "end" && <Flag className="size-3" strokeWidth={2.5} />}
    </span>
  );
}

const line = (stop: RouteStop) => (stop === "done" ? "border-station-done" : "border-dashed border-edge");

/** Things in order as stops down a line: solid where it has been travelled, dashed ahead. */
export function RouteList({ items, stop }: { items: readonly string[]; stop: "done" | "ahead" }) {
  return (
    <ol>
      {items.map((item, index) => (
        <li key={item} className="relative flex gap-3 pb-3 text-sm wrap-anywhere text-ink-2 last:pb-0">
          {index < items.length - 1 && <span aria-hidden className={cx("absolute top-5 bottom-0 left-[9px] border-l-2", line(stop))} />}
          <StopDot stop={stop} />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ol>
  );
}

/** Stops that fit side by side with room for their words; more run down the page. */
const ACROSS = 4;

/** Stops in order to the end of the line: across when there are few, down on a phone or when there are many. */
export function RouteMap({ stops }: { stops: readonly { key: string; stop: RouteStop; title: string; text: ReactNode }[] }) {
  const across = stops.length <= ACROSS;
  return (
    <ol className={cx("grid", across && "sm:auto-cols-fr sm:grid-flow-col")}>
      {stops.map(({ key, stop, title, text }, index) => (
        <li key={key} className={cx("relative flex gap-3 pb-5 last:pb-0", across && "sm:block sm:pr-5 sm:pb-0 sm:last:pr-0")}>
          {index < stops.length - 1 && (
            <span aria-hidden className={cx("absolute top-5 bottom-0 left-[9px] border-l-2", across && "sm:top-[9px] sm:right-0 sm:bottom-auto sm:left-5 sm:border-t-2 sm:border-l-0", line(stop))} />
          )}
          <StopDot stop={stop} />
          <div className={cx("min-w-0 text-sm", across && "sm:mt-2.5")}>
            <p className="font-semibold text-ink">{title}</p>
            <p className="wrap-anywhere text-ink-2">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

"use client";

import { useBrowserZone, zoneLabel } from "./zone";

/** A time in the reader's own zone (`zone` until the browser says), or in the one they chose (`shown`): a long day, and from when to when. */
export function SlotTime({ start, end, zone: fallback, shown }: { start: string; end: string; zone: string; shown?: string }) {
  const own = useBrowserZone(fallback);
  const zone = shown ?? own;
  const day = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", month: "long", day: "numeric" }).format(new Date(start));
  const time = (at: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
  return (
    <span>
      <span className="font-semibold text-ink">
        {day}, {time(start)} to {time(end)}
      </span>{" "}
      <span className="text-muted">({zoneLabel(zone)})</span>
    </span>
  );
}

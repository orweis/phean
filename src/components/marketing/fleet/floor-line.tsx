"use client";

import type { CSSProperties } from "react";

import { cx } from "@/lib/cx";

import { STAGES, TASK } from "./story";
import { usePlayOnce } from "./use-play-once";

/**
 * One task crossing the floor. Each station lights as the task reaches it and says, in the words of the
 * task's own log, what happened there. It plays once (`.line` in site.css) and stands finished after.
 */
export function FloorLine() {
  const scene = usePlayOnce<HTMLDivElement>();
  return (
    <div ref={scene} className="line">
      <p className="text-md text-ink-2">
        The task: <span className="font-semibold text-ink">{TASK}</span>
      </p>
      <ol aria-label={`What happens to “${TASK}”`} className="line-stations">
        {STAGES.map(({ key, label, time, who, line }, index) => (
          <li key={key} data-stage={key} style={{ "--i": index } as CSSProperties} className="line-station">
            <span aria-hidden className={cx("line-lamp", key === "done" && "line-lamp-done", key === "decided" && "line-lamp-you")} />
            <div className="max-lg:flex max-lg:items-baseline max-lg:justify-between max-lg:gap-3">
              <h3 className="font-display text-xl font-bold tracking-title text-ink">{label}</h3>
              <p className="text-sm text-ink-2 lg:mt-1.5">
                <time className="figure">{time}</time> {who}
              </p>
            </div>
            <p className="mt-1 text-md text-ink">{line}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

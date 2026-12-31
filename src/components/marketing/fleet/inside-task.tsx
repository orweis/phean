import type { CSSProperties, ReactNode } from "react";

import { cx } from "@/lib/cx";

import { Art } from "../art";
import { TASK } from "./story";

/** What an opened task carries, in the order the screen shows it, and where: how far down, wide and on a phone. */
export const PARTS = [
  { key: "goal", label: "What it’s for", value: "Launch the public API", down: "13.6%", phone: "18%" },
  { key: "holder", label: "Who holds it", value: "Builder agent, and nobody else", down: "9.8%", phone: "22.4%", right: true },
  { key: "source", label: "Where it came from", value: "Issue 482, one click away", down: "53.9%", phone: "35.8%" },
  { key: "session", label: "Where to pick it up", value: "The agent’s own session", down: "77.9%", phone: "67.2%" },
  { key: "decided", label: "What was decided", value: "A few first, and the agent has it", down: "92.1%", phone: "85.8%" },
] as const;

function Pin({ children }: { children: number }) {
  return <span className="flex size-7 items-center justify-center rounded-full bg-signal font-display text-sm font-bold text-on-signal shadow-raised">{children}</span>;
}

/** One task, opened: the app's own page, with a numbered pin at each thing it carries. */
export function InsideTask({ heading }: { heading: ReactNode }) {
  return (
    <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.75fr)]">
      <div className="max-lg:contents lg:sticky lg:top-24 lg:self-start">
        <div className="max-lg:mb-2">{heading}</div>
        <dl aria-label={`Inside “${TASK}”`} className="grid gap-y-1 max-lg:order-2 lg:mt-6 sm:max-lg:grid-cols-2 sm:max-lg:gap-x-8">
          {PARTS.map(({ key, label, value }, index) => (
            <div key={key} data-part={key} className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-4 py-3">
              <span aria-hidden className="row-span-2 pt-0.5">
                <Pin>{index + 1}</Pin>
              </span>
              <dt className="text-sm text-ink-2">{label}</dt>
              <dd className="col-start-2 font-display text-lg leading-snug font-bold tracking-title text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="screen-stage">
        <div className="relative">
          <div className="screen-frame">
            <Art id="screen-task-light" sizes="(min-width: 1280px) 44rem, 86vw" className="art-light h-auto w-full max-sm:hidden" />
            <Art id="screen-task-dark" sizes="(min-width: 1280px) 44rem, 86vw" className="art-dark h-auto w-full max-sm:hidden" />
            <Art id="screen-task-phone-light" sizes="86vw" className="art-light h-auto w-full sm:hidden" />
            <Art id="screen-task-phone-dark" sizes="86vw" className="art-dark h-auto w-full sm:hidden" />
          </div>
          {PARTS.map((part, index) => (
            <span
              key={part.key}
              aria-hidden
              style={{ "--down": part.down, "--phone": part.phone } as CSSProperties}
              className={cx(
                "absolute top-(--phone) -translate-y-1/2 sm:top-(--down)",
                "right" in part ? "right-[6%] translate-x-1/2 sm:right-auto sm:left-[38%]" : "left-0 -translate-x-2/3 sm:-translate-x-1/2",
              )}
            >
              <Pin>{index + 1}</Pin>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

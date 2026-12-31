"use client";

import { Flag, ListOrdered } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cx";

import { GOAL, GUIDANCE, PLAN, type PlannedKey } from "./story";

/**
 * A goal, planned by one agent and worked by the others. The visitor says what matters most, and the plan
 * changes under their hand: each task slides to its new place, and the planner says why.
 */
export function GoalPlan() {
  const [said, setSaid] = useState(0);
  const [asked, setAsked] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const was = useRef(new Map<string, number>());
  const guidance = GUIDANCE[said]!;

  // Each row starts from where it stood and slides to where it stands now.
  useLayoutEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const row of list.current?.children ?? []) {
      const key = (row as HTMLElement).dataset.task!;
      const top = (row as HTMLElement).offsetTop;
      const moved = (was.current.get(key) ?? top) - top;
      if (moved && !still) row.animate({ transform: [`translateY(${moved}px)`, "none"] }, { duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
      was.current.set(key, top);
    }
  }, [said]);

  return (
    <div className="desk-card" data-goal>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-rule px-5 py-4 sm:px-7">
        <p className="flex items-center gap-2.5 font-display text-xl font-bold tracking-title text-ink">
          <Flag aria-hidden className="size-5 text-accent-ink" />
          {GOAL.name}
        </p>
        <p className="text-sm text-ink-2">{GOAL.status}</p>
      </div>

      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <div className="px-5 pt-5 pb-1 sm:px-7 md:border-r md:border-rule md:pb-7">
          <h3 id="goal-guidance" className="font-display text-2xl leading-tight font-bold tracking-title text-ink">
            What matters most?
          </h3>
          <div role="group" aria-labelledby="goal-guidance" className="mt-4 grid gap-3">
            {GUIDANCE.map(({ label }, index) => (
              <Button
                key={label}
                variant={index === said ? "primary" : "secondary"}
                size="lg"
                aria-pressed={index === said}
                onClick={() => {
                  setSaid(index);
                  setAsked(true);
                }}
                className="w-full"
                data-cta="goal_guidance"
                data-cta-location="section:goals"
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <div className="px-5 pt-5 pb-5 sm:px-7 sm:pb-7">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink-2">
            <ListOrdered aria-hidden className="size-4" /> Next up
          </h3>
          <ol ref={list} className="relative mt-3 grid gap-2">
            {guidance.order.map((key: PlannedKey, index) => (
              <li key={key} data-task={key} className={cx("flex items-center gap-3.5 rounded-xl px-3.5 py-2.5", index === 0 ? "bg-accent-tint" : "bg-fill")}>
                <span aria-hidden className="w-4 shrink-0 text-center font-display text-lg font-bold text-ink">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-md leading-snug font-semibold text-ink">{PLAN[key].task}</span>
                  <span className="block text-sm text-ink-2">{PLAN[key].agent}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <p role={asked ? "status" : undefined} className="min-h-12 border-t border-rule px-5 py-3.5 text-md text-ink-2 sm:px-7">
        <span className="font-semibold text-ink">Planner agent:</span> {guidance.why}
      </p>
    </div>
  );
}

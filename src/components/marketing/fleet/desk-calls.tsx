"use client";

import { Bot, Check, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cx";

import { QUEUE } from "./story";

/**
 * The desk, for real: three questions wait, the visitor answers each, and the agent that asked goes
 * back to work. An ember stands for each question still waiting; the last answer leaves the desk clear.
 */
export function DeskCalls() {
  const [answers, setAnswers] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const call = QUEUE[answers.length];
  const last = QUEUE[answers.length - 1];

  // The answered question leaves with the button that had the focus, so the next one's heading takes it.
  useEffect(() => {
    if (moved.current) heading.current?.focus({ preventScroll: true });
  }, [answers.length]);

  const answer = (label: string) => {
    moved.current = true;
    setAnswers((given) => [...given, label]);
  };
  const waiting = QUEUE.length - answers.length;

  return (
    <div className="desk-card" data-desk>
      <div className="flex items-center justify-between gap-4 px-5 pt-4 sm:px-7 sm:pt-5">
        <p className="text-sm font-semibold text-ink-2">{waiting > 0 ? `${waiting} waiting on you` : "Nothing waiting on you"}</p>
        <span aria-hidden className="flex gap-2">
          {QUEUE.map(({ key }, index) => (
            <span key={key} className={cx("desk-lamp", index >= answers.length && "desk-lamp-lit")} />
          ))}
        </span>
      </div>

      <div key={answers.length} className="desk-call px-5 pt-5 pb-5 sm:px-7 sm:pb-7">
        {call ? (
          <>
            <p className="flex items-center gap-2 text-sm text-ink-2">
              <Bot aria-hidden className="size-4 shrink-0" />
              <span>
                <span className="font-semibold text-ink">{call.agent}</span> asks, on “{call.task}”
              </span>
            </p>
            <h3 ref={heading} tabIndex={-1} className="mt-3 font-display text-[clamp(1.5rem,2.6vw,2.125rem)] leading-tight font-bold tracking-title text-ink outline-none">
              {call.question}
            </h3>
            <div role="group" aria-label={call.question} className="mt-5 grid gap-3 sm:grid-cols-2">
              {call.options.map(({ label, recommended }) => (
                <Button key={label} variant={recommended ? "signal" : "secondary"} size="lg" onClick={() => answer(label)} className="w-full" data-cta={`desk_answer_${call.key}`} data-cta-location="section:decisions">
                  {label}
                </Button>
              ))}
            </div>
            <p className="mt-5 text-md text-ink-2">
              <span className="font-semibold text-ink">Recommends {call.options.find(({ recommended }) => recommended)!.label}.</span> {call.reason}
            </p>
          </>
        ) : (
          <>
            <h3 ref={heading} tabIndex={-1} className="font-display text-[clamp(1.5rem,2.6vw,2.125rem)] leading-tight font-bold tracking-title text-ink outline-none">
              Your desk is clear.
            </h3>
            <ul className="mt-4 space-y-2.5">
              {QUEUE.map(({ key, agent, question }, index) => (
                <li key={key} className="flex gap-2.5 text-md text-ink-2">
                  <Check aria-hidden className="mt-1 size-4 shrink-0 text-arrive-ink" />
                  <span>
                    {question} <span className="font-semibold text-ink">{answers[index]}.</span> <span className="sr-only">{agent} has it.</span>
                  </span>
                </li>
              ))}
            </ul>
            <Button variant="secondary" size="lg" className="mt-6" onClick={() => setAnswers([])}>
              <RotateCcw aria-hidden /> Ask me again
            </Button>
          </>
        )}
      </div>

      <p role="status" className="flex min-h-12 items-center gap-2 border-t border-rule px-5 py-3 text-sm text-ink-2 sm:px-7">
        {last ? (
          <>
            <Check aria-hidden className="size-4 shrink-0 text-arrive-ink" />
            {last.agent} has your answer and is back at work.
          </>
        ) : (
          "Pick one. The agent carries on."
        )}
      </p>
    </div>
  );
}

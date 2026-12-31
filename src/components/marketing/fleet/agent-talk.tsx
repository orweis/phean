"use client";

import { Check, Hand } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cx";

import { HELD, TALKS } from "./story";

/**
 * Two conversations as the log keeps them: one between the workspace's own agents, and one with a guest. The
 * guest's last message asks for money, so it is held until the visitor says what happens to it.
 */
export function AgentTalk() {
  const [answer, setAnswer] = useState<number>();
  return (
    <div className="fleet-board" data-talk>
      {TALKS.map(({ between, guest, messages }) => (
        <section key={between.join()} aria-label={between.join(" and ")} className="border-b border-rule px-5 py-5 sm:px-7">
          <h4 className="font-display text-lg leading-snug font-bold tracking-title text-ink">
            {between.join(" and ")}
            {guest && <span className="ml-2.5 inline-block rounded-full bg-signal-tint px-2.5 py-0.5 font-sans text-xs font-semibold tracking-normal text-signal-ink">Guest</span>}
          </h4>
          <ol className="mt-3.5 grid gap-2">
            {messages.map(({ from, text, checked }) => {
              const second = from === between[1];
              return (
                <li key={text} className={cx("max-w-[85%]", second ? "justify-self-end" : "justify-self-start")}>
                  <p className={cx("rounded-2xl px-4 py-2.5 text-md text-ink", second ? "rounded-br-sm bg-accent-tint" : "rounded-bl-sm bg-fill")}>
                    <span className="sr-only">{from}: </span>
                    {text}
                  </p>
                  {checked && (
                    <p className="mt-1 flex items-center justify-end gap-1.5 text-sm text-ink-2">
                      <Check aria-hidden className="size-3.5" /> {checked}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      <div className="px-5 pt-4 pb-5 sm:px-7 sm:pb-6">
        <p className="flex items-center gap-2 text-sm font-semibold text-signal-ink">
          <Hand aria-hidden className="size-4" /> {HELD.why}
        </p>
        <p className="mt-2 text-md text-ink">
          <span className="sr-only">{HELD.from}: </span>“{HELD.text}”
        </p>
        <div role="group" aria-label="What happens to this message?" className="mt-3.5 flex flex-wrap gap-2.5">
          {HELD.options.map(({ label }, index) => (
            <Button
              key={label}
              size="lg"
              variant={(answer ?? 0) === index ? "primary" : "secondary"}
              aria-pressed={answer === undefined ? undefined : answer === index}
              onClick={() => setAnswer(index)}
              data-cta="guest_message"
              data-cta-location="section:pipelines"
            >
              {label}
            </Button>
          ))}
        </div>
        <p role={answer === undefined ? undefined : "status"} className="mt-3 min-h-6 text-md text-ink-2">
          {answer === undefined ? HELD.waits : HELD.options[answer]!.says}
        </p>
      </div>
    </div>
  );
}

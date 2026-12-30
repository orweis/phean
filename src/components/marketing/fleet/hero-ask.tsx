"use client";

import { Bot, Check } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { CALLS } from "./story";

const call = CALLS[0]!;

/** What the ember brings to the desk: one question, answered right there. Answering it cools the ember. */
export function HeroAsk() {
  const [answer, setAnswer] = useState<string>();
  return (
    <div className="hero-ask" data-answered={answer ? "" : undefined}>
      <p className="flex items-center gap-2 text-sm text-ink-2">
        <Bot aria-hidden className="size-4 shrink-0" />
        <span>
          <span className="font-semibold text-ink">{call.agent}</span> asks
        </span>
      </p>
      <p id="hero-ask" className="mt-1.5 font-display text-[1.0625rem] leading-tight sm:text-lg sm:whitespace-nowrap font-bold tracking-title text-ink">
        {call.question}
      </p>
      <div role="group" aria-labelledby="hero-ask" className="mt-3.5 grid grid-cols-2 gap-2.5">
        {call.options.map(({ label, recommended }) => (
          <Button key={label} size="touch" glass variant={(answer ? answer === label : recommended) ? "signal" : "secondary"} aria-pressed={answer === label} onClick={() => setAnswer(label)} className="w-full" data-cta="hero_answer" data-cta-location="hero">
            {answer === label && <Check aria-hidden />}
            {label}
          </Button>
        ))}
      </div>
      <p role="status" className="mt-3 text-sm text-ink-2">
        {answer ? `${call.agent} is back at work.` : `Its advice: ${call.options[0]!.label.toLowerCase()}.`}
      </p>
    </div>
  );
}

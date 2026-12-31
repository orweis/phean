"use client";

import { Bot, Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { HERO_CALLS } from "./story";

/** The answer's way back down the line, then the next question sets off (`hero-*` in site.css). */
const BACK_DOWN = 3900;

/**
 * The hero at work. A question rides the line up to the desk and opens there. Answering it closes it: the
 * answer rolls back down, every agent it passes jumps with its arms up, the one who asked catches it and
 * says what happens now, and the next question sets off. It waits for the visitor each time. The server sends it finished: the first
 * question open at the desk. With reduced motion the next question is simply there.
 */
export function HeroStage({ children, ember, sender }: { children: ReactNode; ember: ReactNode; sender: ReactNode }) {
  const [round, setRound] = useState(0);
  const [reply, setReply] = useState<{ agent: string; label: string; text: string }>();
  const [closing, setClosing] = useState(false);
  const works = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const call = HERO_CALLS[round % HERO_CALLS.length]!;

  useEffect(() => () => clearTimeout(timer.current), []);

  // Someone who answered with the keyboard is taken to the next question, not dropped at the top of the page.
  useEffect(() => {
    if (!held.current) return;
    held.current = false;
    if (document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  }, [round]);

  function next() {
    setClosing(false);
    setRound((current) => current + 1);
  }

  function answer(label: string, text: string) {
    if (closing) return;
    held.current = true;
    setReply({ agent: call.agent, label, text });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return next();
    setClosing(true);
    timer.current = setTimeout(next, BACK_DOWN);
  }

  return (
    <>
      <div ref={works} className="hero-works" data-closing={closing ? "" : undefined} data-again={round > 0 ? "" : undefined}>
        {children}
        <span key={`${round}${closing}`} aria-hidden className="hero-stone">
          <span className="hero-stone-glow" />
          {ember}
        </span>
        {sender}
        <p role="status" className="hero-reply" data-said={reply ? "" : undefined}>
          {reply && (
            <>
              <span className="sr-only">{reply.agent}: </span>
              {reply.text}
            </>
          )}
        </p>
      </div>
      <div
        key={round}
        ref={card}
        tabIndex={-1}
        role="group"
        aria-labelledby="hero-ask"
        className="hero-ask"
        data-closing={closing ? "" : undefined}
        data-again={round > 0 ? "" : undefined}
        inert={closing}
      >
        <p className="flex items-center gap-2 text-sm text-ink-2">
          <Bot aria-hidden className="size-4 shrink-0" />
          <span>
            <span className="font-semibold text-ink">{call.agent}</span> recommends: {call.options[0].label}
          </span>
        </p>
        <p id="hero-ask" className="mt-1.5 font-display text-[1.0625rem] leading-tight font-bold tracking-title text-ink sm:text-lg sm:whitespace-nowrap">
          {call.question}
        </p>
        <div className="mt-3.5 grid grid-cols-2 gap-2.5">
          {call.options.map(({ label, reply: text }, index) => (
            <Button
              key={label}
              size="touch"
              glass
              variant={index === 0 ? "signal" : "secondary"}
              onClick={() => answer(label, text)}
              className="w-full"
              data-cta="hero_answer"
              data-cta-location="hero"
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {/* Where the question was: that the answer was taken. The status line in the picture says it aloud. */}
      {closing && reply && (
        <p aria-hidden className="hero-receipt">
          <Check className="size-4 shrink-0 text-arrive-ink" />
          <span>
            <b className="font-semibold">{reply.label}.</b> {reply.agent} has your answer.
          </span>
        </p>
      )}
    </>
  );
}

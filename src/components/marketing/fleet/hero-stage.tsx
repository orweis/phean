"use client";

import { Bot } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { CREW_PHONE, CREW_WIDE, type Spot } from "./hero-crew";
import { HERO_CALLS } from "./story";

/** The answer's way back down the line, then the next question sets off (`hero-*` in site.css). */
const BACK_DOWN = 3400;

const spot = ([left, top, width, height]: Spot) => ({ "--x": left, "--y": top, "--w": width, "--h": height }) as CSSProperties;

/** The cheering twin of the picture on show (day or night, wide or phone), in the one size it comes in. */
function cheerFor(stage: HTMLElement) {
  const shown = [...stage.querySelectorAll<HTMLImageElement>("img.hero-picture")].find((picture) => picture.offsetWidth > 0)?.dataset.art;
  return shown && `/marketing/${shown}-cheer-${shown.includes("phone") ? 1170 : 2000}.avif`;
}

/**
 * The hero at work. A question rides the line up to the desk and opens there. Answering it closes it: the
 * answer rolls back down, every agent it passes throws its arms up, the one who asked says what happens now, and the
 * next question sets off. It waits for the visitor each time. The server sends it finished: the first
 * question open at the desk. With reduced motion the next question is simply there.
 */
export function HeroStage({ children, ember }: { children: ReactNode; ember: ReactNode }) {
  const [round, setRound] = useState(0);
  const [reply, setReply] = useState<{ agent: string; text: string }>();
  const [closing, setClosing] = useState(false);
  const works = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const call = HERO_CALLS[round % HERO_CALLS.length]!;


  // The cheer is fetched while the first question is on its way up; and again if the appearance has changed since.
  function warm() {
    const cheer = cheerFor(works.current!);
    if (cheer) new Image().src = cheer;
  }

  useEffect(() => {
    timer.current = setTimeout(warm, 2500);
    return () => clearTimeout(timer.current);
  }, []);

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

  function answer(text: string) {
    if (closing) return;
    held.current = true;
    setReply({ agent: call.agent, text });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return next();
    const cheer = cheerFor(works.current!);
    if (cheer) works.current!.style.setProperty("--cheer", `url("${cheer}")`);
    setClosing(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(next, BACK_DOWN);
  }

  return (
    <>
      <div ref={works} className="hero-works" data-closing={closing ? "" : undefined} data-again={round > 0 ? "" : undefined}>
        {children}
        {closing && (
          <span aria-hidden>
            {CREW_WIDE.map((at, index) => (
              <span key={index} className="hero-cheer max-md:hidden" style={spot(at)} />
            ))}
            {CREW_PHONE.map((at, index) => (
              <span key={index} className="hero-cheer md:hidden" style={spot(at)} />
            ))}
          </span>
        )}
        <span key={`${round}${closing}`} aria-hidden className="hero-ember">
          {ember}
        </span>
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
        onPointerEnter={warm}
        onFocus={warm}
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
            <Button key={label} size="touch" glass variant={index === 0 ? "signal" : "secondary"} onClick={() => answer(text)} className="w-full" data-cta="hero_answer" data-cta-location="hero">
              {label}
            </Button>
          ))}
        </div>
      </div>
    </>
  );
}

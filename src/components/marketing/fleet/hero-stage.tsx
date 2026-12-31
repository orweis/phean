"use client";

import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { FIRST, LINE, turnStyle, type Turn } from "./hero-turn";
import { changeJobs } from "./hero-work";
import { HERO_CALLS } from "./story";
import { teleport } from "./teleport";

/** The stone gone, the cheer down the line and what the agent says back, then the next one (`hero-*` in site.css). */
const SEEN_OFF = 3000;

/** Now and then someone at the belts takes up another job. */
const CHANGE = 1800;

const cutNow = () => (matchMedia("(min-width: 48rem)").matches ? "wide" : "phone");

/** The next one to bring a stone: anyone but the last, whose words and stone would not cover the hero's own. */
function pick(works: HTMLElement, last: Turn): Turn {
  const cut = cutNow();
  const box = works.getBoundingClientRect();
  const words = [...(works.parentElement?.querySelectorAll("h1, h1 ~ *") ?? [])].map((element) => element.getBoundingClientRect());
  const seats = LINE[cut].flatMap(({ x, y, height }, seat) => {
    const unit = box.width / 100;
    const [left, top, right] = [box.left + (x - height * 0.4) * unit, box.top + (y - height * 1.5) * unit - 24, box.left + x * unit + 208];
    const covers = words.some((word) => word.right > left && word.left < right && word.bottom > top);
    return covers || seat === last[cut] ? [] : [seat];
  });
  if (last.by !== "foot") seats.push(-1);
  const seat = seats[Math.floor(Math.random() * seats.length)] ?? -1;
  return seat < 0 ? FIRST : { by: "line", wide: seat % LINE.wide.length, phone: seat % LINE.phone.length };
}

/**
 * The hero at work. An agent brings a glowing stone to the belt, the belt runs it up to the desk, and it opens
 * there as a question. Answering closes it: the stone comes apart into light, the line cheers, the one who
 * asked says what happens now, and someone else brings the next. Left alone for five seconds, it goes with what
 * the agent recommends (`.hero-soon`), and so plays on. The server sends it finished: the first question open at the desk. With reduced motion the next question is simply there.
 */
export function HeroStage({ children, ember, sender }: { children: ReactNode; ember: ReactNode; sender: ReactNode }) {
  const [round, setRound] = useState(0);
  const [turn, setTurn] = useState<Turn>(FIRST);
  const [reply, setReply] = useState<{ agent: string; label: string; text: string }>();
  const [aloud, setAloud] = useState(true);
  const [rest, setRest] = useState(false);
  const [following, setFollowing] = useState<Turn>();
  const works = useRef<HTMLDivElement>(null);
  const stone = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const soon = useRef<HTMLSpanElement>(null);
  const stop = useRef<() => void>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const call = HERO_CALLS[round % HERO_CALLS.length]!;
  const closing = following !== undefined;

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      stop.current?.();
    },
    [],
  );

  // Nobody moves while nobody can see them.
  useEffect(() => {
    const hero = works.current;
    if (!hero) return;
    const observer = new IntersectionObserver(([entry]) => hero.toggleAttribute("data-away", !entry?.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (closing || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const beat = setInterval(() => {
      if (document.hidden || works.current?.hasAttribute("data-away") || document.documentElement.hasAttribute("data-paused")) return;
      changeJobs(rest);
    }, CHANGE);
    return () => clearInterval(beat);
  }, [closing, rest]);

  // The crew is the server's, so whoever has the turn is marked rather than drawn again.
  useLayoutEffect(() => {
    const seat = LINE[cutNow()][turn[cutNow()]]?.x;
    for (const agent of works.current?.querySelectorAll("[data-seat]") ?? []) {
      agent.toggleAttribute("data-brings", turn.by === "line" && agent.getAttribute("data-seat") === String(seat));
    }
  }, [turn]);

  // Someone who answered with the keyboard is taken to the next question, not dropped at the top of the page.
  useEffect(() => {
    if (!held.current) return;
    held.current = false;
    if (document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  }, [round]);

  function next(who: Turn) {
    stop.current?.();
    setFollowing(undefined);
    setTurn(who);
    setRound((current) => current + 1);
  }

  /** Whoever is about to answer gets the whole five seconds again. */
  function stay() {
    for (const animation of soon.current?.getAnimations() ?? []) if (rest) animation.currentTime = animation.effect?.getTiming().delay ?? 0;
  }

  function answer(label: string, text: string, byHand = true) {
    if (closing || !works.current) return;
    held.current = byHand;
    setAloud(byHand);
    setRest(false);
    setReply({ agent: call.agent, label, text });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return next(FIRST);
    const who = pick(works.current, turn);
    setFollowing(who);
    if (stone.current) {
      stop.current = teleport(stone.current, { wait: 120, last: 1150 });
      if (!stop.current) stone.current.dataset.gone = "soft";
    }
    timer.current = setTimeout(() => next(who), SEEN_OFF);
  }

  const style = { ...turnStyle(turn, "wide"), ...turnStyle(turn, "phone") };
  return (
    <>
      <div ref={works} className="hero-turn hero-works" style={style} data-by={turn.by} data-next={following?.by} data-closing={closing ? "" : undefined} data-rest={rest ? "" : undefined}>
        {children}
        <span className="hero-stone-room" aria-hidden>
          <span key={`shade-${round}`} className="hero-stone-shade" />
          <span ref={stone} key={round} className="hero-stone">
            <span className="hero-stone-glow" />
            {ember}
          </span>
          {/* The answer goes back down the belt to whoever asked. */}
          {closing && Array.from({ length: 14 }, (_, index) => <span key={index} className="hero-spark" data-first={index === 0 ? "" : undefined} style={{ "--n": index } as CSSProperties} />)}
          {closing && <span className="hero-arrived" />}
        </span>
        {sender}
        {/* Read out only to someone who answered. */}
        <p role={aloud ? "status" : undefined} aria-hidden={!aloud || undefined} className="hero-reply" data-said={reply ? "" : undefined}>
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
        className="hero-turn hero-ask"
        style={style}
        data-by={turn.by}
        data-closing={closing ? "" : undefined}
        inert={closing}
        onPointerMove={stay}
      >
        <p className="flex items-center gap-2 text-sm text-ink-2 max-md:text-xs">
          <span aria-hidden className="-my-0.5 size-5 shrink-0">
            {ember}
          </span>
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
              {index === 0 && <span ref={soon} aria-hidden className="hero-soon" onAnimationStart={() => setRest(true)} onAnimationEnd={() => answer(label, text, false)} />}
            </Button>
          ))}
        </div>
      </div>
      {/* Where the question was: that the answer was taken. The status line in the picture says it aloud. */}
      {closing && reply && (
        <p aria-hidden className="hero-receipt">
          <Check className="size-4 shrink-0 text-arrive-ink" />
          <span className="grid justify-items-start *:[grid-area:1/1]">
            <span className="hero-taken">
              <b className="font-semibold">{reply.label}.</b> {reply.agent} has {aloud ? "your" : "its"} answer.
            </span>
            <span className="hero-told md:hidden">
              <b className="font-semibold">{reply.agent}:</b> {reply.text}
            </span>
          </span>
        </p>
      )}
    </>
  );
}

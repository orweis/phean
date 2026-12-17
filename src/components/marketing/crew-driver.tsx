"use client";

import { useEffect, useRef } from "react";

import { crewPose, CYCLE } from "./crew-pose";

/** How quickly the crew follows the scroll (seconds), and the fastest it can go (cqw a second). */
const LAG = 0.12;
const TOP_SPEED = 60;

/** Walking by themselves, off over the top or in from below (cqw a second), and the empty hill between (ms). */
const WALK = 30;
const GAP = 600;
/** How far the page comes back down before a crew has been left behind by it (cqw). */
const PASSED = 2;

/**
 * Pushing by moving the mouse (`climb="pointer"`): how far a pixel of movement moves them (cqw), the
 * most one move counts for (px), how far ahead of them the push may run (cqw), and how fast they go
 * at most (cqw a second), so a flick of the mouse is a step and not a sprint.
 */
const NUDGE = 0.007;
const FLICK = 40;
const AHEAD = 3.5;
const PACE = 5;

/** How long after the last scroll they plant both feet (ms), and the rhythm of the strain after that (s). */
const SETTLE = 180;
const BREATH = 4.6;

/** Holding a boulder on a hill: they gain an inch, slowly, and it slips back on them. */
function struggle(time: number) {
  const t = (time / BREATH) % 1;
  const ease = (v: number) => v * v * (3 - 2 * v);
  if (t < 0.8) return 0.32 * ease(t / 0.8);
  if (t < 0.86) return 0.32 - 0.5 * ease((t - 0.8) / 0.06);
  return -0.18 + 0.18 * ease((t - 0.86) / 0.14);
}

/** How far up its climb the page's scroll has brought this hill, from 0 to 1, as it comes up the screen. */
function progress(hill: HTMLElement) {
  const view = window.innerHeight;
  const { top, height } = hill.getBoundingClientRect();
  const middle = top + window.scrollY + height * 0.62;
  const start = Math.max(0, middle - view * 0.95);
  const end = Math.max(start + 200, middle - view * 0.3);
  return Math.min(1, Math.max(0, (window.scrollY - start) / (end - start)));
}

/** The distances at which the crew is wholly out of sight: below the left edge of the screen, and past the right. */
function wings(hill: HTMLElement, crew: HTMLElement) {
  const { left, width } = hill.getBoundingClientRect();
  const start = crew.offsetLeft / width;
  const uphill = Math.cos(14.81 * (Math.PI / 180));
  const at = (screen: number, beyond: number) => ((((screen - left) / width - start) * 100) / uphill) + beyond;
  // Past the right edge of the screen, or of the sign-in panel that clips a pointer hill.
  const panel = hill.dataset.climb === "pointer" ? hill.parentElement?.getBoundingClientRect().right : undefined;
  const edge = Math.min(document.documentElement.clientWidth, panel ?? Infinity);
  return { below: at(0, -12), beyond: at(edge, 46) };
}

/**
 * Moves the crew of the hill it is in: the visitor's scrolling down is what pushes the boulder up.
 * Nobody rolls it back: when the page goes back up, this crew walks on over the top and out of sight,
 * and a moment later the next one comes in from below. Between scrolls they hold it there, straining a little, unless the page's animations are
 * paused. With less motion asked for they have simply arrived. It works only while the hill is on
 * screen.
 */
export function CrewDriver() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const hill = marker.current?.closest<HTMLElement>(".hill");
    const crew = hill?.querySelector<HTMLElement>(".crew");
    if (!hill || !crew) return;
    const parts = new Map([...crew.querySelectorAll<HTMLElement>("[data-part]")].map((part) => [part.dataset.part!, part]));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const holds = hill.dataset.climb === "hold";
    // A mouse or pen moves them; where there is none to hover with, they hold the boulder as before.
    const follows = hill.dataset.climb === "pointer" && window.matchMedia("(any-hover: hover)").matches;
    let pushed = 0;
    let travel = 0;
    let distance: number | null = null;
    let act: "push" | "leave" | "away" | "arrive" = "push";
    let gone = 0;
    let clock = 0;
    let before = 0;
    let frame = 0;
    let seen = false;
    let asked = 0;
    let since = 0;
    let effort = 0;
    let rest = 0;

    const draw = (strain: number, drive: number) => {
      for (const { id, transform } of crewPose(distance ?? 0, strain, drive).parts) parts.get(id)!.style.transform = transform;
      hill.dataset.pushed = (distance ?? 0).toFixed(2);
    };
    const tick = (now: number) => {
      // A frame's time is when it began, which can be just before `wake` asked for it.
      const dt = Math.min(0.05, Math.max(0, now - before) / 1000);
      before = now;
      travel = parseFloat(getComputedStyle(crew).getPropertyValue("--travel"));
      const paused = document.documentElement.hasAttribute("data-paused");
      let goal = still.matches ? travel : follows ? pushed : holds || hill.dataset.climb === "pointer" ? 0 : travel * progress(hill);
      if (Math.abs(goal - asked) > 0.01) since = now;
      asked = goal;
      // Nobody stops with a foot in the air.
      // Pushed along by the mouse, they finish the step they are on rather than stop short of it.
      if (now - since > SETTLE) goal = ((follows && !still.matches ? Math.ceil(goal / (CYCLE / 2) - 0.01) : Math.round(goal / (CYCLE / 2))) * CYCLE) / 2;
      if (distance === null || still.matches) {
        distance = goal;
        act = "push";
      }
      if ((act === "push" || act === "arrive") && goal < distance - PASSED && !paused) act = "leave";
      // At the top they go on over it, and the next crew starts again from the bottom.
      if (follows && !still.matches && act === "push" && distance >= travel - 0.01 && !paused) act = "leave";
      if (act === "leave" || act === "away") {
        const { below, beyond } = wings(hill, crew);
        if (act === "leave" && distance >= beyond) {
          act = "away";
          gone = now;
        }
        if (act === "away" && now - gone > GAP) {
          act = "arrive";
          distance = below;
          pushed = 0;
        } else goal = beyond;
      }
      // They only ever go up.
      goal = Math.max(goal, distance);
      const alone = act !== "push";
      const step = (goal - distance) * (1 - Math.exp(-dt / LAG));
      distance += Math.min(step, (alone ? WALK : follows ? PACE : TOP_SPEED) * dt);
      if (goal - distance < 0.005) distance = goal;
      if (act === "arrive" && goal - distance < 1) act = "push";
      hill.dataset.crew = act;
      const speed = dt ? step / dt : 0;
      const blend = 1 - Math.exp(-dt / 0.2);
      effort += (Math.min(1, speed / 14) - effort) * blend;
      // The strain of holding comes in once they stand, from its beginning, and goes as they set off.
      const standing = distance === goal && now - since > SETTLE;
      if (rest < 0.01) clock = 0;
      rest += ((standing ? 1 : 0) - rest) * blend;
      if (!paused) clock += dt;
      draw(still.matches ? 0 : rest * struggle(clock), still.matches ? 0 : effort);
      frame = seen && !still.matches ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      if (frame) return;
      before = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const watch = new IntersectionObserver(([entry]) => {
      seen = entry!.isIntersecting;
      if (seen) wake();
      else distance = null;
    });
    // Each move of the mouse anywhere on the page pushes a little, never more than a step ahead of them.
    const nudge = (event: PointerEvent) => {
      if (event.pointerType === "touch" || act !== "push" || distance === null || document.documentElement.hasAttribute("data-paused")) return;
      const moved = Math.min(FLICK, Math.hypot(event.movementX, event.movementY));
      pushed = Math.min(travel, Math.max(pushed, distance) + moved * NUDGE, distance + AHEAD);
      wake();
    };
    if (follows) window.addEventListener("pointermove", nudge, { passive: true });
    watch.observe(hill);
    still.addEventListener("change", wake);
    return () => {
      window.removeEventListener("pointermove", nudge);
      watch.disconnect();
      still.removeEventListener("change", wake);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <span ref={marker} hidden />;
}

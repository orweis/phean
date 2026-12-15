"use client";

import { useEffect, useRef } from "react";

import { crewPose, CYCLE } from "./crew-pose";

/** How quickly the crew catches up with the scroll (seconds), and the fastest it can waddle (cqw a second). */
const LAG = 0.24;
const TOP_SPEED = 24;

/** How long after the last scroll they plant both feet (ms), and the rhythm of the strain after that (s). */
const SETTLE = 220;
const BREATH = 4.6;

/** Holding a boulder on a hill: they gain an inch, slowly, and it slips back on them. */
function struggle(time: number) {
  const t = (time / BREATH) % 1;
  const ease = (v: number) => v * v * (3 - 2 * v);
  if (t < 0.8) return 0.4 * ease(t / 0.8);
  if (t < 0.86) return 0.4 - 0.6 * ease((t - 0.8) / 0.06);
  return -0.2 + 0.2 * ease((t - 0.86) / 0.14);
}

/**
 * How far up its climb the page's scroll has brought this hill, from 0 to 1. Where its section holds
 * still (`.climb-track`), that is how far through the hold; elsewhere, how far the hill has come up
 * the screen.
 */
function progress(hill: HTMLElement) {
  const view = window.innerHeight;
  const track = hill.closest<HTMLElement>(".climb-track");
  const stage = track?.firstElementChild as HTMLElement | null | undefined;
  let start: number;
  let end: number;
  if (track && stage && getComputedStyle(stage).position === "sticky") {
    const top = track.getBoundingClientRect().top + window.scrollY - parseFloat(getComputedStyle(stage).top || "0");
    start = Math.max(0, top);
    end = top + (track.offsetHeight - stage.offsetHeight) * 0.94;
  } else {
    const { top, height } = hill.getBoundingClientRect();
    const middle = top + window.scrollY + height * 0.62;
    start = Math.max(0, middle - view * 0.95);
    end = Math.max(start + 200, middle - view * 0.4);
  }
  return Math.min(1, Math.max(0, (window.scrollY - start) / (end - start)));
}

/**
 * Moves the crew of the hill it is in: the visitor's scrolling is what pushes the boulder up, and back
 * down. Between scrolls they hold it there, straining a little, unless the page's animations are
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
    let distance: number | null = null;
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
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      const travel = parseFloat(getComputedStyle(crew).getPropertyValue("--travel"));
      let goal = still.matches ? travel : holds ? 0 : travel * progress(hill);
      if (Math.abs(goal - asked) > 0.01) since = now;
      asked = goal;
      // Nobody stops with a foot in the air.
      if (now - since > SETTLE) goal = (Math.round(goal / (CYCLE / 2)) * CYCLE) / 2;
      if (distance === null || still.matches) distance = goal;
      const step = (goal - distance) * (1 - Math.exp(-dt / LAG));
      distance += Math.sign(step) * Math.min(Math.abs(step), TOP_SPEED * dt);
      if (Math.abs(goal - distance) < 0.005) distance = goal;
      const speed = dt ? Math.abs(step) / dt : 0;
      const blend = 1 - Math.exp(-dt / 0.2);
      effort += (Math.min(1, speed / 14) - effort) * blend;
      // The strain of holding comes in once they stand, from its beginning, and goes as they set off.
      const standing = distance === goal && now - since > SETTLE;
      if (rest < 0.01) clock = 0;
      rest += ((standing ? 1 : 0) - rest) * blend;
      if (!document.documentElement.hasAttribute("data-paused")) clock += dt;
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
    watch.observe(hill);
    still.addEventListener("change", wake);
    return () => {
      watch.disconnect();
      still.removeEventListener("change", wake);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <span ref={marker} hidden />;
}

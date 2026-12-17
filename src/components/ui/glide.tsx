"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { cx } from "@/lib/cx";

/**
 * The one light behind a row of tabs that glides to the tab you chose, instead of one tab going
 * dark as another lights up. It is a layer the size of the row's scrolled content, cut down to the
 * current tab's box with `clip-path`, so moving it never lays the row out again. Until the script
 * runs (and in a row with no current tab) it is not drawn, and the current tab keeps its own fill:
 * the row sets `data-glide` on itself once the light is placed, and tabs drop their fill under it.
 *
 * `selector` finds the current tab among the row's children; `watch` is whatever changes it.
 */
export function useGlide(row: RefObject<HTMLElement | null>, selector: string, watch: unknown) {
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number; W: number; H: number } | null>(null);
  const placed = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const element = row.current;
    if (!element || !selector) return;
    const place = () => {
      const current = element.querySelector<HTMLElement>(selector);
      if (!current) {
        setBox(null);
        element.removeAttribute("data-glide");
        return;
      }
      const next = { x: current.offsetLeft, y: current.offsetTop, w: current.offsetWidth, h: current.offsetHeight, W: element.scrollWidth, H: element.scrollHeight };
      setBox((box) => (box && (Object.keys(next) as (keyof typeof next)[]).every((key) => box[key] === next[key]) ? box : next));
      // A row that is new (a section's sub-row that just mounted) places its light without gliding there
      // from where the last row's light was.
      element.setAttribute("data-glide", placed.current === element ? "moving" : "placed");
      placed.current = element;
    };
    place();
    // The row or any tab changing size (a count appearing, a font arriving) moves the light with it.
    const observer = new ResizeObserver(place);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    return () => observer.disconnect();
  }, [row, selector, watch]);

  return box;
}

/**
 * The light itself, the first child of the row (which must be `relative`). `look` is its paint: a
 * capsule fill for the tab rail, a short bar under the tab for a row of sub-pages.
 */
export function GlideLight({ box, bar, lift, className }: { box: ReturnType<typeof useGlide>; bar?: { inset: number; gap: number; height: number }; lift?: boolean; className?: string }) {
  if (!box) return null;
  const { W, H } = box;
  // As a bar: a strip `height` tall, `gap` below the tab, drawn in from its sides by `inset`.
  const x = bar ? box.x + bar.inset : box.x;
  const w = bar ? box.w - 2 * bar.inset : box.w;
  const y = bar ? box.y + box.h + bar.gap : box.y;
  const h = bar ? bar.height : box.h;
  // The clip would cut a shadow off, so a lifted light takes its shadow from a filter on a wrapper.
  return (
    <span aria-hidden className={cx("pointer-events-none absolute inset-0", lift && "glide-lift")}>
      <span
        className={cx(
          "absolute top-0 left-0 transition-[clip-path] duration-(--dur-glide) ease-(--ease-out) in-data-[glide=placed]:transition-none",
          className,
        )}
        style={{ width: W, height: H, clipPath: `inset(${y}px ${W - x - w}px ${H - y - h}px ${x}px round 9999px)` }}
      />
    </span>
  );
}

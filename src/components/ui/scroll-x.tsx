"use client";

import { useEffect, useRef, type ComponentProps } from "react";

import { cx } from "@/lib/cx";

interface ScrollXProps extends ComponentProps<"div"> {
  /**
   * For a drawing rather than a table: it fades at both edges, and opens with `start` in the middle
   * of the view (a selector inside it, or "middle" for the drawing's own centre).
   */
  start?: string;
}

/**
 * A sideways scroller for a wide table or drawing. While more lies beyond an edge it fades there, as
 * the tab rail does, so a person can tell there is more to see (a Revoke button). A table fades only
 * at the right: its first column is pinned at the left.
 */
export function ScrollX({ children, className, start, ...props }: ScrollXProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drawing = start !== undefined;
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const update = () => {
      const left = drawing && box.scrollLeft > 1;
      const right = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
      box.dataset.more = [left && "left", right && "right"].filter(Boolean).join(" ");
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(box);
    box.addEventListener("scroll", update, { passive: true });
    return () => {
      resize.disconnect();
      box.removeEventListener("scroll", update);
    };
  }, [drawing]);
  useEffect(() => {
    const box = ref.current;
    if (!box || !start) return;
    if (start === "middle") {
      box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
      return;
    }
    const target = box.querySelector(start)?.getBoundingClientRect();
    if (target) box.scrollLeft += target.left + target.width / 2 - box.getBoundingClientRect().left - box.clientWidth / 2;
  }, [start]);
  return (
    <div
      ref={ref}
      className={cx("relative overflow-x-auto data-[more~=left]:mask-l-from-[calc(100%-2rem)] data-[more~=right]:mask-r-from-[calc(100%-3rem)]", className)}
      {...props}
    >
      {children}
    </div>
  );
}

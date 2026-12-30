"use client";

import { CircleHelp } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cx } from "@/lib/cx";

/** Space a tip keeps from the right edge of the screen. */
const EDGE = 16;

interface InfoTipProps {
  /** What the tip explains, for the button's name: "About Offered now". */
  about?: string;
  /** The button's whole name, where "About …" does not fit. */
  label?: string;
  /** An icon element in place of the (?). */
  icon?: ReactNode;
  /** The tip's id, for another control the text also describes. */
  id?: string;
  children: ReactNode;
  className?: string;
}

/**
 * A section's description, folded behind a small (?) so the heading takes one line. Hovering or
 * focusing the button shows it as a tooltip; clicking pins it open (the only way on a touchscreen),
 * and Escape or a click elsewhere closes it. The text stays in the page as the button's
 * description, so screen readers hear it with the button without opening anything.
 */
export function InfoTip({ about, label = `About ${about}`, icon = <CircleHelp aria-hidden />, id: given, children, className }: InfoTipProps) {
  const own = useId();
  const id = given ?? own;
  const root = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || pinned;

  // A (?) far along the line would push its tip off the right of a phone's screen, where nothing can scroll to it.
  useLayoutEffect(() => {
    const box = tip.current;
    if (!box || !root.current) return;
    const past = open ? root.current.getBoundingClientRect().left + box.offsetWidth - (document.documentElement.clientWidth - EDGE) : 0;
    box.style.left = past > 0 ? `${-past}px` : "";
  }, [open]);

  useEffect(() => {
    if (!pinned) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setPinned(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPinned(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [pinned]);

  return (
    <span
      ref={root}
      className={cx("relative inline-flex align-middle", className)}
      onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(event) => event.pointerType === "mouse" && setHovered(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setPinned((value) => !value)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setPinned(false);
            setHovered(false);
          }
        }}
        className="relative inline-flex size-6 items-center justify-center rounded-full text-muted transition-colors duration-(--dur-micro) after:absolute after:-inset-2.5 hover:bg-fill hover:text-ink aria-expanded:bg-fill aria-expanded:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus [&_svg]:size-4"
      >
        {icon}
      </button>
      <div
        ref={tip}
        id={id}
        role="tooltip"
        // Closed, it is only for screen readers; `cx` does not merge, so the open layout is not kept beside `sr-only`.
        className={
          open
            ? "glass-float absolute top-full left-0 z-30 mt-1.5 w-max max-w-[min(24rem,calc(100vw-2rem))] rounded-xl px-3 py-2 text-left text-sm font-normal text-ink-2 motion-safe:animate-glass-in"
            : "sr-only"
        }
      >
        {children}
      </div>
    </span>
  );
}

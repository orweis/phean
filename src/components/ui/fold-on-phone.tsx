"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cx } from "@/lib/cx";

import { buttonClasses } from "./button";

/**
 * Long text that a phone keeps behind a button, so what follows it is not a long scroll away; wider
 * screens always show it.
 */
export function FoldOnPhone({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} aria-controls={id} className={buttonClasses("ghost", "sm", "-ml-3 text-accent-ink sm:hidden")} onClick={() => setOpen((value) => !value)}>
        {label}
        <ChevronDown className={cx("motion-safe:transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div id={id} className={cx(!open && "max-sm:hidden")}>
        {children}
      </div>
    </div>
  );
}

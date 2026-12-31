"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cx } from "@/lib/cx";

import { buttonClasses } from "./button";

/**
 * Long text that a phone keeps behind a button, so what follows it is not a long scroll away; wider
 * screens always show it, unless `everywhere`: a page that lists many things keeps it folded on each.
 */
export function FoldOnPhone({ label, everywhere = false, className, children }: { label: string; everywhere?: boolean; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={className}>
      <button type="button" aria-expanded={open} aria-controls={id} className={buttonClasses("ghost", "sm", cx("-ml-3 text-accent-ink", !everywhere && "sm:hidden"))} onClick={() => setOpen((value) => !value)}>
        {label}
        <ChevronDown className={cx("motion-safe:transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div id={id} className={cx(!open && (everywhere ? "hidden" : "max-sm:hidden"))}>
        {children}
      </div>
    </div>
  );
}

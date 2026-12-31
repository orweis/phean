"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cx } from "@/lib/cx";

/** A footer group: an open column from 640px, and on a phone a title that unfolds its links. */
export function FoldGroup({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <nav aria-label={title} className="min-w-0 max-sm:border-b max-sm:border-rule">
      <h2 className="text-sm font-semibold text-ink max-sm:hidden">{title}</h2>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full items-center justify-between text-left text-md font-semibold text-ink sm:hidden"
      >
        {title}
        <ChevronDown aria-hidden className={cx("size-4 text-muted transition-transform duration-(--dur-short)", open && "rotate-180")} />
      </button>
      <div id={id} className={cx(!open && "max-sm:hidden")}>
        {children}
      </div>
    </nav>
  );
}

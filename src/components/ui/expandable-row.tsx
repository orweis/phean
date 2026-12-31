"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cx } from "@/lib/cx";

/**
 * A row that opens a panel beneath it, for lists whose rows hold their own links (a `<details>`
 * summary may not). The toggle is the chevron before the row, as in a file tree, named for screen
 * readers ("Tasks in Close the quarter") with `aria-expanded`; the panel renders only while open.
 */
export function ExpandableRow({
  header,
  panel,
  subject,
  count,
  actions,
  className,
}: {
  header: ReactNode;
  panel: ReactNode;
  /** What the row is, for the toggle's name: "in Close the quarter". */
  subject: string;
  /** What it opens, for the toggle's name: "Tasks". */
  count: string;
  /** Controls at the row's end. */
  actions?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={className}>
      <div className="group/row flex flex-wrap items-center gap-x-4 gap-y-1 max-sm:gap-x-2 max-sm:[--row-buttons:6.75rem]">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="relative -mr-3 -ml-1.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-ink-2 max-sm:mt-0.75 max-sm:self-start after:absolute after:-inset-2 hover:bg-fill hover:text-ink"
        >
          <span className="sr-only">
            {count} {subject}
          </span>
          <ChevronRight aria-hidden className={cx("size-4 transition-transform duration-(--dur-micro)", open && "rotate-90")} />
        </button>
        {header}
        {actions}
      </div>
      <div id={id} hidden={!open}>
        {open && panel}
      </div>
    </div>
  );
}

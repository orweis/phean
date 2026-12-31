import type { ReactNode } from "react";

import { cx } from "@/lib/cx";

/** The rest of a long list, behind one press. */
export function More({ count, open, inset = true, children }: { count: number; /** Unfolded from the start, when what the page shows is in it. */ open?: boolean; /** Whether the list runs to its card's edges, so the control keeps the card's padding itself. */ inset?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group/more border-t border-rule">
      <summary className={cx("cursor-pointer list-none py-3.5 text-xs font-semibold text-ink-2 link hover:text-ink [&::-webkit-details-marker]:hidden", inset && "px-5")}>
        <span className="group-open/more:hidden">Show {count} more</span>
        <span className="hidden group-open/more:inline">Show fewer</span>
      </summary>
      {children}
    </details>
  );
}

import type { ReactNode } from "react";

/** The rest of a long list, behind one press. */
export function More({ count, open, children }: { count: number; /** Unfolded from the start, when what the page shows is in it. */ open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group/more border-t border-rule">
      <summary className="cursor-pointer list-none px-5 py-3 text-xs font-semibold text-ink-2 link hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className="group-open/more:hidden">Show {count} more</span>
        <span className="hidden group-open/more:inline">Show fewer</span>
      </summary>
      {children}
    </details>
  );
}

import { Columns3Cog, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { routes } from "@/lib/routes";
import type { BoardRows } from "@/lib/swimlanes";
import { parseHandoffFilter, parseStatusFilter, type TaskLayout, type TaskQuery } from "@/lib/task-views";

import { BoardRowsToggle } from "./board-rows-toggle";
import { HandoffFilter } from "./handoff-filter";
import { StatusFilter } from "./status-filter";
import { Popover } from "./ui/popover";

/** The board shows every status as a lane, and the timeline draws them all, so neither filters by one. */
const byStatus = (layout: TaskLayout) => layout !== "board" && layout !== "timeline";

/** How many of the panel's filters narrow the list, for the count on its trigger. */
export function activeOptions(layout: TaskLayout, query: TaskQuery): number {
  const status = byStatus(layout) && parseStatusFilter(query.status) !== "open";
  const handoff = parseHandoffFilter(query.handoff) !== "all";
  return Number(status) + Number(handoff);
}

/**
 * The Tasks page's less used controls behind one button, so the toolbar is the layout and the goal:
 * status (outside the board and the timeline) and handoff, and on the board its rows and, for those who may, its
 * lanes. The trigger counts the filters in force, so a narrowed list never passes for all of it.
 */
export function TaskOptions({ slug, layout, query, rows, canEditLanes }: { slug: string; layout: TaskLayout; query: TaskQuery; rows: BoardRows; canEditLanes: boolean }) {
  const active = activeOptions(layout, query);
  return (
    <Popover
      variant={active ? "secondary" : "ghost"}
      title="Filters"
      triggerLabel={active ? `Filters, ${active} in use` : "Filters"}
      icon={<SlidersHorizontal aria-hidden />}
      label={
        <>
          <span className="max-sm:sr-only">Filters</span>
          {active > 0 && (
            <span aria-hidden className="min-w-4.5 rounded-full bg-accent px-1.5 text-center text-xs leading-4.5 font-bold text-on-accent">
              {active}
            </span>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <Suspense>
          {byStatus(layout) && <StatusFilter className="w-full" />}
          <HandoffFilter className="w-full" />
        </Suspense>
      </div>
      {layout === "board" && (
        <div className="mt-4 border-t border-rule pt-3">
          <p className="mb-2 text-xs font-semibold text-ink-2">Board</p>
          <BoardRowsToggle rows={rows} />
          {/* The lanes are the workspace's stages, set in Settings; owners and admins reach them from the board too. */}
          {canEditLanes && (
            <Link href={routes.settings(slug)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-accent-ink link">
              <Columns3Cog className="size-3.5" aria-hidden />
              Edit lanes
            </Link>
          )}
        </div>
      )}
    </Popover>
  );
}

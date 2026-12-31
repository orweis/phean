import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { GOAL_STATUS_META } from "@/lib/domain";
import { routes } from "@/lib/routes";
import type { GoalWithProgress } from "@/server/domain/goals";

import { FlowBar } from "./charts/flow-bar";
import { STATION_MARK } from "./goal-tree";
import { MetaBadge } from "./ui/badge";

interface ProjectLineProps {
  slug: string;
  goal: GoalWithProgress;
  /** Late tasks in the project and its sub-projects, as its progress counts them. */
  late: number;
  /** The project it is part of, when a list shows it without that one. */
  within?: string;
  /** In the Projects view, where the name leads to the project's tasks; on the bar above those tasks it leads to the project's page. */
  listed?: boolean;
  /** Marks the project the other views are narrowed to. */
  selected?: boolean;
  /** What a proposed project waits for, beside its badge. */
  approve?: ReactNode;
}

/**
 * A project on one line: its station, its name, what is late, what it is for (on a wide screen), and how far along it is. The Projects
 * view and the project bar share it. On a phone the progress takes a second line, under the name and its actions.
 */
export function ProjectLine({ slug, goal, late, within, listed = false, selected = false, approve }: ProjectLineProps) {
  const finished = goal.status === "achieved" || goal.status === "abandoned";
  return (
    <>
      {/* On a phone the name leaves room for the row's buttons, and a proposal's badge and Approve go under it. */}
      <div className={cx("flex min-w-0 flex-1 basis-56 items-center gap-2.5 max-sm:basis-[calc(100%-var(--row-buttons,6.5rem))] max-sm:items-start max-sm:self-start max-sm:pt-1", Boolean(approve) && goal.status === "proposed" && "max-sm:flex-wrap")}>
        <span aria-hidden className={cx("size-3.5 shrink-0 rounded-full max-sm:mt-1.25", STATION_MARK[goal.status])} />
        <Link href={listed ? routes.board(slug, goal.id) : routes.goal(slug, goal.id)} title={listed ? `Tasks in ${goal.title}` : `Open ${goal.title}’s page`} className={cx("text-sm font-semibold link max-sm:line-clamp-2 sm:truncate lg:max-w-3/5 lg:shrink-0", goal.status === "proposed" && "max-sm:max-w-[calc(100%-1.75rem)] max-sm:grow", finished ? "text-muted" : "text-ink")}>
          {goal.title}
          {within && <span className="font-normal text-muted"> in {within}</span>}
        </Link>
        {goal.status !== "active" && (
          <span className="inline-flex shrink-0 self-center">
            <MetaBadge meta={GOAL_STATUS_META} value={goal.status} />
          </span>
        )}
        {selected && <span className="shrink-0 self-center text-xs whitespace-nowrap text-accent-ink">Filtering tasks</span>}
        {late > 0 && <span className="text-xs font-semibold whitespace-nowrap text-late-ink max-sm:hidden">{late} late</span>}
        {goal.description && <span className="min-w-0 flex-1 truncate text-sm text-muted max-lg:hidden">{goal.description}</span>}
        {approve}
      </div>
      <div className="flex items-center gap-3 max-sm:order-2 max-sm:min-w-0 max-sm:flex-1 max-sm:basis-full sm:w-56">
        <FlowBar counts={goal.rollup} label={`${goal.title} tasks by status`} className="flex-1" />
        {late > 0 && <span className="text-xs font-semibold whitespace-nowrap text-late-ink sm:hidden">{late} late</span>}
        <span className="shrink-0 text-right text-xs whitespace-nowrap text-muted sm:w-20">
          {goal.rollup.total > 0 && (
            <>
              <span className="font-semibold text-ink">{goal.rollup.done}</span> of {goal.rollup.total} done
            </>
          )}
        </span>
      </div>
    </>
  );
}

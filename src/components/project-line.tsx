import Link from "next/link";

import { cx } from "@/lib/cx";
import { GOAL_STATUS_META } from "@/lib/domain";
import { percent } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { GoalWithProgress } from "@/server/domain/goals";

import { FlowBar } from "./charts/flow-bar";
import { STATION_MARK } from "./goal-tree";
import { MetaBadge } from "./ui/badge";

/** A project on one line: its station, its name, how far along it is, and what is late. The Projects view and the project bar share it. */
export function ProjectLine({ slug, goal, late }: { slug: string; goal: GoalWithProgress; late: number }) {
  const finished = goal.status === "achieved" || goal.status === "abandoned";
  return (
    <>
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-2.5">
        <span aria-hidden className={cx("size-3.5 shrink-0 rounded-full", STATION_MARK[goal.status])} />
        <Link href={routes.goal(slug, goal.id)} title={goal.title} className={cx("truncate text-sm font-semibold link", finished ? "text-muted" : "text-ink")}>
          {goal.title}
        </Link>
        {goal.status !== "active" && <MetaBadge meta={GOAL_STATUS_META} value={goal.status} />}
        {late > 0 && <span className="text-xs font-semibold whitespace-nowrap text-late-ink">{late} late</span>}
      </div>
      <div className="flex w-full items-center gap-3 sm:w-56">
        <FlowBar counts={goal.rollup} label={`${goal.title} tasks by status`} className="flex-1" />
        <span className="w-20 shrink-0 text-right text-xs text-muted">
          <span className="font-semibold text-ink">{percent(goal.progress)}</span> {goal.rollup.done}/{goal.rollup.total}
        </span>
      </div>
    </>
  );
}

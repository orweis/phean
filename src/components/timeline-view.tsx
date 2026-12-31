import Link from "next/link";

import { CumulativeFlow } from "@/components/charts/cumulative-flow";
import { Timetable, TimetableLegend } from "@/components/charts/timetable";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { segment, SEGMENTED } from "@/components/ui/segmented";
import { pluralize } from "@/lib/format";
import { routes } from "@/lib/routes";
import { parseHandoffFilter, projectScope, type TaskQuery } from "@/lib/task-views";
import {
  cumulativeFlow,
  groupByGoal,
  journeyTotals,
  parseTimelineDays,
  TIMELINE_WINDOWS,
  windowSpan,
  type JourneyTotals,
  type TimelineDays,
} from "@/lib/timeline";
import type { Ctx } from "@/server/domain/context";
import type { GoalWithProgress } from "@/server/domain/goals";
import { getJourneys } from "@/server/domain/overview";
import { orNotFound } from "@/server/web";

function WindowSwitch({ slug, query, days }: { slug: string; query: TaskQuery; days: TimelineDays }) {
  return (
    <nav aria-label="Time window" className={SEGMENTED}>
      {TIMELINE_WINDOWS.map((option) => (
        <Link key={option} href={routes.board(slug, { ...query, days: String(option) })} aria-current={option === days ? "page" : undefined} className={segment(option === days)}>
          {option} days
        </Link>
      ))}
    </nav>
  );
}

/** "23 tasks on the line: 9 done, 2 dropped, 12 still open (3 late)." */
function windowSummary({ total, done, dropped, open, late }: JourneyTotals): string {
  if (total === 0) return "No task was open in this window.";
  const parts = [`${done} done`, dropped > 0 && `${dropped} dropped`, `${open} still open${late ? ` (${late} late)` : ""}`].filter(Boolean);
  return `${pluralize(total, "task")} on the line: ${parts.join(", ")}.`;
}

/** The Tasks page's Timeline: how the work moved, then one track per task, for the tasks its filters select. */
export async function TimelineView({ ctx, slug, query, goals }: { ctx: Ctx; slug: string; query: TaskQuery; goals: GoalWithProgress[] }) {
  const days = parseTimelineDays(query.days);
  const { window, journeys, truncated } = await orNotFound(
    getJourneys(ctx, { ...projectScope(query.project), heldBy: query.agent, handoff: parseHandoffFilter(query.handoff), days }),
  );
  return (
    <>
      <Card className="mb-6">
        <CardHeader
          title="How the work moved"
          description={`Tasks at each status at the end of each day ${windowSpan(window, days)}. A widening band is work piling up.`}
          action={<WindowSwitch slug={slug} query={query} days={days} />}
        />
        <CardBody>
          <p className="mb-3 text-sm text-ink-2">{windowSummary(journeyTotals(journeys, window))}</p>
          <CumulativeFlow flow={cumulativeFlow(journeys, window)} window={window} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Timetable"
          description={
            truncated
              ? `The ${journeys.length} most recent tasks, grouped by project. Narrow the window or pick a project to see the rest.`
              : (
                  <>
                    One track per task, grouped by project, on the same days as the chart above. A long flat run is stuck work.{" "}
                    <span className="pointer-coarse:hidden">Hover a track to bring it forward.</span>
                  </>
                )
          }
        />
        <CardBody>
          <TimetableLegend className="mb-4" />
          <Timetable window={window} slug={slug} groups={groupByGoal(journeys, goals, slug)} />
        </CardBody>
      </Card>
    </>
  );
}

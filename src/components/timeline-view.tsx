import Link from "next/link";

import { CumulativeFlow } from "@/components/charts/cumulative-flow";
import { Timetable, TimetableLegend } from "@/components/charts/timetable";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { segment, SEGMENTED } from "@/components/ui/segmented";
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
import { browseTasks, getJourneys } from "@/server/domain/overview";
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

/**
 * "In these 14 days: 31 finished (18 archived since), 3 dropped. 12 still open (3 late), 2 finished earlier."
 * Archived and earlier ones are told apart so that the numbers meet the board's Done lane and the project bar.
 */
function windowSummary({ total, done, dropped, open, late }: JourneyTotals, archived: number, earlier: number, days: TimelineDays): string {
  if (total === 0) return "No task was open in this window.";
  const ended = [`${done} finished${archived ? ` (${archived} archived since)` : ""}`, dropped > 0 && `${dropped} dropped`].filter(Boolean);
  return `In these ${days} days: ${ended.join(", ")}. ${open} still open${late ? ` (${late} late)` : ""}${earlier > 0 ? `, ${earlier} finished earlier` : ""}.`;
}

/** The Tasks page's Timeline: how the work moved, then one track per task, for the tasks its filters select. */
export async function TimelineView({ ctx, slug, query, goals }: { ctx: Ctx; slug: string; query: TaskQuery; goals: GoalWithProgress[] }) {
  const days = parseTimelineDays(query.days);
  const scope = { ...projectScope(query.project), heldBy: query.agent, handoff: parseHandoffFilter(query.handoff) };
  const [{ window, journeys, truncated }, doneInAll] = await Promise.all([
    orNotFound(getJourneys(ctx, { ...scope, days })),
    orNotFound(browseTasks(ctx, { ...scope, status: "done", limit: 1 })).then((result) => result.total),
  ]);
  const done = journeys.filter(({ task }) => task.status === "done");
  const archived = done.filter(({ task }) => task.archivedAt).length;
  // `browseTasks` leaves archived tasks out, so both sides count what is still on the board.
  const earlier = truncated ? 0 : doneInAll - (done.length - archived);
  return (
    <>
      <Card className="mb-6">
        <CardHeader
          title="How the work moved"
          description={`Tasks at each status at the end of each day ${windowSpan(window, days)}. A widening band is work piling up.`}
          action={<WindowSwitch slug={slug} query={query} days={days} />}
        />
        <CardBody>
          <p className="mb-5 text-sm text-ink-2">{windowSummary(journeyTotals(journeys, window), archived, earlier, days)}</p>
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
                    One track per task open in these days, grouped by project, on the same days as the chart above. A long flat run is stuck work.{" "}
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

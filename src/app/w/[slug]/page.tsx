import { CalendarRange, ListTodo, Mail, Zap } from "lucide-react";
import Link from "next/link";

import { ActivityFeed } from "@/components/activity-feed";
import { AnalyticsSignals } from "@/components/analytics-signals";
import { Timetable, TimetableLegend } from "@/components/charts/timetable";
import { FirstTaskSeen } from "@/components/first-task-seen";
import { FleetBoard } from "@/components/fleet-board";
import { FleetScene } from "@/components/fleet-scene";
import { GoalTree } from "@/components/goal-tree";
import { HandoffList } from "@/components/handoffs";
import { ManualEntry } from "@/components/manual-entry";
import { OpenQuestions } from "@/components/open-questions";
import { BookingsWaiting } from "@/components/openings/bookings-waiting";
import { PendingApprovals } from "@/components/pending-approvals";
import { TaskPointer, TaskRow } from "@/components/task-card";
import { TodayStrip } from "@/components/today-strip";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/stat";
import { cx } from "@/lib/cx";
import { pluralize } from "@/lib/format";
import { unsettled } from "@/lib/goal-tree";
import { queryParam, routes } from "@/lib/routes";
import { journeyTotals, mostPressing } from "@/lib/timeline";
import { requireWorkspace } from "@/server/auth/session";
import { listActivity } from "@/server/domain/events";
import { getFleet } from "@/server/domain/fleet";
import { listGoals } from "@/server/domain/goals";
import { getJourneys, getStatusSummary, type WorkspaceStats } from "@/server/domain/overview";
import { listBookingsWaiting } from "@/server/domain/openings-waiting";
import { can } from "@/server/domain/policy";
import { listHandoffs, listUpNext } from "@/server/domain/tasks";

const UP_NEXT = 4;
/** Tracks the overview's timetable draws; the Timeline view has the rest. */
const PRESSING_TRACKS = 6;
/** Lines of activity shown before the rest fold. */
const ACTIVITY = 5;

/** Up to this many waiting items share one "Waiting on you" card; more get a card each. */
const MERGED_WAITING = 3;

const list = new Intl.ListFormat("en", { type: "conjunction" });

/**
 * The two short sentences an owner needs first: what waits on them, by kind so the figures add up, and what
 * is late. Each count links to the card that holds it.
 */
function StatusLine({ stats, bookings }: { stats: WorkspaceStats; bookings: number }) {
  const waiting = [
    { count: stats.awaitingInput, noun: "question", href: "#questions" },
    { count: stats.pendingApprovals, noun: "project", href: "#approvals" },
    { count: bookings, noun: "booking", href: "#bookings" },
  ].filter(({ count }) => count > 0);
  const total = waiting.reduce((sum, { count }) => sum + count, 0);
  let kind = 0;
  return (
    <>
      {waiting.length === 0
        ? "Nothing is waiting on you."
        : list.formatToParts(waiting.map(({ count, noun }) => pluralize(count, noun))).map((part, index) => {
            if (part.type === "literal") return <span key={index}>{part.value}</span>;
            const { href } = waiting[kind++]!;
            return (
              <a key={index} href={href} className="font-semibold underline decoration-ink/35 hover:decoration-ink">
                {part.value}
              </a>
            );
          })}
      {waiting.length > 0 && (total === 1 ? " needs you." : " need you.")}
      {stats.overdue > 0 && (
        <>
          {" "}
          <a href="#late" className="font-semibold underline decoration-ink/35 hover:decoration-ink">
            {pluralize(stats.overdue, "task")}
          </a>{" "}
          {stats.overdue === 1 ? "is" : "are"} late.
        </>
      )}
    </>
  );
}

export default async function DashboardPage({ params, searchParams }: PageProps<"/w/[slug]">) {
  const { slug } = await params;
  const { ctx } = await requireWorkspace(slug);
  const wholeFleet = queryParam((await searchParams).fleet) === "all";
  const [summary, goals, bookings, activity, fleet, upNext, { window, journeys }, handoffs] = await Promise.all([
    getStatusSummary(ctx, {}),
    listGoals(ctx, {}),
    listBookingsWaiting(ctx, {}),
    listActivity(ctx, { limit: 30 }),
    getFleet(ctx, {}),
    listUpNext(ctx, { limit: UP_NEXT }),
    getJourneys(ctx, { days: 14 }),
    listHandoffs(ctx, {}),
  ]);
  const proposed = goals.filter((goal) => goal.status === "proposed");
  const goalMap = unsettled(goals.filter((goal) => goal.status !== "proposed"));
  const pressing = mostPressing(journeys, PRESSING_TRACKS, window.now);
  const openTracks = journeyTotals(journeys, window).open;
  const canWrite = can(ctx.actor, "task:write");
  const asked = new Set(summary.awaitingInputTasks.map((task) => task.id));
  const merged = summary.awaitingInputTasks.length > 0 && proposed.length > 0 && summary.awaitingInputTasks.length + proposed.length <= MERGED_WAITING;
  const questions = (
    <OpenQuestions tasks={summary.awaitingInputTasks} slug={slug} canAnswer={canWrite} via="inbox" />
  );
  const approvals = <PendingApprovals goals={proposed} slug={slug} canDecide={can(ctx.actor, "goal:decide")} />;
  // Beside what waits, so the columns end together; under the line when nothing does.
  const things = summary.waitingOnYou + bookings.length;
  const anyWaiting = things > 0;
  // What is late or changing hands stands beside what waits; without either, what waits has the width.
  const beside = summary.overdueTasks.length > 0 || handoffs.length > 0;
  // The last row: three equal cards, or two when Up next has moved up into the empty place.
  const third = "lg:col-span-6";
  // A long list of waiting work leaves room under a short right column, so Activity fills it.
  const activityBeside = beside && anyWaiting;
  const activityCard = (
        <Card className={cx("max-lg:order-6", !activityBeside && third)}>
          <CardHeader title="Activity" description="Humans and agents, newest first." />
          <CardBody>
            <ActivityFeed events={activity} slug={slug} shown={handoffs.length > 0 ? 3 : ACTIVITY} />
          </CardBody>
        </Card>
  );
  const upNextCard = (
    <Card className={cx("max-lg:order-3", anyWaiting && third)}>
      <CardHeader
        title="Up next"
        description="Ready to start and held by no agent. Most urgent first: priority, then due date, then age."
        action={
          <ButtonLink href={routes.board(slug)} size="sm" variant="ghost" className="-mr-3">
            Open tasks
          </ButtonLink>
        }
      />
      <CardBody className="py-1">
        {upNext.length === 0 ? (
          <EmptyState icon={<ListTodo />} title="Nothing to start right now">
            Tasks move here once they are triaged out of the inbox.
          </EmptyState>
        ) : (
          <ul>
            {upNext.map((task) => (
              <TaskRow key={task.id} task={task} slug={slug} canWrite={canWrite} goals={goals} compact={anyWaiting} />
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );

  return (
    <>
      {/* Where creating a workspace or accepting an invitation lands: their analytics signals are sent here. */}
      <AnalyticsSignals />
      <FirstTaskSeen slug={slug} hasTasks={Object.values(summary.tasksByStatus).some((count) => count > 0)} />
      <FleetScene fleet={fleet} slug={slug} answeredHere={asked} />
      {/* On the hill's sky, clear of the crew: beside it on a wide screen, above it on a phone. */}
      <header className="relative mb-6 max-md:min-h-[19.5rem] md:mb-8 md:min-h-[12.25rem] md:max-w-[50%]">
        <div className="flex items-start justify-between gap-3">
          <h1 className="display min-w-0 text-[2.5rem] text-ink sm:text-[2.75rem]">{ctx.tenant.name}</h1>
          <div className="flex shrink-0 items-center gap-2 md:absolute md:bottom-6 md:left-0">
            {things > 0 && canWrite && (
              <ButtonLink href={routes.quickDecisions(slug, { from: "button" })} variant="signal" size="touch" glass className="max-md:hidden">
                <Zap aria-hidden />
                Decide {things}
              </ButtonLink>
            )}
            <ManualEntry slug={slug} goals={goals} canAddTask={canWrite} canAddGoal={can(ctx.actor, "goal:write")} glass />
            <ButtonLink href={routes.digest(slug)} variant="secondary" size="sm" glass className="md:h-9">
              <Mail aria-hidden />
              <span>
                <span className="max-md:hidden">Morning digest</span>
                <span className="md:hidden">Digest</span>
              </span>
            </ButtonLink>
          </div>
        </div>
        <p className="mt-2 text-md text-pretty text-ink max-md:max-w-[17rem]">
          <StatusLine stats={summary} bookings={bookings.length} />
        </p>
        {things > 0 && canWrite && (
          <ButtonLink href={routes.quickDecisions(slug, { from: "button" })} variant="signal" size="touch" glass className="mt-4 px-5 md:hidden">
            <Zap aria-hidden />
            Decide {things}
          </ButtonLink>
        )}
      </header>

      {/* On phones both columns dissolve into one stack, ordered by what needs a person first. */}
      <div className="relative grid gap-6 lg:grid-cols-12">
        {/* The board leads on a wide screen; on a phone what waits comes before it. */}
        <div className="min-w-0 max-lg:order-1 lg:col-span-12">
          <FleetBoard fleet={fleet} slug={slug} all={wholeFleet} answeredHere={asked} canAnswer={canWrite} canConnect={can(ctx.actor, "agent:connect")} />
        </div>
        <div className={cx("min-w-0 max-lg:contents lg:space-y-6", beside ? "lg:col-span-8" : "lg:col-span-12")}>
          {merged ? (
            <Card id="questions" tone="wait" className="scroll-mt-2 max-lg:order-0">
              <CardHeader
                tone="wait"
                title="Waiting on you"
                description={`${pluralize(summary.awaitingInput, "agent question")} and ${pluralize(proposed.length, "project")} to approve.`}
                action={
                  <Link href={routes.decisions(slug)} className="relative text-xs font-semibold text-ink-2 link after:absolute after:-inset-3">
                    All decisions
                  </Link>
                }
              />
              <CardBody className="py-1">
                {questions}
                <div id="approvals" className="scroll-mt-2 border-t border-rule pt-3">
                  <h3 className="text-xs font-semibold text-wait-ink">Projects to approve</h3>
                  {approvals}
                </div>
              </CardBody>
            </Card>
          ) : (
            <>
              {summary.awaitingInputTasks.length > 0 && (
                <Card id="questions" tone="wait" className="scroll-mt-2 max-lg:order-0">
                  <CardHeader
                    tone="wait"
                    title={`${pluralize(summary.awaitingInput, "agent question")} waiting on you`}
                    description="Agents paused for your answer or decision. Pick an option, answer here, or resume the conversation where it stopped."
                    action={
                      <Link href={routes.decisions(slug)} className="relative text-xs font-semibold text-ink-2 link after:absolute after:-inset-3">
                        All decisions
                      </Link>
                    }
                  />
                  <CardBody className="py-1">{questions}</CardBody>
                </Card>
              )}
              {proposed.length > 0 && (
                <Card id="approvals" tone="wait" className="scroll-mt-2 max-lg:order-0">
                  <CardHeader
                    tone="wait"
                    title={`${pluralize(proposed.length, "project")} to approve`}
                    description="Agents can propose projects; only people can approve them."
                  />
                  <CardBody className="py-1">{approvals}</CardBody>
                </Card>
              )}
            </>
          )}
          <BookingsWaiting slug={slug} requests={bookings} className="scroll-mt-2 max-lg:order-0" />


          {!anyWaiting && upNextCard}
        </div>

        {beside && (
        <div className="min-w-0 max-lg:contents lg:col-span-4 lg:space-y-6">
          {summary.overdueTasks.length > 0 && (
            <Card id="late" tone="late" className="scroll-mt-2 max-lg:order-2">
              <CardHeader tone="late" title="Late" description="Past their due date and still open." />
              <CardBody className="py-1">
                <ul>
                  {summary.overdueTasks.map((task) =>
                    asked.has(task.id) ? (
                      <TaskPointer key={task.id} task={task} href={`#task-${task.id}`}>
                        Also waiting on your {task.inputRequest?.kind === "decision" ? "decision" : "answer"}, above
                      </TaskPointer>
                    ) : (
                      <TaskRow key={task.id} task={task} slug={slug} canWrite={canWrite} goals={goals} compact />
                    ),
                  )}
                </ul>
              </CardBody>
            </Card>
          )}
          {handoffs.length > 0 && (
            <Card id="handoffs" className="scroll-mt-2 max-lg:order-2">
              <CardHeader
                title="Handoffs"
                description="Work passing between agents and people, yours first."
                action={
                  <ButtonLink href={routes.board(slug, { view: "table", handoff: "any" })} size="sm" variant="ghost" className="-mr-3">
                    See all
                  </ButtonLink>
                }
              />
              <CardBody className="py-1">
                <HandoffList tasks={handoffs} slug={slug} viewerId={ctx.actor.id} canWrite={canWrite} />
              </CardBody>
            </Card>
          )}
          {activityBeside && activityCard}
        </div>
        )}

        <Card className="max-lg:order-4 lg:col-span-12">
          <CardHeader
            title="On the line"
            description={
              pressing.length < openTracks
                ? `The most pressing of ${openTracks} open tasks: late first, then by priority. A long flat run is stuck work.`
                : "Every open task, from the day it was captured. A long flat run is stuck work."
            }
            action={
              <ButtonLink href={routes.timeline(slug)} size="sm" variant="ghost" className="-mr-3">
                Open timeline
              </ButtonLink>
            }
          />
          <TodayStrip stats={summary} slug={slug} />
          {/* A phone draws the three most pressing; Open timeline has the rest. */}
          <CardBody className="max-sm:[&_ol>li:nth-child(n+4)]:hidden">
            {pressing.length > 0 && <TimetableLegend className="mb-4" />}
            <Timetable
              window={window}
              slug={slug}
              groups={pressing.length ? [{ key: "pressing", journeys: pressing }] : []}
              empty={
                <EmptyState icon={<CalendarRange />} title="Nothing on the line">
                  Open tasks appear here from the day an agent captures them, with their due dates and the red line for now.
                </EmptyState>
              }
            />
          </CardBody>
        </Card>

        {anyWaiting && upNextCard}
        <Card className={cx("max-lg:order-5", third)}>
          <CardHeader title="Project map" description="Each active project with its tasks by status, rolled up from its sub-projects."
            action={
              <ButtonLink href={routes.goals(slug)} size="sm" variant="ghost" className="-mr-3">
                All projects
              </ButtonLink>
            } />
          <CardBody className="py-1">
            <GoalTree
              goals={goalMap}
              slug={slug}
              narrow
              empty={
                proposed.length > 0
                  ? { title: "No approved projects yet", hint: "Approve a proposed project above and it will show up here with its progress." }
                  : goals.length > 0
                    ? { title: "No active projects", hint: "Every project so far is completed or abandoned. Agents propose new ones as they triage the inbox." }
                    : undefined
              }
            />
          </CardBody>
        </Card>
        {!activityBeside && activityCard}
      </div>
    </>
  );
}

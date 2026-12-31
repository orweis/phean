import { ChevronRight, Folder, ListOrdered } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { removeFromQueueAction, restoreQueueItemAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
import { PLAN_REASON_META, RUN_STATUS_META, type QueueItemState } from "@/lib/domain";
import { formatDueDate, percent, pluralize, timeAgo } from "@/lib/format";
import { formatCost, formatTokens, passCountsLabel, QUEUE_STALL_LABEL, WORKER_BLOCK_LABEL } from "@/lib/queues";
import { routes } from "@/lib/routes";
import type { QueueTaskView, QueueView } from "@/server/domain/queues";

import type { GoalOption } from "../goal-options";
import { AgentName } from "../pipelines/stuck";
import { ActionButton } from "../ui/action-button";
import { MetaBadge } from "../ui/badge";
import { ButtonLink } from "../ui/button";
import { Card, CardBody, CardHeader } from "../ui/card";
import { EmptyState, ProgressBar } from "../ui/stat";
import { OutlookBadge } from "./goal-record";
import { AddQueueGoal, AddQueueTask } from "./queue-add";
import { QueueTaskRow } from "./queue-task-row";

/** Tasks in line shown at once; the rest is one press away. */
const SHOWN = 25;

const UNDER_WAY: readonly QueueItemState[] = ["working"];
const NEEDS_CARE: readonly QueueItemState[] = ["waiting", "stuck"];

/** The rest of a long list, behind one press. */
function More({ count, children }: { count: number; children: ReactNode }) {
  return (
    <details className="group/more border-t border-rule">
      <summary className="cursor-pointer list-none px-5 py-3 text-xs font-semibold text-ink-2 link hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className="group-open/more:hidden">Show {count} more</span>
        <span className="hidden group-open/more:inline">Show fewer</span>
      </summary>
      {children}
    </details>
  );
}

/** What keeps the queue from running by itself, each with where to fix it. */
function warningsOf(view: QueueView): string[] {
  const { queue, orchestrator, backup, workers } = view;
  if (queue.status !== "active") return [];
  const unheard = workers.filter((worker) => worker.block !== "gone" && !worker.reachable).map((worker) => worker.name);
  const planners = [orchestrator, backup].filter((planner) => planner !== null);
  return [
    // The other two stops say so in their own words below.
    ...(queue.stalledAs && queue.stalledAs !== "no_orchestrator" ? [`${QUEUE_STALL_LABEL[queue.stalledAs]}, since ${timeAgo(queue.stalledAt!)}.`] : []),
    ...(planners.length === 0 ? ["No orchestrator is connected, so tasks go out by priority and due date only."] : []),
    ...planners.filter((planner) => !planner.live).map((planner) => `${planner.name} is no longer connected, so it cannot plan this goal.`),
    ...planners.filter((planner) => planner.live && !planner.reachable).map((planner) => `Phean cannot wake ${planner.name}: it has no webhook or open stream, so it plans only when it asks.`),
    ...(workers.length === 0 ? ["No workers yet, so tasks go only to agents that ask for one, and none is woken."] : []),
    ...(unheard.length ? [`Phean cannot wake ${unheard.join(", ")}: ${unheard.length === 1 ? "it takes" : "they take"} work only when asking for it.`] : []),
  ];
}

function Warnings({ view, slug }: { view: QueueView; slug: string }) {
  const warnings = warningsOf(view);
  if (warnings.length === 0) return null;
  return (
    <Card tone="wait" data-queue-warnings>
      <CardHeader
        tone="wait"
        title={view.queue.stalledAs ? "Standing still" : "Not running on its own yet"}
        action={
          <ButtonLink href={routes.queue(slug, view.queue.id, { view: "settings" })} variant="ghost" size="sm">
            Settings
          </ButtonLink>
        }
      />
      <CardBody>
        <ul className="space-y-1.5 text-sm text-ink-2">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

interface QueuePlanProps {
  view: QueueView;
  slug: string;
  canWrite: boolean;
  /** Open goals not on this queue. */
  goals: readonly GoalOption[];
}

/** The queue as it runs: what is under way, what needs someone, what goes out next and why, and what the orchestrator did about it. */
export function QueuePlan({ view, slug, canWrite, goals }: QueuePlanProps) {
  const { queue, counts, tasks } = view;
  const working = tasks.filter((task) => UNDER_WAY.includes(task.state));
  const care = tasks.filter((task) => NEEDS_CARE.includes(task.state));
  const next = tasks.filter((task) => ![...UNDER_WAY, ...NEEDS_CARE].includes(task.state));
  const editable = canWrite && queue.status !== "archived";
  const workers = view.workers.filter((worker) => worker.block !== "gone").map(({ agentId, name }) => ({ id: agentId, name }));
  const orchestrated = Boolean(view.orchestrator?.live || view.backup?.live);
  const row = (task: QueueTaskView, place?: number) => (
    <QueueTaskRow key={task.itemId} task={task} slug={slug} queueId={queue.id} workers={workers} canWrite={editable} orchestrated={orchestrated} place={place} />
  );

  return (
    <div className="space-y-6">
      <Warnings view={view} slug={slug} />
      <WhereItStands view={view} slug={slug} />
      <WorkLine view={view} inLine={next.length} care={care.length} workers={workers.length} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          {care.length > 0 && (
            <Card tone="wait" id="needs-someone">
              <CardHeader tone="wait" title="Needs someone" description="Questions for you or the orchestrator, and tasks that were handed out and let go too often. Workers take other tasks meanwhile." />
              <ul className="divide-y divide-rule">{care.map((task) => row(task))}</ul>
            </Card>
          )}
          {working.length > 0 && (
            <Card>
              <CardHeader title="Under way" />
              <ul className="divide-y divide-rule">{working.map((task) => row(task))}</ul>
            </Card>
          )}
          <Card>
            <CardHeader
              title="Up next"
              description="In the order the tasks go out. What you move to the top or hold stays that way; the orchestrator plans around it."
              action={editable && <AddQueueTask slug={slug} queueId={queue.id} />}
            />
            {next.length === 0 ? (
              <EmptyState icon={<ListOrdered />} title="Nothing in line">
                Add a task, or a project for the orchestrator to break into tasks. You can also add one from its own page.
              </EmptyState>
            ) : (
              <>
                <ol className="divide-y divide-rule">{next.slice(0, SHOWN).map((task, index) => row(task, index + 1))}</ol>
                {next.length > SHOWN && (
                  <More count={next.length - SHOWN}>
                    <ol className="divide-y divide-rule border-t border-rule">{next.slice(SHOWN).map((task, index) => row(task, SHOWN + index + 1))}</ol>
                  </More>
                )}
              </>
            )}
          </Card>
          {view.finished.length > 0 && (
            <Card>
              <CardHeader title="Done this week" />
              <ul className="divide-y divide-rule">
                {view.finished.slice(0, 8).map((task) => (
                  <li key={task.taskId} className="flex items-baseline justify-between gap-3 px-5 py-2.5">
                    <Link href={routes.task(slug, task.taskId)} scroll={false} className="min-w-0 text-sm wrap-anywhere text-ink link">
                      {task.title}
                    </Link>
                    <span className="shrink-0 text-xs text-muted">{timeAgo(task.at)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {view.removed.length > 0 && <Removed view={view} slug={slug} canWrite={editable} />}
        </div>

        <div className="min-w-0 space-y-6">
          <Orchestrator view={view} slug={slug} />
          <Goals view={view} slug={slug} canWrite={editable} goals={goals} />
          <Workers view={view} slug={slug} />
          {view.runs.length > 0 && (
            <Card>
              <CardHeader title="Pipeline runs" description="Live runs on this goal's work. The orchestrator plans for what they will bring." />
              <ul className="divide-y divide-rule">
                {view.runs.map((run) => (
                  <li key={run.runId} className="space-y-1 px-5 py-3">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link href={routes.pipelineRun(slug, run.runId)} className="text-sm font-semibold wrap-anywhere text-ink link">
                        {run.title}
                      </Link>
                      <MetaBadge meta={RUN_STATUS_META} value={run.status} />
                    </p>
                    <p className="text-xs text-muted">
                      {run.headline}
                      {run.ahead.length > 0 && ` · still to come: ${run.ahead.join(", ")}`}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

/** The latest status in one line, leading to the whole of it. */
function WhereItStands({ view, slug }: { view: QueueView; slug: string }) {
  const { status } = view.records;
  if (!status) return null;
  const { progress, estimate } = status.body;
  const likely = estimate?.likely ?? estimate?.latest ?? null;
  return (
    <Link href={routes.queue(slug, view.queue.id, { view: "reviews" })} data-standing className="surface grid items-center gap-x-8 gap-y-3 rounded-lg border border-rule/80 px-5 py-4 transition-colors duration-(--dur-micro) hover:bg-fill lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <OutlookBadge body={status.body} />
        <span className="min-w-0 flex-1 basis-60 text-sm font-semibold wrap-anywhere text-ink">{status.headline}</span>
      </span>
      <span className="flex items-center gap-3">
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="flex justify-between gap-3 text-xs text-muted">
            <span className="font-semibold text-ink">{progress}% done</span>
            {likely && progress < 100 ? `Most likely ${formatDueDate(likely)}` : timeAgo(status.createdAt)}
          </span>
          <ProgressBar value={progress / 100} label={`${progress}% of the goal reached`} />
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
      </span>
    </Link>
  );
}

/** The goal's work as it moves, from in line to done this week: one bar in proportion, over its figures. */
function WorkLine({ view, inLine, care, workers }: { view: QueueView; inLine: number; care: number; workers: number }) {
  const { counts, today } = view;
  const stops = [
    { label: "In line", value: inLine, fill: "bg-station-todo", hint: counts.blocked + counts.held > 0 ? `${counts.blocked + counts.held} blocked or held` : "ready to go out" },
    { label: "Under way", value: counts.working, fill: "bg-station-progress", hint: `${pluralize(workers, "worker")} connected` },
    { label: "Need someone", value: care, fill: "bg-wait", hint: "waiting or stuck", href: care ? "#needs-someone" : undefined },
    { label: "Done this week", value: counts.done, fill: "bg-station-done", hint: `${formatTokens(today.tokens)} tokens${today.costMicros > 0 ? `, ${formatCost(today.costMicros)}` : ""} today` },
  ];
  const any = stops.some(({ value }) => value > 0);
  return (
    <Card className="overflow-hidden">
      <div aria-hidden className="flex h-4 gap-0.5 px-5 pt-5 box-content motion-safe:animate-reveal-x">
        {any ? stops.map(({ label, value, fill }) => value > 0 && <span key={label} title={`${label}: ${value}`} className={cx("min-w-1.5 rounded-xs", fill)} style={{ flexGrow: value }} />) : <span className="flex-1 self-center border-t border-dashed border-edge" />}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-4">
        {stops.map(({ label, value, fill, hint, href }) => (
          <div key={label} className="relative">
            <dt className="flex items-center gap-1.5 text-xs text-ink-2">
              <span aria-hidden className={cx("size-2.5 rounded-xs", fill)} />
              {label}
            </dt>
            <dd className="figure mt-1 text-2xl font-bold text-ink">
              {href ? (
                <a href={href} className="link after:absolute after:inset-0">
                  {value}
                </a>
              ) : (
                value
              )}
            </dd>
            <dd className="text-xs text-muted">{hint}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** What the orchestrator is asked for now, what it has not read yet, and what its last passes did. */
function Orchestrator({ view, slug }: { view: QueueView; slug: string }) {
  const { queue, orchestrator, passes, reasons, news } = view;
  return (
    <Card>
      <CardHeader title="Orchestrator" description="It plans when something calls for it: a question, a result, a decision, new work, or the clock." />
      <CardBody className="space-y-3">
        <p className="text-sm text-ink-2">
          {orchestrator ? <AgentName slug={slug} agent={orchestrator} fallback="" className="font-semibold text-ink" /> : "None picked yet"}
          {view.backup && (
            <>
              , with <AgentName slug={slug} agent={view.backup} fallback="" /> as backup
            </>
          )}
        </p>
        {queue.status === "active" && (
          <div data-plan-requested={reasons.length ? "" : undefined} className="text-xs text-muted">
            {reasons.length > 0 && queue.planRequestedAt ? (
              <p>
                Asked for a plan {timeAgo(queue.planRequestedAt)}: {reasons.map((reason) => PLAN_REASON_META[reason].label.toLowerCase()).join(", ")}.
              </p>
            ) : (
              <p>The plan is up to date.</p>
            )}
            {news.length > 0 && <p>{pluralize(news.length, "event")} since its last pass to take into account.</p>}
          </div>
        )}
        {passes.length > 0 ? (
          <ol aria-label="Latest planning passes" className="space-y-3 border-t border-rule pt-3">
            {passes.slice(0, 5).map((pass) => (
              <li key={pass.id} data-pass={pass.id} className="space-y-0.5">
                <p className="text-sm wrap-anywhere text-ink-2">{pass.summary}</p>
                <p className="text-xs text-muted">
                  {pass.agentName}, {timeAgo(pass.createdAt)} · {passCountsLabel(pass.counts)}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="border-t border-rule pt-3 text-sm text-muted">No planning pass yet.</p>
        )}
      </CardBody>
    </Card>
  );
}

function Goals({ view, slug, canWrite, goals }: { view: QueueView; slug: string; canWrite: boolean; goals: readonly GoalOption[] }) {
  return (
    <Card>
      <CardHeader title="Projects" description="The orchestrator keeps breaking each into tasks until you close it." action={canWrite && <AddQueueGoal slug={slug} queueId={view.queue.id} goals={goals} />} />
      {view.goals.length === 0 ? (
        <EmptyState icon={<Folder />} title="No projects to chase">
          Add one and the orchestrator works out the next steps.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-rule">
          {view.goals.map((goal) => (
            <li key={goal.goalId} data-queue-goal={goal.goalId} className="space-y-2 px-5 py-3">
              <div className="flex items-start justify-between gap-2">
                <Link href={routes.goal(slug, goal.goalId)} className="min-w-0 text-sm font-semibold wrap-anywhere text-ink link">
                  {goal.title}
                </Link>
                {canWrite && (
                  <ActionButton
                    action={removeFromQueueAction}
                    workspace={slug}
                    fields={{ queueId: view.queue.id, goalId: goal.goalId }}
                    confirm={`Stop chasing “${goal.title}”? Its tasks stay on the goal.`}
                    notice={`Stopped chasing “${goal.title}”`}
                    analytics={{ event: "queue_item_change", params: { change: "remove" } }}
                    size="sm"
                    variant="ghost"
                    className="-my-1.5 -mr-2 px-2"
                    aria-label={`Stop chasing “${goal.title}”`}
                  >
                    Stop
                  </ActionButton>
                )}
              </div>
              <ProgressBar value={goal.progress} label={`${goal.title}: ${percent(goal.progress)} done`} />
              <p className="text-xs text-muted">
                {percent(goal.progress)} done · {goal.idle ? <span className="font-semibold text-wait-ink">no next step yet</span> : `${pluralize(goal.openTasks, "open task")} on the goal`}
                {goal.notQueued.length > 0 && ` · ${goal.notQueued.length} not queued`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Workers({ view, slug }: { view: QueueView; slug: string }) {
  if (view.workers.length === 0) return null;
  return (
    <Card>
      <CardHeader title="Workers" />
      <ul className="divide-y divide-rule">
        {view.workers.map((worker) => (
          <li key={worker.agentId} data-queue-worker={worker.agentId} className="space-y-0.5 px-5 py-3">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <AgentName slug={slug} agent={{ id: worker.agentId, name: worker.name }} fallback="" className="text-sm font-semibold text-ink" />
              <span className="text-xs text-ink-2">{worker.block ? WORKER_BLOCK_LABEL[worker.block] : worker.active > 0 ? `${worker.active} of ${worker.maxActive} under way` : "Free"}</span>
            </p>
            <p className="text-xs text-muted">
              {worker.skills.length > 0 && `${worker.skills.join(", ")} · `}
              {formatTokens(worker.tokensToday)}
              {worker.dailyTokens !== null && ` of ${formatTokens(worker.dailyTokens)}`} tokens today
              {worker.allowance && ` · ${worker.allowance.beyond ? "on usage past its plan" : `${worker.allowance.left}% of its plan left`}`}
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What left the queue unfinished, with why, so a person can put it back. */
function Removed({ view, slug, canWrite }: { view: QueueView; slug: string; canWrite: boolean }) {
  return (
    <Card>
      <CardHeader title="Taken off" description="What the orchestrator retired as obsolete, and what was taken off the goal. Restoring a retired task reopens it." />
      <ul className="divide-y divide-rule">
        {view.removed.slice(0, 10).map((entry) => (
          <li key={entry.itemId} data-removed={entry.itemId} className="flex items-start justify-between gap-3 px-5 py-3">
            <div className="min-w-0 space-y-0.5">
              <Link href={entry.taskId ? routes.task(slug, entry.taskId) : routes.goal(slug, entry.goalId!)} scroll={false} className="text-sm wrap-anywhere text-ink-2 link">
                {entry.title}
              </Link>
              {entry.reason && <p className="text-sm text-ink-2">{entry.reason}</p>}
              <p className="text-xs text-muted">
                {entry.as === "retired" ? "Retired" : "Taken off"} by {entry.byName ?? "Phean"}, {timeAgo(entry.at)}
              </p>
            </div>
            {canWrite && (
              <ActionButton
                action={restoreQueueItemAction}
                workspace={slug}
                fields={{ queueId: view.queue.id, itemId: entry.itemId }}
                notice={`“${entry.title}” is back on the goal`}
                analytics={{ event: "queue_item_change", params: { change: "restore" } }}
                size="sm"
                variant="ghost"
                aria-label={`Restore “${entry.title}”`}
              >
                Restore
              </ActionButton>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

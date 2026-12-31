import type { Metadata } from "next";
import { X } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";

import { KanbanBoard } from "@/components/kanban-board";
import { ManualEntry } from "@/components/manual-entry";
import { PageHeader } from "@/components/page-header";
import { ProjectBar } from "@/components/project-bar";
import { ProjectFilter } from "@/components/project-filter";
import { ProjectsView, ProjectViewSwitch } from "@/components/projects-view";
import { TaskCalendar } from "@/components/task-calendar";
import { TaskLayoutSwitcher } from "@/components/task-layouts";
import { TaskMap } from "@/components/task-map";
import { TaskOptions } from "@/components/task-options";
import { TaskTable } from "@/components/task-table";
import { TimelineView } from "@/components/timeline-view";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/stat";
import { gridRange, monthGrid, parseMonth } from "@/lib/calendar";
import { isoDayFromToday } from "@/lib/dates";
import { subtreeIds } from "@/lib/goal-tree";
import { queryParam, routes } from "@/lib/routes";
import { BOARD_ROWS_COOKIE, parseBoardRows, type BoardRows } from "@/lib/swimlanes";
import { layoutMap } from "@/lib/task-map";
import { parseTableSort } from "@/lib/task-table";
import { parseHandoffFilter, parseProjectView, parseStatusFilter, parseTaskLayout, projectScope, type TaskLayout, type TaskQuery } from "@/lib/task-views";
import { requireWorkspace } from "@/server/auth/session";
import { listAgents } from "@/server/domain/agents";
import { listGoals, type GoalWithProgress } from "@/server/domain/goals";
import { browseTasks, getBoard } from "@/server/domain/overview";
import { can } from "@/server/domain/policy";
import type { Ctx } from "@/server/domain/context";
import { orNotFound, workspaceWorkflow } from "@/server/web";

/** Projects and Timeline are named in the tab and the browser's history; the other layouts are all Tasks. */
export async function generateMetadata({ searchParams }: PageProps<"/w/[slug]/board">): Promise<Metadata> {
  const layout = parseTaskLayout(queryParam((await searchParams).view));
  return { title: layout === "projects" ? "Projects" : layout === "timeline" ? "Timeline" : "Tasks" };
}

const DESCRIPTIONS: Record<TaskLayout, (canWrite: boolean) => string> = {
  board: (canWrite) => `Every task by stage, people's work above agents'.${canWrite ? " Drag a card to move it." : ""} Done shows the last 20.`,
  table: () => "Tasks as rows, open ones unless filtered. Sort from a column's heading.",
  projects: () => "Every project agents proposed or people set, with its progress rolled up from its sub-projects. Edit one here, or open it for its timetable, memory and documents.",
  timeline: () => "Where every task stood each day, for every project or the one you pick.",
  calendar: () => "Tasks on their due dates, a month at a time. Late ones are red.",
  map: () => "Projects, their tasks and subtasks as one tree.",
};

/** Says when a layout shows only the first tasks of more that match, so a cut list never passes for all of them. */
function Partial({ shown, total }: { shown: number; total: number }) {
  if (shown >= total) return null;
  return (
    <p role="note" className="border-b border-rule px-5 py-2.5 text-xs text-muted">
      Showing the {shown} most urgent of {total} tasks. Pick a project or a status to see the rest.
    </p>
  );
}

/** The layout a request asked for, drawn from the tasks the shared filters select. */
async function Layout({ layout, ctx, slug, query, goals, unfiled, canWrite, rows }: { layout: TaskLayout; ctx: Ctx; slug: string; query: TaskQuery; goals: GoalWithProgress[]; unfiled: number; canWrite: boolean; rows: BoardRows }) {
  const scope = { ...projectScope(query.project), heldBy: query.agent, status: parseStatusFilter(query.status), handoff: parseHandoffFilter(query.handoff) };
  if (layout === "board") {
    const board = await orNotFound(getBoard(ctx, { goalId: scope.goalId, unfiled: scope.unfiled, heldBy: scope.heldBy, handoff: scope.handoff }));
    return <KanbanBoard board={board} slug={slug} canWrite={canWrite} goals={goals} query={query} rows={rows} />;
  }
  if (layout === "timeline") return <TimelineView ctx={ctx} slug={slug} query={query} goals={goals} />;
  if (layout === "projects") return <ProjectsView ctx={ctx} slug={slug} view={parseProjectView(query.show)} goals={goals} unfiled={unfiled} />;
  const grid = layout === "calendar" ? monthGrid(parseMonth(query.month)) : null;
  // The calendar asks only for the weeks it shows, and counts what it cannot place.
  const [{ tasks, total }, undated] = await Promise.all([
    orNotFound(browseTasks(ctx, { ...scope, ...(grid ? { dueFrom: gridRange(grid).from, dueTo: gridRange(grid).to } : {}), undated: !grid && query.due === "none" })),
    grid ? browseTasks(ctx, { ...scope, undated: true, limit: 1 }).then((result) => result.total) : 0,
  ]);
  if (!tasks.length && !grid) {
    return (
      <Card>
        <CardBody>
          <EmptyState title="No tasks match">
            Try another status or project.{" "}
            <Link href={routes.board(slug, { view: layout })} className="font-semibold link">
              Clear the filters
            </Link>
          </EmptyState>
        </CardBody>
      </Card>
    );
  }
  if (grid) {
    return (
      <Card>
        <TaskCalendar grid={grid} tasks={tasks} undated={undated} slug={slug} query={query} />
      </Card>
    );
  }
  if (layout === "table") {
    return (
      <Card>
        <Partial shown={tasks.length} total={total} />
        <TaskTable tasks={tasks} slug={slug} sort={parseTableSort(query.sort, query.dir)} query={query} workflow={await workspaceWorkflow(slug)} />
      </Card>
    );
  }
  const shown = scope.goalId ? new Set(subtreeIds(goals, scope.goalId)) : null;
  const layoutGoals = shown ? goals.filter((goal) => shown.has(goal.id)) : scope.unfiled ? [] : goals;
  return (
    <Card>
      <Partial shown={tasks.length} total={total} />
      <TaskMap layout={layoutMap(layoutGoals, tasks)} tasks={tasks} goals={layoutGoals} slug={slug} />
    </Card>
  );
}

/** Every task, as a board, a table, a timeline, a calendar or a map with the same filters across them, and the projects they belong to. */
export default async function TasksPage({ params, searchParams }: PageProps<"/w/[slug]/board">) {
  const { slug } = await params;
  const raw = await searchParams;
  const query: TaskQuery = {
    view: queryParam(raw.view),
    // `goal` is the parameter's old name; links agents and people saved still carry it.
    project: queryParam(raw.project) ?? queryParam(raw.goal),
    agent: queryParam(raw.agent),
    status: queryParam(raw.status),
    lane: queryParam(raw.lane),
    sort: queryParam(raw.sort),
    dir: queryParam(raw.dir),
    month: queryParam(raw.month),
    due: queryParam(raw.due),
    handoff: queryParam(raw.handoff),
    days: queryParam(raw.days),
    show: queryParam(raw.show),
  };
  const layout = parseTaskLayout(query.view);
  const { ctx } = await requireWorkspace(slug);
  const { goalId } = projectScope(query.project);
  const [goals, agents, unfiled, late] = await Promise.all([
    listGoals(ctx, {}),
    query.agent ? listAgents(ctx, {}) : [],
    browseTasks(ctx, { unfiled: true, limit: 1 }).then((result) => result.total),
    goalId && layout !== "projects" ? orNotFound(browseTasks(ctx, { goalId, dueTo: isoDayFromToday(-1), limit: 1 })).then((result) => result.total) : 0,
  ]);
  const project = layout === "projects" ? undefined : goals.find((goal) => goal.id === goalId);
  const holder = query.agent ? agents.find((agent) => agent.id === query.agent) : undefined;
  const canWrite = can(ctx.actor, "task:write");
  const rows = parseBoardRows((await cookies()).get(BOARD_ROWS_COOKIE)?.value);

  return (
    <>
      <PageHeader
        title="Tasks"
        description={DESCRIPTIONS[layout](canWrite)}
        inlineActions
        actions={<ManualEntry slug={slug} goals={goals} goalId={layout === "projects" ? undefined : goalId} onlyProject={layout === "projects"} canAddTask={canWrite} canAddGoal={can(ctx.actor, "goal:write")} />}
      />
      {/* The toolbar is the layout and the project; status, handoff and the board's rows and lanes sit behind Filters. */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <TaskLayoutSwitcher slug={slug} layout={layout} query={query} />
        <div className="ml-auto flex items-center gap-2 max-sm:w-full">
          {layout === "projects" ? (
            <ProjectViewSwitch slug={slug} query={query} view={parseProjectView(query.show)} />
          ) : (
            <>
              <Suspense>
                <ProjectFilter
                  projects={goals.map(({ id, title, depth, status, rollup }) => ({ id, title, depth, status, open: rollup.open }))}
                  selected={query.project}
                  unfiled={unfiled}
                  allHref={routes.goals(slug)}
                />
              </Suspense>
              <TaskOptions slug={slug} layout={layout} query={query} rows={rows} canEditLanes={can(ctx.actor, "workflow:manage")} />
            </>
          )}
        </div>
      </div>
      {project && <ProjectBar slug={slug} clearHref={routes.board(slug, { ...query, project: undefined })} goal={project} goals={goals} late={late} canEdit={can(ctx.actor, "goal:write")} canDecide={can(ctx.actor, "goal:decide")} />}
      {layout === "table" && query.due === "none" && (
        <p className="-mt-2 mb-5 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          Showing tasks with no due date.
          <Link href={routes.board(slug, { ...query, due: undefined })} className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink link">
            <X className="size-3.5" aria-hidden />
            Show every task
          </Link>
        </p>
      )}
      {query.agent && layout !== "projects" && (
        <p className="-mt-2 mb-5 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          Showing what {holder?.name ?? "this agent"} holds. Release a task from its ⋯ menu to hand it back.
          <Link href={routes.board(slug, { ...query, agent: undefined })} className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink link">
            <X className="size-3.5" aria-hidden />
            Show every task
          </Link>
        </p>
      )}
      <Layout layout={layout} ctx={ctx} slug={slug} query={query} goals={goals} unfiled={unfiled} canWrite={canWrite} rows={rows} />
    </>
  );
}


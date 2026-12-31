import { ArrowRight, Folder } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { FlowLegend } from "@/components/charts/flow-bar";
import { TaskLine } from "@/components/task-card";
import { Card, CardBody } from "@/components/ui/card";
import { ExpandableRow } from "@/components/ui/expandable-row";
import { segment, SEGMENTED } from "@/components/ui/segmented";
import { EmptyState } from "@/components/ui/stat";
import { isPastDue } from "@/lib/dates";
import type { GoalStatus } from "@/lib/domain";
import { pluralize } from "@/lib/format";
import { subtreeIds } from "@/lib/goal-tree";
import { routes } from "@/lib/routes";
import { carriedFilters, NO_PROJECT, PROJECT_VIEWS, type ProjectView, type TaskQuery } from "@/lib/task-views";
import type { Ctx } from "@/server/domain/context";
import type { GoalWithProgress } from "@/server/domain/goals";
import { can } from "@/server/domain/policy";
import { listGoalTasks, type TaskView } from "@/server/domain/tasks";

import { ApproveProject, ProjectActions } from "./project-actions";
import { ProjectLine } from "./project-line";

/** How many of a goal's tasks the peek lists before pointing to the goal itself. */
const PEEK_LIMIT = 8;

/** A goal's own tasks for the peek: open ones, most urgent first, then the done ones as a count. */
function GoalPeek({ goal, tasks, slug }: { goal: GoalWithProgress; tasks: readonly TaskView[]; slug: string }) {
  const open = tasks.filter((task) => task.status !== "done");
  const done = tasks.length - open.length;
  const shown = open.slice(0, PEEK_LIMIT);
  const below = goal.rollup.open - open.length;
  return (
    <div className="mt-2 mb-1 rounded-md bg-fill/60 px-4 py-1">
      {goal.description && <p className="line-clamp-3 border-b border-rule py-2.5 text-sm text-ink-2 lg:hidden">{goal.description}</p>}
      {shown.length > 0 ? (
        <ul aria-label={`Open tasks in ${goal.title}`}>
          {shown.map((task) => (
            <TaskLine key={task.id} task={task} slug={slug} />
          ))}
        </ul>
      ) : (
        <p className="py-3 text-sm text-muted">{tasks.length ? "Every task here is done." : "No tasks filed directly under this project."}</p>
      )}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule py-2.5 text-xs text-muted">
        {open.length > shown.length && <span>{pluralize(open.length - shown.length, "more open task")}</span>}
        {below > 0 && <span>{pluralize(below, "open task")} in its sub-projects</span>}
        {done > 0 && <span>{pluralize(done, "done task")}</span>}
        <Link href={routes.board(slug, goal.id)} className="font-semibold link">
          Open on the board
        </Link>
      </p>
    </div>
  );
}

/** Which projects the view lists, in the toolbar where the other layouts have their project filter. */
export function ProjectViewSwitch({ slug, view, query }: { slug: string; view: ProjectView; query: TaskQuery }) {
  return (
    <nav aria-label="Show projects" className={SEGMENTED}>
      {(Object.keys(PROJECT_VIEWS) as ProjectView[]).map((key) => (
        <Link key={key} href={routes.board(slug, { ...carriedFilters(query), view: "projects", show: key === "open" ? undefined : key })} aria-current={key === view ? "page" : undefined} className={segment(key === view)}>
          {PROJECT_VIEWS[key].label}
        </Link>
      ))}
    </nav>
  );
}

interface ProjectsViewProps {
  ctx: Ctx;
  slug: string;
  view: ProjectView;
  goals: GoalWithProgress[];
  /** The project the other layouts are narrowed to, marked here so that going back holds no surprise. */
  selected?: string;
  /** Open tasks in no project. */
  unfiled: number;
}

/** The Tasks page's Projects: every project as one line (its station, progress and what is late), each opening onto its own tasks and edited in place. */
export async function ProjectsView({ ctx, slug, view, goals, selected, unfiled }: ProjectsViewProps) {
  const tasks = await listGoalTasks(ctx, {});
  const statuses: readonly GoalStatus[] = PROJECT_VIEWS[view].statuses;
  const among = goals.filter((goal) => statuses.includes(goal.status));
  // Under All, projects still open come before finished ones, each with its sub-projects.
  const finished = new Set(among.filter((goal) => goal.depth === 0 && !PROJECT_VIEWS.open.statuses.some((status) => status === goal.status)).flatMap((goal) => subtreeIds(goals, goal.id)));
  const shown = [...among.filter((goal) => !finished.has(goal.id)), ...among.filter((goal) => finished.has(goal.id))];
  // A project's place in the tree only reads when its parents are listed too.
  const listed = new Set(shown.map((goal) => goal.id));
  const depthOf = (goal: GoalWithProgress): number => (goal.parentId && listed.has(goal.parentId) ? goal.depth : 0);
  const titles = new Map(goals.map((goal) => [goal.id, goal.title]));
  const byGoal = Map.groupBy(tasks, (task) => task.goalId ?? "");
  const late = tasks.filter((task) => task.status !== "done" && isPastDue(task.dueDate));
  const lateIn = (goalId: string) => {
    const ids = new Set(subtreeIds(goals, goalId));
    return late.filter((task) => task.goalId && ids.has(task.goalId)).length;
  };
  const canEdit = can(ctx.actor, "goal:write");
  const canDecide = can(ctx.actor, "goal:decide");

  return (
    <Card>
      <CardBody className="py-1">
        {shown.length === 0 ? (
          <EmptyState icon={<Folder />} title={view === "open" ? "No open projects" : view === "all" ? "No projects yet" : `No ${PROJECT_VIEWS[view].label.toLowerCase()} projects`}>
            {view === "open" || view === "all" ? "Agents propose projects as they triage the inbox. You can also start one with New project." : view === "abandoned" ? "Projects a person abandons, and proposals they reject, land here." : "Projects land here once a person marks them completed."}
          </EmptyState>
        ) : (
          <ul aria-label="Projects">
            {shown.map((goal) => {
              const own = byGoal.get(goal.id) ?? [];
              return (
                <li key={goal.id} data-goal={goal.id} aria-current={goal.id === selected || undefined} data-selected={goal.id === selected || undefined} className="relative -mx-2 border-b border-rule py-2.5 pr-2 pl-[calc(var(--depth)*var(--step)+0.5rem)] [--step:1.5rem] last:border-b-0 max-sm:[--step:0.875rem] data-selected:rounded-md data-selected:bg-accent-tint/50 data-selected:before:absolute data-selected:before:inset-y-1.5 data-selected:before:left-0 data-selected:before:w-0.5 data-selected:before:rounded-full data-selected:before:bg-accent" style={{ "--depth": depthOf(goal) } as CSSProperties}>
                  <ExpandableRow
                    subject={`in ${goal.title}`}
                    count="Tasks"
                    header={<ProjectLine slug={slug} goal={goal} listed selected={goal.id === selected} within={goal.parentId && !listed.has(goal.parentId) ? titles.get(goal.parentId) : undefined} late={lateIn(goal.id)} approve={<ApproveProject slug={slug} goal={goal} canDecide={canDecide} />} />}
                    actions={<ProjectActions slug={slug} goal={goal} goals={goals} canEdit={canEdit} canDecide={canDecide} listed />}
                    panel={<GoalPeek goal={goal} tasks={own} slug={slug} />}
                  />
                </li>
              );
            })}
          </ul>
        )}
        <div className="-mx-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-rule px-2 py-3 empty:hidden">
          {unfiled > 0 && (view === "open" || view === "all") && (
            <Link href={routes.board(slug, { project: NO_PROJECT })} className="inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink link">
              {pluralize(unfiled, "open task")} in no project
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          )}
          {shown.length > 0 && <FlowLegend className="sm:ml-auto" />}
        </div>
      </CardBody>
    </Card>
  );
}

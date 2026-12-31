import { ArrowRight, Folder } from "lucide-react";
import Link from "next/link";

import { TaskLine } from "@/components/task-card";
import { Card, CardBody } from "@/components/ui/card";
import { ExpandableRow } from "@/components/ui/expandable-row";
import { segment, SEGMENTED } from "@/components/ui/segmented";
import { EmptyState } from "@/components/ui/stat";
import { isPastDue } from "@/lib/dates";
import type { GoalStatus } from "@/lib/domain";
import { pluralize } from "@/lib/format";
import { routes } from "@/lib/routes";
import { NO_PROJECT, PROJECT_VIEWS, type ProjectView } from "@/lib/task-views";
import type { Ctx } from "@/server/domain/context";
import type { GoalWithProgress } from "@/server/domain/goals";
import { can } from "@/server/domain/policy";
import { listGoalTasks, type TaskView } from "@/server/domain/tasks";

import { ProjectActions } from "./project-actions";
import { ProjectLine } from "./project-line";

/** How many of a goal's tasks the peek lists before pointing to the goal itself. */
const PEEK_LIMIT = 8;

/** A goal's own tasks for the peek: open ones, most urgent first, then the done ones as a count. */
function GoalPeek({ goal, tasks, slug }: { goal: GoalWithProgress; tasks: readonly TaskView[]; slug: string }) {
  const open = tasks.filter((task) => task.status !== "done");
  const done = tasks.length - open.length;
  const shown = open.slice(0, PEEK_LIMIT);
  return (
    <div className="mt-2 mb-1 rounded-md bg-fill/60 px-4 py-1">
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
        {done > 0 && <span>{pluralize(done, "done task")}</span>}
        <Link href={routes.board(slug, goal.id)} className="font-semibold link">
          See them on the board
        </Link>
      </p>
    </div>
  );
}

/** Which projects the view lists, in the toolbar where the other layouts have their project filter. */
export function ProjectViewSwitch({ slug, view }: { slug: string; view: ProjectView }) {
  return (
    <nav aria-label="Show projects" className={SEGMENTED}>
      {(Object.keys(PROJECT_VIEWS) as ProjectView[]).map((key) => (
        <Link key={key} href={routes.goals(slug, key === "open" ? undefined : key)} aria-current={key === view ? "page" : undefined} className={segment(key === view)}>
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
  /** Open tasks in no project. */
  unfiled: number;
}

/** The Tasks page's Projects: every project as one line (its station, progress and what is late), each opening onto its own tasks and edited in place. */
export async function ProjectsView({ ctx, slug, view, goals, unfiled }: ProjectsViewProps) {
  const tasks = await listGoalTasks(ctx, {});
  const statuses: readonly GoalStatus[] = PROJECT_VIEWS[view].statuses;
  const shown = goals.filter((goal) => statuses.includes(goal.status));
  // A project's place in the tree only reads when its parents are listed too.
  const listed = new Set(shown.map((goal) => goal.id));
  const depthOf = (goal: GoalWithProgress): number => (goal.parentId && listed.has(goal.parentId) ? goal.depth : 0);
  const byGoal = Map.groupBy(tasks, (task) => task.goalId ?? "");
  const canEdit = can(ctx.actor, "goal:write");
  const canDecide = can(ctx.actor, "goal:decide");

  return (
    <Card>
      <CardBody className="py-1">
        {shown.length === 0 ? (
          <EmptyState icon={<Folder />} title={view === "open" ? "No open projects" : view === "all" ? "No projects yet" : `No ${PROJECT_VIEWS[view].label.toLowerCase()} projects`}>
            {view === "open" || view === "all" ? "Agents propose projects as they triage the inbox. You can also start one with Add manually." : "Projects land here once a person marks them."}
          </EmptyState>
        ) : (
          <ul aria-label="Projects">
            {shown.map((goal) => {
              const own = byGoal.get(goal.id) ?? [];
              const open = own.filter((task) => task.status !== "done");
              return (
                <li key={goal.id} data-goal={goal.id} className="border-b border-rule py-2.5 last:border-b-0" style={{ paddingLeft: `${depthOf(goal) * 1.5}rem` }}>
                  <ExpandableRow
                    subject={`in ${goal.title}`}
                    count={own.length ? pluralize(open.length, "open task") : "No tasks"}
                    header={<ProjectLine slug={slug} goal={goal} late={open.filter((task) => isPastDue(task.dueDate)).length} />}
                    actions={<ProjectActions slug={slug} goal={goal} goals={goals} canEdit={canEdit} canDecide={canDecide} />}
                    panel={<GoalPeek goal={goal} tasks={own} slug={slug} />}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {unfiled > 0 && view === "open" && (
          <p className="border-t border-rule py-3 text-sm">
            <Link href={routes.board(slug, { view: "table", project: NO_PROJECT })} className="inline-flex items-center gap-1.5 text-ink-2 hover:text-ink link">
              {pluralize(unfiled, "open task")} in no project
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </p>
        )}
      </CardBody>
    </Card>
  );
}

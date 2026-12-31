import { ProjectActions } from "./project-actions";
import { ProjectLine } from "./project-line";
import type { GoalWithProgress } from "@/server/domain/goals";

interface ProjectBarProps {
  slug: string;
  goal: GoalWithProgress;
  goals: readonly GoalWithProgress[];
  late: number;
  canEdit: boolean;
  canDecide: boolean;
}

/** The project the Tasks page is narrowed to: where it stands, with its editing in reach. */
export function ProjectBar({ slug, goal, goals, late, canEdit, canDecide }: ProjectBarProps) {
  return (
    <section aria-label={`Project: ${goal.title}`} data-project-bar className="surface mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-rule/80 py-2 pr-2 pl-4">
      <ProjectLine slug={slug} goal={goal} late={late} />
      <ProjectActions slug={slug} goal={goal} goals={goals} canEdit={canEdit} canDecide={canDecide} />
    </section>
  );
}

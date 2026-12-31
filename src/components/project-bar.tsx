import { X } from "lucide-react";
import Link from "next/link";

import { ApproveProject, ProjectActions } from "./project-actions";
import { ProjectLine } from "./project-line";
import { buttonClasses } from "./ui/button";

import type { GoalWithProgress } from "@/server/domain/goals";

interface ProjectBarProps {
  slug: string;
  goal: GoalWithProgress;
  goals: readonly GoalWithProgress[];
  late: number;
  canEdit: boolean;
  canDecide: boolean;
  /** The same view without the project. */
  clearHref: string;
}

/** The project the Tasks page is narrowed to: where it stands, with its editing in reach. */
export function ProjectBar({ slug, goal, goals, late, canEdit, canDecide, clearHref }: ProjectBarProps) {
  return (
    <section aria-label="Selected project" data-project-bar className="surface mb-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg max-sm:gap-x-2 max-sm:[--row-buttons:9.5rem] border border-rule/80 py-2 pr-2 pl-4 max-sm:pr-3 max-sm:pl-3">
      <ProjectLine slug={slug} goal={goal} late={late} approve={<ApproveProject slug={slug} goal={goal} canDecide={canDecide} />} />
      <div className="flex shrink-0 items-center gap-1 max-sm:order-1 max-sm:self-start">
        <ProjectActions slug={slug} goal={goal} goals={goals} canEdit={canEdit} canDecide={canDecide} />
        <Link href={clearHref} title="Show every project" className={buttonClasses("ghost", "sm", "px-2 max-sm:order-2")}>
          <X aria-hidden />
          <span className="sr-only">Show every project</span>
        </Link>
      </div>
      {goal.description && <p className="line-clamp-1 w-full pr-2 text-sm text-muted max-sm:order-3 lg:hidden">{goal.description}</p>}
    </section>
  );
}

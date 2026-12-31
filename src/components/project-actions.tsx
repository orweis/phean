import { Check, Ellipsis, FolderOpen, Pencil, RotateCcw, Trophy, X, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { setGoalStatusAction } from "@/app/w/[slug]/actions";
import type { GoalStatus } from "@/lib/domain";
import { pluralize, truncate } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { Tracked } from "@/lib/tracked";
import type { GoalWithProgress } from "@/server/domain/goals";

import { EditProjectForm } from "./project-edit";
import { ActionButton } from "./ui/action-button";
import { buttonClasses } from "./ui/button";
import { Popover } from "./ui/popover";

interface Move {
  label: string;
  to: GoalStatus;
  icon: LucideIcon;
  /** What the status region says, before the project's title. */
  said: string;
  analytics?: Tracked;
}

/** The status changes a project's menu offers; each can be undone, so none asks first. */
const MOVES: Record<GoalStatus, readonly Move[]> = {
  proposed: [{ label: "Reject", to: "abandoned", icon: X, said: "Rejected", analytics: { event: "goal_decide", params: { decision: "reject" } } }],
  active: [
    { label: "Mark achieved", to: "achieved", icon: Trophy, said: "Achieved", analytics: { event: "goal_decide", params: { decision: "achieved" } } },
    { label: "Abandon", to: "abandoned", icon: X, said: "Abandoned", analytics: { event: "goal_decide", params: { decision: "abandon" } } },
  ],
  achieved: [{ label: "Reopen", to: "active", icon: RotateCcw, said: "Reopened" }],
  abandoned: [{ label: "Reactivate", to: "active", icon: RotateCcw, said: "Reactivated" }],
};

interface ProjectActionsProps {
  slug: string;
  goal: GoalWithProgress;
  goals: readonly GoalWithProgress[];
  canEdit: boolean;
  canDecide: boolean;
}

/**
 * What a person does to a project without leaving Tasks: approve it while it is proposed, edit it in
 * place, and move it on from its ⋯ menu. A status change is undone from the status region.
 */
export function ProjectActions({ slug, goal, goals, canEdit, canDecide }: ProjectActionsProps) {
  const quoted = `“${truncate(goal.title, 60)}”`;
  const undo = { action: setGoalStatusAction, fields: { goalId: goal.id, status: goal.status }, done: `${quoted} is ${goal.status} again.` };
  return (
    <div className="flex shrink-0 items-center gap-1">
      {canDecide && goal.status === "proposed" && (
        <ActionButton
          action={setGoalStatusAction}
          workspace={slug}
          fields={{ goalId: goal.id, status: "active" }}
          notice={`Approved ${quoted}`}
          undo={undo}
          analytics={{ event: "goal_decide", params: { decision: "approve" } }}
          size="sm"
          variant="tinted"
        >
          <Check aria-hidden />
          Approve
        </ActionButton>
      )}
      {canEdit && (
        <Popover lazy variant="ghost" icon={<Pencil aria-hidden />} label={<span className="sr-only">Edit</span>} triggerLabel={`Edit ${goal.title}`} triggerClassName="px-2" title="Edit project">
          <EditProjectForm slug={slug} goal={goal} goals={goals} />
        </Popover>
      )}
      <Popover menu variant="ghost" label={<Ellipsis aria-hidden />} triggerLabel={`More actions for ${goal.title}`} triggerClassName="px-2">
        <Link href={routes.goal(slug, goal.id)} className={buttonClasses("ghost", "menu")}>
          <FolderOpen aria-hidden />
          Open project
        </Link>
        {canDecide &&
          MOVES[goal.status].map(({ label, to, icon: Icon, said, analytics }) => (
            <ActionButton
              key={to}
              action={setGoalStatusAction}
              workspace={slug}
              fields={{ goalId: goal.id, status: to }}
              notice={`${said} ${quoted}${to === "achieved" && goal.rollup.open ? `, with ${pluralize(goal.rollup.open, "task")} still open` : ""}`}
              undo={undo}
              analytics={analytics}
              closeOnSuccess
              size="menu"
              variant="ghost"
            >
              <Icon aria-hidden />
              {label}
            </ActionButton>
          ))}
      </Popover>
    </div>
  );
}

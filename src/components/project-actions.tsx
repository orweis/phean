import { Ban, Check, CircleCheckBig, Ellipsis, KanbanSquare, Pencil, RotateCcw, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { setGoalStatusAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
import { GOAL_STATUS_META, type GoalStatus } from "@/lib/domain";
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
  proposed: [{ label: "Reject", to: "abandoned", icon: Ban, said: "Rejected", analytics: { event: "goal_decide", params: { decision: "reject" } } }],
  active: [
    { label: "Mark completed", to: "achieved", icon: CircleCheckBig, said: "Completed", analytics: { event: "goal_decide", params: { decision: "achieved" } } },
    { label: "Abandon", to: "abandoned", icon: Ban, said: "Abandoned", analytics: { event: "goal_decide", params: { decision: "abandon" } } },
  ],
  achieved: [{ label: "Reopen", to: "active", icon: RotateCcw, said: "Reopened" }],
  abandoned: [{ label: "Reopen", to: "active", icon: RotateCcw, said: "Reopened" }],
};

const quotedTitle = (goal: GoalWithProgress) => `“${truncate(goal.title, 60)}”`;
const undoOf = (goal: GoalWithProgress) => ({ action: setGoalStatusAction, fields: { goalId: goal.id, status: goal.status }, done: `${quotedTitle(goal)} is ${GOAL_STATUS_META[goal.status].label.toLowerCase()} again.` });

/** The one decision a proposed project waits for. */
export function ApproveProject({ slug, goal, canDecide }: { slug: string; goal: GoalWithProgress; canDecide: boolean }) {
  if (!canDecide || goal.status !== "proposed") return null;
  return (
    <ActionButton
      action={setGoalStatusAction}
      workspace={slug}
      fields={{ goalId: goal.id, status: "active" }}
      notice={`Approved ${quotedTitle(goal)}`}
      undo={undoOf(goal)}
      analytics={{ event: "goal_decide", params: { decision: "approve" } }}
      size="sm"
      variant="tinted"
    >
      <Check aria-hidden />
      Approve
    </ActionButton>
  );
}

/** In a list the pencil waits for the row a mouse or the keyboard is on, so many rows stay quiet; touch always shows it. */
const LISTED_EDIT = "sm:pointer-fine:opacity-0 sm:pointer-fine:group-hover/row:opacity-100 sm:pointer-fine:group-focus-within/row:opacity-100 sm:pointer-fine:group-has-[:popover-open]/row:opacity-100";

interface ProjectActionsProps {
  slug: string;
  goal: GoalWithProgress;
  goals: readonly GoalWithProgress[];
  canEdit: boolean;
  canDecide: boolean;
  /** In a list of projects, where the menu leads to the project's tasks. */
  listed?: boolean;
}

/**
 * What a person does to a project without leaving Tasks: edit it in place, and move it on from its ⋯ menu. A status change is undone from the status region.
 */
export function ProjectActions({ slug, goal, goals, canEdit, canDecide, listed = false }: ProjectActionsProps) {
  const quoted = quotedTitle(goal);
  const undo = undoOf(goal);
  const moves = canDecide ? MOVES[goal.status] : [];
  return (
    <div className="flex shrink-0 items-center gap-1 max-sm:order-1 max-sm:self-start">
      {canEdit && (
        <Popover lazy variant="ghost" icon={<Pencil aria-hidden />} label={<span className="sr-only">Edit</span>} triggerLabel={`Edit ${goal.title}`} triggerClassName={cx("px-2", listed && LISTED_EDIT)} title="Edit project">
          <EditProjectForm slug={slug} goal={goal} goals={goals} />
        </Popover>
      )}
      {(listed || moves.length > 0) && (
        <Popover menu variant="ghost" label={<Ellipsis aria-hidden />} triggerLabel={`More actions for ${goal.title}`} triggerClassName="px-2">
          {listed && (
            <Link href={routes.board(slug, goal.id)} className={buttonClasses("ghost", "menu")}>
              <KanbanSquare aria-hidden />
              Open on the board
            </Link>
          )}
          {moves.map(({ label, to, icon: Icon, said, analytics }) => (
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
      )}
    </div>
  );
}

import { Ban, Check, CircleCheckBig, RotateCcw, type LucideIcon } from "lucide-react";

import { setGoalStatusAction } from "@/app/w/[slug]/actions";
import type { GoalStatus } from "@/lib/domain";
import { pluralize } from "@/lib/format";
import type { Tracked } from "@/lib/tracked";

import type { ButtonSize, ButtonVariant } from "./ui/button";
import { ActionButton } from "./ui/action-button";

interface Transition {
  label: string;
  to: GoalStatus;
  icon: LucideIcon;
  variant: ButtonVariant;
  confirm?: string;
  /** What analytics calls the decision (`goal_decide`); reopening is not one. */
  decision?: "approve" | "reject" | "achieved" | "abandon";
}

/** The human decisions available from each goal status. */
const TRANSITIONS: Record<GoalStatus, readonly Transition[]> = {
  proposed: [
    { label: "Approve", to: "active", icon: Check, variant: "primary", decision: "approve" },
    { label: "Reject", to: "abandoned", icon: Ban, variant: "ghost", decision: "reject" },
  ],
  active: [
    { label: "Mark completed", to: "achieved", icon: CircleCheckBig, variant: "primary", decision: "achieved" },
    { label: "Abandon", to: "abandoned", icon: Ban, variant: "ghost", confirm: "Abandon this project? Its tasks stay where they are.", decision: "abandon" },
  ],
  achieved: [{ label: "Reopen", to: "active", icon: RotateCcw, variant: "secondary" }],
  abandoned: [{ label: "Reopen", to: "active", icon: RotateCcw, variant: "secondary" }],
};

interface GoalStatusActionsProps {
  goalId: string;
  status: GoalStatus;
  slug: string;
  size?: ButtonSize;
  /** Open tasks under the goal: closing a goal with live work is rare, so it asks first. */
  openTasks?: number;
}

export function GoalStatusActions({ goalId, status, slug, size = "md", openTasks = 0 }: GoalStatusActionsProps) {
  return (
    <div className="flex shrink-0 flex-wrap gap-1.5">
      {TRANSITIONS[status].map(({ label, to, icon: Icon, variant, confirm, decision }) => (
        <ActionButton
          key={to}
          action={setGoalStatusAction}
          workspace={slug}
          fields={{ goalId, status: to }}
          confirm={to === "achieved" && openTasks > 0 ? `Mark completed with ${pluralize(openTasks, "task")} still open?` : confirm}
          analytics={decision ? ({ event: "goal_decide", params: { decision } } satisfies Tracked) : undefined}
          size={size}
          variant={variant}
        >
          <Icon aria-hidden />
          {label}
        </ActionButton>
      ))}
    </div>
  );
}

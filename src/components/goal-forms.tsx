import { Plus } from "lucide-react";

import { createGoalAction, updateGoalAction } from "@/app/w/[slug]/actions";
import { GOAL_MAX_DEPTH, LIMITS } from "@/lib/domain";
import { subtreeIds } from "@/lib/goal-tree";
import type { Goal, GoalWithProgress } from "@/server/domain/goals";

import { GoalField } from "./goal-options";
import { ActionForm, type FormAction } from "./ui/action-form";
import { Field, Input, Textarea } from "./ui/field";
import { PopoverCancel } from "./ui/popover";
import { SubmitButton } from "./ui/submit-button";

/**
 * Goals that can take another level of children. A goal cannot move under itself or its own
 * sub-goals; its current parent stays listed so saving other edits never moves it.
 */
function parentChoices(goals: readonly GoalWithProgress[], moving?: Goal): GoalWithProgress[] {
  const blocked = new Set(moving ? subtreeIds(goals, moving.id) : []);
  return goals.filter(
    (goal) => goal.id === moving?.parentId || (!blocked.has(goal.id) && goal.depth < GOAL_MAX_DEPTH - 1 && goal.status !== "abandoned"),
  );
}

export function NewGoalForm({ slug, goals, parentGoalId }: { slug: string; goals: readonly GoalWithProgress[]; parentGoalId?: string }) {
  return (
    <ActionForm action={createGoalAction} workspace={slug} className="space-y-3" analytics={[{ event: "goal_create" }, { event: "task_create_manual", params: { as: "goal" } }]}>
      <Field label="Title" htmlFor="new-goal-title">
        <Input id="new-goal-title" name="title" required maxLength={LIMITS.title} placeholder="Close Q3 books" />
      </Field>
      <Field label="Description" htmlFor="new-goal-description">
        <Textarea id="new-goal-description" name="description" maxLength={LIMITS.text} placeholder="What does done look like?" />
      </Field>
      <GoalField
        id="new-goal-parent"
        name="parentGoalId"
        label="Part of"
        none="None (top level)"
        goals={parentChoices(goals)}
        value={parentGoalId}
        locked={Boolean(parentGoalId)}
      />
      <div className="flex items-center gap-2">
        <SubmitButton variant="primary">
          <Plus aria-hidden />
          {parentGoalId ? "Add sub-project" : "Create project"}
        </SubmitButton>
        <PopoverCancel />
      </div>
    </ActionForm>
  );
}

const BLANK_TITLE = "blank_title";

/** A form leaves blank fields out, so a title of only spaces would come back as saved with nothing changed. The form says so at the field. */
const saveProject: FormAction = async (state, form) =>
  String(form.get("title") ?? "").trim() ? updateGoalAction(state, form) : { status: "error", code: BLANK_TITLE, at: Date.now() };

/** Runs once, as the message appears: a function made on each render would take focus back whenever the page refreshed. */
const focusTitle = (message: HTMLElement | null) => {
  message?.parentElement?.querySelector("input")?.focus();
};

export function EditGoalForm({ slug, goal, goals }: { slug: string; goal: Goal; goals: readonly GoalWithProgress[] }) {
  return (
    <ActionForm action={saveProject} workspace={slug} className="space-y-3" notice="Saved “{title}”" closeOnSuccess>
      {(state) => (
        <>
          <input type="hidden" name="goalId" value={goal.id} />
          <Field label="Title" htmlFor={`edit-goal-title-${goal.id}`}>
            <Input
              id={`edit-goal-title-${goal.id}`}
              name="title"
              required
              maxLength={LIMITS.title}
              defaultValue={goal.title}
              aria-invalid={state.code === BLANK_TITLE || undefined}
              aria-describedby={state.code === BLANK_TITLE ? `edit-goal-title-error-${goal.id}` : undefined}
            />
            {state.code === BLANK_TITLE && (
              <p ref={focusTitle} id={`edit-goal-title-error-${goal.id}`} role="alert" className="text-xs font-semibold text-late-ink">
                A title needs more than spaces.
              </p>
            )}
          </Field>
          <Field label="Description" htmlFor={`edit-goal-description-${goal.id}`}>
            <Textarea id={`edit-goal-description-${goal.id}`} name="description" maxLength={LIMITS.text} defaultValue={goal.description} />
          </Field>
          <GoalField id={`edit-goal-parent-${goal.id}`} name="parentGoalId" label="Part of" none="None (top level)" goals={parentChoices(goals, goal)} value={goal.parentId} />
          <div className="flex items-center gap-2">
            <SubmitButton variant="primary">Save changes</SubmitButton>
            <PopoverCancel />
          </div>
        </>
      )}
    </ActionForm>
  );
}

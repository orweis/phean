import { Plus } from "lucide-react";

import type { GoalWithProgress } from "@/server/domain/goals";

import { AddTaskForm } from "./add-task-form";
import { NewGoalForm } from "./goal-forms";
import { Popover } from "./ui/popover";
import { RADIO_SEGMENT, SEGMENTED } from "./ui/segmented";

const KINDS = [
  { value: "task", label: "Task" },
  { value: "goal", label: "Project" },
] as const;

interface ManualEntryProps {
  slug: string;
  goals: readonly GoalWithProgress[];
  /** Pre-selects the goal a new task is filed under, such as the board's goal filter. */
  goalId?: string;
  /** The Projects view's button: it says "New project" and adds nothing else. */
  onlyProject?: boolean;
  canAddTask: boolean;
  canAddGoal: boolean;
  /** On the overview's hill: a pane of clear glass, an icon under 768px. */
  glass?: boolean;
}

/**
 * How a person adds a task or goal by hand. Agents are meant to fill the ledger, so this stays a
 * ghost button that never competes with the page's own actions. The Task/Goal switch is a pair of
 * radios read by `:has()`, so it works without client JavaScript; the radios share one name, so
 * render this once per page.
 */
export function ManualEntry({ slug, goals, goalId, onlyProject = false, canAddTask, canAddGoal, glass = false }: ManualEntryProps) {
  if (!canAddTask && !canAddGoal) return null;
  if (onlyProject) {
    if (!canAddGoal) return null;
    return (
      <Popover variant="secondary" className="sm:w-96" icon={<Plus aria-hidden />} label="New project" title="New project">
        <NewGoalForm slug={slug} goals={goals} />
      </Popover>
    );
  }
  const both = canAddTask && canAddGoal;
  return (
    <Popover variant={glass ? "secondary" : "ghost"} glass={glass} align={glass ? "left" : undefined} className="sm:w-96" icon={<Plus aria-hidden />} label={<span className={glass ? "max-md:sr-only" : "max-sm:sr-only"}>Add manually</span>} triggerClassName={glass ? "max-md:px-2.5" : "max-sm:px-2"} title="Add manually">
      <div className="group/entry">
        <p className="text-xs text-muted">Agents capture most work for you. Add what they cannot see.</p>
        {both && (
          <fieldset className={`mt-3 ${SEGMENTED}`}>
            <legend className="sr-only">What to add</legend>
            {KINDS.map(({ value, label }) => (
              <label key={value} className={RADIO_SEGMENT}>
                <input type="radio" name="manual-entry-kind" value={value} data-kind={value} defaultChecked={value === "task"} className="sr-only" />
                {label}
              </label>
            ))}
          </fieldset>
        )}
        <div className="mt-4">
          {canAddTask && (
            <div className={both ? "group-has-[[data-kind=goal]:checked]/entry:hidden" : undefined}>
              <AddTaskForm slug={slug} goals={goals} goalId={goalId} />
            </div>
          )}
          {canAddGoal && (
            <div className={both ? "hidden group-has-[[data-kind=goal]:checked]/entry:block" : undefined}>
              <NewGoalForm slug={slug} goals={goals} />
            </div>
          )}
        </div>
      </div>
    </Popover>
  );
}

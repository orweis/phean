import { Plus } from "lucide-react";

import { addQueueTaskAction, addToQueueAction } from "@/app/w/[slug]/actions";
import { LIMITS } from "@/lib/domain";

import { GoalOptions, type GoalOption } from "../goal-options";
import { ActionForm } from "../ui/action-form";
import { Field, Input, Select, Textarea } from "../ui/field";
import { Popover, PopoverCancel } from "../ui/popover";
import { SubmitButton } from "../ui/submit-button";

/** A new task straight onto the queue; the orchestrator gives it its place. */
export function AddQueueTask({ slug, queueId }: { slug: string; queueId: string }) {
  return (
    <Popover variant="ghost" icon={<Plus aria-hidden />} label="Add task" title="Add a task to the goal" className="sm:w-96">
      <ActionForm action={addQueueTaskAction} workspace={slug} notice="Added. The orchestrator will place it." closeOnSuccess analytics={{ event: "queue_add", params: { what: "new_task", from: "queue" } }} className="space-y-3">
        <input type="hidden" name="queueId" value={queueId} />
        <Field label="Task" htmlFor="queue-task-title">
          <Input id="queue-task-title" name="title" required maxLength={LIMITS.title} placeholder="Fix the login loop on Safari" />
        </Field>
        <Field label="Notes" htmlFor="queue-task-notes" hint="What you know already. The orchestrator can add to it.">
          <Textarea id="queue-task-notes" name="description" maxLength={LIMITS.text} />
        </Field>
        <div className="flex items-center gap-2">
          <SubmitButton size="sm" variant="primary">
            Add
          </SubmitButton>
          <PopoverCancel />
        </div>
      </ActionForm>
    </Popover>
  );
}

/** A goal for the queue to chase until a person closes it. */
export function AddQueueGoal({ slug, queueId, goals }: { slug: string; queueId: string; goals: readonly GoalOption[] }) {
  return (
    <Popover variant="ghost" icon={<Plus aria-hidden />} label="Add project" title="Chase a project">
      {goals.length === 0 ? (
        <p className="text-sm text-muted">Every open project is on this goal already. Make a new one on Projects.</p>
      ) : (
        <ActionForm action={addToQueueAction} workspace={slug} notice="Added. The orchestrator will plan its next steps." closeOnSuccess analytics={{ event: "queue_add", params: { what: "goal", from: "queue" } }} className="space-y-3">
          <input type="hidden" name="queueId" value={queueId} />
          <p className="text-xs text-muted">The orchestrator keeps breaking it into tasks until you close it.</p>
          <Field label="Project" htmlFor="queue-goal">
            <Select id="queue-goal" name="goalIds" required defaultValue="">
              <option value="" disabled>
                Choose a project
              </option>
              <GoalOptions goals={goals} />
            </Select>
          </Field>
          <div className="flex items-center gap-2">
            <SubmitButton size="sm" variant="primary">
              Add
            </SubmitButton>
            <PopoverCancel />
          </div>
        </ActionForm>
      )}
    </Popover>
  );
}

interface AddToQueueProps {
  slug: string;
  queues: readonly { id: string; name: string }[];
  /** The task or the goal to put on a queue. */
  item: { taskId: string } | { goalId: string };
}

/** Puts the task or goal being looked at on a queue. */
export function AddToQueue({ slug, queues, item }: AddToQueueProps) {
  const isTask = "taskId" in item;
  const id = `add-to-queue-${isTask ? item.taskId : item.goalId}`;
  return (
    <Popover variant="ghost" icon={<Plus aria-hidden />} label="Add to a goal" title="Add to a goal">
      <ActionForm
        action={addToQueueAction}
        workspace={slug}
        notice={isTask ? "Added. The orchestrator will place it." : "Added. The orchestrator will plan its next steps."}
        closeOnSuccess
        analytics={{ event: "queue_add", params: isTask ? { what: "task", from: "task" } : { what: "goal", from: "goal" } }}
        className="space-y-3"
      >
        {isTask ? <input type="hidden" name="taskIds" value={item.taskId} /> : <input type="hidden" name="goalIds" value={item.goalId} />}
        <Field label="Goal" htmlFor={id} hint={isTask ? undefined : "The orchestrator keeps breaking the project into tasks until you close it."}>
          <Select id={id} name="queueId" required>
            {queues.map((queue) => (
              <option key={queue.id} value={queue.id}>
                {queue.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-center gap-2">
          <SubmitButton size="sm" variant="primary">
            Add
          </SubmitButton>
          <PopoverCancel />
        </div>
      </ActionForm>
    </Popover>
  );
}

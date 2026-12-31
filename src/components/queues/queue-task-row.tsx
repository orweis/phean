import { isPastDue } from "@/lib/dates";
import { ArrowUpToLine, Ellipsis, ListX, Pause, Pin, PinOff, Play, Workflow } from "lucide-react";
import Link from "next/link";

import { changeQueueItemAction, removeFromQueueAction, restoreQueueItemAction } from "@/app/w/[slug]/actions";
import { PRIORITY_META, QUEUE_ITEM_STATE_META } from "@/lib/domain";
import { relativeDue, timeAgo, truncate } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { QueueTaskView } from "@/server/domain/queues";

import { ActionButton } from "../ui/action-button";
import { ActionForm } from "../ui/action-form";
import { Badge, MetaBadge } from "../ui/badge";
import { Field, Select } from "../ui/field";
import { Popover } from "../ui/popover";
import { SubmitButton } from "../ui/submit-button";
import type { AgentChoice } from "./agent-choice";

/** How a question on the queue reads: on the orchestrator's desk, or on a person's. */
function StateBadge({ task, orchestrated }: { task: QueueTaskView; orchestrated: boolean }) {
  if (orchestrated && task.request?.mayAnswer) return <Badge tone="info">With the orchestrator</Badge>;
  return <MetaBadge meta={QUEUE_ITEM_STATE_META} value={task.state} />;
}

/** Who has the task, or who it is meant for. */
function Who({ task }: { task: QueueTaskView }) {
  if (task.worker) return <span className="font-semibold text-ink-2">{task.worker.name}</span>;
  if (task.assignedTo) return <span>for {task.assignedTo.name}</span>;
  if (task.needs.length) return <span>needs {task.needs.join(", ")}</span>;
  return null;
}

/** What a person may do with one task on the queue; each outranks the orchestrator's plan. */
function TaskMenu({ task, slug, queueId, workers }: { task: QueueTaskView; slug: string; queueId: string; workers: readonly AgentChoice[] }) {
  const change = { action: changeQueueItemAction, workspace: slug, closeOnSuccess: true, size: "menu", variant: "ghost" } as const;
  const held = task.heldBy !== null;
  const fields = { queueId, taskId: task.taskId };
  const title = truncate(task.title, 60);
  return (
    <Popover menu variant="ghost" label={<Ellipsis aria-hidden />} triggerLabel={`Change “${title}”`} triggerClassName="px-2">
      {!task.worker && (
        <ActionButton {...change} fields={{ ...fields, move: "top" }} notice={`“${title}” goes first`} analytics={{ event: "queue_item_change", params: { change: "top" } }}>
          <ArrowUpToLine aria-hidden />
          Move to top
        </ActionButton>
      )}
      {task.pinned && (
        <ActionButton {...change} fields={{ ...fields, move: "unpin" }} notice={`The orchestrator places “${title}” again`} analytics={{ event: "queue_item_change", params: { change: "unpin" } }}>
          <PinOff aria-hidden />
          Unpin
        </ActionButton>
      )}
      <ActionButton
        {...change}
        fields={{ ...fields, held: String(!held) }}
        notice={held ? `Let “${title}” go` : `Held “${title}”`}
        undo={{ action: changeQueueItemAction, fields: { ...fields, held: String(held) }, analytics: { event: "queue_item_change", params: { change: held ? "hold" : "let_go" } } }}
        analytics={{ event: "queue_item_change", params: { change: held ? "let_go" : "hold" } }}
      >
        {held ? <Play aria-hidden /> : <Pause aria-hidden />}
        {held ? "Let it go" : "Hold"}
      </ActionButton>
      <ActionButton
        action={removeFromQueueAction}
        workspace={slug}
        fields={fields}
        notice={`Took “${title}” off the goal`}
        undo={{ action: restoreQueueItemAction, fields: { queueId, itemId: task.itemId }, done: `“${title}” is back on the goal.`, analytics: { event: "queue_item_change", params: { change: "restore" } } }}
        analytics={{ event: "queue_item_change", params: { change: "remove" } }}
        closeOnSuccess
        size="menu"
        variant="ghost"
      >
        <ListX aria-hidden />
        Take off the goal
      </ActionButton>
      {workers.length > 0 && !task.worker && (
        <ActionForm
          action={changeQueueItemAction}
          workspace={slug}
          notice={`Changed who does “${title}”`}
          closeOnSuccess
          analytics={{ event: "queue_item_change", params: { change: "assign" } }}
          className="mt-1.5 border-t border-rule px-2.5 pt-2.5 pb-1"
        >
          <input type="hidden" name="queueId" value={queueId} />
          <input type="hidden" name="taskId" value={task.taskId} />
          <Field label="Who does it" htmlFor={`assign-${task.itemId}`}>
            <div className="flex items-center gap-2">
              <Select id={`assign-${task.itemId}`} name="assignTo" defaultValue={task.assignedTo?.id ?? ""}>
                <option value="">Any worker that fits</option>
                {workers.map((worker) => (
                  <option key={worker.id} value={worker.id}>
                    {worker.name}
                  </option>
                ))}
              </Select>
              <SubmitButton size="sm">Set</SubmitButton>
            </div>
          </Field>
        </ActionForm>
      )}
    </Popover>
  );
}

interface QueueTaskRowProps {
  task: QueueTaskView;
  slug: string;
  queueId: string;
  workers: readonly AgentChoice[];
  canWrite: boolean;
  /** Whether an orchestrator is connected, so a question it may answer is on its desk. */
  orchestrated: boolean;
  /** Its place in line; none for work already under way. */
  place?: number;
}

/** One task on the queue: its place, where it stands, who has it, and why it is where it is. */
export function QueueTaskRow({ task, slug, queueId, workers, canWrite, orchestrated, place }: QueueTaskRowProps) {
  return (
    <li data-entry data-queue-task={task.taskId} data-state={task.state} className="flex items-start gap-3 px-5 py-3">
      {place !== undefined && (
        <span className="figure mt-0.5 w-5 shrink-0 text-right text-xs text-muted">
          <span className="sr-only">Place </span>
          {place}
        </span>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={routes.task(slug, task.taskId)} scroll={false} className="text-sm font-semibold wrap-anywhere text-ink link">
            {task.title}
          </Link>
          {/* Work under way has a card of its own, which says so once. */}
          {task.state !== "working" && <StateBadge task={task} orchestrated={orchestrated} />}
          {(task.priority === "urgent" || task.priority === "high") && <MetaBadge meta={PRIORITY_META} value={task.priority} />}
          {task.pinned && (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Pin className="size-3" aria-hidden />
              Pinned
            </span>
          )}
        </p>
        {task.request ? (
          <p className="text-sm text-ink-2">
            {task.request.askedBy} asks: {truncate(task.request.question, 160)}
          </p>
        ) : (
          task.why && <p className="text-sm text-ink-2">{task.why}</p>
        )}
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
          <Who task={task} />
          {task.runId && (
            <Link href={routes.pipelineRun(slug, task.runId)} className="inline-flex items-center gap-1 link">
              <Workflow className="size-3" aria-hidden />
              Pipeline run
            </Link>
          )}
          {task.waitsFor.length > 0 && <span>after {task.waitsFor.map((blocker) => `“${truncate(blocker.title, 40)}”`).join(", ")}</span>}
          {task.heldBy && <span>held by {task.heldBy === "person" ? "a person" : "the orchestrator"}</span>}
          {task.quiet && <span className="font-semibold text-wait-ink">last sign of work {timeAgo(task.updatedAt)}</span>}
          {task.attempts > 0 && <span>{task.attempts === 1 ? "let go once" : `let go ${task.attempts} times`}</span>}
          {task.goalId && task.goalTitle && (
            <Link href={routes.goal(slug, task.goalId)} className="link">
              {truncate(task.goalTitle, 50)}
            </Link>
          )}
          {task.dueDate && <span>{isPastDue(task.dueDate) ? relativeDue(task.dueDate) : `Due ${relativeDue(task.dueDate).toLowerCase()}`}</span>}
        </p>
      </div>
      {canWrite && <TaskMenu task={task} slug={slug} queueId={queueId} workers={workers} />}
    </li>
  );
}

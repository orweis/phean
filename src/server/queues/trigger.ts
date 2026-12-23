import { waitUntil } from "@vercel/functions";

import type { EventAction } from "@/lib/activity";

import type { Db } from "../db/client";
import { onCommit, type Ctx, type Tenant } from "../domain/context";

/**
 * Lets a workspace's Smart Queues react within moments of a change rather than at the next tick.
 * The look runs after the change commits and in transactions of its own: a change locks its tasks,
 * and a queue locks itself before any task, so looking inside the change could deadlock.
 */

/** What a queue reacts to: work moving, questions, answers and decisions, goals, pipeline runs, and its own changes. */
const SIGNALS: ReadonlySet<string> = new Set<EventAction>([
  "task.captured",
  "task.assigned",
  "task.updated",
  "task.claimed",
  "task.picked_up",
  "task.released",
  "task.completed",
  "task.handed_off",
  "task.input_requested",
  "task.input_answered",
  "task.input_retracted",
  "agent.revoked",
  "goal.created",
  "goal.proposed",
  "goal.updated",
  "goal.approved",
  "goal.reactivated",
  "goal.achieved",
  "goal.abandoned",
  "pipeline.run_ended",
  "pipeline.run_cancelled",
  "pipeline.stop_failed",
  "pipeline.stop_stuck",
  "queue.created",
  "queue.started",
  "queue.updated",
  "queue.added",
  "queue.changed",
  "queue.planned",
]);

/** One look at a workspace's queues. `heardFrom` are the agents whose changes called for it: they are awake. */
export interface QueueSignal {
  tenant: Tenant;
  heardFrom: string[];
}

/** Signals waiting for a look, by workspace, so a burst of changes costs one or two looks. */
const waiting = new Map<string, { db: Db; signal: QueueSignal }>();
let running: Promise<void> | null = null;

async function look(): Promise<void> {
  // Loaded when needed: the engine records events, and recording events is what calls this.
  const { pulseWorkspace } = await import("../domain/queue-engine");
  while (waiting.size) {
    const [id, { db, signal }] = [...waiting][0]!;
    waiting.delete(id);
    try {
      await pulseWorkspace(db, signal);
    } catch (error) {
      console.error(`Smart Queues failed in workspace ${signal.tenant.slug}`, error);
    }
  }
}

type Scheduler = (db: Db, signal: QueueSignal) => void;

const defaultScheduler: Scheduler = (db, signal) => {
  const already = waiting.get(signal.tenant.id);
  waiting.set(signal.tenant.id, { db, signal: { ...signal, heardFrom: [...new Set([...(already?.signal.heardFrom ?? []), ...signal.heardFrom])] } });
  running ??= look().finally(() => {
    running = null;
  });
  waitUntil(running);
};

let scheduler: Scheduler = defaultScheduler;

/** Has the workspace's queues look at what just changed, once it commits. */
export function signalQueues(ctx: Ctx, rows: readonly { action: string }[]): void {
  if (!rows.some((row) => SIGNALS.has(row.action))) return;
  const { tenant, actor } = ctx;
  const signal: QueueSignal = { tenant, heardFrom: actor.type === "agent" && !actor.system ? [actor.id] : [] };
  onCommit(ctx, (db) => scheduler(db, signal));
}

/** Tests replace the scheduler so they can look when they choose, or not at all. */
export function setQueueScheduler(next: Scheduler | null): void {
  scheduler = next ?? defaultScheduler;
}

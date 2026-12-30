import { and, desc, eq, gte, inArray, notInArray, or, sql } from "drizzle-orm";
import { activityColumns, recordEvents as record, type Activity } from "@byo/core/domain";

import { WAKE_ACTIONS, type EventAction } from "@/lib/activity";

import { events } from "../db/schema";
import { inTenant, type Ctx } from "./context";
import { assertCan } from "./policy";
import { ActivityInput } from "./schemas";
import { service } from "./service";

export type { Activity, EventAction };
export type EntityType = "goal" | "task" | "memory" | "document" | "agent" | "member" | "workspace" | "pipeline" | "pipeline_run" | "queue" | "comms_account" | "conversation" | "agent_message" | "agent_guest" | "agent_invite" | "openings_page" | "openings_request" | "openings_round";

export interface EventInput {
  action: EventAction;
  entityType: EntityType;
  entityId: string;
  summary: string;
  data?: Record<string, unknown>;
}

/**
 * Appends to the activity log, which is also the source of every webhook: the framework's
 * `recordEvents`, held to Phean's own actions. In the same transaction as the change it records what
 * the acting agent now follows and queues the deliveries, then Phean's `onRecorded` (src/byo.ts)
 * queues Decision notifications and lets the workspace's Smart Queues take a look.
 */
export const recordEvents: (ctx: Ctx, inputs: readonly EventInput[]) => Promise<void> = record;

export const recordEvent = (ctx: Ctx, input: EventInput) => recordEvents(ctx, [input]);

/** Events about a goal itself, or about tasks and memories filed under it. */
const concernsGoal = (goalId: string) =>
  or(and(eq(events.entityType, "goal"), eq(events.entityId, goalId)), sql`${events.data}->>'goalId' = ${goalId}`);

export const listActivity = service(ActivityInput, async (ctx, { since, goalId, limit }): Promise<Activity[]> => {
  assertCan(ctx, "workspace:read");
  return ctx.db
    .select(activityColumns)
    .from(events)
    .where(
      and(
        inTenant(ctx, events),
        notInArray(events.action, [...WAKE_ACTIONS]),
        since ? gte(events.createdAt, new Date(since)) : undefined,
        goalId ? concernsGoal(goalId) : undefined,
      ),
    )
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit);
});

/** The latest events about one task, newest first. */
export async function taskActivity(ctx: Ctx, taskId: string, limit = 20): Promise<Activity[]> {
  return ctx.db
    .select(activityColumns)
    .from(events)
    .where(and(inTenant(ctx, events), eq(events.entityType, "task"), eq(events.entityId, taskId)))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit);
}

/** The latest events about one pipeline run: the run's own, and its tasks' (the run's and each stop's), newest first. */
export async function runActivity(ctx: Ctx, runId: string, taskIds: readonly string[], limit = 100): Promise<Activity[]> {
  const aboutRun = and(eq(events.entityType, "pipeline_run"), eq(events.entityId, runId));
  return ctx.db
    .select(activityColumns)
    .from(events)
    .where(and(inTenant(ctx, events), taskIds.length ? or(aboutRun, and(eq(events.entityType, "task"), inArray(events.entityId, [...taskIds]))) : aboutRun))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit);
}

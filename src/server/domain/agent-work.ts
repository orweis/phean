import { and, count, eq, inArray, or, sql } from "drizzle-orm";

import { OPEN_TASK_STATUSES, type WatchedEntityType } from "@/lib/domain";

import { agents, goals, memories, tasks } from "../db/schema";
import { inTenant, type Ctx } from "./context";

/** How many open tasks each of these agents and their sub-agents has claimed, by the top-level agent's id. An agent with none is left out. */
export async function openClaims(ctx: Ctx, agentIds: readonly string[]): Promise<Map<string, number>> {
  if (agentIds.length === 0) return new Map();
  const ids = [...agentIds];
  const root = sql<string>`coalesce(${agents.parentAgentId}, ${agents.id})`;
  const rows = await ctx.db
    .select({ root, open: count() })
    .from(tasks)
    .innerJoin(agents, and(eq(agents.tenantId, tasks.tenantId), eq(agents.id, tasks.claimedByAgentId)))
    .where(and(inTenant(ctx, tasks), inArray(tasks.status, [...OPEN_TASK_STATUSES]), or(inArray(agents.id, ids), inArray(agents.parentAgentId, ids))))
    .groupBy(root);
  return new Map(rows.map((row) => [row.root, Number(row.open)]));
}

/** What a watched object is called in `list_watches`, by id; one that is not in the workspace is left out. */
export async function watchedTitles(ctx: Ctx, type: WatchedEntityType, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows =
    type === "task"
      ? await ctx.db.select({ id: tasks.id, title: tasks.title }).from(tasks).where(and(inTenant(ctx, tasks), inArray(tasks.id, [...ids])))
      : type === "goal"
        ? await ctx.db.select({ id: goals.id, title: goals.title }).from(goals).where(and(inTenant(ctx, goals), inArray(goals.id, [...ids])))
        : await ctx.db.select({ id: memories.id, title: memories.content }).from(memories).where(and(inTenant(ctx, memories), inArray(memories.id, [...ids])));
  return new Map(rows.map((row) => [row.id, row.title.slice(0, 120)]));
}

import { and, desc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import type { z } from "zod";

import { DAY_MS } from "@/lib/dates";
import { toMicros } from "@/lib/queues";

import { publicColumns } from "../db/columns";
import { newId } from "../db/ids";
import { events, queueItems, usageReports, type UsageReportRow } from "../db/schema";
import { inTenant, type Ctx } from "./context";
import { invalid } from "./errors";
import type { UsageInput } from "./schemas";

/** What agents say their work cost, and what a queue spent. Reports are never estimates of Phean's own. */
export type Usage = z.output<typeof UsageInput>;
export type UsageReport = Omit<UsageReportRow, "tenantId">;

const usageColumns = publicColumns(usageReports, ["tenantId"]);

/** The day a budget counts from: 00:00 UTC. */
export const dayStart = (now: Date) => new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);

/** Files what a piece of work cost under the acting agent, and under the queue its task is on. */
export async function recordUsage(ctx: Ctx, taskId: string, usage: Usage): Promise<UsageReport> {
  if (ctx.actor.type !== "agent") throw invalid("Only agents report usage.");
  const { model, inputTokens, outputTokens, costUsd, minutes } = usage;
  const tokens = usage.tokens ?? (inputTokens === undefined && outputTokens === undefined ? undefined : (inputTokens ?? 0) + (outputTokens ?? 0));
  if (tokens === undefined && costUsd === undefined && minutes === undefined) throw invalid("Report at least one of tokens, costUsd or minutes, or leave usage out.");
  const [item] = await ctx.db
    .select({ queueId: queueItems.queueId })
    .from(queueItems)
    .where(and(inTenant(ctx, queueItems), eq(queueItems.taskId, taskId), isNull(queueItems.removedAt)));
  const [report] = await ctx.db
    .insert(usageReports)
    .values({
      id: newId("ur"),
      tenantId: ctx.tenant.id,
      queueId: item?.queueId ?? null,
      taskId,
      agentId: ctx.actor.id,
      agentName: ctx.actor.name,
      model: model ?? null,
      inputTokens: inputTokens ?? null,
      outputTokens: outputTokens ?? null,
      tokens: tokens ?? null,
      costMicros: costUsd === undefined ? null : toMicros(costUsd),
      minutes: minutes ?? null,
    })
    .returning(usageColumns);
  return report!;
}

export interface Spend {
  tokens: number;
  costMicros: number;
}

/** What each agent reported on a queue since `since`. */
export async function spendByAgent(ctx: Ctx, queueId: string, since: Date): Promise<Map<string, Spend>> {
  const rows = await ctx.db
    .select({
      agentId: usageReports.agentId,
      tokens: sql<string>`coalesce(sum(${usageReports.tokens}), 0)`,
      costMicros: sql<string>`coalesce(sum(${usageReports.costMicros}), 0)`,
    })
    .from(usageReports)
    .where(and(inTenant(ctx, usageReports), eq(usageReports.queueId, queueId), gte(usageReports.createdAt, since)))
    .groupBy(usageReports.agentId);
  return new Map(rows.map((row) => [row.agentId, { tokens: Number(row.tokens), costMicros: Number(row.costMicros) }]));
}

export interface UsageTotals extends Spend {
  /** Minutes of work, as reported. */
  minutes: number;
  /** Tasks with at least one report. */
  tasks: number;
}

export interface QueueUsage {
  days: number;
  total: UsageTotals;
  /** The same length of time just before, to compare with. */
  before: Spend & { done: number };
  /** Most tokens first. */
  byAgent: (UsageTotals & { agentId: string; agentName: string; done: number })[];
  byModel: (UsageTotals & { model: string })[];
  /** One entry per UTC day, oldest first, with days nothing happened as zeros. */
  byDay: (Spend & { day: string; done: number })[];
  /** Tasks finished, and how many of them came with a report. */
  done: number;
  doneReported: number;
  /** Half the finished tasks took less than this, from being handed out to done. */
  medianMinutes: number | null;
}

const REPORT_LIMIT = 20_000;

/** A queue's spending and results over the last `days` UTC days, today included. */
export async function queueUsageOver(ctx: Ctx, queueId: string, days: number, now = new Date()): Promise<QueueUsage> {
  const start = new Date(dayStart(now).getTime() - (days - 1) * DAY_MS);
  const earlier = new Date(start.getTime() - days * DAY_MS);
  const [reports, finished] = await Promise.all([
    ctx.db
      .select(usageColumns)
      .from(usageReports)
      .where(and(inTenant(ctx, usageReports), eq(usageReports.queueId, queueId), gte(usageReports.createdAt, earlier)))
      .orderBy(desc(usageReports.createdAt))
      .limit(REPORT_LIMIT),
    // A finished task holds no claim, so who finished it and when come from the activity log.
    ctx.db
      .select({ taskId: events.entityId, agentId: events.actorId, agentName: events.actorName, actorType: events.actorType, at: events.createdAt, takenAt: queueItems.takenAt })
      .from(events)
      .innerJoin(queueItems, and(eq(queueItems.tenantId, events.tenantId), eq(queueItems.taskId, events.entityId), eq(queueItems.queueId, queueId), isNotNull(queueItems.taskId)))
      .where(and(inTenant(ctx, events), eq(events.entityType, "task"), eq(events.action, "task.completed"), gte(events.createdAt, earlier), sql`${events.createdAt} >= ${queueItems.createdAt}`))
      .orderBy(desc(events.createdAt))
      .limit(REPORT_LIMIT),
  ]);
  // A task done twice (reopened in between) counts once, at its latest.
  const seen = new Set<string>();
  const done = finished.filter((row) => !seen.has(row.taskId) && seen.add(row.taskId));
  const doneNow = done.filter((row) => row.at >= start);
  const current = reports.filter((report) => report.createdAt >= start);
  const reported = new Set(reports.map((report) => report.taskId));

  const totals = (rows: readonly UsageReport[]): UsageTotals => ({
    tokens: rows.reduce((sum, row) => sum + (row.tokens ?? 0), 0),
    costMicros: rows.reduce((sum, row) => sum + (row.costMicros ?? 0), 0),
    minutes: rows.reduce((sum, row) => sum + (row.minutes ?? 0), 0),
    tasks: new Set(rows.map((row) => row.taskId)).size,
  });
  const mostSpent = (a: Spend, b: Spend) => b.tokens - a.tokens || b.costMicros - a.costMicros;
  const agentNames = new Map([...doneNow.filter((row) => row.actorType === "agent"), ...current].map((row) => [row.agentId, row.agentName]));
  const models = new Set(current.map((report) => report.model ?? ""));
  const dayOf = (at: Date) => at.toISOString().slice(0, 10);
  const minutes = doneNow.flatMap((row) => (row.takenAt && row.at > row.takenAt ? [(row.at.getTime() - row.takenAt.getTime()) / 60_000] : [])).sort((a, b) => a - b);
  const past = totals(reports.filter((report) => report.createdAt < start));

  return {
    days,
    total: totals(current),
    before: { tokens: past.tokens, costMicros: past.costMicros, done: done.length - doneNow.length },
    byAgent: [...agentNames]
      .map(([agentId, agentName]) => ({ agentId, agentName, ...totals(current.filter((row) => row.agentId === agentId)), done: doneNow.filter((row) => row.agentId === agentId).length }))
      .sort((a, b) => mostSpent(a, b) || b.done - a.done),
    byModel: [...models].map((model) => ({ model: model || "Not said", ...totals(current.filter((row) => (row.model ?? "") === model)) })).sort(mostSpent),
    byDay: Array.from({ length: days }, (_, index) => {
      const day = dayOf(new Date(start.getTime() + index * DAY_MS));
      const { tokens, costMicros } = totals(current.filter((row) => dayOf(row.createdAt) === day));
      return { day, tokens, costMicros, done: doneNow.filter((row) => dayOf(row.at) === day).length };
    }),
    done: doneNow.length,
    doneReported: doneNow.filter((row) => reported.has(row.taskId)).length,
    medianMinutes: minutes.length ? Math.round(minutes[Math.floor((minutes.length - 1) / 2)]!) : null,
  };
}

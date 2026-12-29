import { and, eq, sql } from "drizzle-orm";

import { NO_REPORTING, reminderDue, reportingInstruction, reportStanding, type ReporterState, type ReportStanding, type SharedPlan, type UsageCadence, type UsageReporting } from "@/lib/usage";

import type { Db } from "../db/client";
import { agents as agentRows, organization, tasks, usageReporters, workspaceSettings } from "../db/schema";
import { canRevoke, listAgents, type ListedAgent } from "./agents";
import { inTenant, inTransaction, tenantRow, type Ctx, type Tenant } from "./context";
import { forbidden, invalid, notFound } from "./errors";
import { recordEvent } from "./events";
import { pipelineContext, systemContext } from "./pipeline-engine";
import { assertCan, can } from "./policy";
import { Empty, GetUsageInput, ReportUsageInput, SaveUsageReportingInput } from "./schemas";
import { service } from "./service";
import { findTask } from "./tasks";
import { loadPlans, recordUsage, savePlans, spendOver, type SpendOver, type UsageReport } from "./usage-reports";

/**
 * Usage across the workspace, whether or not an agent works on a queue: what each reports it used,
 * what is left of its plans, and when a person asked it to say so. The rules are `lib/usage.ts`.
 */

type Agents = ReadonlyMap<string, ListedAgent>;

async function workspaceReporting(ctx: Ctx): Promise<UsageReporting> {
  const [row] = await ctx.db.select({ value: workspaceSettings.usageReporting }).from(workspaceSettings).where(eq(workspaceSettings.tenantId, ctx.tenant.id));
  return row?.value ?? NO_REPORTING;
}

type ReporterRow = Omit<typeof usageReporters.$inferSelect, "tenantId">;

/** What an agent was asked: itself, else the agent it works for, else everyone. */
function askedOf(agent: Pick<ListedAgent, "id" | "parentAgentId">, rows: ReadonlyMap<string, ReporterRow>, everyone: UsageReporting): UsageReporting & { own: boolean } {
  for (const id of [agent.id, agent.parentAgentId]) {
    const row = id ? rows.get(id) : undefined;
    if (row?.every) return { every: row.every, note: row.note, own: id === agent.id };
  }
  return { ...everyone, own: false };
}

async function reporterRows(ctx: Ctx): Promise<Map<string, ReporterRow>> {
  const rows = await ctx.db.select().from(usageReporters).where(inTenant(ctx, usageReporters));
  return new Map(rows.map((row) => [row.agentId, row]));
}

// Reporting

/** What a person asked the calling agent to report, for `whoami` and after each report; null when no one did. */
export interface ReportingAsked {
  every: UsageCadence;
  instruction: string;
  lastReportedAt: Date | null;
}

export const myUsageReporting = service(Empty, async (ctx): Promise<ReportingAsked | null> => {
  assertCan(ctx, "workspace:read");
  if (ctx.actor.type !== "agent") return null;
  const [rows, everyone, [me]] = await Promise.all([
    reporterRows(ctx),
    workspaceReporting(ctx),
    ctx.db.select({ id: agentRows.id, parentAgentId: agentRows.parentAgentId }).from(agentRows).where(tenantRow(ctx, agentRows, ctx.actor.id)),
  ]);
  const asked = me && askedOf(me, rows, everyone);
  if (!asked || asked.every === "off") return null;
  return { every: asked.every, instruction: reportingInstruction(asked), lastReportedAt: rows.get(me.id)?.lastReportedAt ?? null };
});

/** Files what the acting agent used, on a task or outside any, and what is left of its plans. */
export const reportUsage = service(ReportUsageInput, async (ctx, { taskId, usage, plans }): Promise<{ report: UsageReport | null; reporting: ReportingAsked | null }> => {
  assertCan(ctx, "usage:report");
  if (!usage && !plans) throw invalid("Report usage, plans or both.");
  if (taskId) await findTask(ctx, taskId);
  const report = await inTransaction(ctx, async (tx) => {
    if (plans) await savePlans(tx, plans);
    if (!usage) return null;
    // A report along the way is a sign of work, so the task has not gone quiet.
    if (taskId) await tx.db.update(tasks).set({ updatedAt: new Date() }).where(and(tenantRow(tx, tasks, taskId), eq(tasks.claimedByAgentId, tx.actor.id)));
    return recordUsage(tx, taskId ?? null, usage);
  });
  return { report, reporting: await myUsageReporting(ctx, {}) };
});

// Reading

export interface Reporter extends ReporterState {
  agentId: string;
  name: string;
  parentName: string | null;
  /** Asked something of its own, rather than what everyone is asked. */
  own: boolean;
  standing: ReportStanding;
  /** Whether the reader may change what it is asked. */
  canChange: boolean;
}

export interface UsageOverview {
  spend: SpendOver;
  plans: (SharedPlan & { agents: string[] })[];
  /** What every agent is asked, unless one is asked otherwise. */
  everyone: UsageReporting;
  /** Agents still connected, sub-agents under the agent they work for. */
  reporters: Reporter[];
  canChangeAll: boolean;
}

/** By rule: owners and admins ask anything of any agent; a member, of the agents they approved. Never an agent. */
function mayAsk(ctx: Ctx, agent: ListedAgent, agents: Agents): boolean {
  if (ctx.actor.type !== "user") return false;
  return can(ctx.actor, "usage:configure") || canRevoke(ctx.actor, agent, agent.parentAgentId ? agents.get(agent.parentAgentId) : undefined);
}

function reporterOf(agent: ListedAgent, rows: ReadonlyMap<string, ReporterRow>, everyone: UsageReporting): ReporterState & { own: boolean } {
  const row = rows.get(agent.id);
  return { ...askedOf(agent, rows, everyone), live: agent.live, lastSeenAt: agent.lastSeenAt, lastReportedAt: row?.lastReportedAt ?? null, remindedAt: row?.remindedAt ?? null };
}

/** The workspace's usage over a week or a month, every plan its agents reported on, and who reports when. */
export const getUsage = service(GetUsageInput, async (ctx, { days }): Promise<UsageOverview> => {
  assertCan(ctx, "workspace:read");
  const now = new Date();
  const agents: Agents = new Map((await listAgents(ctx, {})).map((agent) => [agent.id, agent]));
  const [spend, plans, rows, everyone] = await Promise.all([spendOver(ctx, { days }, now), loadPlans(ctx, agents), reporterRows(ctx), workspaceReporting(ctx)]);
  const connected = [...agents.values()].filter((agent) => agent.live);
  const listed = connected.filter((agent) => !agent.parentAgentId).flatMap((agent) => [agent, ...connected.filter((child) => child.parentAgentId === agent.id)]);
  return {
    spend,
    plans: plans.map((plan) => ({ ...plan, agents: plan.agentIds.map((id) => agents.get(id)!.name) })),
    everyone,
    reporters: listed.map((agent) => {
      const reporter = reporterOf(agent, rows, everyone);
      return {
        ...reporter,
        agentId: agent.id,
        name: agent.name,
        parentName: (agent.parentAgentId && agents.get(agent.parentAgentId)?.name) || null,
        standing: reportStanding(reporter, now),
        canChange: mayAsk(ctx, agent, agents),
      };
    }),
    canChangeAll: ctx.actor.type === "user" && can(ctx.actor, "usage:configure"),
  };
});

// Asking

/** Sets when agents report and what else they should say: every agent, or one. A person's call, never an agent's. */
export const saveUsageReporting = service(SaveUsageReportingInput, async (ctx, { agentId, every, note }): Promise<{ agent: string | null }> => {
  if (ctx.actor.type !== "user") throw forbidden("Only a person says when agents report.");
  if (!agentId) {
    assertCan(ctx, "usage:configure");
    const next: UsageReporting = { every: every ?? "off", note };
    return inTransaction(ctx, async (tx) => {
      await tx.db.insert(workspaceSettings).values({ tenantId: tx.tenant.id, usageReporting: next }).onConflictDoUpdate({ target: workspaceSettings.tenantId, set: { usageReporting: next } });
      await recordEvent(tx, { action: "usage.reporting_updated", entityType: "workspace", entityId: tx.tenant.id, summary: "changed when agents report their usage", data: { every: next.every } });
      return { agent: null };
    });
  }
  const agents: Agents = new Map((await listAgents(ctx, {})).map((agent) => [agent.id, agent]));
  const agent = agents.get(agentId);
  if (!agent || agent.revokedAt) throw notFound("active agent", agentId);
  if (!mayAsk(ctx, agent, agents)) throw forbidden(`Only the person who approved "${agent.name}", or an owner or admin, can change when it reports.`);
  // Following everyone again leaves no words of its own behind.
  const next = { every, note: every ? note : "" };
  return inTransaction(ctx, async (tx) => {
    await tx.db
      .insert(usageReporters)
      .values({ tenantId: tx.tenant.id, agentId, ...next })
      .onConflictDoUpdate({ target: [usageReporters.tenantId, usageReporters.agentId], set: next });
    await recordEvent(tx, { action: "usage.reporting_updated", entityType: "agent", entityId: agentId, summary: `changed when "${agent.name}" reports its usage`, data: { every } });
    return { agent: agent.name };
  });
});

// Reminding

/** Reminds the agents of one workspace whose report is overdue; those that did nothing since are left alone. */
export async function remindReporters(ctx: Ctx, now = new Date()): Promise<string[]> {
  const [agents, rows, everyone] = await Promise.all([listAgents(ctx, {}), reporterRows(ctx), workspaceReporting(ctx)]);
  // A sub-agent rarely listens, and shares the limits of the agent it works for.
  const due = agents.filter((agent) => !agent.parentAgentId && reminderDue(reporterOf(agent, rows, everyone), now));
  if (due.length === 0) return [];
  await inTransaction(ctx, async (tx) => {
    const phean = await pipelineContext(tx, "Phean");
    for (const agent of due) {
      const instruction = reportingInstruction(askedOf(agent, rows, everyone));
      await recordEvent(phean, { action: "usage.report_due", entityType: "agent", entityId: agent.id, summary: `asks ${agent.name} for its usage report`, data: { toAgentId: agent.id, instruction } });
      await tx.db
        .insert(usageReporters)
        .values({ tenantId: tx.tenant.id, agentId: agent.id, remindedAt: now })
        .onConflictDoUpdate({ target: [usageReporters.tenantId, usageReporters.agentId], set: { remindedAt: now } });
    }
  });
  return due.map((agent) => agent.id);
}

/** The cron run (`/api/pipelines/tick`) over every workspace where someone asked for reports at an interval. */
export async function sweepUsageReports(db: Db, now = new Date()): Promise<{ reminded: number }> {
  const intervals = sql`('hourly', 'six_hours', 'daily')`;
  const asked = await db
    .select({ id: organization.id, slug: organization.slug, name: organization.name })
    .from(organization)
    .where(
      sql`exists (select 1 from ${workspaceSettings} where ${workspaceSettings.tenantId} = ${organization.id} and ${workspaceSettings.usageReporting} ->> 'every' in ${intervals})
        or exists (select 1 from ${usageReporters} where ${usageReporters.tenantId} = ${organization.id} and ${usageReporters.every} in ${intervals})`,
    );
  let reminded = 0;
  for (const tenant of asked as Tenant[]) {
    try {
      reminded += (await remindReporters(systemContext(db, tenant), now)).length;
    } catch (error) {
      console.error(`Usage reminders failed in workspace ${tenant.slug}`, error);
    }
  }
  return { reminded };
}

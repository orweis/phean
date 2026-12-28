/**
 * Usage for the sample workspace: the plans its agents are on, one of them past a limit, what they
 * used outside its queue, and when they were asked to report. Runs only on a workspace whose agents
 * reported no plan.
 */
import { and, eq, inArray } from "drizzle-orm";

import { toMicros } from "../src/lib/queues";
import type { BeyondPlan, PlanLimit, UsageReporting } from "../src/lib/usage";
import type { Db } from "../src/server/db/client";
import { newId } from "../src/server/db/ids";
import { agents, usagePlans, usageReporters, usageReports, workspaceSettings } from "../src/server/db/schema";
import type { Ctx } from "../src/server/domain/context";

const HOUR = 3_600_000;
const WEEK = 7 * 24 * 60;

const REPORTING: UsageReporting = { every: "six_hours", note: "Also report when a limit passes 80%." };

/** A limit by its share used, its window in minutes, and the hours until it renews. */
type Limit = [name: string, usedPercent: number, windowMinutes: number, renewsInHours: number, only?: string];
interface Plan {
  agent: string;
  name: string;
  hoursAgo: number;
  limits: Limit[];
  beyond?: Partial<BeyondPlan> & { renewsInHours?: number };
}
const PLANS: Plan[] = [
  {
    agent: "Inbox sweeper",
    name: "Claude Max",
    hoursAgo: 0.5,
    limits: [
      ["5-hour", 100, 300, 1.4],
      ["Weekly", 46, WEEK, 74],
      ["Weekly Opus", 83, WEEK, 74, "Opus"],
    ],
    beyond: { enabled: true, used: 14.2, limit: 50, renewsInHours: 90 },
  },
  { agent: "Calendar planner", name: "Claude Max", hoursAgo: 4, limits: [["5-hour", 71, 300, 1.4], ["Weekly", 44, WEEK, 74]] },
  { agent: "Finance clerk", name: "SuperGrok", hoursAgo: 3, limits: [["Weekly", 64, WEEK, 100]], beyond: { enabled: false } },
];
/** Work outside the queue, by how many hours ago it was reported. */
const USED = [
  { agent: "Calendar planner", model: "claude-sonnet-4-5", tokens: 184_000, usd: 0.92, minutes: 35, hoursAgo: 4 },
  { agent: "Calendar planner", model: "claude-sonnet-4-5", tokens: 231_000, usd: 1.14, minutes: 42, hoursAgo: 28 },
  { agent: "Inbox sweeper", model: "claude-opus-4-5", tokens: 402_000, usd: 4.35, minutes: 66, hoursAgo: 52 },
  { agent: "Inbox sweeper", model: "claude-haiku-4-5", tokens: 118_000, usd: 0.21, minutes: 25, hoursAgo: 76 },
  { agent: "Finance clerk", model: "grok-4", tokens: 266_000, usd: 0.9, minutes: 51, hoursAgo: 100 },
];

export async function seedSampleUsage(db: Db, { tenant }: Ctx): Promise<number> {
  const tenantId = tenant.id;
  const [existing] = await db.select({ name: usagePlans.name }).from(usagePlans).where(eq(usagePlans.tenantId, tenantId)).limit(1);
  if (existing) return 0;
  const names = [...new Set(PLANS.map((plan) => plan.agent))];
  const rows = await db.select({ id: agents.id, name: agents.name }).from(agents).where(and(eq(agents.tenantId, tenantId), inArray(agents.name, names)));
  const agentId = (name: string) => {
    const row = rows.find((agent) => agent.name === name);
    if (!row) throw new Error(`The sample workspace has no agent named ${name}`);
    return row.id;
  };
  const now = Date.now();
  const ago = (hours: number) => new Date(now - hours * HOUR);
  const ahead = (hours: number) => ago(-hours).toISOString();

  await db.insert(usagePlans).values(
    PLANS.map(({ agent, name, hoursAgo, limits, beyond }) => ({
      tenantId,
      agentId: agentId(agent),
      name,
      limits: limits.map(([limit, usedPercent, windowMinutes, renews, only]): PlanLimit => ({ name: limit, usedPercent, used: null, limit: null, unit: null, windowMinutes, resetsAt: ahead(renews), only: only ?? null })),
      beyond: beyond
        ? { enabled: beyond.enabled ?? false, used: beyond.used ?? null, limit: beyond.limit ?? null, balance: null, unit: "usd" as const, resetsAt: beyond.renewsInHours ? ahead(beyond.renewsInHours) : null }
        : null,
      reportedAt: ago(hoursAgo),
    })),
  );
  await db.insert(usageReporters).values(PLANS.map(({ agent, hoursAgo }) => ({ tenantId, agentId: agentId(agent), lastReportedAt: ago(hoursAgo) })));
  await db.insert(usageReports).values(
    USED.map(({ agent, model, tokens, usd, minutes, hoursAgo }) => ({ id: newId("ur"), tenantId, agentId: agentId(agent), agentName: agent, model, tokens, costMicros: toMicros(usd), minutes, createdAt: ago(hoursAgo) })),
  );
  await db.insert(workspaceSettings).values({ tenantId, usageReporting: REPORTING }).onConflictDoUpdate({ target: workspaceSettings.tenantId, set: { usageReporting: REPORTING } });
  return PLANS.length;
}

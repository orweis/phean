/**
 * Two Smart Queues for the sample workspace: one that has run for three weeks over the sample tasks,
 * with its plan, passes and reported usage, and one an agent proposed. Rows are written directly with
 * explicit timestamps, over the tasks `sample-history` made, so the board, the overview and Decisions
 * read as before. Runs only on a workspace with no queues.
 */
import { and, eq, inArray } from "drizzle-orm";

import type { PlanReason } from "../src/lib/domain";
import { toMicros, type PassCounts } from "../src/lib/queues";
import type { Db } from "../src/server/db/client";
import { newId } from "../src/server/db/ids";
import { agents, goals, queueEdits, queueItems, queuePasses, queues, queueWorkers, tasks, usageReports } from "../src/server/db/schema";
import type { Ctx } from "../src/server/domain/context";
import { seedSampleReviews } from "./sample-reviews";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const GUIDANCE = `Partners must be able to sign up and get paid before the end of the quarter, so anything that blocks the partner portal comes first.

- The books come second, except when an invoice is overdue.
- Keep tasks under half a day of work. Split what is bigger.
- Finance clerk does anything with money. Inbox sweeper writes and researches.
- Skip anything that only makes sense after the launch.`;

/** What is on the queue, from the top, with the orchestrator's reasons. */
const PLAN: { task: string; why: string; needs?: string[]; after?: string; hold?: "orchestrator"; pinned?: boolean }[] = [
  { task: "Chase three overdue invoices", why: "Overdue money comes before anything else in the books.", needs: ["accounting"] },
  { task: "Map Stripe products to partner tiers", why: "The payouts and the revenue share terms both wait for the tiers.", needs: ["accounting"] },
  { task: "Screen the first twenty applicants", why: "Twelve of twenty are done; finishing beats starting something new." },
  { task: "Review the partner agreement with legal", why: "Legal takes about a week to answer, so it has to start now.", pinned: true },
  { task: "Draft the revenue share terms", why: "Needs the tier prices, then it is an hour of writing.", needs: ["writing"], after: "Map Stripe products to partner tiers" },
  { task: "Book the auditor kickoff", why: "Due tomorrow, and the auditor's calendar fills up." },
  { task: "Prepare the board deck numbers", why: "Due in five days. It reads better once payroll is accrued.", needs: ["accounting"] },
  { task: "Evaluate a second payroll provider", why: "Only makes sense after the launch.", hold: "orchestrator" },
];
/** Finished on the queue: who did it and what it cost. */
const DONE: { task: string; agent: string; model: string; tokens: number; usd: number; minutes: number }[] = [
  { task: "Test the invoice webhooks", agent: "Finance clerk", model: "grok-4", tokens: 412_000, usd: 1.36, minutes: 64 },
  { task: "Retire the old CRM logins", agent: "Inbox sweeper", model: "claude-sonnet-4-5", tokens: 96_000, usd: 0.41, minutes: 18 },
  { task: "Write the partner API quickstart", agent: "Inbox sweeper", model: "claude-sonnet-4-5", tokens: 538_000, usd: 2.87, minutes: 92 },
  { task: "Reconcile November card spend", agent: "Finance clerk", model: "grok-4", tokens: 355_000, usd: 1.12, minutes: 71 },
  { task: "Collect partner logos", agent: "Inbox sweeper", model: "claude-haiku-4-5", tokens: 61_000, usd: 0.09, minutes: 14 },
  { task: "Post the role on three job boards", agent: "Inbox sweeper", model: "claude-haiku-4-5", tokens: 74_000, usd: 0.12, minutes: 22 },
  { task: "Clear the expense backlog", agent: "Finance clerk", model: "grok-4", tokens: 287_000, usd: 0.94, minutes: 55 },
];
/** Tokens spent so far on work that is still open. */
const UNDER_WAY = [
  { task: "Chase three overdue invoices", agent: "Finance clerk", model: "grok-4", tokens: 128_000, usd: 0.44, minutes: 25, hoursAgo: 3 },
  { task: "Map Stripe products to partner tiers", agent: "Finance clerk", model: "grok-4", tokens: 203_000, usd: 0.71, minutes: 40, hoursAgo: 30 },
  { task: "Screen the first twenty applicants", agent: "Inbox sweeper", model: "claude-sonnet-4-5", tokens: 246_000, usd: 1.18, minutes: 48, hoursAgo: 5 },
];
const RETIRED = { task: "Prepare the take-home exercise", reason: "The panel interviews replaced it, as Dana decided on Tuesday." };
const PASSES: { hoursAgo: number; reasons: PlanReason[]; summary: string; counts: PassCounts }[] = [
  { hoursAgo: 0.6, reasons: ["incoming"], summary: "The legal review is on top since you moved it there, so I put the revenue share terms right after the tier mapping they need.", counts: { updated: 2 } },
  { hoursAgo: 5, reasons: ["results"], summary: "The webhook test passed. Moved the board deck behind the payroll accrual, and parked the second payroll provider until after the launch.", counts: { updated: 3 } },
  { hoursAgo: 72, reasons: ["decision"], summary: "Retired the take-home exercise after your decision to go straight to panel interviews, and added the auditor kickoff.", counts: { added: 1, retired: 1 } },
];

export async function seedSampleQueues(db: Db, owner: Ctx): Promise<number> {
  const tenantId = owner.tenant.id;
  const [existing] = await db.select({ id: queues.id }).from(queues).where(eq(queues.tenantId, tenantId)).limit(1);
  if (existing) return 0;
  const agentRows = await db.select({ id: agents.id, name: agents.name }).from(agents).where(eq(agents.tenantId, tenantId));
  const taskRows = await db.select({ id: tasks.id, title: tasks.title, completedAt: tasks.completedAt }).from(tasks).where(eq(tasks.tenantId, tenantId));
  const goalRows = await db.select({ id: goals.id, title: goals.title }).from(goals).where(and(eq(goals.tenantId, tenantId), inArray(goals.title, ["Launch the partner portal", "Close the Q4 books"])));
  const idOf = (rows: readonly { id: string }[], found: (row: never) => boolean, what: string) => {
    const row = rows.find((candidate) => found(candidate as never));
    if (!row) throw new Error(`The sample workspace has no ${what}`);
    return row.id;
  };
  const agentId = (name: string) => idOf(agentRows, (row: { name: string }) => row.name === name, `agent named ${name}`);
  const taskId = (title: string) => idOf(taskRows, (row: { title: string }) => row.title === title, `task "${title}"`);

  /** When the sample task was finished; its report came in then. */
  const doneAt = (title: string) => taskRows.find((row) => row.title === title)?.completedAt ?? new Date();

  const now = Date.now();
  const ago = (ms: number) => new Date(now - ms);
  const byOwner = { createdByType: "user" as const, createdById: owner.actor.id, createdByName: owner.actor.name };
  const byPlanner = { createdByType: "agent" as const, createdById: agentId("Calendar planner"), createdByName: "Calendar planner" };

  const queueId = newId("sq");
  await db.insert(queues).values([
    {
      id: queueId,
      tenantId,
      name: "Partner launch",
      purpose: "Everything between us and partners getting paid, and the books on the side",
      guidance: GUIDANCE,
      status: "active",
      ownerUserId: owner.actor.id,
      orchestratorAgentId: agentId("Calendar planner"),
      dailyTokens: 3_000_000,
      dailyCostMicros: toMicros(15),
      lastPlannedAt: ago(0.6 * HOUR),
      plannedThrough: ago(0.6 * HOUR),
      ...byOwner,
      createdAt: ago(21 * DAY),
    },
    {
      id: newId("sq"),
      tenantId,
      name: "Support hiring",
      purpose: "Get the support lead hired by the end of January",
      guidance: "Candidates never wait more than two days for an answer. Interviews need someone from engineering on the panel.",
      status: "proposed",
      ownerUserId: owner.actor.id,
      orchestratorAgentId: agentId("Calendar planner"),
      ...byPlanner,
      createdAt: ago(4 * HOUR),
    },
  ]);
  await db.insert(queueWorkers).values([
    { tenantId, queueId, agentId: agentId("Finance clerk"), skills: ["accounting"], maxActive: 2, dailyTokens: 1_000_000, lastHeardAt: ago(3 * HOUR), createdAt: ago(21 * DAY) },
    { tenantId, queueId, agentId: agentId("Inbox sweeper"), skills: ["writing", "research"], maxActive: 2, lastHeardAt: ago(HOUR), createdAt: ago(21 * DAY) },
  ]);
  const item = { tenantId, queueId, ...byPlanner, createdAt: ago(5 * DAY), plannedAt: ago(5 * HOUR) };
  await db.insert(queueItems).values([
    ...PLAN.map(({ task, why, needs = [], after, hold, pinned }, position) => ({
      ...item,
      id: newId("qi"),
      taskId: taskId(task),
      position,
      why,
      needs,
      waitsFor: after ? [taskId(after)] : [],
      heldBy: hold ?? null,
      pinnedAt: pinned ? ago(2 * HOUR) : null,
    })),
    ...DONE.map(({ task, minutes }, index) => ({
      ...item,
      id: newId("qi"),
      taskId: taskId(task),
      position: 100 + index,
      attempts: 1,
      takenAt: new Date(doneAt(task).getTime() - minutes * 60_000),
      createdAt: new Date(doneAt(task).getTime() - DAY),
    })),
    ...goalRows.map(({ id }, position) => ({ ...item, ...byOwner, id: newId("qi"), goalId: id, position, createdAt: ago(20 * DAY) })),
    { ...item, id: newId("qi"), taskId: taskId(RETIRED.task), removedAt: ago(3 * DAY), removedAs: "retired" as const, removedReason: RETIRED.reason, removedByName: "Calendar planner" },
  ]);
  await db.insert(queueEdits).values([
    {
      id: newId("qe"),
      tenantId,
      queueId,
      changed: ["guidance", "workers"],
      reason: "You said overdue invoices cannot wait for the launch, so the guidance says so now. The inbox sweeper takes research too.",
      previousGuidance: "Partners getting paid comes first, then the books.\nLeave pricing alone: ask me.",
      ...byPlanner,
      createdAt: ago(26 * HOUR),
    },
    { id: newId("qe"), tenantId, queueId, changed: ["dailyTokens"], ...byOwner, createdAt: ago(3 * DAY) },
  ]);
  await db.insert(queuePasses).values(
    PASSES.map(({ hoursAgo, ...pass }) => ({ id: newId("qp"), tenantId, queueId, agentId: agentId("Calendar planner"), agentName: "Calendar planner", ...pass, createdAt: ago(hoursAgo * HOUR) })),
  );
  await db.insert(usageReports).values(
    [...DONE.map((rest) => ({ ...rest, at: doneAt(rest.task) })), ...UNDER_WAY.map(({ hoursAgo, ...rest }) => ({ ...rest, at: ago(hoursAgo * HOUR) }))].map(({ task, agent, model, tokens, usd, minutes, at }) => ({
      id: newId("ur"),
      tenantId,
      queueId,
      taskId: taskId(task),
      agentId: agentId(agent),
      agentName: agent,
      model,
      tokens,
      costMicros: toMicros(usd),
      minutes,
      createdAt: at,
    })),
  );
  await seedSampleReviews(db, owner, { queueId, orchestrator: { id: agentId("Calendar planner"), name: "Calendar planner" }, clerk: agentId("Finance clerk"), sweeper: agentId("Inbox sweeper") });
  return 2;
}

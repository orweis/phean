import { and, desc, eq, gt, inArray, isNotNull, or } from "drizzle-orm";

import type { InputRequest } from "@/lib/agent-sessions";
import { addDays } from "@/lib/dates";
import { agentConnection, agentStatus, type AgentAccessLevel, type AgentConnection } from "@/lib/domain";
import { byFleetOrder, fleetPlan, fleetState, GONE_AFTER_MS, type FleetPlan, type FleetState } from "@/lib/fleet";

import { events, oauthClient, tasks } from "../db/schema";
import { canExtend, listAgents, type ListedAgent } from "./agents";
import { inTenant, type Ctx } from "./context";
import { isCompletion } from "./overview";
import { assertCan } from "./policy";
import { Empty } from "./schemas";
import { service } from "./service";
import { isOpenTask } from "./tasks";
import { loadPlans } from "./usage-reports";

/** The fleet as the Overview shows it: what each agent is on, how far its access goes, what its plan has left. */

export interface FleetAgent {
  id: string;
  name: string;
  purpose: string;
  /** The app it runs in, as far as anyone said. */
  app: string | null;
  connection: AgentConnection;
  parentName: string | null;
  /** Sub-agents without a row of their own: they hold nothing and need no one. */
  subagents: number;
  state: FleetState;
  lastSeenAt: Date | null;
  /** What it asked and still waits on, the longest waiting first. */
  asks: { taskId: string; requestId: string; words: string; askedAt: string }[];
  /** Open tasks it holds, the one it moved last first. */
  holding: { id: string; title: string; dueDate: string | null }[];
  /** For an agent that holds nothing: the last task it finished. */
  finished: { id: string; title: string } | null;
  level: AgentAccessLevel;
  accessEndsAt: Date | null;
  /** Cut off because whoever approved it left, whatever its dates say. */
  approverLeft: boolean;
  /** The end of its own approval, when the viewer may move it. */
  extendFrom: Date | null;
  liveSubagents: number;
  plan: FleetPlan | null;
}

/** "Finished" looks back this far. */
const FINISHED_DAYS = 30;

const heldColumns = {
  id: tasks.id,
  title: tasks.title,
  status: tasks.status,
  dueDate: tasks.dueDate,
  agentId: tasks.claimedByAgentId,
  request: tasks.inputRequest,
  sessions: tasks.agentSessions,
};

/** The last task each agent finished lately. */
async function lastFinished(ctx: Ctx, agentIds: string[]): Promise<Map<string, { id: string; title: string }>> {
  if (agentIds.length === 0) return new Map();
  const rows = await ctx.db
    .selectDistinctOn([events.actorId], { agentId: events.actorId, id: tasks.id, title: tasks.title })
    .from(events)
    .innerJoin(tasks, and(eq(tasks.id, events.entityId), inTenant(ctx, tasks)))
    .where(and(inTenant(ctx, events), eq(events.actorType, "agent"), inArray(events.actorId, agentIds), isCompletion, eq(tasks.status, "done"), gt(events.createdAt, addDays(new Date(), -FINISHED_DAYS))))
    .orderBy(events.actorId, desc(events.createdAt));
  return new Map(rows.map(({ agentId, ...task }) => [agentId!, task]));
}

async function clientNames(ctx: Ctx, connected: readonly ListedAgent[]): Promise<Map<string, string>> {
  const ids = [...new Set(connected.flatMap((agent) => agent.oauthClientId ?? []))];
  if (ids.length === 0) return new Map();
  const rows = await ctx.db.select({ id: oauthClient.clientId, name: oauthClient.name }).from(oauthClient).where(inArray(oauthClient.clientId, ids));
  return new Map(rows.flatMap(({ id, name }) => (name ? [[id, name] as const] : [])));
}

const waitingSince = (request: InputRequest) => request.snoozedAt ?? request.askedAt;

/** Every agent still of the fleet, whoever needs a person first. A sub-agent has a row only while it holds work or asks. */
export const getFleet = service(Empty, async (ctx): Promise<FleetAgent[]> => {
  assertCan(ctx, "workspace:read");
  const now = new Date();
  const connected = (await listAgents(ctx, {})).filter((agent) => !agent.revokedAt);
  if (connected.length === 0) return [];
  const byId = new Map(connected.map((agent) => [agent.id, agent]));

  const [open, plans, clients] = await Promise.all([
    ctx.db
      .select(heldColumns)
      .from(tasks)
      .where(and(inTenant(ctx, tasks), isOpenTask, or(isNotNull(tasks.claimedByAgentId), isNotNull(tasks.inputRequest))))
      .orderBy(desc(tasks.updatedAt)),
    loadPlans(ctx, byId),
    clientNames(ctx, connected),
  ]);

  const held = new Map<string, typeof open>();
  const asked = new Map<string, { task: (typeof open)[number]; request: InputRequest }[]>();
  for (const task of open) {
    if (task.agentId) held.set(task.agentId, [...(held.get(task.agentId) ?? []), task]);
    if (task.request) asked.set(task.request.agentId, [...(asked.get(task.request.agentId) ?? []), { task, request: task.request }]);
  }

  const facts = connected.flatMap((agent) => {
    const holds = held.get(agent.id) ?? [];
    const asks = asked.get(agent.id) ?? [];
    const status = agentStatus({ ...agent, accessExpiresAt: agent.accessEndsAt }, now.getTime());
    const busy = holds.length > 0 || asks.length > 0;
    const gone = status === "expired" && now.getTime() - agent.accessEndsAt!.getTime() > GONE_AFTER_MS;
    return busy || !gone ? [{ agent, holds, asks, status, busy }] : [];
  });
  const rowed = facts.filter(({ agent, busy }) => busy || !agent.parentAgentId);
  const counted = (parentId: string) => facts.filter(({ agent, busy }) => !busy && agent.parentAgentId === parentId).length;
  const finished = await lastFinished(ctx, rowed.filter(({ busy }) => !busy).map(({ agent }) => agent.id));

  return rowed
    .map(({ agent, holds, asks, status }): FleetAgent => {
      const parent = agent.parentAgentId ? byId.get(agent.parentAgentId) : undefined;
      // What it is moving before what it only took.
      const moving = [...holds].sort((a, b) => Number(b.status === "in_progress") - Number(a.status === "in_progress"));
      const session = [...holds, ...asks.map(({ task }) => task)].flatMap((task) => task.sessions ?? []).find((one) => one.agentId === agent.id && one.app);
      return {
        id: agent.id,
        name: agent.name,
        purpose: agent.purpose,
        app: (agent.oauthClientId && clients.get(agent.oauthClientId)) || session?.app || null,
        connection: agentConnection(agent),
        parentName: parent?.name ?? null,
        subagents: counted(agent.id),
        state: fleetState({ status, asks: asks.length, holding: holds.length, seen: agent.lastSeenAt !== null }),
        lastSeenAt: agent.lastSeenAt,
        asks: asks
          .sort((a, b) => waitingSince(a.request).localeCompare(waitingSince(b.request)))
          .map(({ task, request }) => ({ taskId: task.id, requestId: request.id, words: request.title || request.question, askedAt: request.askedAt })),
        holding: moving.map(({ id, title, dueDate }) => ({ id, title, dueDate })),
        finished: finished.get(agent.id) ?? null,
        level: agent.level,
        accessEndsAt: agent.accessEndsAt,
        approverLeft: status === "approver_left",
        extendFrom: status !== "approver_left" && canExtend(ctx.actor, agent) ? agent.accessExpiresAt : null,
        liveSubagents: connected.filter((child) => child.parentAgentId === agent.id && child.live).length,
        plan: fleetPlan(plans.filter((plan) => plan.agentIds.includes(agent.id)), now),
      };
    })
    .sort(byFleetOrder);
});

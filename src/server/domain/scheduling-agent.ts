import { and, eq, isNull, ne, or } from "drizzle-orm";

import { agents, openingsAgents, openingsPages, user, webhooks } from "../db/schema";
import { listAgents, type ListedAgent } from "./agents";
import { inTenant, inTransaction, tenantRow, type Ctx } from "./context";
import { forbidden, invalid } from "./errors";
import { recordEvent } from "./events";
import { askForAvailability, personOf } from "./openings";
import { assertCan, can } from "./policy";
import { Empty, SetSchedulingAgentInput } from "./schemas";
import { service } from "./service";

/**
 * A person's scheduling agent: the one that keeps every scheduling page of theirs, and reads what
 * strangers write there. It may be held to scheduling alone (`onlyScheduling`): then its MCP calls to
 * any other tool are refused (`mcp/scheduling-only.ts`), and it hears only its own events, so words
 * that talk it round reach nothing else.
 */

export interface SchedulingAgent {
  personName: string;
  agentId: string;
  agentName: string;
  onlyScheduling: boolean;
}

const selectChosen = (ctx: Ctx) =>
  ctx.db
    .select({ userId: openingsAgents.userId, personName: user.name, agentId: openingsAgents.agentId, agentName: agents.name, onlyScheduling: openingsAgents.onlyScheduling })
    .from(openingsAgents)
    .innerJoin(user, eq(user.id, openingsAgents.userId))
    .innerJoin(agents, and(eq(agents.tenantId, openingsAgents.tenantId), eq(agents.id, openingsAgents.agentId)));

/** The person the actor sets up scheduling for: themselves, or the one an agent works for. */
const personFor = (ctx: Ctx) => (ctx.actor.type === "agent" ? personOf(ctx, ctx.actor.id) : Promise.resolve(ctx.actor.id));

/** The acting person's scheduling agent, or that of the person the acting agent works for. */
export const getSchedulingAgent = service(Empty, async (ctx): Promise<SchedulingAgent | null> => {
  assertCan(ctx, "workspace:read");
  const person = await personFor(ctx);
  if (!person) return null;
  const [row] = await selectChosen(ctx).where(and(inTenant(ctx, openingsAgents), eq(openingsAgents.userId, person)));
  if (!row) return null;
  const { personName, agentId, agentName, onlyScheduling } = row;
  return { personName, agentId, agentName, onlyScheduling };
});

/** The people the acting agent, or its parent, is the scheduling agent of, and whether any of them holds it to scheduling. */
export async function schedulingDuty(ctx: Ctx): Promise<{ people: string[]; onlyScheduling: boolean } | null> {
  if (ctx.actor.type !== "agent") return null;
  // A name an agent gives itself (actingAs) makes a sub-agent of it, which must not shed the limit.
  const [self] = await ctx.db.select({ parent: agents.parentAgentId }).from(agents).where(tenantRow(ctx, agents, ctx.actor.id));
  const rows = await selectChosen(ctx).where(and(inTenant(ctx, openingsAgents), or(eq(openingsAgents.agentId, ctx.actor.id), self?.parent ? eq(openingsAgents.agentId, self.parent) : undefined)));
  return rows.length ? { people: rows.map((row) => row.personName), onlyScheduling: rows.some((row) => row.onlyScheduling) } : null;
}

function pick(all: readonly ListedAgent[], nameOrId: string): ListedAgent {
  const wanted = nameOrId.toLowerCase();
  const byId = all.find((agent) => agent.id === nameOrId);
  const found = byId ? [byId] : all.filter((agent) => agent.live && agent.name.toLowerCase() === wanted);
  if (found.length > 1) throw invalid(`More than one agent is called "${nameOrId}": use its id (${found.map((agent) => agent.id).join(", ")}).`);
  const [agent] = found;
  if (!agent?.live) throw invalid(`No connected agent here is called "${nameOrId}".`);
  if (agent.level === "read") throw invalid(`${agent.name} has Read access. A scheduling agent needs Write: connect it again with more access.`);
  return agent;
}

export const setSchedulingAgent = service(SetSchedulingAgentInput, async (ctx, input): Promise<SchedulingAgent & { pages: number }> => {
  assertCan(ctx, "openings:write");
  const person = await personFor(ctx);
  if (!person) throw forbidden("Phean does not know which person you work for. Ask them to choose their scheduling agent on the Meeting Scheduling page.");
  const agent = pick(await listAgents(ctx, {}), input.agent);
  return inTransaction(ctx, async (tx) => {
    const mine = and(inTenant(tx, openingsAgents), eq(openingsAgents.userId, person));
    const [before] = await tx.db.select().from(openingsAgents).where(mine).for("update");
    const onlyScheduling = input.onlyScheduling ?? before?.onlyScheduling;
    if (onlyScheduling === undefined) throw invalid("Say whether the agent may only do scheduling (onlyScheduling). Ask your person if you don't know.");
    const theirs = (await personOf(tx, agent.id)) === person;
    if (tx.actor.type === "agent") {
      if (!theirs) throw forbidden("You can only choose an agent that works for the same person as you.");
      if (before?.onlyScheduling && !onlyScheduling) throw forbidden("Only a person lifts the limit to scheduling, on the Meeting Scheduling page.");
    }
    if (onlyScheduling && !theirs && !can(tx.actor, "agent:manage")) throw forbidden(`${agent.name} was connected by someone else, so only they, or an owner or admin, can limit it to scheduling.`);
    if (onlyScheduling && agent.sharesParentKey) throw invalid(`${agent.name} connects with its parent agent's key, so it could act as the parent and get round the limit. An owner or admin can give it its own key on the Agents page (Give own key); a webhook doesn't change this.`);
    await tx.db
      .insert(openingsAgents)
      .values({ tenantId: tx.tenant.id, userId: person, agentId: agent.id, onlyScheduling })
      .onConflictDoUpdate({ target: [openingsAgents.tenantId, openingsAgents.userId], set: { agentId: agent.id, onlyScheduling, updatedAt: new Date() } });
    if (onlyScheduling) await tx.db.update(webhooks).set({ scope: "related" }).where(and(inTenant(tx, webhooks), eq(webhooks.agentId, agent.id)));
    // Another agent reads another calendar: what the last one reported is not its word.
    const moved = await tx.db
      .update(openingsPages)
      .set({ agentId: agent.id, availability: null, reportedAt: null })
      .where(and(inTenant(tx, openingsPages), eq(openingsPages.hostUserId, person), or(isNull(openingsPages.agentId), ne(openingsPages.agentId, agent.id))))
      .returning({ id: openingsPages.id, title: openingsPages.title, agentId: openingsPages.agentId });
    await recordEvent(tx, {
      action: "openings.agent_chosen",
      entityType: "agent",
      entityId: agent.id,
      summary: `Made ${agent.name} a scheduling agent${onlyScheduling ? ", for scheduling only" : ""}`,
      data: { agentId: agent.id, onlyScheduling },
    });
    for (const page of moved) await askForAvailability(tx, page);
    const [chosen] = await selectChosen(tx).where(mine);
    return { personName: chosen!.personName, agentId: agent.id, agentName: agent.name, onlyScheduling, pages: moved.length };
  });
});

import { approveAgentThen as approveThen, noteToolCall as noteCall, type Agent } from "@byo/core/domain";
import type { ToolCallReport } from "@byo/core/mcp";
import { setDispatchScheduler } from "@byo/core/webhooks";
import { eq } from "drizzle-orm";
import type { z } from "zod";

import { clientHint } from "@/lib/analytics";
import { DAY_MS } from "@/lib/dates";
import type { AgentAccessLevel } from "@/lib/domain";

import { PHEAN } from "../../byo";
import { serverAnalyticsActive } from "../analytics";
import { agents, oauthClient } from "../db/schema";
import { scheduleDispatch } from "../webhooks/trigger";
import { trackAfterCommit, type DomainEvent } from "./analytics";
import { tenantRow, type Ctx } from "./context";
import { ApproveAgentInput, type ReconnectAgentInput } from "./schemas";
import { service } from "./service";

// The framework records agents' events now; Phean's dispatcher sends them, like every other, until webhooks move.
setDispatchScheduler(scheduleDispatch);

/**
 * Agents: the framework's, with Phean's analytics around approving one and around its first calls.
 * Turning a credential into an agent, renewal, sub-agents, revoking and handing work over are all in
 * `@byo/core/domain`.
 */
export {
  type Agent,
  agentContext,
  type AgentPrincipal,
  type AgentStanding,
  archiveAgent,
  archiveRevokedAgents,
  assertCanTransferClaims,
  authenticateAgentToken,
  canRevoke,
  canTransferClaims,
  createAgent,
  createSubagent,
  findLastApprovedAgent,
  findReconnectableAgent,
  findRenewableAgent,
  generateAgentToken,
  type ListedAgent,
  listAgents,
  listMemberNames,
  listOwnAgents,
  MAX_SUBAGENTS,
  type OAuthTokenFacts,
  type OwnAgent,
  resolveNamedSubagent,
  resolveOAuthAgent,
  revokeAgent,
  subagentName,
  unarchiveAgent,
} from "@byo/core/domain";

/** The header a sub-agent sends with its parent's token to say who it is. */
export const AGENT_NAME_HEADER = PHEAN.agentNameHeader;

/** What only the dialog knows about an approval, for analytics. */
export interface ApprovalFacts {
  /** The approved agent took over other agents' open claims. */
  tookOverWork?: boolean;
}

/** The framework's `approveAgentThen`, reported to analytics once the agent is approved and its client has its code. */
export async function approveAgentThen<T>(
  ctx: Ctx,
  input: z.input<typeof ApproveAgentInput> | z.input<typeof ReconnectAgentInput>,
  issue: (agentId: string) => Promise<T>,
  facts: ApprovalFacts = {},
): Promise<{ agent: Agent; renewed: boolean; issued: T }> {
  const approved = await approveThen(ctx, input, issue);
  // The approval is committed and its code issued: analytics must never turn that into an error.
  await trackApproval(ctx, approved.agent, approved.renewed, facts).catch(() => {});
  return approved;
}

/** `approveAgentThen` with nothing to issue. */
export const approveAgent = service(ApproveAgentInput, async (ctx, input): Promise<{ agent: Agent; renewed: boolean }> => {
  const { agent, renewed } = await approveAgentThen(ctx, input, async () => undefined);
  return { agent, renewed };
});

/** The name an OAuth client registered with, which `clientHint` turns into one of the clients GA knows. */
async function clientNameOf(ctx: Ctx, oauthClientId: string | null): Promise<string | null> {
  if (!oauthClientId) return null;
  const [client] = await ctx.db.select({ name: oauthClient.name }).from(oauthClient).where(eq(oauthClient.clientId, oauthClientId));
  return client?.name ?? null;
}

/** `agent_connect_approve`, once the agent is approved and its client has its code. */
async function trackApproval(ctx: Ctx, agent: Agent, renewed: boolean, facts: ApprovalFacts): Promise<void> {
  if (!serverAnalyticsActive() || agent.accessExpiresAt === null) return;
  const lifetimeDays = Math.round((agent.accessExpiresAt.getTime() - (agent.tokensNotBefore ?? agent.createdAt).getTime()) / DAY_MS);
  await trackAfterCommit(ctx, {
    name: "agent_connect_approve",
    params: { level: agent.accessLevel, lifetime_days: lifetimeDays, reconnect: renewed, took_over_work: facts.tookOverWork ?? false, client_hint: clientHint(await clientNameOf(ctx, agent.oauthClientId)) },
  });
}

/** Notes an agent's MCP tool call and sends the analytics it calls for (`trackMilestone`). */
export async function noteToolCall(ctx: Ctx): Promise<void> {
  await trackMilestone(ctx, await noteCall(ctx));
}

/**
 * Analytics for an agent's tool calls: its first of the UTC day sends `agent_active_day`, and an
 * approved OAuth agent's first ever sends `agent_first_call` too. The framework decides which call
 * is the first, so exactly one sends each. Never throws: analytics never fails a tool call.
 */
export async function trackMilestone(ctx: Ctx, first: ToolCallReport["milestone"]): Promise<void> {
  if (!first) return;
  try {
    const events: DomainEvent[] = [{ name: "agent_active_day" }];
    if (first === "first_ever" && serverAnalyticsActive()) {
      const [row] = await ctx.db
        .select({ authKind: agents.authKind, parentAgentId: agents.parentAgentId, oauthClientId: agents.oauthClientId })
        .from(agents)
        .where(tenantRow(ctx, agents, ctx.actor.id));
      if (row?.authKind === "oauth" && !row.parentAgentId) {
        const level = ctx.actor.role.slice("agent_".length) as AgentAccessLevel;
        events.unshift({ name: "agent_first_call", params: { client_hint: clientHint(await clientNameOf(ctx, row.oauthClientId)), level } });
      }
    }
    await trackAfterCommit(ctx, ...events);
  } catch {
    // The call matters more than counting it.
  }
}

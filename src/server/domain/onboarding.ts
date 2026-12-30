import { and, arrayContains, desc, eq } from "drizzle-orm";

import { AGENT_BRIEF_TAG } from "@/lib/domain";

import { agentEmails, memories, webhooks } from "../db/schema";
import { inTenant } from "./context";
import { assertCan } from "./policy";
import { Empty } from "./schemas";
import { service } from "./service";

export interface AgentSetup {
  /** True once the agent saved its brief: the rest of setup is recorded in it. */
  done: boolean;
  /** The agent's latest brief (a memory tagged `agent-brief` that it saved; MCP adds its `url`), or null. */
  brief: { id: string; content: string; updatedAt: Date } | null;
  /** The agent's own webhook, if it registered one: whether Phean is calling it, and why not. */
  webhook: { status: "active" | "disabled"; disabledReason: string | null } | null;
  /** The agent's own email address for events, if it registered one: whether it is confirmed, or why it stopped. */
  email: { status: "pending" | "active" | "disabled"; disabledReason: string | null } | null;
  /** What is left, for the agent to act on: load the phean-onboarding skill and do it. */
  next: string | null;
}

/**
 * How far the calling agent is through onboarding, for `whoami`. Setup is done once the agent has saved
 * its brief, because the brief also records how it hears back (a webhook, email, a WebSocket, a schedule or the
 * session), and only the webhook and the email address are something Phean can see for itself. A person has no setup here.
 */
export const agentSetup = service(Empty, async (ctx): Promise<AgentSetup | null> => {
  assertCan(ctx, "workspace:read");
  if (ctx.actor.type !== "agent") return null;
  const [[brief], [webhook], [email]] = await Promise.all([
    ctx.db
      .select({ id: memories.id, content: memories.content, updatedAt: memories.updatedAt })
      .from(memories)
      .where(and(inTenant(ctx, memories), eq(memories.createdByType, "agent"), eq(memories.createdById, ctx.actor.id), arrayContains(memories.tags, [AGENT_BRIEF_TAG])))
      .orderBy(desc(memories.updatedAt))
      .limit(1),
    ctx.db
      .select({ status: webhooks.status, disabledReason: webhooks.disabledReason })
      .from(webhooks)
      .where(and(inTenant(ctx, webhooks), eq(webhooks.agentId, ctx.actor.id))),
    ctx.db
      .select({ status: agentEmails.status, disabledReason: agentEmails.disabledReason })
      .from(agentEmails)
      .where(and(inTenant(ctx, agentEmails), eq(agentEmails.agentId, ctx.actor.id))),
  ]);
  const done = brief !== undefined;
  const canWrite = ctx.actor.role !== "agent_read";
  return {
    done,
    brief: brief ?? null,
    webhook: webhook ?? null,
    email: email ?? null,
    next: done
      ? null
      : canWrite
        ? `You have not onboarded in this workspace yet. Load the phean-onboarding skill (skill://phean-onboarding/SKILL.md) or run the onboard prompt: check how the other agents here work (recall tag "${AGENT_BRIEF_TAG}"), set up how you hear back, ask your person in one message how they want you to use Phean, and save their answer with remember (kind "preference", tags ["${AGENT_BRIEF_TAG}"]). Then sync up and start.`
        : `You connected with Read access, so you can look but not save your brief or change work. Ask your person how they want you to use Phean; if you should do more than read, they connect you again in Phean with Write access.`,
  };
});

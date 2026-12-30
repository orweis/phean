import * as byo from "@byo/core/webhooks";
import { describe, expect, it, vi } from "vitest";

import { PHEAN } from "@/byo";
import { EVENT_ACTIONS } from "@/lib/activity";
import { WATCH_REASONS, WATCHED_ENTITY_TYPES, WEBHOOK_TOPICS, type WatchReason, type WebhookTopic } from "@/lib/domain";
import { createAgent, revokeAgent } from "@/server/domain/agents";
import { setQueueScheduler } from "@/server/queues/trigger";
import { eventUrl } from "@/server/webhooks/dispatch";
import * as routines from "@/server/webhooks/routines";
import * as routing from "@/server/webhooks/routing";
import * as signing from "@/server/webhooks/signing";
import { setDispatchScheduler } from "@/server/webhooks/trigger";

import { createTestDb, seedWorkspace } from "./support/db";

/*
 * Phean is moving onto the BYO framework one layer at a time (src/byo.ts). These hold the framework,
 * configured as Phean, to what Phean's own code does today. Each goes when its layer has moved.
 */

/** Repeatable picks, so a disagreement fails the same way twice. */
function picker(seed: number) {
  let state = seed;
  const below = (n: number) => (state = (state * 48271) % 2147483647) % n;
  return { below, pick: <T>(from: readonly T[]): T => from[below(from.length)]! };
}

describe("names in stored data and other people's receivers", () => {
  it("stay what they are", () => {
    expect(PHEAN).toMatchObject({
      id: "phean",
      tokenPrefix: "phn_",
      tenantNoun: "workspace",
      signatureHeader: "Phean-Signature",
      agentNameHeader: "phean-agent-name",
      webhookIdHeader: "Phean-Webhook-Id",
      deliveryIdHeader: "Phean-Delivery-Id",
    });
  });

  it("lets each side read the webhook secrets the other stored, and check its signatures", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "a-test-secret-that-is-long-enough");
    const secret = signing.newWebhookSecret();
    expect(byo.decryptSecret(signing.encryptSecret(secret))).toBe(secret);
    expect(signing.decryptSecret(byo.encryptSecret(secret))).toBe(secret);
    expect(byo.verifySignature(secret, "{}", signing.signPayload(secret, "{}"))).toBe(true);
    expect(signing.verifySignature(secret, "{}", byo.signPayload(secret, "{}"))).toBe(true);
    vi.unstubAllEnvs();
  });
});

describe("events", () => {
  it("belong to the same topics, can be heard, and link to the same page", () => {
    for (const action of EVENT_ACTIONS) {
      expect(byo.topicsOf(action), action).toEqual(routing.topicsOf(action));
      expect(byo.isRoutable(action), action).toBe(routing.isRoutable(action));
      for (const entityType of ["task", "goal", "memory", "queue", "document", "pipeline_run"]) {
        expect(new URL(PHEAN.eventPath!("acme", { entityType, entityId: "x_1", action })!, "https://phean.test").toString()).toBe(eventUrl("https://phean.test", "acme", entityType, "x_1", action));
      }
    }
  });

  it("reach the same agents for the same reasons, over random events, watches and sub-agents", () => {
    const { below, pick } = picker(1);
    const agentIds = ["ag_me", "ag_other", "ag_sub1", "ag_sub2", "ag_stranger"];
    const names = new Map([["ag_sub1", "one"], ["ag_sub2", "two"]]);
    const objects = ["task|t_0", "task|t_1", "goal|g_0", "goal|g_1", "memory|m_0", "memory|m_1"];
    let heard = 0;
    for (let round = 0; round < 40_000; round++) {
      const data: Record<string, unknown> = {};
      for (const key of ["toAgentId", "agentId"]) if (below(2)) data[key] = pick(agentIds);
      if (below(3) === 0) data.agentIds = [pick(agentIds), pick(agentIds)];
      if (below(2)) data[pick(["goalId", "parentGoalId"])] = `g_${below(2)}`;
      if (below(2)) data.taskId = `t_${below(2)}`;
      const entityType = pick([...WATCHED_ENTITY_TYPES, "document", "pipeline_run", "agent_message", "queue"]);
      const event = { id: round, action: pick(EVENT_ACTIONS), entityType, entityId: `${entityType[0]}_${below(2)}`, data };
      const listener = { agentId: "ag_me", topics: WEBHOOK_TOPICS.filter(() => below(2)) as WebhookTopic[], scope: pick(["related", "all"] as const) };
      const watching = new Map<string, WatchReason>(objects.filter(() => below(3) === 0).map((key) => [key, pick(WATCH_REASONS)]));
      const handoffs = new Map(objects.filter(() => below(4) === 0).map((key) => [key, below(2) ? ["ag_sub1"] : ["ag_sub1", "ag_sub2"]]));
      const sticky = new Map([...handoffs].map(([key, ids]) => [key, ids.map((agentId) => ({ agentId, reason: "handed_off_by_you" }))]));
      const actor = below(3) ? pick(agentIds) : null;

      const now = routing.routeEvent(event, listener, watching, actor, { names, handoffs });
      const next = byo.routeEvent(event, listener, watching, actor, { names, sticky });
      if (now.reasons.length) heard++;
      const sorted = ({ reasons, forAgents }: typeof now) => ({ reasons: [...reasons].sort(), forAgents });
      if (JSON.stringify(sorted(now)) !== JSON.stringify(sorted(next))) expect(sorted(next), JSON.stringify({ event, listener, actor })).toEqual(sorted(now));
    }
    expect(heard).toBeGreaterThan(10_000);
  });
});

describe("the text a Claude Code routine gets", () => {
  it("marks a resent handoff and says what to do about it, as today", () => {
    const body = JSON.stringify({
      type: "phean.events",
      workspace: { name: "Acme" },
      agent: { name: "Scout" },
      events: [
        { action: "task.handoff_retried", summary: "resent", reasons: ["handed_to_you"], url: "https://phean.test/x", data: { retry: true, retryCount: 2, reason: "not picked up" } },
        { action: "task.updated", summary: "changed", reasons: ["watching:task"], data: {} },
      ],
    });
    // The heading differs by the two tools Phean's names; that is settled when webhooks move.
    const afterHeading = (text: string) => text.split("\n").slice(1);
    expect(afterHeading(byo.routineText(body))).toEqual(afterHeading(routines.routineText(body)));
  });
});

describe("events the framework records", () => {
  it("wake Phean's Smart Queues, and its webhook sender, like Phean's own", async () => {
    const testDb = await createTestDb();
    const looked = vi.fn();
    const dispatched = vi.fn();
    try {
      const { human } = await seedWorkspace(testDb.db);
      setQueueScheduler(looked);
      const { agent } = await createAgent(human, { name: "Runner" });
      expect(looked).toHaveBeenCalledTimes(1);
      await revokeAgent(human, { agentId: agent.id });
      expect(looked).toHaveBeenCalledTimes(2);

      setDispatchScheduler(dispatched);
      byo.scheduleDispatch(testDb.db);
      expect(dispatched).toHaveBeenCalledExactlyOnceWith(testDb.db);
    } finally {
      setQueueScheduler(() => undefined);
      setDispatchScheduler(() => undefined);
      await testDb.close();
    }
  });
});

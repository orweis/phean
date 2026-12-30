import { describe, expect, it, vi } from "vitest";

import { PHEAN } from "@/byo";
import { MAX_SUBAGENTS } from "@/lib/domain";
import { agents } from "@/server/db/schema";
import { getAgentNetwork } from "@/server/domain/agent-messaging";
import { createAgent, createSubagent, revokeAgent } from "@/server/domain/agents";
import { setQueueScheduler } from "@/server/queues/trigger";

import { createTestDb, seedWorkspace } from "./support/db";

/* Phean runs on the BYO framework, configured in src/byo.ts. These hold what stored data and other people's code rely on. */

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
});

describe("limits the framework is given", () => {
  it("lets one agent run 1,024 sub-agents, and no more", async () => {
    const testDb = await createTestDb();
    try {
      const { tenant, scout, human } = await seedWorkspace(testDb.db);
      const names = Array.from({ length: MAX_SUBAGENTS - 1 }, (_, i) => i);
      await testDb.db.insert(agents).values(names.map((i) => ({ id: `ag_w${i}`, tenantId: tenant.id, name: `Worker ${i}`, tokenHash: `hash-${i}`, tokenPrefix: "phn_x", parentAgentId: scout.agentId })));
      await createSubagent(scout.ctx, { name: "The last" });
      expect(MAX_SUBAGENTS).toBe(1024);
      await expect(createSubagent(scout.ctx, { name: "One more" })).rejects.toMatchObject({ code: "conflict" });
      // Its quiet sub-agents do not bury the network.
      const { nodes } = await getAgentNetwork(human, { days: 14 });
      expect(nodes.filter((node) => node.parentRef)).toEqual([]);
    } finally {
      await testDb.close();
    }
  });
});

describe("events the framework records", () => {
  it("wake Phean's Smart Queues, like Phean's own", async () => {
    const testDb = await createTestDb();
    const looked = vi.fn();
    try {
      const { human } = await seedWorkspace(testDb.db);
      setQueueScheduler(looked);
      const { agent } = await createAgent(human, { name: "Runner" });
      expect(looked).toHaveBeenCalledTimes(1);
      await revokeAgent(human, { agentId: agent.id });
      expect(looked).toHaveBeenCalledTimes(2);
    } finally {
      setQueueScheduler(() => undefined);
      await testDb.close();
    }
  });
});

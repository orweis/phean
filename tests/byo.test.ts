import { describe, expect, it, vi } from "vitest";

import { PHEAN } from "@/byo";
import { createAgent, revokeAgent } from "@/server/domain/agents";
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

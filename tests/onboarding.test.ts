import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AGENT_BRIEF_TAG } from "@/lib/domain";
import type { Ctx } from "@/server/domain/context";
import { recall, remember, updateMemory } from "@/server/domain/memory";
import { agentSetup } from "@/server/domain/onboarding";
import { registerWebhook } from "@/server/domain/webhooks";
import { GUIDE_PREFACE, onboardingGuide } from "@/lib/connect-guide";

import { createTestDb, seedWorkspace, type TestDb, type Workspace } from "./support/db";

let testDb: TestDb;
let ws: Workspace;
let scout: Ctx;
let closer: Ctx;

beforeAll(async () => {
  testDb = await createTestDb();
  vi.stubEnv("PHEAN_WEBHOOK_ALLOW_PRIVATE", "1");
});

beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  scout = ws.scout.ctx;
  closer = ws.closer.ctx;
});

afterAll(() => testDb.close());

const brief = (name: string) => `How ${name} uses Phean (agreed with Dana):\n- Role: sweep email for asks\n- Hears back by: in session`;

describe("an agent's setup", () => {
  it("is not done until the agent saves a brief of its own, and says what to do next", async () => {
    const before = await agentSetup(scout, {});
    expect(before).toMatchObject({ done: false, brief: null, webhook: null });
    expect(before!.next).toContain("phean-onboarding");
    expect(before!.next).toContain(AGENT_BRIEF_TAG);

    // A memory with the tag that someone else saved, or one of the agent's own without it, is not its brief.
    await remember(closer, { content: brief("Closer"), kind: "preference", tags: [AGENT_BRIEF_TAG] });
    await remember(ws.human, { content: brief("Scout"), kind: "preference", tags: [AGENT_BRIEF_TAG] });
    await remember(scout, { content: "Dana prefers Fridays", kind: "preference" });
    expect((await agentSetup(scout, {}))!.done).toBe(false);

    const saved = await remember(scout, { content: brief("Scout"), kind: "preference", tags: [AGENT_BRIEF_TAG, "email"] });
    const after = await agentSetup(scout, {});
    expect(after).toMatchObject({ done: true, next: null, brief: { id: saved.id, content: brief("Scout") } });

    // Changing the brief keeps it the brief.
    await updateMemory(scout, { memoryId: saved.id, content: `${brief("Scout")}\n- Focus: billing` });
    expect((await agentSetup(scout, {}))!.brief!.content).toContain("Focus: billing");
  });

  it("reports the agent's own webhook, and nobody else's", async () => {
    await registerWebhook(closer, { url: `https://hooks.example.com/${ws.tenant.slug}/closer` });
    expect((await agentSetup(scout, {}))!.webhook).toBeNull();
    await registerWebhook(scout, { url: `https://hooks.example.com/${ws.tenant.slug}/scout` });
    expect((await agentSetup(scout, {}))!.webhook).toEqual({ status: "active", disabledReason: null });
  });

  it("tells a Read agent it cannot save a brief, and has nothing for a person", async () => {
    const reader: Ctx = { ...scout, actor: { type: "agent", id: scout.actor.id, name: scout.actor.name, role: "agent_read" } };
    expect((await agentSetup(reader, {}))!.next).toMatch(/Read access/);
    expect(await agentSetup(ws.human, {})).toBeNull();
  });

  it("lets every agent recall the workspace's briefs by tag", async () => {
    const mine = await remember(scout, { content: brief("Scout"), kind: "preference", tags: [AGENT_BRIEF_TAG] });
    const theirs = await remember(closer, { content: brief("Closer"), kind: "preference", tags: [AGENT_BRIEF_TAG] });
    await remember(closer, { content: "The auditor is Rivera & Co.", kind: "fact", tags: ["finance"] });
    expect((await recall(closer, { tag: AGENT_BRIEF_TAG })).map((memory) => memory.id).sort()).toEqual([mine.id, theirs.id].sort());
    expect(await recall(closer, { tag: "nothing-tagged-this" })).toEqual([]);
  });

  it("keeps briefs in their workspace", async () => {
    const other = await seedWorkspace(testDb.db, { name: "Globex" });
    await remember(scout, { content: brief("Scout"), kind: "preference", tags: [AGENT_BRIEF_TAG] });
    expect(await recall(other.scout.ctx, { tag: AGENT_BRIEF_TAG })).toEqual([]);
    expect((await agentSetup(other.scout.ctx, {}))!.done).toBe(false);
  });
});

describe("the onboarding guide at /connect.md", () => {
  const skill = "---\nname: phean-onboarding\ndescription: x\n---\n\n# Connecting\n\nAdd https://phean.ai/mcp, or sign up at https://phean.ai/sign-up.\n";

  it("is the skill's body, without its frontmatter, behind a preface for agents", () => {
    const guide = onboardingGuide(skill, "https://phean.ai");
    expect(guide.startsWith(GUIDE_PREFACE("https://phean.ai"))).toBe(true);
    expect(guide).not.toContain("name: phean-onboarding");
    expect(guide).toContain("Add https://phean.ai/mcp");
  });

  it("sends a self-hosted deployment's agents to itself", () => {
    const guide = onboardingGuide(skill, "https://ledger.acme.test");
    expect(guide).toContain("Add https://ledger.acme.test/mcp, or sign up at https://ledger.acme.test/sign-up.");
    expect(guide).not.toContain("phean.ai");
  });
});

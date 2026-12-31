import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { memorySkillFiles } from "@modelcontextprotocol/server/ext/skills";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchDue } from "@byo/core/webhooks";

import { COMMS_ENABLED, SKILLS_OFF } from "@/lib/features";
import { isoDayFromToday } from "@/lib/dates";
import type { AgentAccessLevel } from "@/lib/domain";
import { routes } from "@/lib/routes";
import { mcpResourceTarget, mcpResourceUrl } from "@/server/config";
import { agents } from "@/server/db/schema";
import { agentContext, authenticateAgentToken, createAgent, listAgents, revokeAgent } from "@/server/domain/agents";
import { answerInput } from "@/server/domain/tasks";
import { SERVER_INSTRUCTIONS } from "@/server/mcp/guidance";
import { createPheanMcpHandler, SKILLS_RETRY_MS } from "@/server/mcp/handler";
import { inNewNames } from "@/server/mcp/names";
import { toolCallsDaily } from "@/server/db/schema";
import { setToolCountScheduler } from "@/server/domain/usage";
import { toolAllowed } from "@/server/mcp/tool";
import { loadSkills, SKILLS_DIR } from "@/server/mcp/skills";
import { TOOLS } from "@/server/mcp/tools";

import { createTestDb, seedWorkspace, type TestDb, type Workspace } from "./support/db";
import { connectMcpClient as connectOver, CURRENT_PROTOCOL, dataOf, MCP_URL, mcpRequest, openingRequest, PROTOCOLS, TEST_ORIGIN, textOf, type Protocol } from "./support/mcp";

let testDb: TestDb;
let handler: (request: Request) => Promise<Response>;
let ws: Workspace;
let scout: Client;
let closer: Client;
let outsider: Client;
/** The revision this pass of the suite speaks: every suite below runs once per protocol in PROTOCOLS. */
let protocol: Protocol = CURRENT_PROTOCOL;

const connectMcpClient = (...[target, token, options]: Parameters<typeof connectOver>) => connectOver(target, token, { protocol, ...options });

const SKILL_NAMES = readdirSync(SKILLS_DIR).filter((name) => !SKILLS_OFF.includes(name)).sort();

const call = (client: Client, name: string, args: Record<string, unknown> = {}) =>
  client.callTool({ name, arguments: args });

beforeAll(async () => {
  testDb = await createTestDb();
  const { db } = testDb;
  handler = createPheanMcpHandler({ getDb: () => db });
  outsider = await connectMcpClient(handler, (await seedWorkspace(db)).scout.token);
});

beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  [scout, closer] = await Promise.all([connectMcpClient(handler, ws.scout.token), connectMcpClient(handler, ws.closer.token)]);
});

afterEach(() => Promise.all([scout.close(), closer.close()]));

afterAll(async () => {
  await outsider?.close();
  await testDb.close();
});

describe.each(PROTOCOLS)("over MCP %s", (version) => {
  beforeAll(() => {
    protocol = version;
  });

  describe("MCP authentication", () => {
    const initialize = (headers: Record<string, string> = {}) => handler(openingRequest(protocol, headers));

    it("rejects requests without a token, with an unknown token, or with a revoked token", async () => {
      const missing = await initialize();
      expect(missing.status).toBe(401);
      expect(missing.headers.get("www-authenticate")).toMatch(/^Bearer/);

      expect((await initialize({ authorization: "Bearer phn_not-a-real-token" })).status).toBe(401);

      const { agent, token } = await createAgent(ws.human, { name: "Temp" });
      expect((await initialize({ authorization: `Bearer ${token}` })).status).toBe(200);
      await revokeAgent(ws.human, { agentId: agent.id });
      expect((await initialize({ authorization: `Bearer ${token}` })).status).toBe(401);
    });

    it("identifies the agent and workspace from the token alone", async () => {
      const me = dataOf(await call(scout, "whoami"));
      expect(me).toMatchObject({
        agent: { id: ws.scout.agentId, name: "Scout" },
        workspace: { slug: ws.tenant.slug },
        dashboardUrl: `${TEST_ORIGIN}/w/${ws.tenant.slug}`,
        setup: { done: false, brief: null, webhook: null },
      });
      expect(me.permissions).not.toContain("goal:decide");
    });
  });

  describe("links in tool results", () => {
    it("gives every task, request, document and activity entry a link a person can open, and whoami the template", async () => {
      const { created } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Pick the venue", status: "todo" }] }));
      const taskId = created[0]!.id;
      await call(scout, "request_input", { taskId, question: "Which venue?", kind: "decision", options: ["Hall", "Barn"] });
      await call(scout, "attach_document", { taskId, title: "Venue shortlist", content: "Hall, Barn" });

      const { task } = dataOf<{ task: { url: string; inputRequest: { id: string; url: string }; documents: { id: string; url: string }[] } }>(await call(scout, "get_task", { taskId }));
      const base = `${TEST_ORIGIN}/w/${ws.tenant.slug}`;
      expect(task.url).toBe(`${base}/tasks/${taskId}`);
      expect(task.inputRequest.url).toBe(`${base}/decisions?focus=${task.inputRequest.id}`);
      expect(task.documents[0]!.url).toBe(`${base}/documents/${task.documents[0]!.id}`);

      const { events } = dataOf<{ events: { entityId: string; url?: string }[] }>(await call(scout, "get_activity", { limit: 5 }));
      expect(events.find((event) => event.entityId === taskId)?.url).toBe(`${base}/tasks/${taskId}`);
      const me = dataOf<{ linkTemplate: string }>(await call(scout, "whoami"));
      expect(me.linkTemplate).toBe(`${base}/link/{id}`);
    });
  });

  describe("MCP surface", () => {
    it("advertises every tool with annotations, plus prompts and instructions", async () => {
      const { tools } = await scout.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual(TOOLS.filter((tool) => !tool.adminOnly).map((tool) => tool.name).sort());
      expect(tools).toHaveLength(COMMS_ENABLED ? 96 : 89);
      const byName = new Map(tools.map((tool) => [tool.name, tool]));
      expect(byName.get("list_tasks")?.annotations?.readOnlyHint).toBe(true);
      expect(byName.get("forget")?.annotations?.destructiveHint).toBe(true);
      expect(byName.get("capture_tasks")?.inputSchema.properties).toHaveProperty("tasks");
      expect(byName.get("claim_task")?.inputSchema.properties).toHaveProperty("session.properties.url");

      const { prompts } = await scout.listPrompts();
      expect(prompts.map((prompt) => prompt.name).sort()).toEqual(["daily_review", "onboard", "scan_sources", ...(COMMS_ENABLED ? ["sweep_comms"] : []), "sync_up", "triage_inbox"]);
      const prompt = await scout.getPrompt({ name: "sync_up" });
      expect(JSON.stringify(prompt.messages)).toContain("get_activity");

      expect(scout.getInstructions()).toContain("Phean operating guide");
    });

    it("returns validation and domain failures as actionable tool errors", async () => {
      const invalid = await call(scout, "capture_tasks", { tasks: [] });
      expect(invalid.isError).toBe(true);

      const missing = await call(scout, "get_project", { projectId: "g_nope" });
      expect(missing.isError).toBe(true);
      expect(textOf(missing)).toContain('not_found: No project with id "g_nope"');
    });

    it("names a service's result after what it is, unless the result is already an object of its own", async () => {
      const {
        created: [task],
      } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Water the plants" }] }));
      const updated = dataOf(await call(scout, "update_task", { taskId: task!.id, priority: "high" }));
      expect(Object.keys(updated)).toEqual(["task"]);
      expect(updated.task).toMatchObject({ id: task!.id, priority: "high" });

      const listed = dataOf<{ tasks: unknown[] }>(await call(scout, "list_tasks"));
      expect(listed.tasks).toHaveLength(1);

      const { memory } = dataOf<{ memory: { id: string } }>(await call(scout, "remember", { content: "Plants need water on Mondays" }));
      expect(dataOf(await call(scout, "forget", { memoryId: memory.id }))).toEqual({ forgotten: memory.id });
    });
  });

  describe("sub-agents sharing their agent's key", () => {
    it("detects each named worker as a sub-agent, attributes its work to it, and refuses a revoked name", async () => {
      const researcher = await connectMcpClient(handler, ws.scout.token, { agentName: "Vendor researcher" });
      const { agent } = dataOf<{ agent: { id: string; name: string } }>(await call(researcher, "whoami"));
      expect(agent.name).toBe("Vendor researcher");
      const { created } = dataOf<{ created: { createdByName: string }[] }>(await call(researcher, "capture_tasks", { tasks: [{ title: "Compare three vendors" }] }));
      expect(created[0]).toMatchObject({ createdByName: "Vendor researcher" });

      // The same name on another connection is the same sub-agent; a URL parameter works for clients that only take a URL.
      const again = await connectMcpClient(handler, ws.scout.token, { url: `${MCP_URL}?agent=Vendor%20researcher` });
      expect(dataOf<{ agent: { id: string } }>(await call(again, "whoami")).agent.id).toBe(agent.id);
      const { listAgents, revokeAgent } = await import("@/server/domain/agents");
      expect((await listAgents(ws.human, {})).find((row) => row.id === agent.id)).toMatchObject({ parentAgentId: ws.scout.agentId, sharesParentKey: true });

      // The agent itself still connects as itself, and revoking the name shuts the worker out.
      expect(dataOf<{ agent: { id: string } }>(await call(scout, "whoami")).agent.id).toBe(ws.scout.agentId);
      await revokeAgent(ws.human, { agentId: agent.id });
      await expect(connectMcpClient(handler, ws.scout.token, { agentName: "Vendor researcher" })).rejects.toThrow();
      await Promise.all([researcher.close(), again.close()]);
    });

    it("files a hub's calls under the bot it names in actingAs, and shows it as asking via the hub", async () => {
      const { agent } = dataOf<{ agent: { id: string; name: string } }>(await call(scout, "whoami", { actingAs: "Grok research" }));
      expect(agent.name).toBe("Grok research");
      const {
        created: [task],
      } = dataOf<{ created: { id: string; createdByName: string }[] }>(
        await call(scout, "capture_tasks", { tasks: [{ title: "Price the renewal" }], actingAs: "Grok research" }),
      );
      expect(task).toMatchObject({ createdByName: "Grok research" });
      const { task: asked } = dataOf<{ task: { inputRequest: { agentName: string; viaAgentName: string } } }>(
        await call(scout, "request_input", { taskId: task!.id, question: "Hold the list price?", actingAs: "Grok research", session: { url: "https://grok.com/c/1", app: "Grok research" } }),
      );
      expect(asked.inputRequest).toMatchObject({ agentName: "Grok research", viaAgentName: "Scout" });
      const { askedInApp, askerName } = await import("@/lib/agent-sessions");
      expect(askerName(asked.inputRequest)).toBe("Grok research (via Scout)");
      expect(askedInApp(asked.inputRequest, "Grok research")).toBeNull();
      expect(askedInApp(asked.inputRequest, "Slack")).toBe("Slack");

      // Without actingAs the agent is itself; a revoked name is refused, not silently filed as the hub.
      expect(dataOf<{ agent: { id: string } }>(await call(scout, "whoami")).agent.id).toBe(ws.scout.agentId);
      const { listAgents, revokeAgent } = await import("@/server/domain/agents");
      const sub = (await listAgents(ws.human, {})).find((row) => row.name === "Grok research")!;
      expect(sub).toMatchObject({ parentAgentId: ws.scout.agentId, sharesParentKey: true });
      await revokeAgent(ws.human, { agentId: sub.id });
      const refused = await scout.callTool({ name: "whoami", arguments: { actingAs: "Grok research" } });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toContain("revoked");
    });
  });

  describe("documents and stages over MCP", () => {
    it("lets one agent hand a task to another through a document, and names the board's stages in whoami", async () => {
      const { workflow } = dataOf<{ workflow: { key: string; label: string; status: string }[] }>(await call(scout, "whoami"));
      expect(workflow.map((stage) => stage.key)).toEqual(["inbox", "todo", "in_progress", "done", "backlog"]);

      const {
        created: [task],
      } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Draft the Q3 letter", status: "backlog" }] }));
      const attached = dataOf<{ document: { id: string; version: number }; url: string }>(
        await call(scout, "attach_document", {
          title: "Handoff: Q3 letter",
          taskId: task!.id,
          summary: "Where the letter stands",
          content: "Done: outline. Next: figures.\n\n```mermaid\nflowchart LR\n  A --> B\n```",
        }),
      );
      expect(attached.url).toBe(`${TEST_ORIGIN}/w/${ws.tenant.slug}/documents/${attached.document.id}`);

      const { task: picked } = dataOf<{ task: { status: string; documents: { id: string }[] } }>(await call(closer, "get_task", { taskId: task!.id }));
      expect(picked).toMatchObject({ status: "backlog", documents: [{ id: attached.document.id }] });
      const read = dataOf<{ content: string; document: { version: number } }>(await call(closer, "get_document", { documentId: attached.document.id }));
      expect(read.content).toContain("Next: figures.");

      // Another agent's document is not the closer's to change; a stale version is refused for anyone.
      expect((await call(closer, "update_document", { documentId: attached.document.id, content: "mine" })).isError).toBe(true);
      const stale = await call(scout, "update_document", { documentId: attached.document.id, content: "v2", expectedVersion: 7 });
      expect(textOf(stale)).toContain("conflict:");
      expect(dataOf(await call(scout, "update_document", { documentId: attached.document.id, content: "v2", expectedVersion: 1 }))).toMatchObject({
        document: { version: 2 },
      });
    });
  });

  describe("multiple agents sharing a workspace", () => {
    it("coordinates capture, goals, claims, completion, and activity", async () => {
      const goal = dataOf<{ project: { id: string; status: string }; reviewUrl: string; note: string }>(
        await call(scout, "create_project", { title: "Close Q3 books" }),
      );
      expect(goal.project.status).toBe("proposed");
      expect(goal.reviewUrl).toBe(`${TEST_ORIGIN}/w/${ws.tenant.slug}/projects/${goal.project.id}`);

      const first = dataOf<{ created: { id: string }[] }>(
        await call(scout, "capture_tasks", {
          tasks: [
            { title: "Reconcile bank statements", source: "email", sourceRef: "msg-42", priority: "high" },
            { title: "Chase missing receipts", source: "slack", sourceRef: "C1/p9", projectId: goal.project.id },
          ],
        }),
      );
      const second = dataOf<{ created: unknown[]; duplicates: { existingTaskId: string }[] }>(
        await call(closer, "capture_tasks", {
          tasks: [{ title: "Reconcile the bank statements", source: "email", sourceRef: "msg-42" }],
        }),
      );
      expect(second.created).toEqual([]);
      expect(second.duplicates[0]?.existingTaskId).toBe(first.created[0]!.id);

      const taskId = first.created[0]!.id;
      dataOf(await call(closer, "assign_tasks_to_project", { taskIds: [taskId], projectId: goal.project.id }));
      dataOf(await call(scout, "claim_task", { taskId }));

      const contested = await call(closer, "claim_task", { taskId });
      expect(contested.isError).toBe(true);
      expect(textOf(contested)).toContain("claimed by Scout");

      const next = dataOf<{ tasks: { id: string }[] }>(await call(closer, "suggest_next_actions", { limit: 10 }));
      expect(next.tasks.map((task) => task.id)).not.toContain(taskId);

      const done = dataOf<{ task: { status: string } }>(
        await call(scout, "complete_task", { taskId, note: "Matched all 31 transactions" }),
      );
      expect(done.task.status).toBe("done");

      const activity = dataOf<{ events: { actorName: string; action: string }[]; latestAt: string }>(
        await call(closer, "get_activity", { limit: 50 }),
      );
      expect(activity.events.filter((event) => event.actorName === "Scout").map((event) => event.action)).toEqual(
        expect.arrayContaining(["goal.proposed", "task.captured", "task.claimed", "task.completed"]),
      );
      const since = dataOf<{ events: unknown[] }>(await call(closer, "get_activity", { since: activity.latestAt }));
      expect(since.events.length).toBeGreaterThanOrEqual(1);
      expect(since.events.length).toBeLessThan(activity.events.length);

      const summary = dataOf<{ pendingApprovals: number; agents: number; tasksByStatus: { done: number }; dashboardUrl: string }>(
        await call(closer, "get_status_summary"),
      );
      expect(summary).toMatchObject({
        pendingApprovals: 1,
        agents: 2,
        tasksByStatus: { done: 1 },
        dashboardUrl: `${TEST_ORIGIN}/w/${ws.tenant.slug}`,
      });
    });

    it("asks the human through Phean and hands the answer back to the agent", async () => {
      const {
        created: [task],
      } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Pick the offsite city", status: "todo" }] }));
      const session = { url: "https://claude.ai/chat/7c1f", app: "Claude", brief: "Shortlisted Lisbon and Porto" };
      dataOf(await call(scout, "claim_task", { taskId: task!.id, session }));

      const rejected = await call(scout, "link_session", { taskId: task!.id, session: { url: "javascript:alert(document.cookie)" } });
      expect(rejected.isError).toBe(true);
      expect(textOf(rejected)).toContain("Use an https link");

      const asked = dataOf<{ task: { inputRequest: { question: string } }; decisionsUrl: string }>(
        await call(scout, "request_input", { taskId: task!.id, question: "Lisbon or Porto?" }),
      );
      expect(asked.task.inputRequest.question).toBe("Lisbon or Porto?");
      expect(asked.decisionsUrl).toBe(`${TEST_ORIGIN}/w/${ws.tenant.slug}/decisions`);

      const summary = dataOf<{ awaitingInput: number; awaitingInputTasks: { id: string; agentSessions: { url: string }[] }[] }>(
        await call(closer, "get_status_summary"),
      );
      expect(summary.awaitingInput).toBe(1);
      expect(summary.awaitingInputTasks[0]).toMatchObject({ id: task!.id, agentSessions: [{ url: session.url }] });

      await answerInput(ws.human, { taskId: task!.id, answer: "Porto" });
      const { events } = dataOf<{ events: { action: string; data: { answer?: string } }[] }>(await call(scout, "get_activity", { limit: 1 }));
      expect(events[0]).toMatchObject({ action: "task.input_answered", data: { answer: "Porto" } });
      expect(dataOf<{ task: { inputRequest: unknown } }>(await call(scout, "resolve_input", { taskId: task!.id })).task.inputRequest).toBeNull();
    });

    it("keeps a request's title, summary and Markdown context, and hands the title back with the answer", async () => {
      const {
        created: [task],
      } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Chase Globex invoices", status: "todo" }] }));
      const asked = dataOf<{ task: { inputRequest: { title?: string; summary?: string; format?: string } } }>(
        await call(scout, "request_input", {
          taskId: task!.id,
          kind: "decision",
          title: "Globex #4471: 5% discount or escalate",
          question: "Offer 5% or escalate?",
          summary: "Globex disputes #4471 over a late delivery we caused. I recommend 5%.",
          context: "## Situation\nLate delivery.",
          options: ["Offer 5%", "Escalate"],
        }),
      );
      expect(asked.task.inputRequest).toMatchObject({ title: "Globex #4471: 5% discount or escalate", summary: expect.stringContaining("I recommend 5%"), format: "markdown" });
      // The activity log is the whole workspace's: it carries the question, not the summary or title.
      const { events } = dataOf<{ events: { action: string; data: Record<string, unknown> }[] }>(await call(scout, "get_activity", { limit: 1 }));
      expect(events[0]!.data).not.toHaveProperty("summary");
      expect(events[0]!.data).not.toHaveProperty("title");

      const tooLong = await call(scout, "request_input", { taskId: task!.id, question: "Offer 5%?", title: "x".repeat(81) });
      expect(tooLong.isError).toBe(true);

      await answerInput(ws.human, { taskId: task!.id, answer: "Offer 5%" });
      const { answers } = dataOf<{ answers: { title?: string; chosenOption: string | null }[] }>(await call(scout, "collect_answers", { taskIds: [task!.id] }));
      expect(answers).toEqual([expect.objectContaining({ title: "Globex #4471: 5% discount or escalate", chosenOption: "Offer 5%" })]);
    });

    it("lets an agent ask for a decision, wait, and wake with the human's answer", async () => {
      const {
        created: [task],
      } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Pick the auditor", status: "todo" }] }));
      const asked = dataOf<{ task: { inputRequest: { kind: string; options: string[]; links: { kind: string }[] } } }>(
        await call(scout, "request_input", {
          taskId: task!.id,
          kind: "decision",
          question: "Rivera or Okafor?",
          options: ["Rivera", "Okafor"],
          links: [{ url: "https://claude.ai/chat/9", title: "This chat", kind: "conversation" }],
        }),
      );
      expect(asked.task.inputRequest).toMatchObject({ kind: "decision", options: ["Rivera", "Okafor"], links: [{ kind: "conversation" }] });

      expect(dataOf(await call(scout, "wait_for_answers", { timeoutSeconds: 1 }))).toEqual({ answers: [], timedOut: true, stillOpen: 1 });

      setTimeout(() => void answerInput(ws.human, { taskId: task!.id, answer: "Okafor" }), 200);
      const woken = dataOf<{ answers: { answer: string; chosenOption: string }[]; timedOut: boolean }>(
        await call(scout, "wait_for_answers", { taskIds: [task!.id], timeoutSeconds: 20 }),
      );
      expect(woken).toMatchObject({ timedOut: false, answers: [{ answer: "Okafor", chosenOption: "Okafor" }] });
      expect(dataOf(await call(scout, "collect_answers"))).toEqual({ answers: [] });
    });

    it("lets an agent read a task whole and fix it in place", async () => {
      const {
        created: [parent],
      } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Launch the pricing page", status: "todo" }] }));
      dataOf(await call(scout, "capture_tasks", { tasks: [{ title: "Write the FAQ", parentTaskId: parent!.id }] }));
      const fixed = dataOf<{ task: { title: string; links: { url: string }[] } }>(
        await call(closer, "update_task", { taskId: parent!.id, title: "Launch the new pricing page", addLinks: [{ url: "https://github.com/acme/site/pull/7", kind: "doc" }] }),
      );
      expect(fixed.task).toMatchObject({ title: "Launch the new pricing page", links: [{ url: "https://github.com/acme/site/pull/7" }] });
      const detail = dataOf<{ task: { subtaskCount: number }; subtasks: { title: string }[]; activity: { action: string }[]; boardUrl: string }>(
        await call(scout, "get_task", { taskId: parent!.id }),
      );
      expect(detail).toMatchObject({ task: { subtaskCount: 1 }, subtasks: [{ title: "Write the FAQ" }], boardUrl: `${TEST_ORIGIN}/w/${ws.tenant.slug}/board` });
      expect(detail.activity.map((event) => event.action)).toEqual(["task.updated", "task.captured"]);
    });

    it("lets an agent register a webhook and receive the human's answer on it", async () => {
      vi.stubEnv("PHEAN_WEBHOOK_ALLOW_PRIVATE", "1");
      try {
        const registered = dataOf<{ webhook: { id: string; status: string; topics: string[] }; secret: string; verify: string }>(
          await call(scout, "register_webhook", { url: "https://bots.example.com/scout", topics: ["decisions"] }),
        );
        expect(registered.webhook).toMatchObject({ status: "active", topics: ["decisions"] });
        expect(registered.secret).toMatch(/^whsec_/);
        expect(registered.verify).toContain("HMAC-SHA256");
        expect(JSON.stringify(dataOf(await call(scout, "get_webhook")))).not.toContain(registered.secret);

        const {
          created: [task],
        } = dataOf<{ created: { id: string }[] }>(await call(scout, "capture_tasks", { tasks: [{ title: "Pick a venue", status: "todo" }] }));
        dataOf(await call(scout, "request_input", { taskId: task!.id, kind: "decision", question: "Lisbon or Porto?", options: ["Lisbon", "Porto"] }));
        expect(dataOf<{ watches: { entityId: string }[] }>(await call(scout, "list_watches")).watches).toEqual([expect.objectContaining({ entityId: task!.id, reason: "auto" })]);
        await answerInput(ws.human, { taskId: task!.id, answer: "Porto" });

        const bodies: string[] = [];
        const fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
          bodies.push(String(init!.body));
          return new Response(null, { status: 204 });
        }) as typeof globalThis.fetch;
        await dispatchDue(testDb.db, { fetch, resolve: async () => [], allowPrivate: true, baseUrl: TEST_ORIGIN, budgetMs: 5_000 });
        const delivered = bodies.map((body) => JSON.parse(body)).find((payload) => payload.webhookId === registered.webhook.id);
        expect(delivered.events).toEqual([expect.objectContaining({ action: "task.input_answered", reasons: expect.arrayContaining(["asked_by_you"]) })]);

        const status = dataOf<{ counts: { delivered: number } }>(await call(scout, "get_webhook"));
        expect(status.counts.delivered).toBe(1);
        expect(dataOf(await call(scout, "delete_webhook"))).toEqual({ removed: true });
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it("hands back the cursor it was given when nothing happened since", async () => {
      const future = new Date(Date.now() + 60_000).toISOString();
      expect(dataOf(await call(closer, "get_activity", { since: future }))).toEqual({ events: [], latestAt: future });
    });

    it("shares long-term memory between agents", async () => {
      dataOf(await call(scout, "remember", { content: "Dana signs off on expenses every Friday", kind: "preference" }));
      const recalled = dataOf<{ memories: { content: string; createdByName: string }[] }>(
        await call(closer, "recall", { query: "expense" }),
      );
      expect(recalled.memories).toEqual([expect.objectContaining({ createdByName: "Scout" })]);
    });

    it("renders Mermaid views and the planning scaffold", async () => {
      const { project } = dataOf<{ project: { id: string } }>(await call(scout, "create_project", { title: "Year-end audit" }));
      await call(scout, "capture_tasks", { tasks: [{ title: "Send the trial balance", projectId: project.id, dueDate: isoDayFromToday(5) }] });

      const kanban = await call(scout, "visualize", { kind: "kanban" });
      expect(textOf(kanban)).toMatch(/^```mermaid\nkanban\n/);
      expect(textOf(kanban)).toContain("Inbox: 1");

      const tree = await call(scout, "visualize", { kind: "project_tree", projectId: project.id });
      expect(textOf(tree)).toContain("flowchart TD");
      expect(textOf(tree)).toContain("classDef proposed");
      expect(textOf(tree)).toContain("Send the trial balance");

      const timeline = await call(scout, "visualize", { kind: "timeline" });
      expect(textOf(timeline)).toMatch(/^```mermaid\ngantt\n/);
      expect(textOf(timeline)).toContain("1 task with due dates.");

      const plan = await call(scout, "plan_project", { projectId: project.id });
      expect(textOf(plan)).toContain("Definition of done");
    });

    it("never lets an agent reach another workspace", async () => {
      const { project } = dataOf<{ project: { id: string } }>(await call(scout, "create_project", { title: "Bank covenant review" }));
      const probe = await call(outsider, "get_project", { projectId: project.id });
      expect(probe.isError).toBe(true);
      expect(textOf(probe)).toContain("not_found");
      expect(dataOf<{ results: unknown[] }>(await call(outsider, "search", { query: "bank" })).results).toEqual([]);
      expect(dataOf<{ workspace: { slug: string } }>(await call(outsider, "whoami")).workspace.slug).not.toBe(ws.tenant.slug);
    });
  });

  /** A key agent in this workspace at the given level, connected over MCP. */
  async function agentAt(level: AgentAccessLevel, name = `Agent ${level}`) {
    const { agent, token } = await createAgent(ws.human, { name });
    await testDb.db.update(agents).set({ accessLevel: level }).where(eq(agents.id, agent.id));
    const principal = (await authenticateAgentToken(testDb.db, token))!;
    const ctx = { ...agentContext(testDb.db, principal), url: (path: string) => new URL(path, TEST_ORIGIN).toString(), accessEndsAt: null };
    return { agentId: agent.id, ctx, client: await connectMcpClient(handler, token) };
  }

  describe("tools by access level", () => {
    const listed = async (level: AgentAccessLevel) => {
      const { client } = await agentAt(level);
      try {
        return (await client.listTools()).tools;
      } finally {
        await client.close();
      }
    };

    it("read agents list only read-only tools, and the one to report their usage", async () => {
      const tools = await listed("read");
      expect(tools.length).toBeGreaterThan(10);
      expect(tools.filter((tool) => !tool.annotations?.readOnlyHint).map((tool) => tool.name)).toEqual(["report_usage"]);
      expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["whoami", "list_tasks", "search"]));
      expect(tools.map((tool) => tool.name)).not.toContain("list_agents");
    });

    it("write agents do not list admin tools", async () => {
      const names = (await listed("write")).map((tool) => tool.name);
      expect(names).toEqual(expect.arrayContaining(["capture_tasks", "revoke_subagent"]));
      for (const tool of TOOLS.filter((tool) => tool.adminOnly)) expect(names).not.toContain(tool.name);
    });

    it("admin agents list the admin tools", async () => {
      const names = (await listed("admin")).map((tool) => tool.name);
      expect(names).toEqual(expect.arrayContaining(["list_agents", "revoke_agent", "list_members"]));
      expect(names).toHaveLength(TOOLS.length);
    });

    it("lists nothing a level could not call", async () => {
      for (const level of ["read", "write", "admin"] as const) {
        const names = (await listed(level)).map((tool) => tool.name);
        const actor = { type: "agent", id: "x", name: "x", role: `agent_${level}` } as const;
        expect(names.sort()).toEqual(TOOLS.filter((tool) => toolAllowed(tool, actor)).map((tool) => tool.name).sort());
      }
    });

    /** Valid input for every tool that changes something, so the refusal comes from the permission and not the schema. */
    const INPUT: Record<string, Record<string, unknown>> = {
      create_project: { title: "G" },
      update_project: { projectId: "g_x", title: "G" },
      capture_tasks: { tasks: [{ title: "T" }] },
      update_task: { taskId: "t_x", title: "T" },
      assign_tasks_to_project: { taskIds: ["t_x"], projectId: "g_x" },
      claim_task: { taskId: "t_x" },
      link_session: { taskId: "t_x", session: { sessionId: "s1" } },
      request_input: { taskId: "t_x", question: "Which?" },
      wait_for_answers: { timeoutSeconds: 1 },
      collect_answers: {},
      resolve_input: { taskId: "t_x" },
      release_task: { taskId: "t_x" },
      hand_off_task: { taskId: "t_x", toAgent: "Builder" },
      cancel_hand_off: { taskId: "t_x" },
      complete_task: { taskId: "t_x" },
      remember: { content: "A fact" },
      update_memory: { memoryId: "m_x", content: "A fact" },
      forget: { memoryId: "m_x" },
      create_subagent: { name: "Worker" },
      revoke_subagent: { agentId: "ag_x" },
      revoke_agent: { agentId: "ag_x" },
      attach_document: { title: "D", content: "text" },
      ...(COMMS_ENABLED && {
        register_comms_account: { channel: "email", handle: "me@example.com" },
        report_messages: { accountId: "ca_x" },
        update_conversation: { conversationId: "cv_x", state: "done" },
        link_message: { messageId: "ms_x", targetType: "task", targetId: "t_x" },
      }),
      update_document: { documentId: "d_x", title: "D" },
      delete_document: { documentId: "d_x" },
      register_webhook: { url: "https://example.com/hook" },
      ping_webhook: {},
      delete_webhook: {},
      watch: { entityType: "task", entityId: "t_x" },
      unwatch: { entityType: "task", entityId: "t_x" },
      define_pipeline: { name: "P", definition: { stops: [{ id: "a", name: "A", kind: "any_agent", then: { end: "done" } }], ends: [{ id: "done", name: "Done" }] } },
      update_pipeline: { pipelineId: "p_x", name: "P" },
      start_run: { pipelineId: "p_x" },
      cancel_run: { runId: "r_x" },
      rerun_from: { runId: "r_x", stopId: "a" },
      update_run: { runId: "r_x", name: "Issue 42" },
      define_goal: { name: "Q" },
      update_goal: { goalId: "sq_x", reason: "Asked for", name: "Q" },
      add_to_goal: { goalId: "sq_x", taskIds: ["t_x"] },
      next_from_goal: {},
      plan_goal: { goalId: "sq_x", summary: "Nothing to change" },
      write_goal_record: { goalId: "sq_x", status: { headline: "Going well", outlook: "on_track", progress: 40 } },
      reply_in_goal_chat: { goalId: "sq_x", text: "Done." },
      send_agent_message: { to: "Closer", body: "Hi" },
      check_agent_messages: {},
      invite_guest_agent: { label: "Max's assistant", agents: ["Scout"] },
      revoke_guest_invite: { inviteId: "gi_x" },
      revoke_guest_agent: { guestId: "gu_x" },
      update_guest_agent: { guestId: "gu_x", note: "n" },
      update_messaging_settings: { retentionDays: 30 },
      set_scheduling_agent: { agent: "Scout", onlyScheduling: true },
      set_up_scheduling_page: { title: "Intro call", timeZone: "UTC" },
      update_scheduling_page: { pageId: "op_x", title: "T" },
      report_availability: { to: "2027-01-10T00:00:00Z", busy: [] },
      answer_scheduling_request: { requestId: "or_x", answer: "decline" },
      start_scheduling_round: { title: "Sync", guests: ["Max"] },
      offer_round_times: { roundId: "rd_x", windows: [{ start: "2027-01-05T09:00:00Z", end: "2027-01-05T10:00:00Z" }] },
      accept_round_times: { roundId: "rd_x", starts: [] },
      call_off_scheduling_round: { roundId: "rd_x" },
    };
    // Reporting usage is every agent's to do (tests/agent-usage.test.ts).
    const changing = TOOLS.filter((tool) => !tool.annotations.readOnlyHint && tool.name !== "report_usage");

    it("has a sample input for every tool that changes something", () => {
      expect(changing.map((tool) => tool.name).sort()).toEqual(Object.keys(INPUT).sort());
    });

    for (const tool of changing) {
      it(`${tool.name} is refused for a read agent`, async () => {
        const { ctx, client } = await agentAt("read");
        try {
          const result = await inNewNames(tool).execute(ctx, INPUT[tool.name]);
          expect(result.isError).toBe(true);
          expect(textOf(result)).toMatch(/^forbidden:/);
          // Over the wire it is not even offered, so calling it by name finds nothing.
          await expect(call(client, tool.name, INPUT[tool.name])).rejects.toThrow(/not found/i);
        } finally {
          await client.close();
        }
      });
    }

    it("list_members has names and roles but no email addresses or ids", async () => {
      const { client } = await agentAt("admin");
      try {
        const members = dataOf<{ members: Record<string, unknown>[] }>(await call(client, "list_members")).members;
        expect(members).toEqual([{ name: "Dana", role: "owner" }]);
      } finally {
        await client.close();
      }
    });

    it("list_agents shows no user ids, and revoke_agent cuts off another agent but refuses itself", async () => {
      const admin = await agentAt("admin");
      try {
        const { agents: rows } = dataOf<{ agents: { id: string; name: string; you: boolean }[] }>(await call(admin.client, "list_agents"));
        expect(rows.map((row) => row.name)).toEqual(expect.arrayContaining(["Scout", "Closer", "Agent admin"]));
        expect(rows.find((row) => row.you)?.id).toBe(admin.agentId);
        expect(JSON.stringify(rows)).not.toContain("createdByUserId");

        const self = await call(admin.client, "revoke_agent", { agentId: admin.agentId });
        expect(textOf(self)).toContain("forbidden: An agent cannot revoke itself");

        expect(dataOf<{ agent: { id: string } }>(await call(admin.client, "revoke_agent", { agentId: ws.scout.agentId })).agent.id).toBe(ws.scout.agentId);
        expect((await listAgents(ws.human, {})).find((row) => row.id === ws.scout.agentId)?.revokedAt).not.toBeNull();
        await expect(connectMcpClient(handler, ws.scout.token)).rejects.toThrow();
      } finally {
        await admin.client.close();
      }
    });

    it("a sub-agent named by actingAs acts at its own level, not its Admin parent's", async () => {
      const admin = await agentAt("admin");
      try {
        expect(dataOf(await call(admin.client, "whoami", { actingAs: "Worker" }))).toMatchObject({ level: "write" });
        const refused = await call(admin.client, "list_members", { actingAs: "Worker" });
        expect(refused.isError).toBe(true);
        expect(textOf(refused)).toMatch(/^forbidden:/);
        expect(dataOf<{ members: unknown[] }>(await call(admin.client, "list_members")).members).toHaveLength(1);
      } finally {
        await admin.client.close();
      }
    });

    it("whoami reports the level and when access ends", async () => {
      const write = await agentAt("write");
      const expiry = new Date(Date.now() + 86_400_000);
      await testDb.db.update(agents).set({ accessExpiresAt: expiry }).where(eq(agents.id, write.agentId));
      const admin = await agentAt("admin");
      try {
        expect(dataOf(await call(write.client, "whoami"))).toMatchObject({ level: "write", accessEndsAt: expiry.toISOString() });
        expect(dataOf(await call(admin.client, "whoami"))).toMatchObject({ level: "admin", accessEndsAt: null });
      } finally {
        await Promise.all([write.client.close(), admin.client.close()]);
      }
    });
  });

  describe("what agents are told about addresses and sub-agents", () => {
    it("create_subagent hands over the workspace's own MCP address", async () => {
      const write = await agentAt("write");
      try {
        const { mcpUrl } = dataOf<{ mcpUrl: string }>(await call(write.client, "create_subagent", { name: "Worker" }));
        expect(mcpUrl).toBe(`${TEST_ORIGIN}${routes.mcp(ws.tenant.slug)}`);
      } finally {
        await write.client.close();
      }
    });

    it("offers ?agent= on the URL only for a fixed key, since a signed-in URL with a query is another resource", () => {
      expect(mcpResourceTarget(`${mcpResourceUrl(ws.tenant.slug)}?agent=Helper`)).toBeNull();
      const texts = [SERVER_INSTRUCTIONS, ...TOOLS.map((tool) => tool.description)];
      const mentions = texts.flatMap((text) => text.split(/(?<=[.;])\s+/)).filter((sentence) => sentence.includes("?agent="));
      expect(mentions.length).toBeGreaterThan(0);
      for (const sentence of mentions) expect(sentence).toMatch(/fixed key/);
    });

    it("revoke_subagent does what its description says for Write and Admin agents", async () => {
      const description = TOOLS.find((tool) => tool.name === "revoke_subagent")!.description;
      expect(description).not.toMatch(/cannot revoke any other agent/);
      expect(description).toMatch(/With Admin access it revokes any agent but you/);

      const write = await agentAt("write");
      const admin = await agentAt("admin");
      try {
        expect(textOf(await call(write.client, "revoke_subagent", { agentId: ws.closer.agentId }))).toMatch(/^forbidden:/);
        expect(dataOf<{ subagent: { id: string } }>(await call(admin.client, "revoke_subagent", { agentId: ws.closer.agentId })).subagent.id).toBe(ws.closer.agentId);
      } finally {
        await Promise.all([write.client.close(), admin.client.close()]);
      }
    });

    it("list_agents gives the level an agent acts at and whether it can act", async () => {
      const admin = await agentAt("admin");
      const { agent: worker } = await createAgent(ws.human, { name: "Worker", parentAgentId: ws.scout.agentId });
      await testDb.db.update(agents).set({ accessLevel: "read" }).where(eq(agents.id, ws.scout.agentId));
      try {
        const { agents: rows } = dataOf<{ agents: { id: string; level: string; canAct: boolean }[] }>(await call(admin.client, "list_agents"));
        expect(rows.find((row) => row.id === worker.id)).toMatchObject({ level: "read", canAct: true });
      } finally {
        await admin.client.close();
      }
    });
  });

  describe("pipelines over MCP", () => {
    it("defines a pipeline, starts a run, and two agents finish their stops until the run ends", async () => {
      const definition = {
        inputs: [{ name: "topic", required: true }],
        stops: [
          { id: "research", name: "Research", kind: "agent", agent: "Scout", instructions: "Find three sources on {{input.topic}}.", outputs: ["a source list"], then: { next: "write" } },
          { id: "write", name: "Write", kind: "agent", agent: "Closer", instructions: "Write it up from: {{stops.research.result}}", then: { choice: [{ label: "published", end: "published" }, { label: "parked", end: "parked" }] } },
        ],
        ends: [
          { id: "published", name: "Published" },
          { id: "parked", name: "Parked" },
        ],
      };
      const refused = await call(scout, "define_pipeline", { name: "Brief", definition: { ...definition, stops: [{ ...definition.stops[0], then: { next: "nowhere" } }, definition.stops[1]] } });
      expect(refused.isError).toBe(true);
      expect(textOf(refused)).toMatch(/goes next to "nowhere", which is not a stop/);

      const defined = dataOf<{ pipeline: { id: string; url: string }; map: string }>(await call(scout, "define_pipeline", { name: "Brief", definition }));
      const base = `${TEST_ORIGIN}/w/${ws.tenant.slug}`;
      expect(defined.pipeline.url).toBe(`${base}/pipelines/${defined.pipeline.id}`);
      expect(defined.map).toContain("flowchart LR");
      expect(defined.map).toContain('s_write -- "published" --> e_published');

      const started = dataOf<{ run: { id: string; url: string; status: string }; headline: string }>(await call(scout, "start_run", { pipelineId: defined.pipeline.id, inputs: { topic: "agent memory" } }));
      expect(started).toMatchObject({ headline: "At Research", run: { status: "running", url: `${base}/pipelines/runs/${started.run.id}` } });

      // Each agent finds its stop the way it finds any handoff, and completes it with a result.
      const mine = async (client: Client) => dataOf<{ tasks: { id: string; delegationNote: string }[] }>(await call(client, "list_tasks", { claimed: "handed_to_me" })).tasks;
      const [research] = await mine(scout);
      expect(research!.delegationNote).toContain("Find three sources on agent memory.");
      dataOf(await call(scout, "claim_task", { taskId: research!.id }));
      dataOf(await call(scout, "complete_task", { taskId: research!.id, note: "Sources: A, B, C" }));

      const [write] = await mine(closer);
      expect(write!.delegationNote).toContain("Write it up from: Sources: A, B, C");
      dataOf(await call(closer, "claim_task", { taskId: write!.id }));
      dataOf(await call(closer, "complete_task", { taskId: write!.id, note: "Published: https://blog.example.com/memory" }));

      const ended = dataOf<{ run: { status: string; endName: string }; headline: string; stops: { stopId: string; state: string; task: { url: string } }[]; map: string }>(
        await call(scout, "get_run", { runId: started.run.id }),
      );
      expect(ended).toMatchObject({ headline: "Ended: Published", run: { status: "done", endName: "Published" } });
      expect(ended.stops.map((stop) => [stop.stopId, stop.state])).toEqual([
        ["research", "done"],
        ["write", "done"],
      ]);
      expect(ended.stops[0]!.task.url).toMatch(`${base}/tasks/`);
      const { runs } = dataOf<{ runs: { id: string }[] }>(await call(closer, "list_runs", { pipelineId: defined.pipeline.id }));
      expect(runs.map((run) => run.id)).toEqual([started.run.id]);
      const { pipelines } = dataOf<{ pipelines: { id: string; runs: { total: number } }[] }>(await call(closer, "list_pipelines"));
      expect(pipelines.find((pipeline) => pipeline.id === defined.pipeline.id)?.runs.total).toBe(1);
    });
  });

  describe("tool call counts", () => {
    it("counts each call after answering it, and a call that threw as an error", async () => {
      const pending: Promise<void>[] = [];
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      // Hold every count until the calls have answered: the answer must not wait for its count.
      setToolCountScheduler((run) => pending.push(gate.then(run)));
      try {
        await call(scout, "whoami");
        await call(scout, "get_task", { taskId: "t_missing" });
        await call(scout, "whoami", { actingAs: "Grok research" });
        const { listAgents, revokeAgent } = await import("@/server/domain/agents");
        const sub = (await listAgents(ws.human, {})).find((row) => row.name === "Grok research")!;
        await revokeAgent(ws.human, { agentId: sub.id });
        expect((await call(scout, "whoami", { actingAs: "Grok research" })).isError).toBe(true);
        expect(pending).toHaveLength(4);
        expect(await testDb.db.select().from(toolCallsDaily).where(eq(toolCallsDaily.tenantId, ws.tenant.id))).toEqual([]);
        release();
        await Promise.all(pending);
      } finally {
        setToolCountScheduler();
      }
      const rows = await testDb.db.select().from(toolCallsDaily).where(eq(toolCallsDaily.tenantId, ws.tenant.id));
      const of = (agentId: string, tool: string) => rows.find((row) => row.agentId === agentId && row.tool === tool);
      // Scout's own whoami, and the refused call under the revoked name, filed against Scout as an error.
      expect(of(ws.scout.agentId, "whoami")).toMatchObject({ calls: 2, errors: 1 });
      expect(of(ws.scout.agentId, "get_task")).toMatchObject({ calls: 1, errors: 1 });
      expect(rows.filter((row) => row.tool === "whoami").reduce((sum, row) => sum + row.calls, 0)).toBe(3);
    });
  });

  describe("skills over MCP", () => {
    it("advertises the skills extension beside the resources it serves them through", () => {
      expect(scout.getServerCapabilities()).toMatchObject({ resources: {}, extensions: { "io.modelcontextprotocol/skills": {} } });
      expect(scout.getInstructions()).toContain("skill://phean-decisions/SKILL.md");
    });

    it("lists every skill in skills/ with its frontmatter and manifest, and serves each file as published", async () => {
      const skills = new SkillsClient(scout);
      const { skills: listed } = await skills.list();
      expect(listed.map((skill) => skill.uri)).toEqual(SKILL_NAMES.map((name) => `skill://${name}/SKILL.md`));
      for (const entry of listed) {
        const name = String(entry.frontmatter.name);
        const onDisk = readFileSync(path.join(SKILLS_DIR, name, "SKILL.md"));
        expect(entry.resources).toEqual([{ uri: entry.uri, digest: `sha256:${createHash("sha256").update(onDisk).digest("hex")}`, size: onDisk.length }]);
        // SkillsClient checks the size, the digest and the frontmatter against the entry before it returns.
        const file = await skills.read(entry);
        expect(file.text).toBe(onDisk.toString("utf8"));
        expect((await skills.get(entry.uri)).skill).toEqual(entry);
      }
    });

    it("refuses a skill or file it does not serve as invalid params, however the path tries to leave the skill", async () => {
      const skills = new SkillsClient(scout);
      await expect(skills.get("skill://phean-secrets/SKILL.md")).rejects.toMatchObject({ code: -32602 });
      for (const uri of [
        "skill://phean-decisions/../../package.json",
        "skill://phean-decisions/../../.env",
        "skill://phean-decisions/%2e%2e/%2e%2e/package.json",
        "skill://phean-decisions/%2E%2E%2F%2E%2E%2Fpackage.json",
        "skill:///etc/passwd",
        `skill://${path.join(process.cwd(), "package.json")}`,
        `file://${path.join(process.cwd(), "skills", "phean-decisions", "SKILL.md")}`,
      ])
        await expect(scout.readResource({ uri }), uri).rejects.toMatchObject({ code: -32602 });
    });

    it("lists each skill as a resource too, for clients without the extension", async () => {
      const { resources } = await scout.listResources();
      expect(resources.map((resource) => [resource.uri, resource.name, resource.mimeType])).toEqual(SKILL_NAMES.map((name) => [`skill://${name}/SKILL.md`, name, "text/markdown"]));
      const read = await scout.readResource({ uri: "skill://phean-handoffs/SKILL.md" });
      expect(read.contents[0]).toMatchObject({ uri: "skill://phean-handoffs/SKILL.md", mimeType: "text/markdown", text: readFileSync(path.join(SKILLS_DIR, "phean-handoffs", "SKILL.md"), "utf8") });
    });

    it("counts each skill a client loads for the backoffice, by name, against the agent that loaded it", async () => {
      const pending: Promise<void>[] = [];
      setToolCountScheduler((run) => pending.push(run()));
      try {
        const skills = new SkillsClient(scout);
        const { skills: listed } = await skills.list();
        await skills.read(listed.find((skill) => skill.frontmatter.name === "phean-webhooks")!);
        await Promise.all(pending);
      } finally {
        setToolCountScheduler();
      }
      const rows = await testDb.db.select().from(toolCallsDaily).where(eq(toolCallsDaily.tenantId, ws.tenant.id));
      expect(rows.map((row) => [row.agentId, row.tool, row.calls, row.errors])).toEqual([[ws.scout.agentId, "skill:phean-webhooks", 1, 0]]);
    });
  });
});

describe("the 2026-07-28 revision", () => {
  const discover = (headers: Record<string, string> = {}) => handler(openingRequest(CURRENT_PROTOCOL, headers));

  it("answers server/discover with its versions, capabilities, identity and instructions, to an authenticated client only", async () => {
    const missing = await discover();
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toMatch(/^Bearer .*resource_metadata=/);

    const response = await discover({ authorization: `Bearer ${ws.scout.token}` });
    expect(response.status).toBe(200);
    const { result } = (await response.json()) as { result: Record<string, unknown> };
    expect(result).toMatchObject({
      resultType: "complete",
      supportedVersions: expect.arrayContaining([CURRENT_PROTOCOL]),
      capabilities: { tools: {}, prompts: {}, resources: {}, extensions: { "io.modelcontextprotocol/skills": {} } },
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "phean" } },
      instructions: SERVER_INSTRUCTIONS,
    });
    // No protocol-level session: nothing for a client to carry to the next request.
    expect(response.headers.get("mcp-session-id")).toBeNull();
  });

  it("holds no stream or session open: GET and DELETE are refused, POST is the only method", async () => {
    for (const method of ["GET", "DELETE"]) {
      const response = await handler(new Request(MCP_URL, { method, headers: { accept: "text/event-stream", authorization: `Bearer ${ws.scout.token}` } }));
      expect(response.status, method).toBe(405);
      expect(response.headers.get("allow"), method).toBe("POST");
    }
  });

  it("refuses a revision it does not speak, naming the ones it does", async () => {
    const request = openingRequest(CURRENT_PROTOCOL, { authorization: `Bearer ${ws.scout.token}`, "mcp-protocol-version": "2099-01-01" });
    const body = JSON.parse(await request.clone().text()) as { params: { _meta: Record<string, unknown> } };
    body.params._meta["io.modelcontextprotocol/protocolVersion"] = "2099-01-01";
    const response = await handler(new Request(request, { body: JSON.stringify(body) }));
    expect(response.status).toBe(400);
    const { error } = (await response.json()) as { error: { code: number; data: { supported: string[] } } };
    expect(error.data.supported).toContain(CURRENT_PROTOCOL);
  });

  it("serves each request on its own: a call needs no discover or handshake before it", async () => {
    const response = await handler(
      new Request(MCP_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${ws.scout.token}`,
          "mcp-protocol-version": CURRENT_PROTOCOL,
          "mcp-method": "tools/call",
          "mcp-name": "whoami",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: { name: "whoami", arguments: {}, _meta: { "io.modelcontextprotocol/protocolVersion": CURRENT_PROTOCOL, "io.modelcontextprotocol/clientInfo": { name: "curl", version: "0" }, "io.modelcontextprotocol/clientCapabilities": {} } },
        }),
      }),
    );
    expect(response.status).toBe(200);
    const text = await response.text();
    const json = JSON.parse(text.startsWith("{") ? text : /^data: (.+)$/m.exec(text)![1]!) as { result: { structuredContent: { agent: { id: string } } } };
    expect(json.result.structuredContent.agent.id).toBe(ws.scout.agentId);
  });
});

describe("skills the endpoint cannot load", () => {
  afterEach(() => vi.restoreAllMocks());

  const broken: [string, () => Promise<never>][] = [
    ["a missing skills folder", () => loadSkills({ list: () => Promise.reject(Object.assign(new Error("ENOENT: no such file or directory, scandir 'skills'"), { code: "ENOENT" })), read: () => Promise.reject(new Error("unreachable")) }) as Promise<never>],
    ["a SKILL.md with no frontmatter", () => loadSkills(memorySkillFiles({ "broken/SKILL.md": "# No frontmatter here\n" })) as Promise<never>],
  ];

  it.each(broken)("serve the tools without skills, and log why, given %s", async (_, load) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const withoutSkills = createPheanMcpHandler({ getDb: () => testDb.db, skills: load });
    for (const version of PROTOCOLS) {
      const client = await connectOver(withoutSkills, ws.scout.token, { protocol: version });
      try {
        expect(dataOf<{ agent: { id: string } }>(await call(client, "whoami")).agent.id).toBe(ws.scout.agentId);
        expect(client.getServerCapabilities()?.extensions).toBeUndefined();
      } finally {
        await client.close();
      }
    }
    expect(errors).toHaveBeenCalledWith("Phean could not load its skills; serving MCP without them", expect.any(Error));
  });

  it("tries again only after a while, and serves the skills once they load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The clock runs as usual, plus however far the test moves it.
    const realNow = Date.now.bind(Date);
    let offset = 0;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
    let attempts = 0;
    const flaky = () => (++attempts === 1 ? Promise.reject(new Error("not yet")) : loadSkills());
    const recovering = createPheanMcpHandler({ getDb: () => testDb.db, skills: flaky });
    const capabilities = async () => {
      const client = await connectOver(recovering, ws.scout.token);
      const extensions = client.getServerCapabilities()?.extensions;
      await client.close();
      return extensions;
    };
    expect(await capabilities()).toBeUndefined();
    expect(await capabilities()).toBeUndefined();
    expect(attempts).toBe(1);
    offset += SKILLS_RETRY_MS;
    expect(await capabilities()).toEqual({ "io.modelcontextprotocol/skills": {} });
    expect(await capabilities()).toEqual({ "io.modelcontextprotocol/skills": {} });
    expect(attempts).toBe(2);
  });
});

describe("skill files", () => {
  const FRONTMATTER = "---\nname: field-notes\ndescription: Notes kept in files whose names have spaces and accents, to check every file stays readable.\n---\n# Field notes\n";
  const FILES = { "field-notes/SKILL.md": FRONTMATTER, "field-notes/references/my notes.md": "Spaces.\n", "field-notes/references/café.md": "Accents.\n", "field-notes/100%.md": "A percent sign.\n" };

  it("are read from storage once, then served from memory to every client", async () => {
    const files = memorySkillFiles(FILES);
    const reads: string[] = [];
    let loads = 0;
    const counted = { list: files.list, read: (file: string) => (reads.push(file), files.read(file)) };
    const cached = createPheanMcpHandler({ getDb: () => testDb.db, skills: () => (loads++, loadSkills(counted)) });
    for (const version of PROTOCOLS) {
      const client = await connectOver(cached, ws.scout.token, { protocol: version });
      try {
        const skills = new SkillsClient(client);
        const [entry] = (await skills.list()).skills;
        await skills.read(entry!);
        await skills.read(entry!);
      } finally {
        await client.close();
      }
    }
    expect(loads).toBe(1);
    expect(reads.sort()).toEqual(Object.keys(FILES).sort());
  });

  it("stay readable by their manifest URIs when their names have spaces, accents or a percent sign", async () => {
    const odd = createPheanMcpHandler({ getDb: () => testDb.db, skills: () => loadSkills(memorySkillFiles(FILES)) });
    for (const version of PROTOCOLS) {
      const client = await connectOver(odd, ws.scout.token, { protocol: version });
      try {
        const skills = new SkillsClient(client);
        const [entry] = (await skills.list()).skills;
        if (entry!.resources === "dynamic") throw new Error("expected a manifest");
        expect(entry!.resources.map((resource) => resource.uri).sort()).toEqual(
          ["skill://field-notes/100%25.md", "skill://field-notes/SKILL.md", "skill://field-notes/references/caf%C3%A9.md", "skill://field-notes/references/my%20notes.md"].sort(),
        );
        for (const resource of entry!.resources) {
          const file = `field-notes/${resource.uri.slice("skill://field-notes/".length).split("/").map(decodeURIComponent).join("/")}`;
          const { contents } = await client.readResource({ uri: resource.uri });
          expect(contents[0], resource.uri).toMatchObject({ uri: resource.uri, text: FILES[file as keyof typeof FILES] });
        }
        // The client verifies each against the manifest's size and digest.
        expect((await skills.read(entry!, "references/my notes.md")).text).toBe("Spaces.\n");
      } finally {
        await client.close();
      }
    }
  });
});

describe("skills behind the token check", () => {
  const skillRequests = (protocol: Protocol) => [
    mcpRequest(protocol, "skills/list", {}),
    mcpRequest(protocol, "resources/read", { uri: "skill://phean-decisions/SKILL.md" }),
  ];
  const withToken = (request: Request, token: string, url = request.url) => new Request(url, { method: "POST", headers: { ...Object.fromEntries(request.headers), authorization: `Bearer ${token}` }, body: request.body, duplex: "half" } as RequestInit);

  it.each(PROTOCOLS)("are refused to a revoked agent over %s", async (version) => {
    const { agent, token } = await createAgent(ws.human, { name: "Short-lived" });
    for (const request of skillRequests(version)) expect((await handler(withToken(request.clone(), token))).status, request.url).toBe(200);
    await revokeAgent(ws.human, { agentId: agent.id });
    for (const request of skillRequests(version)) {
      const refused = await handler(withToken(request, token));
      expect(refused.status).toBe(401);
      expect(await refused.text()).not.toContain("phean-decisions");
    }
  });

  it.each(PROTOCOLS)("are refused at a workspace's own URL to another workspace's agent over %s", async (version) => {
    const other = await seedWorkspace(testDb.db);
    const workspaceUrl = `${TEST_ORIGIN}${routes.mcp(ws.tenant.slug)}`;
    for (const request of skillRequests(version)) {
      expect((await handler(withToken(request.clone(), ws.scout.token, workspaceUrl))).status).toBe(200);
      const refused = await handler(withToken(request, other.scout.token, workspaceUrl));
      expect(refused.status).toBe(401);
      expect(await refused.text()).not.toContain("phean-decisions");
    }
  });
});

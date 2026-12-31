import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { and, eq } from "drizzle-orm";

import { routes } from "@/lib/routes";
import { agents, member, tasks, webhookDeliveries } from "@/server/db/schema";
import {
  agentContext,
  approveAgent,
  approveAgentThen,
  authenticateAgentToken,
  findReconnectableAgent,
  findRenewableAgent,
  listOwnAgents,
  noteToolCall,
  extendAgent,
  resolveNamedSubagent,
  resolveOAuthAgent,
  revokeAgent,
} from "@/server/domain/agents";
import {
  conversationsLinkedTo,
  decideCommsAccount,
  getCommsPolicy,
  getConversation,
  linkMessage,
  listCommsAccounts,
  listConversations,
  registerCommsAccount,
  reportMessages,
  saveCommsPrompt,
  updateCommsAccount,
  updateConversation,
} from "@/server/domain/comms";
import { getFleet } from "@/server/domain/fleet";
import { getUsage, myUsageReporting, reportUsage, saveUsageReporting } from "@/server/domain/agent-usage";
import type { Ctx } from "@/server/domain/context";
import { pairKey } from "@/lib/agent-messaging";
import {
  authenticateGuestKey,
  checkAgentMessages,
  createInvite,
  getAgentConversation,
  getAgentNetwork,
  getPairConversation,
  listAgentConversations,
  guestSend,
  joinAsGuest,
  listGuests,
  listInvites,
  archiveGuest,
  archiveInvite,
  revokeGuest,
  revokeInvite,
  sendAgentMessage,
} from "@/server/domain/agent-messaging";
import { listActivity } from "@/server/domain/events";
import { getDigest } from "@/server/domain/digest";
import { createGoal, findGoal, listGoals, updateGoal, type Goal } from "@/server/domain/goals";
import { attachDocument, deleteDocument, getDocument, listDocuments, updateDocument } from "@/server/domain/documents";
import { countMemoryKinds, forget, recall, remember, type Memory } from "@/server/domain/memory";
import { getWorkflow, saveWorkflow } from "@/server/domain/workflow";
import {
  cancelRun,
  definePipeline,
  describePipelineRequests,
  getPipeline,
  getPipelineVersion,
  getRun,
  getRunActivity,
  listPipelineBoard,
  listPipelines,
  listRuns,
  pipelineHistory,
  rerunFrom,
  resendHandoff,
  updateRun,
  listStuckStops,
  startRun,
  taskLine,
  updatePipeline,
} from "@/server/domain/pipelines";
import {
  addQueueTask,
  addToQueue,
  changeQueueItem,
  defineQueue,
  editQueue,
  getQueue,
  listQueueEdits,
  listQueues,
  nextFromQueue,
  planQueue,
  queuePlace,
  queueUsage,
  removeFromQueue,
  removeQueueWorker,
  requestPlan,
  restoreQueueItem,
  saveQueueWorker,
  setQueueStatus,
  updateQueue,
} from "@/server/domain/queues";
import { callOffRound, getRound, listRounds, startRound } from "@/server/domain/opening-rounds";
import { getSchedulingAgent, setSchedulingAgent } from "@/server/domain/scheduling-agent";
import { getOpeningsBrand, setOpeningsBrand } from "@/server/domain/openings-brand";
import { answerSchedulingRequest, createOpeningsPage, getOpeningsPage, listOpenings, listSchedulingRequests, publicPage, reportAvailability, submitRequest, updateOpeningsPage } from "@/server/domain/openings";
import { listRecords, messageOrchestrator, progressOver, readRecords, replyInChat, setLesson, writeRecord } from "@/server/domain/queue-records";
import { pulseWorkspace } from "@/server/domain/queue-engine";
import { pipelineRuns } from "@/server/db/schema";
import { answerFromNotification, muteWorkspace, openDecisions, undoFromNotification } from "@/server/domain/notifications";
import { sendDuePushes } from "@/server/push/dispatch";
import { handlePushAnswer, inboxFeed } from "@/server/push/http";
import { browseTasks, getBoard, getGoalDetail, getJourneys, getStatusSummary } from "@/server/domain/overview";
import { search, suggest } from "@/server/domain/search";
import {
  answerInput,
  answerInputFromPage,
  assignTasksToGoal,
  captureTasks,
  claimTask,
  collectAnswers,
  completeTask,
  findTask,
  getTask,
  linkSession,
  listDecisions,
  listGoalTasks,
  listTasks,
  listUpNext,
  requestInput,
  retractAnswer,
  snoozeRequest,
  transferClaims,
  updateTask,
  type Task,
} from "@/server/domain/tasks";
import { getWorkspaceOverviews, listMemberships } from "@/server/domain/tenants";
import { createPheanMcpHandler } from "@/server/mcp/handler";
import { configureWebhook, deleteWebhook, registerWebhook, watch } from "@/server/domain/webhooks";

import { getWorkspaceContent, getWorkspaceDetail, revealContent } from "@/server/backoffice";
import { toolCallsDaily } from "@/server/db/schema";
import { countToolCall } from "@/server/domain/usage";
import { deleteWorkspace } from "@/server/domain/workspace-deletion";

import { ADMIN_EMAIL, seedPlatformAdmin } from "./support/backoffice";
import { addMember, asUser, createTestDb, seedUser, seedWorkspace, type TestDb, type Workspace } from "./support/db";
import { freshProof, workspaceRows } from "./support/deletion";
import { connectMcpClient, dataOf, PROTOCOLS, textOf } from "./support/mcp";
import { connectOAuthAgent, createOAuthServer, OAUTH_BASE, OAUTH_RESOURCE } from "./support/oauth";
import { deliveriesOf, deviceFor, fakePushService } from "./support/push";

let testDb: TestDb;
let acme: Workspace;
let globex: Workspace;
let acmeOwner: Ctx;
let globexOwner: Ctx;
let globexAgent: Ctx;
let acmeGoal: Goal;
let acmeTask: Task;
let acmeMemory: Memory;

beforeAll(async () => {
  testDb = await createTestDb();
});

beforeEach(async () => {
  [acme, globex] = await Promise.all([
    seedWorkspace(testDb.db),
    seedWorkspace(testDb.db, { name: "Globex", owner: "Eli" }),
  ]);
  acmeOwner = acme.human;
  globexOwner = globex.human;
  globexAgent = globex.scout.ctx;

  acmeGoal = await createGoal(acmeOwner, { title: "Acme secret merger" });
  [acmeTask] = (
    await captureTasks(acmeOwner, {
      tasks: [{ title: "Draft merger memo", goalId: acmeGoal.id, source: "email", sourceRef: "shared-ref" }],
    })
  ).created as [Task];
  acmeMemory = await remember(acmeOwner, { content: "Merger codename is Bluebird", tags: ["agent-brief"] });
});

afterAll(() => testDb.close());

describe("tenant isolation", () => {
  it("hides other tenants' records from lookups and lists", async () => {
    for (const ctx of [globexOwner, globexAgent]) {
      await expect(findGoal(ctx, acmeGoal.id)).rejects.toMatchObject({ code: "not_found" });
      await expect(getGoalDetail(ctx, { goalId: acmeGoal.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(getBoard(ctx, { goalId: acmeGoal.id })).rejects.toMatchObject({ code: "not_found" });
      // Tasks in no project are the workspace's own.
      const unfiled = [
        ...(await browseTasks(ctx, { unfiled: true, status: "all" })).tasks,
        ...(await getBoard(ctx, { unfiled: true })).columns.flatMap((column) => column.tasks),
        ...(await getJourneys(ctx, { unfiled: true })).journeys.map((journey) => journey.task),
      ];
      expect(unfiled.filter((task) => task.id === acmeTask.id || task.goalId)).toEqual([]);
      expect(await listGoals(ctx, {})).toEqual([]);
      expect(await listTasks(ctx, {})).toEqual([]);
      expect(await listGoalTasks(ctx, {})).toEqual([]);
      expect(await browseTasks(ctx, { status: "all" })).toEqual({ tasks: [], total: 0 });
      await expect(browseTasks(ctx, { goalId: acmeGoal.id })).rejects.toMatchObject({ code: "not_found" });
      expect((await suggest(ctx, { query: "merger" })).filter((suggestion) => suggestion.group !== "page")).toEqual([]);
      expect(await getDigest(ctx, {})).toMatchObject({ quiet: true, captured: 0 });
      expect(await recall(ctx, {})).toEqual([]);
      expect(await recall(ctx, { tag: "agent-brief" })).toEqual([]);
      expect(Object.values(await countMemoryKinds(ctx, {})).every((count) => count === 0)).toBe(true);
      expect(await search(ctx, { query: "merger" })).toEqual([]);
      expect(await listActivity(ctx, {})).not.toContainEqual(expect.objectContaining({ actorName: "Dana" }));
      expect((await getStatusSummary(ctx, {})).openTasks).toBe(0);
    }
  });

  it("peeks only into the workspace's own goals' tasks", async () => {
    expect((await listGoalTasks(acmeOwner, {})).map((task) => task.title)).toEqual(["Draft merger memo"]);
  });

  it("keeps questions, decisions, and answers inside their workspace", async () => {
    await requestInput(acme.scout.ctx, { taskId: acmeTask.id, kind: "decision", question: "Sign the merger?", options: ["Yes", "No"] });
    for (const ctx of [globexOwner, globexAgent]) expect(await listDecisions(ctx, {})).toEqual({ open: [], closed: [] });
    const { inputAnswers } = await answerInput(acmeOwner, { taskId: acmeTask.id, answer: "Yes" });
    await expect(retractAnswer(globexOwner, { taskId: acmeTask.id, requestId: inputAnswers[0]!.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(snoozeRequest(globexOwner, { taskId: acmeTask.id, requestId: inputAnswers[0]!.id })).rejects.toMatchObject({ code: "not_found" });
    expect((await getBoard(globexOwner, { heldBy: acme.scout.agentId })).columns.flatMap((column) => column.tasks)).toEqual([]);
    expect(await collectAnswers(globexAgent, { taskIds: [acmeTask.id] })).toEqual([]);
    expect((await listDecisions(globexOwner, {})).closed).toEqual([]);
    expect((await collectAnswers(acme.scout.ctx, {})).map((answer) => answer.answer)).toEqual(["Yes"]);
  });

  it("counts a person's first answer (for analytics) from their answers in this workspace only", async () => {
    const sam = await seedUser(testDb.db, "Sam");
    await addMember(testDb.db, acme.tenant, sam, "member");
    await addMember(testDb.db, globex.tenant, sam, "member");
    const [samAcme, samGlobex] = [asUser(testDb.db, acme.tenant, sam, "member"), asUser(testDb.db, globex.tenant, sam, "member")];
    const [globexTask] = (await captureTasks(globexOwner, { tasks: [{ title: "Pick a vendor" }] })).created as [Task];

    await requestInput(acme.scout.ctx, { taskId: acmeTask.id, question: "Ready?" });
    expect((await answerInputFromPage(samAcme, { taskId: acmeTask.id, answer: "Yes" })).firstAnswer).toBe(true);
    await requestInput(acme.scout.ctx, { taskId: acmeTask.id, question: "Ready now?" });
    expect((await answerInputFromPage(samAcme, { taskId: acmeTask.id, answer: "Yes" })).firstAnswer).toBe(false);
    // Acme's answers are not read from Globex, and the owner's own answers are not Sam's.
    await requestInput(globex.scout.ctx, { taskId: globexTask.id, question: "Okafor?" });
    expect((await answerInputFromPage(samGlobex, { taskId: globexTask.id, answer: "Yes" })).firstAnswer).toBe(true);
    await requestInput(globex.scout.ctx, { taskId: globexTask.id, question: "Brandt?" });
    expect((await answerInputFromPage(globexOwner, { taskId: globexTask.id, answer: "No" })).firstAnswer).toBe(true);
    await expect(answerInputFromPage(samGlobex, { taskId: acmeTask.id, answer: "Me" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("rejects writes that reference another tenant's records", async () => {
    const globexGoal = await createGoal(globexOwner, { title: "Globex goal" });

    await expect(updateTask(globexAgent, { taskId: acmeTask.id, title: "pwned" })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(claimTask(globexAgent, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(linkSession(globexAgent, { taskId: acmeTask.id, session: { sessionId: "s1" } })).rejects.toMatchObject({ code: "not_found" });
    await expect(requestInput(globexAgent, { taskId: acmeTask.id, question: "Who signs?" })).rejects.toMatchObject({ code: "not_found" });
    await expect(captureTasks(globexAgent, { tasks: [{ title: "Sneaky step", parentTaskId: acmeTask.id }] })).rejects.toMatchObject({ code: "not_found" });
    await expect(getTask(globexOwner, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(watch(globexAgent, { entityType: "task", entityId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(watch(globexAgent, { entityType: "goal", entityId: acmeGoal.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(watch(globexAgent, { entityType: "memory", entityId: acmeMemory.id })).rejects.toMatchObject({ code: "not_found" });
    expect(await deleteWebhook(globexOwner, { agentId: acme.scout.agentId })).toEqual({ removed: false });
    await expect(configureWebhook(globexOwner, { agentId: acme.scout.agentId, url: "https://hooks.example.com/globex", topics: ["decisions"] })).rejects.toMatchObject({ code: "not_found" });
    await expect(answerInput(globexOwner, { taskId: acmeTask.id, answer: "Me" })).rejects.toMatchObject({ code: "not_found" });
    await expect(
      assignTasksToGoal(globexAgent, { taskIds: [acmeTask.id], goalId: globexGoal.id }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      captureTasks(globexAgent, { tasks: [{ title: "Sneaky", goalId: acmeGoal.id }] }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(updateGoal(globexOwner, { goalId: globexGoal.id, parentGoalId: acmeGoal.id })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(remember(globexAgent, { content: "x", taskId: acmeTask.id })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(forget(globexOwner, { memoryId: acmeMemory.id })).rejects.toMatchObject({ code: "not_found" });

    expect((await findGoal(acmeOwner, acmeGoal.id)).title).toBe("Acme secret merger");
    expect((await recall(acmeOwner, {})).map((memory) => memory.id)).toEqual([acmeMemory.id]);
  });

  it("keeps documents and their bytes inside their workspace", async () => {
    const memo = await attachDocument(acmeOwner, { title: "Merger memo", taskId: acmeTask.id, summary: "Bluebird terms", content: "Codename Bluebird" });
    for (const ctx of [globexOwner, globexAgent]) {
      await expect(getDocument(ctx, { documentId: memo.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(updateDocument(ctx, { documentId: memo.id, content: "pwned" })).rejects.toMatchObject({ code: "not_found" });
      await expect(deleteDocument(ctx, { documentId: memo.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(attachDocument(ctx, { title: "Sneaky", taskId: acmeTask.id, content: "x" })).rejects.toMatchObject({ code: "not_found" });
      await expect(attachDocument(ctx, { title: "Sneaky", goalId: acmeGoal.id, content: "x" })).rejects.toMatchObject({ code: "not_found" });
      expect(await listDocuments(ctx, { query: "bluebird" })).toEqual([]);
    }
    expect((await getDocument(acmeOwner, { documentId: memo.id })).content).toBe("Codename Bluebird");
  });

  it("keeps sub-agents and memory edits inside their workspace", async () => {
    const { createAgent, issueOwnKey, revokeAgent } = await import("@/server/domain/agents");
    const { updateMemory } = await import("@/server/domain/memory");
    await expect(createAgent(globexOwner, { name: "Sneaky", parentAgentId: acme.scout.agentId })).rejects.toMatchObject({ code: "not_found" });
    await expect(revokeAgent(globexOwner, { agentId: acme.scout.agentId })).rejects.toMatchObject({ code: "not_found" });
    await expect(issueOwnKey(globexOwner, { agentId: acme.scout.agentId })).rejects.toMatchObject({ code: "not_found" });
    const { archiveAgent, archiveRevokedAgents, listAgents } = await import("@/server/domain/agents");
    await revokeAgent(acmeOwner, { agentId: acme.closer.agentId });
    await expect(archiveAgent(globexOwner, { agentId: acme.closer.agentId })).rejects.toMatchObject({ code: "not_found" });
    expect(await archiveRevokedAgents(globexOwner, {})).toEqual({ archived: 0 });
    expect((await listAgents(acmeOwner, {})).find((agent) => agent.id === acme.closer.agentId)?.archivedAt).toBeNull();
    await expect(updateMemory(globexOwner, { memoryId: acmeMemory.id, content: "pwned" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("archives tasks only inside their own workspace", async () => {
    const { archiveDoneTasks, archiveTask, unarchiveTask } = await import("@/server/domain/tasks");
    await updateTask(acmeOwner, { taskId: acmeTask.id, status: "done" });
    await expect(archiveTask(globexOwner, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(unarchiveTask(globexAgent, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    expect(await archiveDoneTasks(globexOwner, {})).toEqual({ archived: 0 });
    expect((await getTask(acmeOwner, { taskId: acmeTask.id })).task.archivedAt).toBeNull();
  });

  it("hands off, takes and releases only inside the workspace, and never to another workspace's agent or person", async () => {
    const { handOffTask, takeTask, releaseTask, cancelHandOff } = await import("@/server/domain/tasks");
    // Another workspace's people and agents cannot touch the task.
    await expect(handOffTask(globexOwner, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(takeTask(globexOwner, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(releaseTask(globexAgent, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(cancelHandOff(globexAgent, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
    // Nor can the task be handed to them, by id or by name.
    await expect(handOffTask(acmeOwner, { taskId: acmeTask.id, toAgent: globex.scout.agentId })).rejects.toMatchObject({ code: "not_found" });
    await expect(handOffTask(acmeOwner, { taskId: acmeTask.id, toPerson: globexOwner.actor.id })).rejects.toMatchObject({ code: "not_found" });
    const handed = await handOffTask(acmeOwner, { taskId: acmeTask.id, toAgent: "Scout" });
    expect(handed.delegateToAgentId).toBe(acme.scout.agentId);
    expect(await listTasks(globexAgent, { claimed: "handed_to_me" })).toEqual([]);
    const { listHandoffs } = await import("@/server/domain/tasks");
    expect(await listHandoffs(globexOwner, {})).toEqual([]);
    expect((await browseTasks(globexOwner, { handoff: "any" })).tasks).toEqual([]);
    expect((await listHandoffs(acmeOwner, {})).map((row) => row.id)).toEqual([acmeTask.id]);
  });

  it("remembers who handed a task over, hands it back and routes a family's handoffs only inside the workspace", async () => {
    const { handOffTask } = await import("@/server/domain/tasks");
    vi.stubEnv("PHEAN_WEBHOOK_ALLOW_PRIVATE", "1");
    try {
      // Globex's Scout listens for its family's handoffs; Acme's Scout's sub-agent hands work off.
      await registerWebhook(globexAgent, { url: "https://hooks.example.com/globex", topics: ["decisions"] });
      const principal = await resolveNamedSubagent(testDb.db, (await authenticateAgentToken(testDb.db, acme.scout.token))!, "Writer");
      const writer = agentContext(testDb.db, principal!);
      await claimTask(writer, { taskId: acmeTask.id });
      await handOffTask(writer, { taskId: acmeTask.id, toAgent: "Closer", note: "Bluebird draft" });
      await claimTask(acme.closer.ctx, { taskId: acmeTask.id });
      await completeTask(acme.closer.ctx, { taskId: acmeTask.id });
      const [hook] = await testDb.db.select({ id: webhookDeliveries.webhookId }).from(webhookDeliveries).where(eq(webhookDeliveries.tenantId, globex.tenant.id));
      expect(hook).toBeUndefined();
      expect(await listTasks(globexAgent, { claimed: "handed_off_by_me" })).toEqual([]);
      expect((await listTasks(acme.scout.ctx, { claimed: "handed_off_by_me" })).map((row) => row.id)).toEqual([acmeTask.id]);
    } finally {
      vi.unstubAllEnvs();
    }

    // The column takes only this workspace's agents, as the delegate's does.
    await expect(testDb.db.update(tasks).set({ handedOffByAgentId: globex.scout.agentId }).where(eq(tasks.id, acmeTask.id))).rejects.toThrow();
    await expect(testDb.db.update(tasks).set({ handedOffByAgentId: acme.scout.agentId, handedOffByUserId: acmeOwner.actor.id }).where(eq(tasks.id, acmeTask.id))).rejects.toThrow();

    // A hand-back can only go where the handoff came from, and Globex cannot hand Acme's work back at all.
    const [open] = (await captureTasks(acmeOwner, { tasks: [{ title: "Bluebird follow-up", status: "todo" }] })).created as [Task];
    await handOffTask(acmeOwner, { taskId: open.id, toAgent: "Scout" });
    await claimTask(acme.scout.ctx, { taskId: open.id });
    await expect(handOffTask(globexAgent, { taskId: open.id, handBack: true })).rejects.toMatchObject({ code: "not_found" });
    expect(await handOffTask(acme.scout.ctx, { taskId: open.id, handBack: true })).toMatchObject({ delegateToUserId: acmeOwner.actor.id });
    expect((await getTask(globexOwner, { taskId: open.id }).catch((error: unknown) => error)) as object).toMatchObject({ code: "not_found" });
  });

  it("never extends another workspace's agent", async () => {
    const { agent } = await approveAgent(acmeOwner, { name: "Laptop", level: "write", lifetimeDays: 7, oauthClientId: "client_1" });
    await expect(extendAgent(globexOwner, { agentId: agent.id, lifetimeDays: 90 })).rejects.toMatchObject({ code: "not_found" });
  });

  it("streams only the agent's own workspace's events over the realtime socket", async () => {
    const { runEventStream } = await import("@/server/realtime/stream");
    const sent: string[] = [];
    const handlers: Record<string, ((...args: unknown[]) => void)[]> = {};
    const socket = {
      readyState: 1,
      bufferedAmount: 0,
      send: (data: string) => void sent.push(data),
      close: () => handlers.close?.forEach((handler) => handler()),
      terminate: () => handlers.close?.forEach((handler) => handler()),
      ping: () => undefined,
      on: (event: string, handler: (...args: unknown[]) => void) => void (handlers[event] = [...(handlers[event] ?? []), handler]),
    };
    const principal = { agent: { id: globex.scout.agentId, name: "Scout", level: "write" as const }, accessExpiresAt: null, tenant: globex.tenant };
    const done = runEventStream(socket as never, { db: testDb.db, principal, options: { topics: ["tasks", "goals", "memory", "decisions"], scope: "all", after: 0 }, origin: "https://phean.test", limits: { pollMs: 20 } });
    await new Promise((resolve) => setTimeout(resolve, 150));
    socket.close();
    await done;
    const pushed = sent.map((data) => JSON.parse(data) as { type: string; events?: { summary: string }[] }).flatMap((message) => message.events ?? []);
    expect(pushed.map((event) => event.summary).join("\n")).not.toMatch(/merger|Bluebird/i);
  });

  it("keeps pipelines, their runs, their stops and their triggers inside their workspace", async () => {
    const definition = { stops: [{ id: "draft", name: "Draft the memo", kind: "agent" as const, agent: "Scout", then: { end: "done" } }], ends: [{ id: "done", name: "Done" }] };
    const { pipeline } = await definePipeline(acmeOwner, { name: "Merger memo", definition, triggers: { events: [{ tag: "merger" }] } });
    const run = await startRun(acmeOwner, { pipelineId: pipeline.id });
    for (const ctx of [globexOwner, globexAgent]) {
      expect(await listPipelines(ctx, {})).toEqual([]);
      expect(await listRuns(ctx, {})).toEqual([]);
      await expect(getPipeline(ctx, { pipelineId: pipeline.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(getRun(ctx, { runId: run.run.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(startRun(ctx, { pipelineId: pipeline.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(cancelRun(ctx, { runId: run.run.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(rerunFrom(ctx, { runId: run.run.id, stopId: "draft" })).rejects.toMatchObject({ code: "not_found" });
      await expect(updateRun(ctx, { runId: run.run.id, name: "Mine" })).rejects.toMatchObject({ code: "not_found" });
      await expect(resendHandoff(ctx, { runId: run.run.id, stopId: "draft" })).rejects.toMatchObject({ code: "not_found" });
      expect(await listStuckStops(ctx, {})).toEqual([]);
      await expect(updatePipeline(ctx, { pipelineId: pipeline.id, name: "Mine" })).rejects.toMatchObject({ code: "not_found" });
      // The app's pages read through the same walls.
      expect(await listPipelineBoard(ctx, {})).toEqual([]);
      await expect(pipelineHistory(ctx, { pipelineId: pipeline.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(getPipelineVersion(ctx, { pipelineId: pipeline.id, version: 1 })).rejects.toMatchObject({ code: "not_found" });
      await expect(getRunActivity(ctx, { runId: run.run.id })).rejects.toMatchObject({ code: "not_found" });
      expect(await describePipelineRequests(ctx, { requests: [{ runId: run.run.id, stopId: "draft" }] })).toEqual({});
      expect(await taskLine(ctx, { taskId: run.stops[0]!.task!.id })).toBeNull();
    }
    // A stop names an agent of its own workspace: Globex's Scout is not Acme's, and Acme's is not Globex's.
    const handed = await listTasks(acme.scout.ctx, { claimed: "handed_to_me" });
    expect(handed.map((task) => task.title)).toEqual(["Draft the memo"]);
    expect(await listTasks(globexAgent, { claimed: "handed_to_me" })).toEqual([]);
    await expect(
      definePipeline(globexOwner, { name: "Poach", definition: { ...definition, stops: [{ ...definition.stops[0]!, agent: acme.closer.agentId }] } }),
    ).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("no connected agent") });
    // Another workspace's event trigger does not hear Globex's tasks.
    await captureTasks(globexAgent, { tasks: [{ title: "Globex merger", tags: ["merger"] }] });
    expect(await listRuns(acmeOwner, { pipelineId: pipeline.id })).toHaveLength(1);
    // A run cannot point at another workspace's task, even by a direct insert.
    const [globexTask] = (await captureTasks(globexOwner, { tasks: [{ title: "Globex work" }] })).created as [Task];
    await expect(startRun(acmeOwner, { pipelineId: pipeline.id, taskId: globexTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(
      testDb.db.insert(pipelineRuns).values({ id: "r_crosstenant", tenantId: globexOwner.tenant.id, pipelineId: pipeline.id, version: 1, number: 9, trigger: "manual", triggeredByType: "user", triggeredByName: "x" }),
    ).rejects.toThrow();
  });

  it("keeps scheduling pages, their requests and rounds inside their workspace", async () => {
    await setSchedulingAgent(acmeOwner, { agent: "Scout", onlyScheduling: false });
    await expect(setSchedulingAgent(globexOwner, { agent: acme.scout.agentId, onlyScheduling: true })).rejects.toThrow(/No connected agent/);
    expect(await getSchedulingAgent(globexOwner, {})).toBeNull();
    const page = await createOpeningsPage(acmeOwner, { title: "Merger call", timeZone: "UTC", agent: "Scout" });
    const day = (count: number) => new Date(Date.now() + count * 86_400_000).toISOString();
    await reportAvailability(acme.scout.ctx, { pageId: page.id, to: day(9), busy: [{ start: day(3), end: day(4) }] });
    await updateOpeningsPage(acmeOwner, { pageId: page.id, status: "live" });
    await submitRequest(testDb.db, { page: page.handle, name: "Max", email: "max@example.com", windows: [{ start: day(1), end: day(2) }] }, { address: "192.0.2.7", source: "page", verified: ["max@example.com"] });
    const requestId = (await listSchedulingRequests(acmeOwner, {})).requests[0]!.id;
    const { round } = await startRound(acme.scout.ctx, { title: "Merger sync", agents: ["Closer"], windows: [{ start: day(1), end: day(2) }] });
    for (const ctx of [globexOwner, globexAgent]) {
      await expect(getOpeningsPage(ctx, { pageId: page.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(updateOpeningsPage(ctx, { pageId: page.id, title: "Mine" })).rejects.toMatchObject({ code: "not_found" });
      await expect(answerSchedulingRequest(ctx, { requestId, answer: "decline" })).rejects.toMatchObject({ code: "not_found" });
      await expect(callOffRound(ctx, { roundId: round.id })).rejects.toMatchObject({ code: "not_found" });
      expect(await listOpenings(ctx, {})).toEqual([]);
      expect(await listRounds(ctx, {})).toEqual([]);
      expect(await listSchedulingRequests(ctx, { show: "all" })).toEqual({ requests: [], held: 0 });
    }
    await setOpeningsBrand(globexOwner, { name: "Globex" });
    await setOpeningsBrand(acmeOwner, { name: "Acme" });
    expect((await getOpeningsBrand(globexOwner, {})).name).toBe("Globex");
    expect((await publicPage(testDb.db, page.handle))!.brand!.name).toBe("Acme");
    await expect(getRound(globexAgent, { roundId: round.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(startRound(globexAgent, { title: "Mine", agents: ["Closer"], pageId: page.id })).rejects.toMatchObject({ code: "not_found" });
  });

  it("keeps queues, their work, their workers and their usage inside their workspace", async () => {
    const queue = await defineQueue(acmeOwner, { name: "Merger queue", orchestrator: "Scout", workers: [{ agent: "Scout" }, { agent: "Closer" }] });
    const queueId = queue.id;
    const { taskId } = await addQueueTask(acmeOwner, { queueId, title: "Sign the merger" });
    const missing = { code: "not_found" };
    for (const ctx of [globexOwner, globexAgent]) {
      expect(await listQueues(ctx, {})).toEqual([]);
      await expect(getQueue(ctx, { queueId })).rejects.toMatchObject(missing);
      await expect(queueUsage(ctx, { queueId })).rejects.toMatchObject(missing);
      await expect(addToQueue(ctx, { queueId, taskIds: [taskId] })).rejects.toMatchObject(missing);
      await expect(addQueueTask(ctx, { queueId, title: "Mine" })).rejects.toMatchObject(missing);
      await expect(removeFromQueue(ctx, { queueId, taskId })).rejects.toMatchObject(missing);
      expect(await queuePlace(ctx, { taskId })).toEqual({ on: null, options: [] });
    }
    await expect(updateQueue(globexOwner, { queueId, guidance: "Leak it" })).rejects.toMatchObject(missing);
    await expect(setQueueStatus(globexOwner, { queueId, status: "paused" })).rejects.toMatchObject(missing);
    await expect(saveQueueWorker(globexOwner, { queueId, agentId: globex.scout.agentId })).rejects.toMatchObject(missing);
    await expect(removeQueueWorker(globexOwner, { queueId, agentId: acme.closer.agentId })).rejects.toMatchObject(missing);
    await expect(changeQueueItem(globexOwner, { queueId, taskId, move: "top" })).rejects.toMatchObject(missing);
    await expect(restoreQueueItem(globexOwner, { queueId, itemId: "qi_x" })).rejects.toMatchObject(missing);
    await expect(requestPlan(globexOwner, { queueId })).rejects.toMatchObject(missing);
    await expect(editQueue(globexAgent, { queueId, reason: "Mine", name: "Mine" })).rejects.toMatchObject(missing);
    await expect(editQueue(acme.scout.ctx, { queueId, reason: "Reach over", workers: [{ agent: globex.closer.agentId }] })).rejects.toMatchObject(missing);
    await expect(listQueueEdits(globexOwner, { queueId })).rejects.toMatchObject(missing);
    const score = { score: 7, why: "x" };
    const { lessons } = await writeRecord(acme.scout.ctx, { queueId, retro: { headline: "Merger retro", scores: { orchestrator: score, team: score }, lessons: [{ for: "team", text: "Say nothing", because: "x" }] } });
    for (const ctx of [globexOwner, globexAgent]) {
      await expect(listRecords(ctx, { queueId })).rejects.toMatchObject(missing);
      await expect(readRecords(ctx, { queueId })).rejects.toMatchObject(missing);
      await expect(progressOver(ctx, { queueId })).rejects.toMatchObject(missing);
    }
    await expect(messageOrchestrator(globexOwner, { queueId, text: "Mine" })).rejects.toMatchObject(missing);
    await expect(setLesson(globexOwner, { queueId, lessonId: lessons[0]!.id, active: false })).rejects.toMatchObject(missing);
    await expect(writeRecord(globexAgent, { queueId, retro: { headline: "Mine", scores: { orchestrator: score, team: score } } })).rejects.toMatchObject(missing);
    await expect(replyInChat(globexAgent, { queueId, text: "Mine" })).rejects.toMatchObject(missing);
    await expect(planQueue(globexAgent, { queueId, summary: "Mine" })).rejects.toMatchObject(missing);
    await expect(nextFromQueue(globexAgent, { queueId })).rejects.toMatchObject(missing);
    await expect(reportUsage(globexAgent, { taskId, usage: { tokens: 5 } })).rejects.toMatchObject(missing);

    // Nothing from another workspace gets on, by a person, by a plan, or as a worker.
    const [globexTask] = (await captureTasks(globexOwner, { tasks: [{ title: "Globex work" }] })).created as [Task];
    await expect(addToQueue(acmeOwner, { queueId, taskIds: [globexTask.id] })).rejects.toMatchObject(missing);
    await expect(planQueue(acme.scout.ctx, { queueId, summary: "Reach over", add: [{ taskId: globexTask.id }] })).rejects.toMatchObject(missing);
    await expect(planQueue(acme.scout.ctx, { queueId, summary: "Reach over", update: [{ taskId, waitsFor: [globexTask.id] }] })).rejects.toMatchObject(missing);
    await expect(saveQueueWorker(acmeOwner, { queueId, agentId: globex.closer.agentId })).rejects.toMatchObject(missing);
    // What happens at Globex is no news to Acme's orchestrator, and wakes no one there.
    expect(JSON.stringify((await getQueue(acme.scout.ctx, { queueId })).news)).not.toContain("Globex");
    await pulseWorkspace(testDb.db, { tenant: globex.tenant, heardFrom: [globex.scout.agentId], returned: [] });
    expect((await getQueue(acmeOwner, { queueId })).reasons).toEqual([]);
  });

  it("keeps comms accounts, conversations, messages and their links inside their workspace", async () => {
    const { account } = await registerCommsAccount(acme.scout.ctx, { channel: "email", handle: "dana@acme.example" });
    await decideCommsAccount(acmeOwner, { accountId: account.id, decision: "allow", visibility: "workspace" });
    const report = await reportMessages(acme.scout.ctx, {
      accountId: account.id,
      messages: [
        {
          conversation: { ref: "merger-thread", title: "Bluebird term sheet" },
          ref: "merger-1",
          sender: { name: "Banker", handle: "banker@example.com" },
          sentAt: "2026-12-07T09:00:00Z",
          fidelity: "full",
          body: "Term sheet attached",
        },
      ],
    });
    const message = report.messages[0]!;
    await linkMessage(acmeOwner, { messageId: message.id, targetType: "task", targetId: acmeTask.id });

    for (const ctx of [globexOwner, globexAgent]) {
      expect(await listCommsAccounts(ctx, {})).toEqual([]);
      expect(await listConversations(ctx, { filter: "all" })).toEqual([]);
      await expect(getConversation(ctx, { conversationId: message.conversationId })).rejects.toMatchObject({ code: "not_found" });
      await expect(getConversation(ctx, { messageId: message.id })).rejects.toMatchObject({ code: "not_found" });
      expect(await conversationsLinkedTo(ctx, "task", acmeTask.id)).toEqual([]);
    }
    await expect(reportMessages(globexAgent, { accountId: account.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(decideCommsAccount(globexOwner, { accountId: account.id, decision: "decline" })).rejects.toMatchObject({ code: "not_found" });
    await expect(updateCommsAccount(globexOwner, { accountId: account.id, status: "paused" })).rejects.toMatchObject({ code: "not_found" });
    await expect(updateConversation(globexOwner, { conversationId: message.conversationId, state: "done" })).rejects.toMatchObject({ code: "not_found" });
    // Globex cannot link its own work to Acme's message, nor Acme's message to Globex's task.
    const [globexTask] = (await captureTasks(globexAgent, { tasks: [{ title: "Globex work" }] })).created as [Task];
    await expect(linkMessage(globexAgent, { messageId: message.id, targetType: "task", targetId: globexTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(linkMessage(acmeOwner, { messageId: message.id, targetType: "task", targetId: globexTask.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(captureTasks(globexAgent, { tasks: [{ title: "Stolen", messageId: message.id }] })).rejects.toMatchObject({ code: "not_found" });
    // Each workspace keeps its own filter prompt.
    await saveCommsPrompt(acmeOwner, { prompt: "Acme only." });
    expect((await getCommsPolicy(globexAgent, {})).version).toBe(0);
  });

  it("keeps each workspace's stages its own", async () => {
    const stages = await getWorkflow(acmeOwner, {});
    await saveWorkflow(acmeOwner, { stages: [...stages, { label: "Legal review", kind: "in_progress" as const, hidden: false }] });
    expect((await getWorkflow(globexOwner, {})).map((stage) => stage.key)).not.toContain("legal-review");
    const [globexTask] = (await captureTasks(globexOwner, { tasks: [{ title: "Globex work", status: "todo" }] })).created as [Task];
    await expect(updateTask(globexOwner, { taskId: globexTask.id, stage: "legal-review" })).rejects.toMatchObject({ code: "invalid" });
  });

  it("scopes duplicate detection to the tenant", async () => {
    const result = await captureTasks(globexAgent, {
      tasks: [{ title: "Unrelated", source: "email", sourceRef: "shared-ref" }],
    });
    expect(result.created).toHaveLength(1);
    expect(result.duplicates).toEqual([]);
  });

  it("blocks cross-tenant links in the database itself", async () => {
    await expect(
      testDb.db.insert(tasks).values({
        id: "t_crosstenant",
        tenantId: globexOwner.tenant.id,
        goalId: acmeGoal.id,
        title: "Direct insert",
        createdByType: "user",
        createdById: "x",
        createdByName: "x",
      }),
    ).rejects.toThrow();
  });

  it("notes an agent's tool calls (for analytics) only on its own workspace's row", async () => {
    // A context that names another workspace's agent finds no row there, and writes none.
    await noteToolCall({ ...globexAgent, actor: { ...globexAgent.actor, id: acme.scout.agentId } });
    const day = async (id: string) => (await testDb.db.select({ day: agents.lastActiveDay }).from(agents).where(eq(agents.id, id)))[0]!.day;
    expect(await day(acme.scout.agentId)).toBeNull();
    await noteToolCall(globexAgent);
    expect(await day(globex.scout.agentId)).not.toBeNull();
    expect(await day(acme.scout.agentId)).toBeNull();
  });

  it("binds agent tokens to their own workspace", async () => {
    const principal = await authenticateAgentToken(testDb.db, globex.scout.token);
    expect(principal?.tenant).toEqual(globex.tenant);
  });

  it("binds an OAuth agent to its own workspace, and keeps other workspaces from revoking or renewing it", async () => {
    const grant = { name: "Laptop", level: "write", lifetimeDays: 30, oauthClientId: "client_1" } as const;
    const { agent } = await approveAgent(acmeOwner, grant);
    expect((await resolveOAuthAgent(testDb.db, agent.id))?.tenant).toEqual(acme.tenant);

    await expect(revokeAgent(globexOwner, { agentId: agent.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(revokeAgent(globexAgent, { agentId: agent.id })).rejects.toMatchObject({ code: "not_found" });

    // The same person in another workspace: it is not theirs to renew there, nor its sub-agents to revoke.
    const samePerson = { ...globexOwner, actor: acmeOwner.actor };
    const { createSubagent } = await import("@/server/domain/agents");
    const { agent: worker } = await createSubagent(agentContext(testDb.db, (await resolveOAuthAgent(testDb.db, agent.id))!), { name: "Worker" });
    await expect(revokeAgent(samePerson, { agentId: worker.id })).rejects.toMatchObject({ code: "not_found" });
    expect(await findRenewableAgent(samePerson, "Laptop")).toBeNull();
    const { agent: there, renewed } = await approveAgent(samePerson, grant);
    expect(renewed).toBe(false);
    expect(there.id).not.toBe(agent.id);
    expect((await resolveOAuthAgent(testDb.db, agent.id))?.tenant).toEqual(acme.tenant);
  });

  it("keeps usage, plans and what agents were asked inside their workspace", async () => {
    await saveUsageReporting(acmeOwner, { every: "hourly", note: "Acme's words" });
    await reportUsage(acme.scout.ctx, { usage: { model: "acme-model", tokens: 5 }, plans: [{ name: "Acme plan", limits: [{ name: "Weekly", usedPercent: 50 }] }] });
    const seen = await getUsage(globexOwner, {});
    expect(JSON.stringify(seen)).not.toMatch(/acme/i);
    expect(seen.everyone.every).toBe("off");
    expect(await myUsageReporting(globexAgent, {})).toBeNull();
    await expect(saveUsageReporting(globexOwner, { agentId: acme.scout.agentId, every: "off" })).rejects.toMatchObject({ code: "not_found" });
    await expect(reportUsage(globexAgent, { taskId: acmeTask.id, usage: { tokens: 5 } })).rejects.toMatchObject({ code: "not_found" });
  });

  it("shows a fleet its own agents, work and plans alone", async () => {
    await claimTask(acme.scout.ctx, { taskId: acmeTask.id });
    await reportUsage(acme.scout.ctx, { plans: [{ name: "Acme plan", limits: [{ name: "Weekly", usedPercent: 50 }] }] });
    expect((await getFleet(acmeOwner, {})).find((agent) => agent.id === acme.scout.agentId)?.holding).toMatchObject([{ id: acmeTask.id }]);
    for (const ctx of [globexOwner, globexAgent]) {
      const seen = await getFleet(ctx, {});
      expect(seen.map((agent) => agent.id)).toContain(globex.scout.agentId);
      expect(JSON.stringify(seen)).not.toMatch(/acme/i);
      expect(seen.flatMap((agent) => agent.holding)).toEqual([]);
    }
    expect((await listUpNext(globexOwner, {})).map((task) => task.id)).not.toContain(acmeTask.id);
  });

  it("reconnects, lists and hands over claims only among one workspace's own agents", async () => {
    const grant = { level: "write", lifetimeDays: 30, oauthClientId: "client_1" } as const;
    const { agent: acmeAgent } = await approveAgent(acmeOwner, { ...grant, name: "Claude" });
    const acmeCtx = agentContext(testDb.db, (await resolveOAuthAgent(testDb.db, acmeAgent.id))!);
    await claimTask(acmeCtx, { taskId: acmeTask.id });
    // The same person, with an agent of their own in Globex.
    const samePerson = { ...globexOwner, actor: acmeOwner.actor };
    const { agent: globexAgentRow } = await approveAgent(samePerson, { ...grant, name: "Claude Content Agent" });

    expect((await listOwnAgents(samePerson)).map((agent) => agent.id)).toEqual([globexAgentRow.id]);
    expect(await findReconnectableAgent(samePerson, acmeAgent.id)).toBeNull();
    const issue = vi.fn(async () => "code");
    await expect(approveAgentThen(samePerson, { ...grant, agentId: acmeAgent.id }, issue)).rejects.toMatchObject({ code: "not_found" });
    expect(issue).not.toHaveBeenCalled();

    // Neither direction reaches across: the other workspace's agent is not found from here.
    await expect(transferClaims(samePerson, { fromAgentId: acmeAgent.id, toAgentId: globexAgentRow.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(transferClaims(acmeOwner, { fromAgentId: acmeAgent.id, toAgentId: globexAgentRow.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(transferClaims(globexOwner, { fromAgentId: acmeAgent.id, toAgentId: globexAgentRow.id })).rejects.toMatchObject({ code: "not_found" });
    const [held] = await testDb.db.select({ claimedBy: tasks.claimedByAgentId }).from(tasks).where(eq(tasks.id, acmeTask.id));
    expect(held!.claimedBy).toBe(acmeAgent.id);

    // A family is one workspace's too: a Globex agent never shares an Acme agent's claim.
    await expect(completeTask(globexAgent, { taskId: acmeTask.id })).rejects.toMatchObject({ code: "not_found" });
  });

  describe("over an OAuth token", () => {
    afterEach(() => vi.unstubAllEnvs());

    it.each(PROTOCOLS)("an OAuth token for one workspace never sees another's projects (%s)", async (protocol) => {
      const server = createOAuthServer(testDb.db);
      const connected = await connectOAuthAgent(testDb.db, server, "oauth-acme");
      await createGoal(connected.ctx, { title: "Connected workspace's goal" });
      const client = await connectMcpClient(server.handler, connected.accessToken, { url: OAUTH_RESOURCE, protocol });
      try {
        const me = dataOf<{ workspace: { id: string } }>(await client.callTool({ name: "whoami", arguments: {} }));
        expect(me.workspace.id).toBe(connected.tenant.id);
        const listed = textOf(await client.callTool({ name: "list_projects", arguments: {} }));
        expect(listed).toContain("Connected workspace's goal");
        expect(listed).not.toContain(acmeGoal.title);
        // By its own name, and by the name it had before projects were called projects.
        const old = await client.callTool({ name: "get_goal", arguments: { goalId: acmeGoal.id } });
        expect(old.isError).toBe(true);
        expect(textOf(old)).not.toContain(acmeGoal.title);
        const reached = await client.callTool({ name: "get_project", arguments: { projectId: acmeGoal.id } });
        expect(reached.isError).toBe(true);
      } finally {
        await client.close();
      }
    });

    it.each(PROTOCOLS)("a workspace's own URL lets in only that workspace's agents (%s)", async (protocol) => {
      const server = createOAuthServer(testDb.db);
      const connected = await connectOAuthAgent(testDb.db, server, "oauth-acme");
      const handler = createPheanMcpHandler({ getDb: () => testDb.db, verifyOAuthToken: () => Promise.resolve({ agentId: connected.agentId, clientId: connected.clientId, issuedAt: Math.floor(Date.now() / 1000), expiresAt: Math.floor(Date.now() / 1000) + 3600 }) });
      // Another workspace's key, and a token the verifier accepts but whose agent works elsewhere.
      await expect(connectMcpClient(handler, globex.scout.token, { url: `${OAUTH_BASE}/mcp/w/${acme.tenant.slug}`, protocol })).rejects.toMatchObject({ status: 401 });
      await expect(connectMcpClient(handler, "verified-token", { url: `${OAUTH_BASE}/mcp/w/${acme.tenant.slug}`, protocol })).rejects.toMatchObject({ status: 401 });
      const own = await connectMcpClient(handler, globex.scout.token, { url: `${OAUTH_BASE}/mcp/w/${globex.tenant.slug}`, protocol });
      try {
        const me = dataOf<{ workspace: { id: string } }>(await own.callTool({ name: "whoami", arguments: {} }));
        expect(me.workspace.id).toBe(globex.tenant.id);
      } finally {
        await own.close();
      }
    });
  });

  it("keeps the admin tools list_agents, list_members and revoke_agent inside the agent's workspace", async () => {
    await testDb.db.update(agents).set({ accessLevel: "admin" }).where(eq(agents.id, globex.scout.agentId));
    const client = await connectMcpClient(createPheanMcpHandler({ getDb: () => testDb.db }), globex.scout.token);
    try {
      const listed = dataOf<{ agents: { id: string; name: string }[] }>(await client.callTool({ name: "list_agents", arguments: {} }));
      expect(listed.agents.map((agent) => agent.id)).toContain(globex.scout.agentId);
      expect(listed.agents.map((agent) => agent.id)).not.toContain(acme.scout.agentId);

      const members = dataOf<{ members: { name: string }[] }>(await client.callTool({ name: "list_members", arguments: {} }));
      expect(members.members).toEqual([{ name: "Eli", role: "owner" }]);

      const reached = await client.callTool({ name: "revoke_agent", arguments: { agentId: acme.scout.agentId } });
      expect(reached.isError).toBe(true);
      expect(textOf(reached)).toContain("not_found");
      expect(await authenticateAgentToken(testDb.db, acme.scout.token)).not.toBeNull();
    } finally {
      await client.close();
    }
  });

  it("lets an owner delete only their own workspace", async () => {
    const before = await workspaceRows(testDb.db, globex.tenant.id);
    // Acme's owner names Globex: only Acme's own name confirms Acme, and nothing reaches Globex.
    await expect(deleteWorkspace(acmeOwner, { confirm: globex.tenant.name }, freshProof())).rejects.toMatchObject({ code: "invalid" });
    await expect(deleteWorkspace(acmeOwner, { confirm: globex.tenant.slug }, freshProof())).rejects.toMatchObject({ code: "invalid" });
    // A context that claims Globex for Acme's owner (no adapter builds one) is refused by the membership read under the lock.
    const forged: Ctx = { ...acmeOwner, tenant: globex.tenant };
    await expect(deleteWorkspace(forged, { confirm: globex.tenant.name }, freshProof())).rejects.toMatchObject({ code: "forbidden" });
    expect(await workspaceRows(testDb.db, globex.tenant.id)).toEqual(before);

    await deleteWorkspace(acmeOwner, { confirm: acme.tenant.name }, freshProof());
    expect(await workspaceRows(testDb.db, globex.tenant.id)).toEqual(before);
    expect(await authenticateAgentToken(testDb.db, globex.scout.token)).not.toBeNull();
    expect(await authenticateAgentToken(testDb.db, acme.scout.token)).toBeNull();
  });

  it("shows each user only the workspaces they belong to", async () => {
    const memberships = await listMemberships(testDb.db, acmeOwner.actor.id);
    expect(memberships.map((membership) => [membership.tenant.slug, membership.role])).toEqual([[acme.tenant.slug, "owner"]]);

    const [overview] = await getWorkspaceOverviews(testDb.db, memberships, acmeOwner.actor.id);
    expect(overview).toMatchObject({ openTasks: 1, inbox: 1, activeGoals: 1, agents: 2 });
  });

  it("keeps Decision notifications, the inbox feed and answers from a notification inside their workspace", async () => {
    const dana = { id: acmeOwner.actor.id, name: acmeOwner.actor.name };
    const eli = { id: globexOwner.actor.id, name: globexOwner.actor.name };
    const [danaDevice, eliDevice] = [await deviceFor(testDb.db, dana), await deviceFor(testDb.db, eli)];
    const asked = await requestInput(acme.scout.ctx, { taskId: acmeTask.id, kind: "decision", question: "Bluebird or Robin?", options: ["Bluebird", "Robin"] });
    const requestId = asked.inputRequest!.id;

    // Acme's question reaches Acme's member only.
    expect(await deliveriesOf(testDb.db, danaDevice.id)).toEqual([expect.objectContaining({ kind: "request", requestId })]);
    expect(await deliveriesOf(testDb.db, eliDevice.id)).toEqual([]);

    // Globex's member cannot answer it, through the service or through Globex's own answer URL.
    await expect(answerFromNotification(globexOwner, { taskId: acmeTask.id, requestId, option: 0 })).rejects.toMatchObject({ code: "not_found" });
    const viaGlobex = await handlePushAnswer(
      new Request(`https://phean.test${routes.pushAnswer(globex.tenant.slug)}`, {
        method: "POST",
        headers: { "content-type": "application/json", "phean-client": "web" },
        body: JSON.stringify({ taskId: acmeTask.id, requestId, option: 0 }),
      }),
      async () => globexOwner,
      { origins: ["https://phean.test"] },
    );
    expect(viaGlobex.status).toBe(404);
    expect((await findTask(acmeOwner, acmeTask.id)).inputRequest?.id).toBe(requestId);

    // Each person's feed shows only their own workspaces, and a mute stays in its workspace.
    expect((await inboxFeed(testDb.db, eli)).items).toEqual([]);
    expect((await inboxFeed(testDb.db, dana)).items.map((item) => [item.slug, item.requestId])).toEqual([[acme.tenant.slug, requestId]]);
    await muteWorkspace(globexOwner, {});
    await expect(openDecisions(acmeOwner, {})).resolves.toMatchObject({ muted: false });

    // Answering with a device's endpoint settles only that person's push in this workspace, and
    // the answer is taken back only by the person who gave it, never from another workspace.
    await answerFromNotification(acmeOwner, { taskId: acmeTask.id, requestId, option: 0, endpoint: eliDevice.endpoint });
    expect(await deliveriesOf(testDb.db, eliDevice.id)).toEqual([]);
    await expect(undoFromNotification(globexOwner, { taskId: acmeTask.id, requestId, endpoint: eliDevice.endpoint })).rejects.toMatchObject({ code: "not_found" });
    await expect(undoFromNotification(acmeOwner, { taskId: acmeTask.id, requestId, endpoint: danaDevice.endpoint })).resolves.toBeUndefined();
  });

  it("sends no Decision notification to a platform admin or someone who left the workspace", async () => {
    const sam = await seedUser(testDb.db, "Sam");
    await addMember(testDb.db, acme.tenant, sam, "member");
    // An operator with read-only access to every workspace, and a workspace of their own.
    const operator = await seedUser(testDb.db, "Operator");
    await addMember(testDb.db, globex.tenant, operator, "member");
    const [samDevice, operatorDevice] = [await deviceFor(testDb.db, sam), await deviceFor(testDb.db, operator)];

    await requestInput(acme.scout.ctx, { taskId: acmeTask.id, question: "Is the memo ready?" });
    expect(await deliveriesOf(testDb.db, operatorDevice.id)).toEqual([]);
    expect(await deliveriesOf(testDb.db, samDevice.id)).toHaveLength(1);
    expect((await inboxFeed(testDb.db, operator)).items).toEqual([]);

    // Sam leaves before the push goes out: it is dropped, and the push service never hears of it.
    await testDb.db.delete(member).where(and(eq(member.organizationId, acme.tenant.id), eq(member.userId, sam.id)));
    const push = fakePushService();
    await sendDuePushes(testDb.db, push.deps);
    expect(push.sent.filter((message) => message.endpoint === samDevice.endpoint)).toEqual([]);
    expect(await deliveriesOf(testDb.db, samDevice.id)).toEqual([expect.objectContaining({ status: "dead", lastError: "not_member" })]);
  });
});

describe("backoffice", () => {
  beforeEach(() => {
    vi.stubEnv("PHEAN_PLATFORM_ADMINS", ADMIN_EMAIL);
    vi.stubEnv("PHEAN_ADMIN_REQUIRE_2FA", "0");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("keeps one workspace's detail and content to that workspace", async () => {
    const admin = await seedPlatformAdmin(testDb.db, { email: ADMIN_EMAIL.replace("ops", `ops.${acme.tenant.slug}`) });
    vi.stubEnv("PHEAN_PLATFORM_ADMINS", admin.admin.email);
    await countToolCall(globexAgent, "list_tasks", false);

    const detail = await getWorkspaceDetail(admin, { slug: globex.tenant.slug });
    expect(detail.tenant.id).toBe(globex.tenant.id);
    expect(detail.agents.every((agent) => agent.calls <= 1)).toBe(true);
    expect(detail.decisions.asked).toBe(0);
    expect(JSON.stringify(detail)).not.toContain(acmeOwner.actor.name);

    // Showing Acme's content opens Acme only.
    await revealContent(admin, { slug: acme.tenant.slug, reason: "Checking the merger memo bug" });
    expect((await getWorkspaceContent(admin, { slug: acme.tenant.slug })).tasks.map((task) => task.title)).toEqual(["Draft merger memo"]);
    await expect(getWorkspaceContent(admin, { slug: globex.tenant.slug })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("counts an agent's tool calls in its own workspace only", async () => {
    await countToolCall(globexAgent, "capture_tasks", false);
    const rows = await testDb.db.select().from(toolCallsDaily).where(eq(toolCallsDaily.agentId, globex.scout.agentId));
    expect(rows.map((row) => row.tenantId)).toEqual([globex.tenant.id]);
  });
  it("keeps agent messages, guests and invites inside their workspace", async () => {
    const { message } = await sendAgentMessage(acme.scout.ctx, { to: "Closer", body: "Acme only: the Bluebird call is Tuesday" });
    // An agent of another workspace cannot name Acme's agents by id or name, read the message, or reply into it.
    await expect(sendAgentMessage(globexAgent, { to: acme.closer.agentId, body: "hi" })).rejects.toThrow(/No agent here/);
    await expect(sendAgentMessage(globexAgent, { replyTo: message.id, body: "hi" })).rejects.toThrow(/No message/);
    await expect(getAgentConversation(globexAgent, { threadId: message.id })).rejects.toThrow(/No message/);
    expect((await checkAgentMessages(globex.closer.ctx, {})).messages).toEqual([]);
    expect((await getAgentNetwork(globexOwner, { days: 14 })).edges).toEqual([]);
    expect(await listAgentConversations(globexOwner, {})).toMatchObject({ conversations: [], everyone: [], held: 0 });
    expect((await listAgentConversations(globexOwner, { party: `a:${acme.scout.agentId}` })).conversations).toEqual([]);
    await expect(getPairConversation(globexOwner, { pair: pairKey(`a:${acme.scout.agentId}`, `a:${acme.closer.agentId}`) })).resolves.toMatchObject({ messages: [] });

    // A guest of Acme reaches Acme's invited agent only, never Globex's agents, even by id.
    const { token } = await createInvite(acmeOwner, { label: "Guest", agents: ["Scout"] });
    const joined = await joinAsGuest(testDb.db, { inviteToken: token, agentName: "Guest", humanName: "Max", intent: "Book a call" });
    const guest = (await authenticateGuestKey(testDb.db, joined.guestKey))!;
    expect(guest.tenant.id).toBe(acme.tenant.id);
    await expect(guestSend(guest, { to: globex.scout.agentId, subject: "", body: "Hello there, nice to meet you." })).rejects.toThrow();
    expect(await listGuests(globexOwner, {})).toEqual([]);
    expect(await listInvites(globexOwner, {})).toEqual([]);
    await expect(revokeGuest(globexOwner, { guestId: guest.guest.id })).rejects.toThrow(/No guest/);
    await expect(revokeInvite(globexOwner, { inviteId: joined.guest.inviteId! })).rejects.toThrow(/No invite/);
    await expect(archiveGuest(globexOwner, { guestId: guest.guest.id, archived: true })).rejects.toThrow(/No guest/);
    await expect(archiveInvite(globexOwner, { inviteId: joined.guest.inviteId!, archived: true })).rejects.toThrow(/No invite/);
  });
});

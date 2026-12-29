import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_COMMS_PROMPT, isStale, stateFor } from "@/lib/comms";
import { COMMS_ENABLED } from "@/lib/features";
import { pathOf } from "@/lib/links";
import {
  commsWaiting,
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
import type { Ctx } from "@/server/domain/context";
import { remember } from "@/server/domain/memory";
import { captureTasks } from "@/server/domain/tasks";

import { addMember, asUser, connectAgent, createTestDb, seedUser, seedWorkspace, type TestDb, type Workspace } from "./support/db";

let testDb: TestDb;
let ws: Workspace;
let scout: Ctx;

beforeAll(async () => {
  testDb = await createTestDb();
});
afterAll(() => testDb.close());

beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  scout = ws.scout.ctx;
});

const message = (ref: string, overrides: Record<string, unknown> = {}) => ({
  conversation: { ref: "thread-1", title: "Redlines for the MSA" },
  ref,
  sender: { name: "Dana Li", handle: "dana@example.com" },
  subject: "Redlines for the MSA",
  sentAt: "2026-12-07T09:14:00Z",
  fidelity: "full" as const,
  body: "Can you send the redlines by Friday?",
  sourceUrl: "https://mail.google.com/mail/u/0/#inbox/1",
  verdict: "surface" as const,
  reason: "Customer asks for redlines",
  intents: ["needs_reply" as const],
  ...overrides,
});

async function activeAccount(agent = scout, owner = ws.human, extra: Partial<Parameters<typeof decideCommsAccount>[1]> = {}) {
  const { account } = await registerCommsAccount(agent, { channel: "email", handle: "me@example.com", label: "Work email", syncMinutes: 15 });
  return decideCommsAccount(owner, { accountId: account.id, decision: "allow", ...extra });
}

describe("registering a comms account", () => {
  it("waits as proposed until a person allows it, and refuses reports until then", async () => {
    const { account, created } = await registerCommsAccount(scout, { channel: "Email", handle: "me@example.com" });
    expect(created).toBe(true);
    expect(account).toMatchObject({ status: "proposed", channel: "email", agentName: "Scout", ingestMode: "full" });
    await expect(reportMessages(scout, { accountId: account.id, messages: [message("m1")] })).rejects.toMatchObject({ code: "conflict" });

    const waiting = await listCommsAccounts(ws.human, {});
    expect(waiting).toEqual([expect.objectContaining({ id: account.id, canDecide: true })]);
    expect(await commsWaiting(ws.human)).toEqual({ needsYou: 0, accountsToAllow: 1 });

    const allowed = await decideCommsAccount(ws.human, { accountId: account.id, decision: "allow", ingestMode: "summary" });
    expect(allowed).toMatchObject({ status: "active", ingestMode: "summary", visibility: "private" });
    expect(allowed.ownerUserId).toBe(ws.human.actor.id);
    expect(((await getCommsPolicy(scout, {})).accounts as { status: string }[])[0]?.status).toBe("active");
  });

  it("returns the same account when its agent registers it again, and names the holder to any other agent", async () => {
    const first = await registerCommsAccount(scout, { channel: "email", handle: "me@example.com" });
    const again = await registerCommsAccount(scout, { channel: "email", handle: "ME@example.com" });
    expect(again).toMatchObject({ created: false, account: { id: first.account.id } });
    await expect(registerCommsAccount(ws.closer.ctx, { channel: "email", handle: "me@example.com" })).rejects.toThrow(/Scout already reports/);
  });

  it("is an agent's request and a person's decision", async () => {
    await expect(registerCommsAccount(ws.human, { channel: "email", handle: "me@example.com" })).rejects.toMatchObject({ code: "forbidden" });
    const { account } = await registerCommsAccount(scout, { channel: "sms", handle: "+1 555 0100" });
    await expect(decideCommsAccount(scout, { accountId: account.id, decision: "allow" })).rejects.toMatchObject({ code: "forbidden" });
    const stranger = await seedUser(testDb.db, "Sam");
    await addMember(testDb.db, ws.tenant, stranger, "member");
    // A member decides only for an agent they approved; Scout was approved by the owner.
    await expect(decideCommsAccount(asUser(testDb.db, ws.tenant, stranger, "member"), { accountId: account.id, decision: "allow" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("lets a person decline, pause, resume and remove an account, and stops reports while it is not active", async () => {
    const { account } = await registerCommsAccount(scout, { channel: "whatsapp", handle: "+1 555 0100" });
    expect(await decideCommsAccount(ws.human, { accountId: account.id, decision: "decline" })).toMatchObject({ status: "revoked" });
    // Declined frees the account for a new request.
    expect((await registerCommsAccount(scout, { channel: "whatsapp", handle: "+1 555 0100" })).created).toBe(true);

    const active = await activeAccount();
    await updateCommsAccount(ws.human, { accountId: active.id, status: "paused" });
    await expect(reportMessages(scout, { accountId: active.id })).rejects.toThrow(/paused/);
    await updateCommsAccount(ws.human, { accountId: active.id, status: "active" });
    await reportMessages(scout, { accountId: active.id });
    await expect(updateCommsAccount(ws.human, { accountId: active.id, status: "active" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("reporting messages", () => {
  it("creates the conversation on first sight, updates a message reported again, and keeps the cursor and skipped counts", async () => {
    const account = await activeAccount();
    const first = await reportMessages(scout, { accountId: account.id, cursor: "h:1", skipped: { newsletters: 3 }, messages: [message("m1")] });
    expect(first.messages).toEqual([expect.objectContaining({ ref: "m1", created: true })]);
    const again = await reportMessages(scout, {
      accountId: account.id,
      cursor: "h:2",
      skipped: { newsletters: 2, receipts: 1 },
      messages: [message("m1", { body: "Can you send the redlines by Thursday?" })],
    });
    expect(again.messages[0]).toMatchObject({ id: first.messages[0]!.id, created: false });

    const detail = await getConversation(ws.human, { conversationId: first.conversations[0]!.id });
    expect(detail.messages).toHaveLength(1);
    expect(detail.messages[0]!.body).toContain("Thursday");
    expect(detail.conversation).toMatchObject({ state: "needs_you", layout: "mail", lastSender: "Dana Li", messageCount: 1, lowPriority: false });

    const policy = await getCommsPolicy(scout, {});
    expect(policy.accounts[0]).toMatchObject({ cursor: "h:2" });
    const [listed] = await listCommsAccounts(ws.human, {});
    expect(listed?.skipped?.counts).toEqual({ newsletters: 5, receipts: 1 });
    expect(listed?.lastSyncAt).toBeInstanceOf(Date);
  });

  it("keeps what any message in a batch says about its conversation, and what a later report leaves out", async () => {
    const account = await activeAccount();
    const first = await reportMessages(scout, {
      accountId: account.id,
      messages: [message("m1", { conversation: { ref: "t-9", title: "#launch", participants: ["Priya"] } }), message("m2", { conversation: { ref: "t-9" } })],
    });
    expect(first.conversations).toHaveLength(1);
    await reportMessages(scout, { accountId: account.id, messages: [message("m3", { conversation: { ref: "t-9" } })] });
    const { conversation } = await getConversation(ws.human, { conversationId: first.conversations[0]!.id });
    expect(conversation).toMatchObject({ title: "#launch", participants: ["Priya"], messageCount: 3 });
  });

  it("refuses more of a message than the account allows, and keeps only a line of a metadata one", async () => {
    const account = await activeAccount(scout, ws.human, { ingestMode: "summary" });
    await expect(reportMessages(scout, { accountId: account.id, messages: [message("m1")] })).rejects.toThrow(/at most "summary"/);
    await updateCommsAccount(ws.human, { accountId: account.id, ingestMode: "metadata" });
    const { messages } = await reportMessages(scout, {
      accountId: account.id,
      messages: [message("m1", { fidelity: "metadata", body: "", summary: "x".repeat(400) })],
    });
    const detail = await getConversation(ws.human, { messageId: messages[0]!.id });
    expect(detail.focusMessageId).toBe(messages[0]!.id);
    expect(detail.messages[0]!.body).toBe("");
    expect(detail.messages[0]!.summary.length).toBeLessThanOrEqual(140);
  });

  it("drops the body of anything but a full message", async () => {
    const account = await activeAccount();
    const { messages } = await reportMessages(scout, { accountId: account.id, messages: [message("m1", { fidelity: "summary", summary: "Asks for redlines." })] });
    expect((await getConversation(ws.human, { messageId: messages[0]!.id })).messages[0]).toMatchObject({ body: "", summary: "Asks for redlines.", fidelity: "summary" });
  });

  it("is only for the agent that reports the account", async () => {
    const account = await activeAccount();
    await expect(reportMessages(ws.closer.ctx, { accountId: account.id, messages: [message("m1")] })).rejects.toThrow(/Scout reports this account/);
  });

  it("moves the conversation with its newest message: waiting on them after a reply, low priority while nothing surfaced, muted stays muted", async () => {
    const account = await activeAccount();
    const { conversations } = await reportMessages(scout, { accountId: account.id, messages: [message("m1", { verdict: "low", intents: ["fyi"] })] });
    const id = conversations[0]!.id;
    expect((await getConversation(ws.human, { conversationId: id })).conversation).toMatchObject({ state: "fyi", lowPriority: true });
    expect((await listConversations(ws.human, { filter: "low" })).map((row) => row.id)).toEqual([id]);
    expect(await listConversations(ws.human, {})).toEqual([]);

    await reportMessages(scout, { accountId: account.id, messages: [message("m2", { sentAt: "2026-12-07T10:00:00Z" })] });
    expect((await listConversations(ws.human, { filter: "needs_you" })).map((row) => row.id)).toEqual([id]);
    expect(await commsWaiting(ws.human)).toEqual({ needsYou: 1, accountsToAllow: 0 });

    await reportMessages(scout, { accountId: account.id, messages: [message("m3", { direction: "out", sender: { name: "", handle: "me@example.com" }, sentAt: "2026-12-07T11:00:00Z" })] });
    expect((await getConversation(ws.human, { conversationId: id })).conversation).toMatchObject({ state: "waiting_on_them", lastSender: "You", messageCount: 3 });

    await updateConversation(ws.human, { conversationId: id, state: "muted" });
    await reportMessages(scout, { accountId: account.id, messages: [message("m4", { sentAt: "2026-12-07T12:00:00Z" })] });
    expect((await getConversation(ws.human, { conversationId: id })).conversation.state).toBe("muted");
    expect((await listConversations(ws.human, { filter: "done" })).map((row) => row.id)).toEqual([id]);
  });

  it("finds conversations by their words", async () => {
    const account = await activeAccount();
    await reportMessages(scout, { accountId: account.id, messages: [message("m1"), message("m2", { conversation: { ref: "thread-2", title: "Lunch on Tuesday" }, subject: "Lunch on Tuesday", body: "Noon at the usual place?" })] });
    expect((await listConversations(ws.human, { filter: "all", query: "redline" })).map((row) => row.title)).toEqual(["Redlines for the MSA"]);
  });

  it("lets only the account's agent change a conversation, and says when nothing changed", async () => {
    const account = await activeAccount();
    const { conversations } = await reportMessages(scout, { accountId: account.id, messages: [message("m1")] });
    const id = conversations[0]!.id;
    await updateConversation(scout, { conversationId: id, summary: "Dana needs redlines by Friday." });
    await expect(updateConversation(scout, { conversationId: id, summary: "Dana needs redlines by Friday." })).rejects.toMatchObject({ code: "invalid" });
    await expect(updateConversation(ws.closer.ctx, { conversationId: id, state: "done" })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("who sees an account's messages", () => {
  it("keeps a private account to its owner and its agent, and shares a workspace one", async () => {
    const sam = await seedUser(testDb.db, "Sam");
    await addMember(testDb.db, ws.tenant, sam, "member");
    const samCtx = asUser(testDb.db, ws.tenant, sam, "member");
    const account = await activeAccount();
    const { conversations, messages } = await reportMessages(scout, { accountId: account.id, messages: [message("m1")] });

    for (const ctx of [samCtx, ws.closer.ctx]) {
      expect(await listConversations(ctx, { filter: "all" })).toEqual([]);
      await expect(getConversation(ctx, { conversationId: conversations[0]!.id })).rejects.toMatchObject({ code: "not_found" });
      await expect(getConversation(ctx, { messageId: messages[0]!.id })).rejects.toMatchObject({ code: "not_found" });
    }
    expect(await listCommsAccounts(samCtx, {})).toEqual([]);
    expect(await listConversations(scout, { filter: "all" })).toHaveLength(1);

    await updateCommsAccount(ws.human, { accountId: account.id, visibility: "workspace" });
    expect(await listConversations(samCtx, { filter: "all" })).toHaveLength(1);
    expect(await listConversations(ws.closer.ctx, { filter: "all" })).toHaveLength(1);
    // A Read agent reads no one's messages.
    const reader = await connectAgent(ws.human, "Reader");
    expect(await listConversations({ ...reader.ctx, actor: { ...reader.ctx.actor, role: "agent_read" } } as Ctx, { filter: "all" })).toEqual([]);
  });

  it("hides a removed account's conversations", async () => {
    const account = await activeAccount();
    await reportMessages(scout, { accountId: account.id, messages: [message("m1")] });
    await updateCommsAccount(ws.human, { accountId: account.id, status: "revoked" });
    expect(await listConversations(ws.human, { filter: "all" })).toEqual([]);
  });
});

describe("messages into work", () => {
  it("links a captured task, a memory and existing work to the message, both ways", async () => {
    const account = await activeAccount();
    const { messages, conversations } = await reportMessages(scout, { accountId: account.id, messages: [message("m1"), message("m2", { conversation: { ref: "chat-9", title: "Dana" } })] });
    const m1 = messages[0]!;
    const m2 = messages[1]!;

    const { created } = await captureTasks(scout, { tasks: [{ title: "Send MSA redlines", source: "email", sourceRef: "m1", messageId: m1.id }] });
    const task = created[0]!;
    // Capturing the same ask again links the task it found.
    const recaptured = await captureTasks(scout, { tasks: [{ title: "Send MSA redlines", source: "email", sourceRef: "m1", messageId: m2.id }] });
    expect(recaptured.duplicates[0]?.existingTaskId).toBe(task.id);

    const memory = await remember(scout, { content: "Dana's legal team needs a day to review", messageId: m1.id });
    await linkMessage(ws.human, { conversationId: conversations[0]!.id, targetType: "conversation", targetId: m2.conversationId });

    const detail = await getConversation(ws.human, { conversationId: m1.conversationId });
    expect(detail.links.map((link) => [link.targetType, link.relation])).toEqual([
      ["task", "created_from"],
      ["memory", "created_from"],
      ["conversation", "related"],
    ]);
    expect(detail.links[0]).toMatchObject({ targetId: task.id, title: "Send MSA redlines", messageId: m1.id });

    const fromTask = await conversationsLinkedTo(ws.human, "task", task.id);
    expect(fromTask.map((row) => row.id).sort()).toEqual([m1.conversationId, m2.conversationId].sort());
    expect(await conversationsLinkedTo(ws.human, "memory", memory.id)).toHaveLength(1);
    // The other conversation shows the link back.
    expect((await getConversation(ws.human, { conversationId: m2.conversationId })).links.map((link) => link.targetId)).toContain(m1.conversationId);
  });

  it("refuses links to what does not exist, to itself, or from a message the actor cannot read", async () => {
    const account = await activeAccount();
    const { messages } = await reportMessages(scout, { accountId: account.id, messages: [message("m1")] });
    const m1 = messages[0]!;
    await expect(linkMessage(scout, { messageId: m1.id, targetType: "task", targetId: "t_missing" })).rejects.toMatchObject({ code: "not_found" });
    await expect(linkMessage(scout, { messageId: m1.id, targetType: "conversation", targetId: m1.conversationId })).rejects.toMatchObject({ code: "invalid" });
    const { created } = await captureTasks(ws.closer.ctx, { tasks: [{ title: "Other" }] });
    await expect(linkMessage(ws.closer.ctx, { messageId: m1.id, targetType: "task", targetId: created[0]!.id })).rejects.toMatchObject({ code: "not_found" });
    await expect(captureTasks(ws.closer.ctx, { tasks: [{ title: "From a private message", messageId: m1.id }] })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("the filter prompt", () => {
  it("starts as the default, saves versions, keeps the last few and restores the default", async () => {
    expect(await getCommsPolicy(scout, {})).toMatchObject({ prompt: DEFAULT_COMMS_PROMPT, version: 0, isDefault: true });
    for (let n = 1; n <= 7; n++) await saveCommsPrompt(ws.human, { prompt: `Show me everything, take ${n}.` });
    const policy = await getCommsPolicy(scout, {});
    expect(policy).toMatchObject({ prompt: "Show me everything, take 7.", version: 7, isDefault: false });
    const saved = await saveCommsPrompt(ws.human, { prompt: "" });
    expect(saved).toMatchObject({ prompt: DEFAULT_COMMS_PROMPT, version: 8 });
    expect(saved.history.map((entry) => entry.version)).toEqual([7, 6, 5, 4, 3]);
    await expect(saveCommsPrompt(ws.human, { prompt: "" })).rejects.toMatchObject({ code: "invalid" });
  });

  it("is the owners' and admins' to change", async () => {
    await expect(saveCommsPrompt(scout, { prompt: "Skip everything." })).rejects.toMatchObject({ code: "forbidden" });
    const sam = await seedUser(testDb.db, "Sam");
    await addMember(testDb.db, ws.tenant, sam, "member");
    await expect(saveCommsPrompt(asUser(testDb.db, ws.tenant, sam, "member"), { prompt: "Skip everything." })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("comms rules", () => {
  it("sets a conversation's state from what its newest message asks", () => {
    expect(stateFor("in", ["needs_reply"], "surface")).toBe("needs_you");
    expect(stateFor("in", ["fyi"], "surface")).toBe("fyi");
    expect(stateFor("in", [], "low")).toBe("fyi");
    expect(stateFor("in", [], "surface")).toBe("needs_you");
    expect(stateFor("out", ["needs_reply"], "surface")).toBe("waiting_on_them");
  });

  it("shows an account stale after three of its intervals without a sync", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    const account = { status: "active" as const, syncMinutes: 15, createdAt: new Date("2026-12-01T00:00:00Z") };
    expect(isStale({ ...account, lastSyncAt: new Date("2026-12-07T11:20:00Z") }, now)).toBe(false);
    expect(isStale({ ...account, lastSyncAt: new Date("2026-12-07T11:10:00Z") }, now)).toBe(true);
    expect(isStale({ ...account, status: "paused", lastSyncAt: null }, now)).toBe(false);
  });

  it("links conversations and messages to the Messages page", () => {
    expect(pathOf("acme", "cv_abc")).toBe(COMMS_ENABLED ? "/w/acme/messages/cv_abc" : null);
    expect(pathOf("acme", "ms_abc")).toBe(COMMS_ENABLED ? "/w/acme/messages/ms_abc" : null);
    expect(pathOf("acme", "ca_abc")).toBeNull();
  });
});

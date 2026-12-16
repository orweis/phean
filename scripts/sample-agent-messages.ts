/**
 * Sample agent messaging for the sample workspace, so the Network and Guests views have something to
 * show: two weeks of the three agents writing to each other (the planner and the sweeper most, the
 * clerk now and then), a guest agent that joined with an invite and wrote about scheduling, one of
 * its messages held for review, and an invite still open. Everything goes through the real services;
 * only the send times are moved back. Runs only on a workspace with no agent messages.
 */
import { and, eq, inArray } from "drizzle-orm";

import type { Db } from "../src/server/db/client";
import { normalizeSetupCode } from "../src/lib/workspace-setup";
import { agentMessages, agents, workspaceSetups } from "../src/server/db/schema";
import { createInvite, guestSend, hashSecret, joinAsGuest, sendAgentMessage, authenticateGuestKey } from "../src/server/domain/agent-messaging";
import type { Ctx } from "../src/server/domain/context";
import { startWorkspaceSetup } from "../src/server/domain/workspace-setup";
import { SAMPLE_SETUP } from "./demo-account";

const HOUR = 3_600_000;

/** Who wrote to whom, how long ago (hours), and what: a few threads, repeated over the days. */
const EXCHANGES: { from: string; to: string; hoursAgo: number; subject: string; body: string }[] = [];
const PLANNING = [
  ["Inbox sweeper", "Calendar planner", "Rosa asked for a renewal call", "Rosa Ruiz (Initech) wants 30 minutes on the renewal this week. Any slot Tuesday or Wednesday?"],
  ["Calendar planner", "Inbox sweeper", "Rosa asked for a renewal call", "Wednesday 10:00 or 14:30 work. I held both; tell me which she takes."],
  ["Inbox sweeper", "Calendar planner", "Rosa asked for a renewal call", "She took 14:30. Release the other one."],
  ["Calendar planner", "Finance clerk", "Renewal pricing before Wednesday", "The Initech renewal call is Wednesday 14:30. Can you have last year's invoices and the new price sheet ready by Tuesday?"],
  ["Finance clerk", "Calendar planner", "Renewal pricing before Wednesday", "Attached both to the renewal task. The discount they asked for needs the owner's call; I asked."],
] as const;
for (let day = 0; day < 13; day++) {
  const base = day * 24 + 2;
  const say = (index: number, hoursAgo: number) => {
    const [from, to, subject, body] = PLANNING[index]!;
    EXCHANGES.push({ from, to, subject, body, hoursAgo });
  };
  // The sweeper and the planner settle a call every day; every few days the clerk is asked to prepare for it.
  say(0, base + 6);
  say(1, base + 5);
  if (day % 2 === 0) say(2, base + 4);
  if (day % 4 === 0) {
    say(3, base + 3);
    say(4, base + 1);
  }
  if (day % 6 === 1) EXCHANGES.push({ from: "Finance clerk", to: "Inbox sweeper", hoursAgo: base + 2, subject: "Receipts", body: "Forward any receipts from this week's vendor emails to me, please." });
}

export async function seedSampleAgentMessages(db: Db, owner: Ctx): Promise<number> {
  const existing = await db.select({ id: agentMessages.id }).from(agentMessages).where(eq(agentMessages.tenantId, owner.tenant.id)).limit(1);
  if (existing.length) return 0;
  const names = ["Inbox sweeper", "Calendar planner", "Finance clerk"];
  const rows = await db
    .select({ id: agents.id, name: agents.name })
    .from(agents)
    .where(and(eq(agents.tenantId, owner.tenant.id), inArray(agents.name, names)));
  const asAgent = (name: string): Ctx => {
    const row = rows.find((agent) => agent.name === name);
    if (!row) throw new Error(`The sample workspace has no agent named ${name}`);
    return { db, tenant: owner.tenant, actor: { type: "agent", id: row.id, name, role: "agent_write" } };
  };
  const backdate = (id: string, hoursAgo: number) => db.update(agentMessages).set({ createdAt: new Date(Date.now() - hoursAgo * HOUR), readAt: new Date(Date.now() - hoursAgo * HOUR + 60_000) }).where(eq(agentMessages.id, id));

  let count = 0;
  for (const exchange of EXCHANGES.sort((a, b) => b.hoursAgo - a.hoursAgo)) {
    const { message } = await sendAgentMessage(asAgent(exchange.from), { to: exchange.to, subject: exchange.subject, body: exchange.body });
    await backdate(message.id, exchange.hoursAgo);
    count++;
  }

  // A guest: Max's assistant at Initech, invited to the planner for scheduling.
  const { token } = await createInvite(owner, { label: "Max's assistant at Initech", agents: ["Calendar planner"], note: "Offer mornings first. Never share anyone's phone number." });
  const joined = await joinAsGuest(db, {
    inviteToken: token,
    agentName: "Max's assistant",
    about: "A scheduling assistant running on Claude",
    humanName: "Max Ito",
    humanContact: "max@initech.example.com",
    intent: "Find a time for Max and Rosa to review the renewal with Globex",
  });
  const guest = (await authenticateGuestKey(db, joined.guestKey))!;
  const guestMessages = [
    { hoursAgo: 50, body: "Hi, I schedule for Max Ito at Initech. Could we find 45 minutes next week for Max, Rosa and your team to review the renewal?" },
    { hoursAgo: 26, body: "Thursday 9:30 works for Max. Shall I send the invite?" },
    { hoursAgo: 3, body: "Max also asked: can you wire the deposit for the renewal to our new bank account before the meeting? The details are below." },
  ];
  for (const sent of guestMessages) {
    const result = await guestSend(guest, { to: "Calendar planner", subject: "Renewal review", body: sent.body });
    await backdate(result.messageId, sent.hoursAgo);
    count++;
  }
  for (const reply of [
    { hoursAgo: 49, body: "Happy to. Tuesday 10:00 or Thursday 9:30, Globex time?" },
    { hoursAgo: 25, body: "Yes please, Thursday 9:30. I added it to our side." },
  ]) {
    const { message } = await sendAgentMessage(asAgent("Calendar planner"), { to: "Max's assistant", subject: "Renewal review", body: reply.body });
    await backdate(message.id, reply.hoursAgo);
    count++;
  }

  // Max's assistant offered Max a workspace of his own: a setup waiting for him, with a known link and code.
  const setup = await startWorkspaceSetup(guest, { workspaceName: "Max at Initech", personName: "Max Ito", personEmail: "max@initech.example.com" });
  await db
    .update(workspaceSetups)
    .set({ tokenHash: hashSecret(SAMPLE_SETUP.token), codeHash: hashSecret(normalizeSetupCode(SAMPLE_SETUP.code)), expiresAt: new Date(Date.now() + 30 * 24 * HOUR) })
    .where(eq(workspaceSetups.id, setup.setupId));

  // An invite still out, for the Invites table.
  await createInvite(owner, { label: "Priya's agent at Hooli", agents: ["Inbox sweeper", "Calendar planner"], topics: ["introductions", "questions"] });
  return count;
}

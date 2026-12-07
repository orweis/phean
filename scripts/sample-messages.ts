/**
 * Sample messages for the sample workspace, so the Messages page has something to show: the Inbox
 * sweeper reports a work email account, a WhatsApp account and a Slack workspace (allowed by the
 * owner, shared with the workspace), one conversation of each layout plus a low-priority one, and
 * turns one ask into a task linked back to its message. A texting account stays proposed, so the
 * Allow banner shows. Everything goes through the real services. Runs only on a workspace with no
 * comms accounts.
 */
import { and, eq } from "drizzle-orm";

import type { Db } from "../src/server/db/client";
import { agents, commsAccounts } from "../src/server/db/schema";
import { decideCommsAccount, registerCommsAccount, reportMessages } from "../src/server/domain/comms";
import type { Ctx } from "../src/server/domain/context";
import { captureTasks } from "../src/server/domain/tasks";

const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();

export async function seedSampleMessages(db: Db, owner: Ctx): Promise<number> {
  const existing = await db.select({ id: commsAccounts.id }).from(commsAccounts).where(eq(commsAccounts.tenantId, owner.tenant.id)).limit(1);
  if (existing.length) return 0;
  const [agent] = await db.select({ id: agents.id }).from(agents).where(and(eq(agents.tenantId, owner.tenant.id), eq(agents.name, "Inbox sweeper")));
  if (!agent) throw new Error("The sample workspace has no agent named Inbox sweeper");
  const sweeper: Ctx = { db, tenant: owner.tenant, actor: { type: "agent", id: agent.id, name: "Inbox sweeper", role: "agent_write" } };

  const register = async (channel: string, handle: string, label: string, allow: boolean) => {
    const { account } = await registerCommsAccount(sweeper, { channel, handle, label, syncNote: "every 15 minutes", syncMinutes: 15 });
    if (allow) await decideCommsAccount(owner, { accountId: account.id, decision: "allow", visibility: "workspace", ingestMode: "full" });
    return account.id;
  };
  const email = await register("email", "ops@globex.example.com", "Work email", true);
  const whatsapp = await register("whatsapp", "+1 555 0100", "WhatsApp", true);
  const slack = await register("slack", "globex.slack.com", "Globex Slack", true);
  await register("sms", "+1 555 0199", "Texts", false);

  const contract = { ref: "thread-contract-renewal", title: "Initech contract renewal", participants: ["Rosa Ruiz"], sourceUrl: "https://mail.example.com/thread/contract-renewal" };
  const report = await reportMessages(sweeper, {
    accountId: email,
    cursor: "history:1042",
    skipped: { newsletters: 23, receipts: 4 },
    messages: [
      {
        conversation: contract,
        ref: "msg-contract-1",
        sender: { name: "Rosa Ruiz", handle: "rosa@initech.example.com" },
        to: ["ops@globex.example.com"],
        subject: "Initech contract renewal",
        sentAt: ago(26 * 60),
        fidelity: "full",
        body: "Hi,\n\nOur renewal is due at the end of the month. We'd like to move to annual billing and add two seats. Can you send the updated order form by Thursday?\n\nThanks,\nRosa",
        verdict: "surface",
        reason: "Customer asks for an order form by Thursday",
        intents: ["needs_reply", "action"],
      },
      {
        conversation: contract,
        ref: "msg-contract-2",
        direction: "out",
        sender: { name: "", handle: "ops@globex.example.com" },
        to: ["rosa@initech.example.com"],
        subject: "Re: Initech contract renewal",
        sentAt: ago(25 * 60),
        fidelity: "full",
        body: "Thanks Rosa. Annual billing works. I'll have the order form to you by Thursday.",
      },
      {
        conversation: contract,
        ref: "msg-contract-3",
        sender: { name: "Rosa Ruiz", handle: "rosa@initech.example.com" },
        to: ["ops@globex.example.com"],
        cc: ["legal@initech.example.com"],
        subject: "Re: Initech contract renewal",
        sentAt: ago(40),
        fidelity: "full",
        body: "One more thing: legal wants the new data-processing addendum attached. Copying them here.",
        attachments: [{ name: "DPA-2027.pdf", size: 182_000 }],
        verdict: "surface",
        reason: "Legal needs the DPA attached to the order form",
        intents: ["needs_reply"],
      },
      {
        conversation: { ref: "thread-shipping", title: "Your order has shipped" },
        ref: "msg-shipping-1",
        sender: { name: "Parts Depot", handle: "no-reply@parts.example.com" },
        subject: "Your order has shipped",
        sentAt: ago(180),
        fidelity: "summary",
        summary: "Order 88412 (two label printers) shipped; arrives Friday.",
        verdict: "low",
        reason: "Routine shipping update",
        intents: ["fyi"],
      },
    ],
  });

  await reportMessages(sweeper, {
    accountId: whatsapp,
    cursor: "wa:5521",
    messages: [
      {
        conversation: { ref: "chat-sam", title: "Sam Patel", participants: ["Sam Patel"] },
        ref: "wa-1",
        sender: { name: "Sam Patel", handle: "+1 555 0142" },
        sentAt: ago(95),
        fidelity: "full",
        body: "Are we still on for the warehouse walk-through tomorrow?",
        verdict: "surface",
        reason: "Asks to confirm tomorrow's walk-through",
        intents: ["scheduling", "needs_reply"],
      },
      {
        conversation: { ref: "chat-sam" },
        ref: "wa-2",
        direction: "out",
        sender: { name: "", handle: "" },
        sentAt: ago(90),
        fidelity: "full",
        body: "Yes, 10am at the north gate.",
      },
      {
        conversation: { ref: "chat-sam" },
        ref: "wa-3",
        sender: { name: "Sam Patel", handle: "+1 555 0142" },
        sentAt: ago(12),
        fidelity: "full",
        body: "Great. Can you bring the floor plan? Mine is out of date.",
        verdict: "surface",
        reason: "Asks you to bring the floor plan",
        intents: ["action"],
      },
    ],
  });

  await reportMessages(sweeper, {
    accountId: slack,
    cursor: "slack:1733560000.000100",
    messages: [
      {
        conversation: { ref: "C042-1733500000.0001", title: "#launch: pricing page copy", sourceUrl: "https://globex.slack.com/archives/C042/p1733500000000100" },
        ref: "1733500000.0001",
        sender: { name: "Priya Shah", handle: "@priya" },
        sentAt: ago(300),
        fidelity: "full",
        body: "Draft of the pricing page copy is in the doc. @ops can you sign off on the enterprise tier wording before Wednesday?",
        verdict: "surface",
        reason: "Sign-off requested on enterprise wording",
        intents: ["decision"],
      },
      {
        conversation: { ref: "C042-1733500000.0001" },
        ref: "1733500100.0002",
        parentRef: "1733500000.0001",
        sender: { name: "Leo Martin", handle: "@leo" },
        sentAt: ago(280),
        fidelity: "full",
        body: "I left two comments on the FAQ section.",
      },
      {
        conversation: { ref: "C042-1733500000.0001" },
        ref: "1733500200.0003",
        parentRef: "1733500000.0001",
        sender: { name: "Priya Shah", handle: "@priya" },
        sentAt: ago(30),
        fidelity: "full",
        body: "Addressed Leo's comments. Only the sign-off left.",
      },
    ],
  });

  // The order form became a task, linked back to the message it came from.
  const asked = report.messages.find((message) => message.ref === "msg-contract-1");
  if (asked) {
    await captureTasks(sweeper, {
      tasks: [{ title: "Send Initech the renewal order form", source: "email", sourceRef: "msg-contract-1", priority: "high", messageId: asked.id }],
    });
  }
  return 4;
}

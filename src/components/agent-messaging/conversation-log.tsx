import { ShieldAlert } from "lucide-react";

import { MESSAGE_STATE_META, partyRef, type PartyRef } from "@/lib/agent-messaging";
import { cx } from "@/lib/cx";
import { formatDay, timeAgo } from "@/lib/format";
import { engineLabel, RISK_META } from "@/lib/message-classifier";
import type { AgentMessage } from "@/server/domain/agent-messaging";

import { MetaBadge } from "../ui/badge";

interface ConversationLogProps {
  parties: { ref: PartyRef; name: string; kind: "agent" | "guest" }[];
  messages: AgentMessage[];
}

const sameDay = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);

/**
 * One pair's messages, oldest first, as a chat: the first party on the left, the second on the
 * right, grouped by day, each thread's subject where it starts. A guest's message shows how the
 * classifier read it, and anything not delivered says so in words. Text is shown as the agents
 * wrote it, as plain text.
 */
export function ConversationLog({ parties, messages }: ConversationLogProps) {
  const left = parties[0]!.ref;
  return (
    <ol className="space-y-3" data-conversation>
      {messages.map((message, index) => {
        const from = partyRef({ agentId: message.fromAgentId, guestId: message.fromGuestId });
        const onLeft = from === left;
        const previous = messages[index - 1];
        const newDay = !previous || !sameDay(previous.createdAt, message.createdAt);
        const startsThread = message.threadId === message.id;
        const reading = message.classification;
        return (
          <li key={message.id} data-message={message.id} data-state={message.state}>
            {newDay && <p className="my-3 text-center text-xs font-semibold text-muted">{formatDay(message.createdAt)}</p>}
            <div className={cx("flex", onLeft ? "justify-start" : "justify-end")}>
              <div className={cx("max-w-[85%] rounded-lg border px-3.5 py-2.5", onLeft ? "border-rule bg-panel" : "border-accent/30 bg-accent-tint")}>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-semibold text-ink">{message.fromName}</span>
                  <span className="text-muted">to {message.toName}</span>
                  <time dateTime={message.createdAt.toISOString()} className="text-muted">
                    {timeAgo(message.createdAt)}
                  </time>
                  {message.state !== "sent" && <MetaBadge meta={MESSAGE_STATE_META} value={message.state} />}
                </p>
                {startsThread && message.subject && <p className="mt-1 text-sm font-semibold text-ink">{message.subject}</p>}
                <p className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap text-ink-2">{message.body}</p>
                {reading && (
                  <p className="mt-2 flex items-start gap-1.5 border-t border-rule pt-2 text-xs text-muted">
                    <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    <span>
                      Classifier ({engineLabel(reading)}): {reading.reason}
                      {reading.risks.length > 0 && ` Found: ${reading.risks.map((risk) => (RISK_META[risk.category]?.label ?? risk.category).toLowerCase()).join(", ")}.`}
                    </span>
                  </p>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

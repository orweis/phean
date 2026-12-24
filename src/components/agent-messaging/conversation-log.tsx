import { Check, ShieldAlert, ShieldCheck, X } from "lucide-react";

import { reviewMessageAction } from "@/app/w/[slug]/actions";
import { MESSAGE_STATE_META, partyRef, type PartyRef } from "@/lib/agent-messaging";
import { cx } from "@/lib/cx";
import { formatDay, timeAgo } from "@/lib/format";
import { engineLabel, RISK_META, type Classification } from "@/lib/message-classifier";
import type { AgentMessage } from "@/server/domain/agent-messaging";

import { ActionButton } from "../ui/action-button";
import { MetaBadge } from "../ui/badge";

interface ConversationLogProps {
  parties: { ref: PartyRef; name: string; kind: "agent" | "guest" }[];
  messages: AgentMessage[];
  /** Topic keys to the names people gave them, so a verdict reads "Scheduling", not `scheduling`. */
  topicLabels?: ReadonlyMap<string, string>;
  /** Given when the reader may release or reject held guest messages, right in the log. */
  review?: { slug: string };
}

const sameDay = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);

const VERDICT_WORDS: Record<Classification["verdict"], string> = {
  sent: "passed",
  held: "held it for review",
  blocked: "blocked it",
};

/** What the classifier made of a guest's message, and what a person did about it, in words. */
function ClassifierVerdict({ message, reading, topicLabels }: { message: AgentMessage; reading: Classification; topicLabels?: ReadonlyMap<string, string> }) {
  const topic = reading.topic ? (topicLabels?.get(reading.topic) ?? reading.topic.replaceAll("_", " ")) : null;
  const risks = reading.risks.map((risk) => (RISK_META[risk.category]?.label ?? risk.category).toLowerCase());
  const reviewed = message.reviewedAt && (message.state === "sent" ? "A person released it." : message.state === "rejected" ? "A person rejected it." : null);
  const Icon = reading.verdict === "sent" ? ShieldCheck : ShieldAlert;
  return (
    <div className="mt-2 space-y-1 border-t border-rule pt-2 text-xs text-muted" data-verdict={reading.verdict}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        <span className="font-semibold text-ink-2">Classifier {VERDICT_WORDS[reading.verdict]}</span>
        {topic && <span>Topic: {topic}</span>}
        <span>{engineLabel(reading)}</span>
      </p>
      <p className="wrap-anywhere">
        {reading.reason}
        {risks.length > 0 && ` Found: ${risks.join(", ")}.`}
        {reviewed && ` ${reviewed}`}
      </p>
    </div>
  );
}

/**
 * One pair's messages, oldest first, as a chat: the first party on the left, the second on the
 * right, grouped by day, a subject where it changes. A guest's message shows how the
 * classifier read it, anything not delivered says so in words, and a held one can be released or
 * rejected in place by someone who reviews guests. Text is shown as the agents wrote it, as plain text.
 */
export function ConversationLog({ parties, messages, topicLabels, review }: ConversationLogProps) {
  const left = parties[0]!.ref;
  return (
    <ol className="space-y-3" data-conversation>
      {messages.map((message, index) => {
        const from = partyRef({ agentId: message.fromAgentId, guestId: message.fromGuestId });
        const onLeft = from === left;
        const previous = messages[index - 1];
        const newDay = !previous || !sameDay(previous.createdAt, message.createdAt);
        // A subject shows where it changes, so a run of messages on one subject reads as one exchange.
        const showSubject = message.subject && previous?.subject !== message.subject;
        const reading = message.classification;
        const held = message.state === "held";
        return (
          <li key={message.id} id={`message-${message.id}`} data-message={message.id} data-state={message.state} className="has-[[data-exit][data-pending]]:opacity-60">
            {newDay && <p className="my-3 text-center text-xs font-semibold text-muted">{formatDay(message.createdAt)}</p>}
            <div className={cx("flex", onLeft ? "justify-start" : "justify-end")}>
              <div
                className={cx(
                  "max-w-[85%] min-w-0 rounded-lg border px-3.5 py-2.5",
                  held ? "border-wait/60 bg-wait-tint" : onLeft ? "border-rule bg-panel" : "border-accent/30 bg-accent-tint",
                )}
              >
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-semibold text-ink">{message.fromName}</span>
                  <span className="text-muted">to {message.toName}</span>
                  <time dateTime={message.createdAt.toISOString()} className="text-muted">
                    {timeAgo(message.createdAt)}
                  </time>
                  {message.state !== "sent" && <MetaBadge meta={MESSAGE_STATE_META} value={message.state} />}
                </p>
                {showSubject && <p className="mt-1 text-sm font-semibold text-ink wrap-anywhere">{message.subject}</p>}
                <p className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap text-ink-2">{message.body}</p>
                {reading && <ClassifierVerdict message={message} reading={reading} topicLabels={topicLabels} />}
                {held && review && message.fromGuestId && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <ActionButton
                      action={reviewMessageAction}
                      workspace={review.slug}
                      fields={{ messageId: message.id, release: "true" }}
                      notice={`Delivered to ${message.toName}`}
                      analytics={{ event: "guest_message_review", params: { result: "release" } }}
                      size="sm"
                      variant="primary"
                    >
                      <Check aria-hidden />
                      Release
                    </ActionButton>
                    <ActionButton
                      action={reviewMessageAction}
                      workspace={review.slug}
                      fields={{ messageId: message.id, release: "false" }}
                      notice={`Rejected ${message.fromName}'s message`}
                      analytics={{ event: "guest_message_review", params: { result: "reject" } }}
                      size="sm"
                      variant="ghost"
                    >
                      <X aria-hidden />
                      Reject
                    </ActionButton>
                  </div>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

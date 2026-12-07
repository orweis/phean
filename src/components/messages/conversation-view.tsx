import { Sparkles } from "lucide-react";

import type { ConversationLayout } from "@/lib/comms";
import { cx } from "@/lib/cx";
import { timeAgo } from "@/lib/format";
import type { Message } from "@/server/domain/comms";

import { OutsideLink } from "../agent-sessions";
import { AttachmentLine } from "./feed";

/** When a message was sent, as words with the exact time on hover. */
function SentAt({ at, className }: { at: Date; className?: string }) {
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()} title={date.toUTCString()} className={cx("text-xs text-muted", className)}>
      {timeAgo(date)}
    </time>
  );
}

/**
 * What Phean holds of a message: the whole text, or the agent's summary, labelled as the agent's,
 * or for metadata only a line saying so. Text is shown as written, never as HTML, and nothing in it
 * is loaded from elsewhere (no remote images, so no tracking pixels).
 */
function MessageText({ message, agentName }: { message: Message; agentName: string }) {
  if (message.fidelity === "full" && message.body) {
    return <p className="text-sm whitespace-pre-wrap text-ink wrap-anywhere">{message.body}</p>;
  }
  return (
    <div className="space-y-1">
      {message.summary ? (
        <p className="text-sm whitespace-pre-wrap text-ink wrap-anywhere">{message.summary}</p>
      ) : (
        <p className="text-sm text-muted italic">Only who and when reached Phean.</p>
      )}
      <p className="flex items-center gap-1 text-xs text-muted">
        <Sparkles className="size-3" aria-hidden />
        {message.fidelity === "summary" ? `Summary by ${agentName}` : `First words, by ${agentName}`}
      </p>
    </div>
  );
}

function Original({ message }: { message: Message }) {
  if (!message.sourceUrl) return null;
  return (
    <OutsideLink href={message.sourceUrl} className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-ink link [&_svg]:size-3">
      Original
    </OutsideLink>
  );
}

function Reason({ message }: { message: Message }) {
  if (!message.reason || message.direction === "out") return null;
  return <p className="mt-1 text-xs text-muted">Why it surfaced: {message.reason}</p>;
}

/** Texting: bubbles, the person's own on the right, newest at the foot. */
function ChatLayout({ messages, agentName, focusId }: { messages: Message[]; agentName: string; focusId: string | null }) {
  return (
    <ol className="space-y-3" aria-label="Messages">
      {messages.map((message) => {
        const mine = message.direction === "out";
        return (
          <li key={message.id} id={message.id} data-message={message.id} data-focused={message.id} tabIndex={-1} data-selected={message.id === focusId || undefined} className={cx("flex", mine ? "justify-end" : "justify-start")}>
            <div className="max-w-[85%] sm:max-w-[70%]">
              {!mine && <p className="mb-0.5 px-1 text-xs font-semibold text-ink-2">{message.senderName || message.senderHandle}</p>}
              <div
                className={cx(
                  "rounded-lg px-3 py-2",
                  mine ? "bg-accent-tint" : "bg-fill",
                  message.id === focusId && "outline-2 outline-offset-2 outline-focus",
                )}
              >
                <MessageText message={message} agentName={agentName} />
                <AttachmentLine attachments={message.attachments} />
              </div>
              <p className={cx("mt-0.5 flex gap-2 px-1", mine && "justify-end")}>
                <SentAt at={message.sentAt} />
                <Original message={message} />
              </p>
              <Reason message={message} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** A subject without its "Re:" and "Fwd:" prefixes, so a reply's subject shows only when it changed. */
function baseSubject(subject: string): string {
  return subject.replace(/^((re|fwd?|aw|sv)\s*:\s*)+/i, "").trim().toLowerCase();
}

/** Email: one card per message, oldest first, with who it went to and its subject where it changed. */
function MailLayout({ messages, agentName, focusId, title }: { messages: Message[]; agentName: string; focusId: string | null; title: string }) {
  return (
    <ol className="space-y-3" aria-label="Messages">
      {messages.map((message) => (
        <li
          key={message.id}
          id={message.id}
          data-message={message.id} data-focused={message.id} tabIndex={-1}
          data-selected={message.id === focusId || undefined}
          className={cx("surface rounded-lg border border-rule px-4 py-3", message.id === focusId && "outline-2 outline-offset-2 outline-focus")}
        >
          <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <p className="min-w-0 text-sm">
              <span className="font-semibold text-ink">{message.direction === "out" ? "You" : message.senderName || message.senderHandle}</span>
              {message.senderName && message.senderHandle && message.direction === "in" && <span className="ml-1.5 text-xs text-muted wrap-anywhere">{message.senderHandle}</span>}
            </p>
            <span className="flex items-center gap-2">
              <SentAt at={message.sentAt} />
              <Original message={message} />
            </span>
          </header>
          {(message.recipients.length > 0 || message.cc.length > 0) && (
            <p className="mt-0.5 text-xs text-muted wrap-anywhere">
              {message.recipients.length > 0 && <>To {message.recipients.join(", ")}</>}
              {message.cc.length > 0 && <> · Cc {message.cc.join(", ")}</>}
            </p>
          )}
          {message.subject && baseSubject(message.subject) !== baseSubject(title) && <p className="mt-1 text-sm font-semibold text-ink-2">{message.subject}</p>}
          <div className="mt-2">
            <MessageText message={message} agentName={agentName} />
          </div>
          <AttachmentLine attachments={message.attachments} />
          <Reason message={message} />
        </li>
      ))}
    </ol>
  );
}

/** A channel or forum: each root post with its replies indented under it. */
function ThreadLayout({ messages, agentName, focusId }: { messages: Message[]; agentName: string; focusId: string | null }) {
  const refs = new Set(messages.map((message) => message.externalRef));
  const roots = messages.filter((message) => !message.parentRef || !refs.has(message.parentRef));
  const repliesTo = (ref: string) => messages.filter((message) => message.parentRef === ref);
  const Post = ({ message, reply }: { message: Message; reply?: boolean }) => (
    <article
      id={message.id}
      data-message={message.id} data-focused={message.id} tabIndex={-1}
      data-selected={message.id === focusId || undefined}
      className={cx("rounded-lg px-3 py-2", reply ? "" : "bg-fill/50", message.id === focusId && "outline-2 outline-offset-2 outline-focus")}
    >
      <header className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-sm font-semibold text-ink">{message.direction === "out" ? "You" : message.senderName || message.senderHandle}</span>
        <SentAt at={message.sentAt} />
        <Original message={message} />
      </header>
      <div className="mt-1">
        <MessageText message={message} agentName={agentName} />
      </div>
      <AttachmentLine attachments={message.attachments} />
      <Reason message={message} />
    </article>
  );
  return (
    <ol className="space-y-4" aria-label="Posts">
      {roots.map((root) => {
        const replies = repliesTo(root.externalRef);
        return (
          <li key={root.id}>
            <Post message={root} />
            {replies.length > 0 && (
              <ol className="mt-2 ml-4 space-y-2 border-l-2 border-rule pl-3" aria-label={`${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}>
                {replies.map((reply) => (
                  <li key={reply.id}>
                    <Post message={reply} reply />
                  </li>
                ))}
              </ol>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A conversation's messages in the layout that fits its kind: chat, mail or thread. */
export function ConversationMessages({ layout, messages, agentName, focusId, title }: { layout: ConversationLayout; messages: Message[]; agentName: string; focusId: string | null; title: string }) {
  if (layout === "mail") return <MailLayout messages={messages} agentName={agentName} focusId={focusId} title={title} />;
  if (layout === "thread") return <ThreadLayout messages={messages} agentName={agentName} focusId={focusId} />;
  return <ChatLayout messages={messages} agentName={agentName} focusId={focusId} />;
}

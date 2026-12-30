import { Inbox, Link2, Paperclip } from "lucide-react";
import Link from "next/link";

import { CONVERSATION_STATE_META, FEED_FILTER_LABELS, FEED_FILTERS, type FeedFilter } from "@/lib/comms";
import { cx } from "@/lib/cx";
import { timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { FeedConversation } from "@/server/domain/comms";

import { Badge, MetaBadge } from "../ui/badge";
import { ChipRail } from "../ui/chip-rail";
import { SEGMENTED, segment } from "../ui/segmented";
import { EmptyState } from "../ui/stat";
import { ChannelMark } from "./channel-mark";

export interface FeedQuery {
  show: FeedFilter;
  account?: string;
  q?: string;
}

/** The query a feed link keeps, so moving between conversations keeps the filter, account and search. */
export function feedQuery({ show, account, q }: FeedQuery) {
  return { show: show === "open" ? undefined : show, account, q };
}

/** The pills across the top of the feed; FYI conversations are under Open, and `?show=fyi` still works. */
const PILLS = FEED_FILTERS.filter((key) => key !== "fyi");

/** The filters across the top of the feed, held in `?show=`. */
export function FeedFilters({ slug, query }: { slug: string; query: FeedQuery }) {
  return (
    <ChipRail label="Show" selected={query.show} className="-mx-1 px-1">
      <div className={cx(SEGMENTED, "w-max")}>
        {PILLS.map((key) => (
          <Link
            key={key}
            href={routes.messages(slug, feedQuery({ ...query, show: key }))}
            aria-current={key === query.show ? "page" : undefined}
            className={cx(segment(key === query.show), "whitespace-nowrap")}
          >
            {FEED_FILTER_LABELS[key]}
          </Link>
        ))}
      </div>
    </ChipRail>
  );
}

/**
 * The live feed: one row per conversation, newest first, with its channel, who spoke last, a line of
 * it, and where it stands. The open conversation is marked with `aria-current` and `data-selected`.
 */
export function ConversationFeed({ slug, conversations, query, selectedId }: { slug: string; conversations: FeedConversation[]; query: FeedQuery; selectedId?: string }) {
  if (conversations.length === 0) {
    return (
      <EmptyState icon={<Inbox />} title={query.q ? "No conversations match" : query.show === "open" ? "Nothing open" : "Nothing here"}>
        {query.show === "open" && !query.q
          ? "Comms agents report what matters from your email, texts, WhatsApp and Slack here. Low priority and done conversations sit under their own filters."
          : "Try another filter, or All."}
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-rule" aria-label="Conversations">
      {conversations.map((conversation) => {
        const selected = conversation.id === selectedId;
        const title = conversation.title || conversation.lastSender || "Untitled conversation";
        return (
          <li key={conversation.id} data-conversation={conversation.id} data-selected={selected || undefined}>
            <Link
              href={routes.conversation(slug, conversation.id, feedQuery(query))}
              aria-current={selected ? "page" : undefined}
              className={cx(
                "flex gap-3 px-4 py-3 transition-colors duration-(--dur-micro) hover:bg-fill",
                selected && "bg-accent-tint/60 shadow-[inset_3px_0_0_var(--color-accent)]",
              )}
            >
              <ChannelMark channel={conversation.channel} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2">
                  <span className={cx("min-w-0 flex-1 truncate text-sm text-ink", conversation.state === "needs_you" ? "font-semibold" : "font-normal")}>{title}</span>
                  <time dateTime={new Date(conversation.lastMessageAt).toISOString()} className="shrink-0 text-xs text-muted">
                    {timeAgo(conversation.lastMessageAt)}
                  </time>
                </p>
                {conversation.lastPreview && (
                  <p className="mt-0.5 line-clamp-2 text-xs text-ink-2 wrap-anywhere">
                    {conversation.title && conversation.lastSender ? <span className="font-semibold">{conversation.lastSender}: </span> : null}
                    {conversation.lastPreview}
                  </p>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  {conversation.state !== "fyi" && <MetaBadge meta={CONVERSATION_STATE_META} value={conversation.state} />}
                  {conversation.urgent && <Badge tone="danger">Urgent</Badge>}
                  {conversation.lowPriority && conversation.state !== "done" && <Badge>Low priority</Badge>}
                  <span className="max-w-48 truncate">{conversation.accountLabel}</span>
                  {conversation.messageCount > 1 && <span>{conversation.messageCount} messages</span>}
                  {conversation.linkCount > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <Link2 className="size-3" aria-hidden />
                      {conversation.linkCount}
                      <span className="sr-only"> linked</span>
                    </span>
                  )}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** A count of attachments for a message row; their bytes stay at the source. */
export function AttachmentLine({ attachments }: { attachments: { name: string }[] }) {
  if (!attachments.length) return null;
  return (
    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <Paperclip className="size-3" aria-hidden />
      {attachments.map((file) => (
        <span key={file.name} className="max-w-56 truncate rounded-full bg-fill px-2 py-0.5 text-ink-2">
          {file.name}
        </span>
      ))}
    </p>
  );
}

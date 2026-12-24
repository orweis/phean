import { Inbox } from "lucide-react";

import { CONVERSATION_FILTER_LABELS, CONVERSATION_FILTERS, type ConversationFilter } from "@/lib/agent-messaging";
import { cx } from "@/lib/cx";
import { pluralize, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { ConversationParty, ConversationSummary } from "@/server/domain/agent-messaging";

import { TrackedLink } from "../tracked-link";
import { Badge } from "../ui/badge";
import { ChipRail } from "../ui/chip-rail";
import { SEGMENTED, segment } from "../ui/segmented";
import { EmptyState } from "../ui/stat";

export interface ConversationQuery {
  show: ConversationFilter;
  party?: string;
  q?: string;
}

/** The query a link in the view keeps, so moving between conversations keeps the filter, party and search. */
export function conversationQuery({ show, party, q }: ConversationQuery) {
  return { show: show === "all" ? undefined : show, party, q };
}

/** The pills across the top of the list, held in `?show=`; Held carries how many wait for review. */
export function ConversationFilters({ slug, query, held }: { slug: string; query: ConversationQuery; held: number }) {
  return (
    <ChipRail label="Show" selected={query.show} className="-mx-1 px-1">
      <div className={cx(SEGMENTED, "w-max")}>
        {CONVERSATION_FILTERS.map((key) => (
          <TrackedLink
            key={key}
            href={routes.agentConversations(slug, conversationQuery({ ...query, show: key }))}
            aria-current={key === query.show ? "page" : undefined}
            className={cx(segment(key === query.show), "whitespace-nowrap")}
            analytics={{ event: "agent_conversations_filter", params: { filter: key } }}
          >
            {CONVERSATION_FILTER_LABELS[key]}
            {key === "review" && held > 0 && (
              <span className="ml-1.5 rounded-full bg-signal px-1.5 text-xs text-on-signal tabular-nums" aria-label={`${held} waiting for review`}>
                {held}
              </span>
            )}
          </TrackedLink>
        ))}
      </div>
    </ChipRail>
  );
}

/** Two parties as people read them: "Inbox sweeper and Calendar planner". */
export function pairTitle(parties: readonly ConversationParty[]): string {
  return parties.map((party) => party.name).join(" and ");
}

/**
 * The list: one row per pair that talked, the most recent first, with who said what last, how many
 * messages, and whether a guest is in it or something waits for review. The open pair is marked
 * with `aria-current` and `data-selected`.
 */
export function AgentConversationFeed({ slug, conversations, query, selected }: { slug: string; conversations: ConversationSummary[]; query: ConversationQuery; selected?: string }) {
  if (conversations.length === 0) {
    const filtered = query.show !== "all" || query.party || query.q;
    return (
      <EmptyState icon={<Inbox />} title={filtered ? "No conversations match" : "No messages yet"}>
        {filtered
          ? "Try another filter, or All."
          : "When your agents write to each other with send_agent_message, or a guest agent writes in, the conversation shows up here."}
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-rule" aria-label="Conversations">
      {conversations.map((conversation) => {
        const isSelected = conversation.pair === selected;
        const withGuest = conversation.parties.some((party) => party.kind === "guest");
        return (
          <li key={conversation.pair} data-pair={conversation.pair} data-selected={isSelected || undefined}>
            <TrackedLink
              href={`${routes.agentConversations(slug, { ...conversationQuery(query), pair: conversation.pair })}#conversation`}
              scroll={false}
              aria-current={isSelected ? "page" : undefined}
              className={cx(
                "block px-4 py-3 transition-colors duration-(--dur-micro) hover:bg-fill",
                isSelected && "bg-accent-tint/60 shadow-[inset_3px_0_0_var(--color-accent)]",
              )}
              analytics={{ event: "agent_conversation_open", params: { with_guest: withGuest } }}
            >
              <p className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{pairTitle(conversation.parties)}</span>
                <time dateTime={conversation.lastAt.toISOString()} className="shrink-0 text-xs text-muted">
                  {timeAgo(conversation.lastAt)}
                </time>
              </p>
              <p className="mt-0.5 line-clamp-2 text-xs text-ink-2 wrap-anywhere">
                <span className="font-semibold">{conversation.last.fromName}: </span>
                {conversation.last.subject && <span className="text-ink">{conversation.last.subject} · </span>}
                {conversation.last.preview}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                {withGuest && <Badge tone="info">Guest</Badge>}
                {conversation.held > 0 && <Badge tone="warning">{conversation.held} held</Badge>}
                {conversation.refused > 0 && <Badge tone="danger">{conversation.refused} refused</Badge>}
                <span>{pluralize(conversation.total, "message")}</span>
              </p>
            </TrackedLink>
          </li>
        );
      })}
    </ul>
  );
}

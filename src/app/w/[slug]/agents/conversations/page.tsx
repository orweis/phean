import { Bot, ChevronLeft, ChevronRight, MessagesSquare, Network, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AgentsTabs } from "@/components/agent-messaging/agents-tabs";
import { AgentConversationFeed, ConversationFilters, conversationQuery, type ConversationQuery } from "@/components/agent-messaging/conversation-feed";
import { ConversationLog } from "@/components/agent-messaging/conversation-log";
import { PageHeader } from "@/components/page-header";
import { QueryFilter } from "@/components/query-filter";
import { SearchForm } from "@/components/search-form";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/stat";
import { CONVERSATION_FILTERS, isPartyRef, partiesOfPair } from "@/lib/agent-messaging";
import { isOneOf } from "@/lib/domain";
import { cx } from "@/lib/cx";
import { pluralize } from "@/lib/format";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { getMessagingSettings, getPairConversation, listAgentConversations, type ConversationParty } from "@/server/domain/agent-messaging";
import { can } from "@/server/domain/policy";

export const metadata: Metadata = { title: "Agent conversations" };

/**
 * Every conversation between agents, the workspace's own and guests alike, as an inbox: the pairs
 * that talked on the left (filters, a party, a search), and the open pair's whole log on the right,
 * with how the classifier read each guest message and, for people who review guests, Release and
 * Reject on what it held. On phones the list is the page and a conversation replaces it.
 */
export default async function AgentConversationsPage({ params, searchParams }: PageProps<"/w/[slug]/agents/conversations">) {
  const { slug } = await params;
  const raw = await searchParams;
  const { ctx } = await requireWorkspace(slug);
  const rawShow = queryParam(raw.show);
  const rawParty = queryParam(raw.party);
  const query: ConversationQuery = {
    show: isOneOf(CONVERSATION_FILTERS, rawShow) ? rawShow : "all",
    party: isPartyRef(rawParty) ? rawParty : undefined,
    q: queryParam(raw.q)?.trim() || undefined,
  };
  const pairParam = queryParam(raw.pair);
  const pair = pairParam && partiesOfPair(pairParam) ? pairParam : null;
  const canRead = can(ctx.actor, "message:read_all");
  const canReview = can(ctx.actor, "guest:review");

  const header = (
    <PageHeader
      title="Agents"
      description="Agents write to each other directly, and guest agents from outside write to the agents they were invited to. Every message is logged here for the workspace's people."
    />
  );
  if (!canRead) {
    return (
      <>
        {header}
        <AgentsTabs slug={slug} current="conversations" />
        <Card>
          <EmptyState icon={<MessagesSquare />} title="Only owners, admins and members read agents' messages" />
        </Card>
      </>
    );
  }

  const [list, conversation, settings] = await Promise.all([
    listAgentConversations(ctx, { show: query.show, party: query.party, q: query.q }),
    pair ? getPairConversation(ctx, { pair }) : null,
    getMessagingSettings(ctx, {}),
  ]);
  const topicLabels = new Map(settings.topicCatalog.map((topic) => [topic.key, topic.label]));
  const kept = conversationQuery(query);

  return (
    <>
      {header}
      <AgentsTabs slug={slug} current="conversations" held={canReview ? list.held : 0} />
      <div className="grid gap-5 lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]">
        <Card className={cx("self-start", pair && "max-lg:hidden")}>
          <div className="space-y-3 border-b border-rule px-4 py-3">
            <ConversationFilters slug={slug} query={query} held={canReview ? list.held : 0} />
            <SearchForm
              action={routes.agentConversations(slug)}
              defaultValue={query.q}
              keep={{ show: kept.show, party: query.party }}
              placeholder="Search agents' messages…"
              label="Search agents' messages"
              placement="page"
            />
            {list.everyone.length > 2 && (
              <Suspense fallback={null}>
                <QueryFilter name="party" label="With" description="Show one agent's or guest's conversations" analytics={{ event: "agent_conversations_filter", params: { filter: "party" } }}>
                  <option value="">Everyone</option>
                  {list.everyone.map((party) => (
                    <option key={party.ref} value={party.ref}>
                      {party.name}
                      {party.kind === "guest" ? " (guest)" : ""}
                    </option>
                  ))}
                </QueryFilter>
              </Suspense>
            )}
            <p className="text-xs text-muted">Messages are kept {pluralize(list.retentionDays, "day")}.</p>
          </div>
          <AgentConversationFeed slug={slug} conversations={list.conversations} query={query} selected={pair ?? undefined} />
        </Card>

        <div className="min-w-0">
          {conversation && pair ? (
            <>
              <Link href={routes.agentConversations(slug, kept)} className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-accent-ink link lg:hidden">
                <ChevronLeft className="size-3.5" aria-hidden />
                Conversations
              </Link>
              <Card id="conversation" className="min-w-0 self-start">
                <header className="flex flex-wrap items-start justify-between gap-3 border-b border-rule px-5 py-4">
                  <div className="min-w-0">
                    <h2 className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-lg font-bold text-ink">
                      {conversation.parties.map((party, index) => (
                        <span key={party.ref} className="contents">
                          {index > 0 && <span className="text-sm font-normal text-muted">and</span>}
                          <PartyChip slug={slug} party={party} />
                        </span>
                      ))}
                    </h2>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      {conversation.parties
                        .filter((party) => party.detail)
                        .map((party) => (
                          <span key={party.ref}>
                            {party.name}: {party.detail}
                          </span>
                        ))}
                      <span>{pluralize(conversation.messages.length, "message")}</span>
                    </p>
                  </div>
                  <ButtonLink href={routes.agentNetwork(slug, { pair })} variant="ghost" size="sm">
                    <Network aria-hidden />
                    In the network
                  </ButtonLink>
                </header>
                <div className="px-4 py-4 sm:px-5">
                  {conversation.messages.length === 0 ? (
                    <EmptyState icon={<MessagesSquare />} title="No messages kept">
                      They may be older than the workspace keeps.
                    </EmptyState>
                  ) : (
                    <ConversationLog parties={conversation.parties} messages={conversation.messages} topicLabels={topicLabels} review={canReview ? { slug } : undefined} />
                  )}
                </div>
              </Card>
            </>
          ) : (
            <Card className="max-lg:hidden">
              <EmptyState icon={<MessagesSquare />} title="Pick a conversation">
                It opens here: every message between the two, oldest first, with how Phean&apos;s classifier read each guest message. Held ones can be released or rejected right in the log.
              </EmptyState>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

/** One side of the conversation as a button to its profile: an agent's, or a guest's with its dashed ring. */
function PartyChip({ slug, party }: { slug: string; party: ConversationParty }) {
  const guest = party.kind === "guest";
  return (
    <Link
      href={routes.agentProfile(slug, party.ref.slice(2))}
      className={cx(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-base font-semibold text-ink transition-colors duration-(--dur-micro) hover:bg-fill",
        guest ? "border-dashed border-ink-2" : "border-rule",
      )}
    >
      {guest ? <ShieldCheck className="size-4 shrink-0 text-muted" aria-hidden /> : <Bot className="size-4 shrink-0 text-muted" aria-hidden />}
      <span className="truncate">{party.name}</span>
      {guest && <span className="text-xs font-normal text-muted">(guest)</span>}
      <ChevronRight className="size-3.5 shrink-0 text-faint" aria-hidden />
    </Link>
  );
}

import { Bot, Settings2 } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { accountLine, FEED_FILTERS, type FeedFilter } from "@/lib/comms";
import { cx } from "@/lib/cx";
import { pluralize } from "@/lib/format";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { listCommsAccounts, listConversations } from "@/server/domain/comms";
import { can } from "@/server/domain/policy";

import { PageHeader } from "../page-header";
import { QueryFilter } from "../query-filter";
import { SearchForm } from "../search-form";
import { ButtonLink } from "../ui/button";
import { Card } from "../ui/card";
import { AccountRequest } from "./accounts";
import { ConversationFeed, FeedFilters, type FeedQuery } from "./feed";

type SearchParams = Record<string, string | string[] | undefined>;

/** The feed's filter, account and search from the page's query. */
export function feedQueryOf(params: SearchParams): FeedQuery {
  const show = queryParam(params.show);
  return { show: FEED_FILTERS.includes(show as FeedFilter) ? (show as FeedFilter) : "open", account: queryParam(params.account), q: queryParam(params.q) };
}

/**
 * The Messages page's frame: the feed on the left (filters, account, search), and on the right the
 * open conversation, or a prompt to pick one. On phones the feed is the page and a conversation
 * replaces it. Accounts waiting to be allowed sit above both.
 */
export async function MessagesShell({ slug, params, selectedId, children }: { slug: string; params: SearchParams; selectedId?: string; children: ReactNode }) {
  const { ctx } = await requireWorkspace(slug);
  const query = feedQueryOf(params);
  const [accounts, conversations] = await Promise.all([
    listCommsAccounts(ctx, {}),
    listConversations(ctx, { filter: query.show, accountId: query.account, query: query.q, limit: 100 }),
  ]);
  const waiting = accounts.filter((account) => account.status === "proposed" && account.canDecide);
  const live = accounts.filter((account) => account.status === "active" || account.status === "paused");

  return (
    <>
      {/* On phones an open conversation is the page, so the inbox's own header steps aside. */}
      {selectedId && <h1 className="sr-only lg:hidden">Messages</h1>}
      <div className={cx(selectedId && "max-lg:hidden")}>
        <PageHeader
          title="Messages"
          description="Your email, texts, WhatsApp and Slack, as comms agents report them: what needs you first, each conversation laid out like its own app, linked to the tasks and decisions it became. Agents read and send with their own access; Phean never sends."
          actions={
            <>
              {can(ctx.actor, "message:read_all") && (
                <ButtonLink href={routes.agentConversations(slug)} variant="ghost" size="sm">
                  <Bot aria-hidden />
                  Agents&apos; conversations
                </ButtonLink>
              )}
              {can(ctx.actor, "comms:read") && (
                <ButtonLink href={routes.messagesSettings(slug)} variant="ghost" size="sm">
                  <Settings2 aria-hidden />
                  Accounts and filter
                </ButtonLink>
              )}
            </>
          }
        />
        {waiting.length > 0 && !selectedId && (
          <Card className="mb-5">
            <div className="border-b border-rule px-5 py-3 max-lg:hidden">
              <h2 className="text-sm font-semibold text-ink">{pluralize(waiting.length, "account")} waiting for you</h2>
            </div>
            {/* On a phone the form would push the inbox off the first screen, so it waits on its own page. */}
            <Link href={routes.messagesSettings(slug)} className="flex min-h-11 items-center justify-between gap-3 px-5 py-2.5 text-sm font-semibold text-ink lg:hidden">
              <span>{pluralize(waiting.length, "account")} waiting for you</span>
              <span className="text-xs text-accent-ink">Review</span>
            </Link>
            <ul className="divide-y divide-rule max-lg:hidden">
              {waiting.map((account) => (
                <AccountRequest key={account.id} slug={slug} account={account} />
              ))}
            </ul>
          </Card>
        )}
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]">
        <Card className={cx("self-start", selectedId && "max-lg:hidden")}>
          <div className="space-y-3 border-b border-rule px-4 py-3">
            <FeedFilters slug={slug} query={query} />
            <SearchForm action={routes.messages(slug)} defaultValue={query.q} keep={{ show: query.show === "open" ? undefined : query.show, account: query.account }} placeholder="Search messages…" label="Search messages" />
            {live.length > 1 && (
              <Suspense fallback={null}>
                <QueryFilter name="account" label="Account" description="Show one account" analytics={{ event: "messages_filter", params: { filter: "account" } }}>
                  <option value="">All accounts</option>
                  {live.map((account) => (
                    <option key={account.id} value={account.id}>
                      {accountLine(account)}
                    </option>
                  ))}
                </QueryFilter>
              </Suspense>
            )}
          </div>
          <ConversationFeed slug={slug} conversations={conversations} query={query} selectedId={selectedId} />
        </Card>
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}

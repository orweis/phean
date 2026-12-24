import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import { ChannelMark } from "@/components/messages/channel-mark";
import { ConversationMoves, ConversationPane, ConversationStanding } from "@/components/messages/conversation-pane";
import { ConversationMessages } from "@/components/messages/conversation-view";
import { feedQuery } from "@/components/messages/feed";
import { feedQueryOf, MessagesShell } from "@/components/messages/messages-shell";
import { Card } from "@/components/ui/card";
import { FocusOnLoad } from "@/components/ui/focus-on-load";
import { routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { getConversation } from "@/server/domain/comms";
import { can } from "@/server/domain/policy";
import { orNotFound } from "@/server/web";

const loadConversation = cache(async (slug: string, id: string) => {
  const { ctx } = await requireWorkspace(slug);
  const ref = id.startsWith("ms_") ? { messageId: id } : { conversationId: id };
  return { detail: await orNotFound(getConversation(ctx, ref)), canDecide: can(ctx.actor, "comms:decide") };
});

export async function generateMetadata({ params }: PageProps<"/w/[slug]/messages/[id]">): Promise<Metadata> {
  const { slug, id } = await params;
  const { conversation } = (await loadConversation(slug, id)).detail;
  return { title: conversation.title || conversation.lastSender || "Conversation" };
}

/**
 * One conversation beside the feed, in the layout of its kind, with what the agent made of it and
 * what it is linked to. Opened by its id, or by one of its messages, which it brings into view.
 */
export default async function ConversationPage({ params, searchParams }: PageProps<"/w/[slug]/messages/[id]">) {
  const { slug, id } = await params;
  const query = await searchParams;
  const { detail, canDecide } = await loadConversation(slug, id);
  const { conversation, account } = detail;
  const title = conversation.title || conversation.lastSender || "Untitled conversation";
  return (
    <MessagesShell slug={slug} params={query} selectedId={conversation.id}>
      <Link href={routes.messages(slug, feedQuery(feedQueryOf(query)))} className="-mt-3 inline-flex items-center gap-1 py-3 pr-4 text-xs font-semibold text-accent-ink link lg:hidden">
        <ChevronLeft className="size-3.5" aria-hidden />
        Messages
      </Link>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <Card className="min-w-0 self-start">
          <header className="flex items-start gap-2.5 border-b border-rule px-5 py-4">
            <ChannelMark channel={account.channel} className="mt-1" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-ink wrap-anywhere">{title}</h2>
              {conversation.participants.length > 0 && <p className="text-xs text-muted wrap-anywhere">With {conversation.participants.join(", ")}</p>}
              {/* Below the wide layout the pane follows the messages, so the moves lead here instead of a thread away. */}
              <div className="mt-2.5 space-y-2.5 xl:hidden">
                <ConversationStanding detail={detail} />
                {canDecide && <ConversationMoves slug={slug} detail={detail} />}
              </div>
            </div>
          </header>
          <div className="px-4 py-4 sm:px-5">
            <ConversationMessages layout={conversation.layout} messages={detail.messages} agentName={account.agentName} focusId={detail.focusMessageId} title={conversation.title} />
          </div>
        </Card>
        <Card className="self-start px-4 py-4">
          <ConversationPane slug={slug} detail={detail} canDecide={canDecide} />
        </Card>
      </div>
      {detail.focusMessageId && <FocusOnLoad id={detail.focusMessageId} />}
    </MessagesShell>
  );
}

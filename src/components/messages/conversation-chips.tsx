import Link from "next/link";

import { routes } from "@/lib/routes";

import { ChannelMark } from "./channel-mark";

interface LinkedConversation {
  id: string;
  messageId: string;
  relation: "created_from" | "about" | "related";
  title: string;
  lastSender: string;
  channel: string;
}

/**
 * The conversations a task (or goal, or memory) came from or is about, each opening at the message
 * it was linked from, so a person jumps from the work to the message and back.
 */
export function ConversationChips({ slug, conversations }: { slug: string; conversations: LinkedConversation[] }) {
  return (
    <ul className="space-y-1.5">
      {conversations.map((conversation) => (
        <li key={`${conversation.id}-${conversation.messageId}`} className="flex items-center gap-2 text-sm">
          <ChannelMark channel={conversation.channel} />
          <Link href={routes.conversation(slug, conversation.messageId || conversation.id)} className="min-w-0 truncate text-ink link">
            {conversation.title || conversation.lastSender || "Conversation"}
          </Link>
          <span className="shrink-0 text-xs text-muted">{conversation.relation === "created_from" ? "came from it" : conversation.relation === "about" ? "about it" : "related"}</span>
        </li>
      ))}
    </ul>
  );
}

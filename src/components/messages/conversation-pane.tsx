import { BellOff, Check, CornerUpLeft, Hourglass, Link2 } from "lucide-react";
import Link from "next/link";

import { updateConversationAction } from "@/app/w/[slug]/actions";
import { ACCOUNT_STATUS_META, channelInfo, CONVERSATION_STATE_META, FIDELITY_META, LAYOUT_META, type ConversationState } from "@/lib/comms";
import { timeAgo } from "@/lib/format";
import { pathOf } from "@/lib/links";
import { routes } from "@/lib/routes";
import type { ConversationDetail } from "@/server/domain/comms";

import { OutsideLink } from "../agent-sessions";
import { ActionButton } from "../ui/action-button";
import { Badge, MetaBadge } from "../ui/badge";
import { CopyLinkButton } from "../ui/copy-link-button";

const LINK_LABELS = { task: "Task", goal: "Project", memory: "Memory", document: "Document", conversation: "Conversation" } as const;
const RELATION_LABELS = { created_from: "Came from this", about: "About this", related: "Related" } as const;

/** The state moves a person makes on a conversation, with the state each one undoes back to. */
const MOVES: { state: ConversationState; label: string; icon: typeof Check }[] = [
  { state: "done", label: "Done", icon: Check },
  { state: "needs_you", label: "Needs me", icon: CornerUpLeft },
  { state: "waiting_on_them", label: "Waiting on them", icon: Hourglass },
  { state: "muted", label: "Mute", icon: BellOff },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-rule pt-3">
      <h3 className="mb-1.5 text-xs font-semibold text-ink-2">{title}</h3>
      {children}
    </section>
  );
}

/** Where a conversation stands: whose move it is, and how pressing. */
export function ConversationStanding({ detail: { conversation } }: { detail: ConversationDetail }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <MetaBadge meta={CONVERSATION_STATE_META} value={conversation.state} />
      {conversation.urgent && <Badge tone="danger">Urgent</Badge>}
      {conversation.lowPriority && <Badge>Low priority</Badge>}
    </div>
  );
}

/** The moves a person makes on a conversation: beside it on a wide screen, above its messages on a narrow one. */
export function ConversationMoves({ slug, detail: { conversation } }: { slug: string; detail: ConversationDetail }) {
  const title = conversation.title || conversation.lastSender || "Untitled conversation";
  return (
    <div className="flex flex-wrap gap-1.5">
      {MOVES.filter((move) => move.state !== conversation.state).map(({ state, label, icon: Icon }) => (
        <ActionButton
          key={state}
          action={updateConversationAction}
          workspace={slug}
          fields={{ conversationId: conversation.id, state }}
          notice={`“${title}” is now ${CONVERSATION_STATE_META[state].label.toLowerCase()}`}
          undo={{ action: updateConversationAction, fields: { conversationId: conversation.id, state: conversation.state } }}
          analytics={{ event: "conversation_state", params: { state } }}
          size="sm"
          variant={state === "done" ? "tinted" : "secondary"}
        >
          <Icon aria-hidden />
          {label}
        </ActionButton>
      ))}
    </div>
  );
}

/**
 * Beside a conversation: what the agent made of it, where it stands with the person's moves, what in
 * Phean it is linked to (tasks it became, decisions, memories) to jump to and back, and the account
 * it came through with how fresh it is.
 */
export function ConversationPane({ slug, detail, canDecide }: { slug: string; detail: ConversationDetail; canDecide: boolean }) {
  const { conversation, account, links } = detail;
  const sourceUrl = conversation.sourceUrl || detail.messages.findLast((message) => message.sourceUrl)?.sourceUrl;
  return (
    <aside aria-label="About this conversation" className="space-y-3 text-sm">
      <div className="max-xl:hidden">
        <ConversationStanding detail={detail} />
      </div>

      {conversation.summary && <p className="text-ink-2">{conversation.summary}</p>}

      {canDecide && (
        <div className="max-xl:hidden">
          <ConversationMoves slug={slug} detail={detail} />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {sourceUrl && (
          <OutsideLink
            href={sourceUrl}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-ink link [&_svg]:size-3.5"
            analytics={{ event: "message_original_open", params: { layout: conversation.layout } }}
          >
            Open in {channelInfo(account.channel).label}
          </OutsideLink>
        )}
        <CopyLinkButton path={routes.conversation(slug, conversation.id)} subject="link to this conversation" />
      </div>

      <Section title="Linked in Phean">
        {links.length === 0 ? (
          <p className="text-xs text-muted">Nothing yet. When an agent turns a message into a task, a decision or a memory, it shows here and links back.</p>
        ) : (
          <ul className="space-y-1.5">
            {links.map((link) => {
              const path = pathOf(slug, link.targetId);
              return (
                <li key={link.id} className="flex items-start gap-1.5">
                  <Link2 className="mt-1 size-3 shrink-0 text-muted" aria-hidden />
                  <div className="min-w-0">
                    {path ? (
                      <Link href={path} className="text-ink link wrap-anywhere">
                        {link.title}
                      </Link>
                    ) : (
                      <span className="text-ink wrap-anywhere">{link.title}</span>
                    )}
                    <p className="text-xs text-muted">
                      {LINK_LABELS[link.targetType]} · {RELATION_LABELS[link.relation]} · {link.createdByName}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Account">
        <p className="text-ink wrap-anywhere">{account.label || account.handle}</p>
        <p className="mt-0.5 text-xs text-muted">
          {channelInfo(account.channel).label} · {LAYOUT_META[conversation.layout].label} · read by {account.agentName}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          <MetaBadge meta={ACCOUNT_STATUS_META} value={account.status} />
          {account.stale ? <Badge tone="warning">Behind</Badge> : null}
          <span>{account.lastSyncAt ? `Last sweep ${timeAgo(account.lastSyncAt)}` : "No sweep yet"}</span>
          <span>{FIDELITY_META[account.ingestMode].label}</span>
        </p>
      </Section>
    </aside>
  );
}

import { Bot, ChevronRight, CornerDownRight, MessagesSquare, Pencil, Plus, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, type ReactNode } from "react";

import { pairTitle } from "@/components/agent-messaging/conversation-feed";
import { Badge, MetaBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, Stat, StatStrip } from "@/components/ui/stat";
import { GUEST_STATE_META, type PartyRef } from "@/lib/agent-messaging";
import { cx } from "@/lib/cx";
import { ACCESS_LEVEL_META, AGENT_CONNECTION_META, AGENT_STATUS_META, agentAccessEnds, agentConnection, agentStatus, WEBHOOK_STATE_META, webhookState } from "@/lib/domain";
import { formatDay, pluralize, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { getMessagingSettings, listAgentConversations, listGuests, type ConversationSummary } from "@/server/domain/agent-messaging";
import { canRevoke, listAgents } from "@/server/domain/agents";
import { getAgentWorkload } from "@/server/domain/overview";
import { can } from "@/server/domain/policy";
import { listWebhooks } from "@/server/domain/webhooks";

/** The agent or guest an id names in this workspace, read through the same services as the Agents and Guests views. */
const loadProfile = cache(async (slug: string, id: string) => {
  const { ctx } = await requireWorkspace(slug);
  if (id.startsWith("gu_")) {
    const guest = (await listGuests(ctx, {})).find((row) => row.id === id);
    return guest ? { ctx, kind: "guest" as const, guest } : null;
  }
  const agents = await listAgents(ctx, {});
  const agent = agents.find((row) => row.id === id);
  return agent ? { ctx, kind: "agent" as const, agent, agents } : null;
});

export async function generateMetadata({ params }: PageProps<"/w/[slug]/agents/[id]">): Promise<Metadata> {
  const { slug, id } = await params;
  const profile = await loadProfile(slug, id);
  return { title: profile ? (profile.kind === "agent" ? profile.agent.name : profile.guest.name) : "Agent" };
}

/** A label and its value, in the profile's details list. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="min-w-0 text-sm text-ink-2 wrap-anywhere">{children}</dd>
    </div>
  );
}

/** The conversations one party is in, newest first, each leading to its log on the Conversations view. */
function Conversations({ slug, me, conversations }: { slug: string; me: PartyRef; conversations: ConversationSummary[] | null }) {
  if (!conversations) {
    return <EmptyState icon={<MessagesSquare />} title="Only owners, admins and members read agents' messages" />;
  }
  if (conversations.length === 0) {
    return (
      <EmptyState icon={<MessagesSquare />} title="No messages kept">
        It has not written to another agent, or been written to, in what the workspace keeps.
      </EmptyState>
    );
  }
  return (
    <ul className="divide-y divide-rule" aria-label="Its conversations">
      {conversations.map((conversation) => {
        const other = conversation.parties.find((party) => party.ref !== me) ?? conversation.parties[1];
        return (
          <li key={conversation.pair}>
            <Link href={`${routes.agentConversations(slug, { pair: conversation.pair })}#conversation`} className="flex gap-3 px-5 py-3 transition-colors duration-(--dur-micro) hover:bg-fill">
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                    With {other.name}
                    <span className="sr-only"> ({pairTitle(conversation.parties)})</span>
                  </span>
                  <time dateTime={conversation.lastAt.toISOString()} className="shrink-0 text-xs text-muted">
                    {timeAgo(conversation.lastAt)}
                  </time>
                </p>
                <p className="mt-0.5 line-clamp-1 text-xs text-ink-2 wrap-anywhere">
                  <span className="font-semibold">{conversation.last.fromName}: </span>
                  {conversation.last.preview}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  {other.kind === "guest" && <Badge tone="info">Guest</Badge>}
                  {conversation.held > 0 && <Badge tone="warning">{conversation.held} held</Badge>}
                  {conversation.refused > 0 && <Badge tone="danger">{conversation.refused} refused</Badge>}
                  <span>{pluralize(conversation.total, "message")}</span>
                </p>
              </div>
              <ChevronRight className="mt-1 size-4 shrink-0 text-faint" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * One agent's profile, or one guest agent's: who it is and who it works for, where its access
 * stands, the work it holds, its sub-agents, and every conversation it is in. Reached from an
 * agent's name wherever the Agents section shows it.
 */
export default async function AgentProfilePage({ params }: PageProps<"/w/[slug]/agents/[id]">) {
  const { slug, id } = await params;
  const profile = await loadProfile(slug, id);
  if (!profile) notFound();
  const { ctx } = profile;
  const ref: PartyRef = profile.kind === "agent" ? `a:${id}` : `g:${id}`;
  const conversations = can(ctx.actor, "message:read_all") ? (await listAgentConversations(ctx, { party: ref })).conversations : null;
  const sent = conversations?.reduce((sum, conversation) => sum + conversation.total, 0) ?? 0;
  const lastTalked = conversations?.[0]?.lastAt;

  const breadcrumb = (
    <nav aria-label="Breadcrumb" className="mb-3 flex items-center gap-1 text-xs font-semibold text-muted">
      <Link href={profile.kind === "agent" ? routes.agents(slug) : routes.agentGuests(slug)} className="link">
        {profile.kind === "agent" ? "Agents" : "Guests"}
      </Link>
      <ChevronRight className="size-3.5" aria-hidden />
      <span className="text-ink-2" aria-current="page">
        {profile.kind === "agent" ? profile.agent.name : profile.guest.name}
      </span>
    </nav>
  );

  const talk = (
    <Card className="min-w-0">
      <CardHeader title="Conversations" description="Every agent and guest it wrote to or heard from, in what the workspace keeps. Open one to read it." divided={Boolean(conversations?.length)} />
      <Conversations slug={slug} me={ref} conversations={conversations} />
    </Card>
  );

  if (profile.kind === "guest") {
    const { guest } = profile;
    const topicLabels = new Map((await getMessagingSettings(ctx, {})).topicCatalog.map((topic) => [topic.key, topic.label]));
    return (
      <>
        {breadcrumb}
        <header className="mb-6 flex flex-wrap items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full border border-dashed border-ink-2 bg-fill text-ink-2">
            <ShieldCheck className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 basis-64">
            <h1 className="text-2xl font-bold tracking-display text-ink wrap-anywhere">{guest.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
              <Badge tone="info">Guest agent</Badge>
              <MetaBadge meta={GUEST_STATE_META} value={guest.status} />
              <span>for {guest.humanName}</span>
            </p>
            {guest.about && <p className="mt-2 max-w-2xl text-sm text-ink-2 wrap-anywhere">{guest.about}</p>}
          </div>
          <ButtonLink href={routes.agentGuests(slug, { focus: guest.id })} variant="ghost" size="sm">
            Manage on Guests
          </ButtonLink>
        </header>
        <StatStrip className="mb-5 sm:grid-cols-3">
          <Stat label="Messages kept" value={guest.messageCount} />
          <Stat label="Held for review" value={guest.heldCount} tone={guest.heldCount ? "warning" : undefined} href={guest.heldCount ? routes.agentConversations(slug, { show: "review", party: ref }) : undefined} />
          <Stat label="Last seen" value={guest.lastSeenAt ? timeAgo(guest.lastSeenAt) : "Never"} />
        </StatStrip>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card className="min-w-0 self-start">
            <CardHeader title="Who it is" description="What it declared when it joined, and what its invite allows." divided />
            <dl className="divide-y divide-rule">
              <Detail label="Works for">
                {guest.humanName}
                {guest.humanContact && <span className="block text-muted">{guest.humanContact}</span>}
              </Detail>
              <Detail label="Here to">{guest.intent}</Detail>
              <Detail label="May write to">
                {guest.agentIds.length === 0
                  ? "No agents"
                  : guest.agentIds.map((agentId, index) => (
                      <span key={agentId}>
                        {index > 0 && ", "}
                        <Link href={routes.agentProfile(slug, agentId)} className="font-semibold text-ink link">
                          {guest.agentNames[index]}
                        </Link>
                      </span>
                    ))}
              </Detail>
              <Detail label="Topics">{guest.topics.includes("*") ? "Any topic" : guest.topics.map((topic) => topicLabels.get(topic) ?? topic.replaceAll("_", " ")).join(", ") || "None"}</Detail>
              <Detail label="Invited by">{guest.invitedByName}</Detail>
              <Detail label="Joined">{formatDay(guest.createdAt)}</Detail>
              {guest.linkedTenantId && <Detail label="Connected through">Its own Phean workspace: messages are carried between the two.</Detail>}
              {guest.revokedAt && <Detail label="Revoked">{formatDay(guest.revokedAt)}</Detail>}
            </dl>
          </Card>
          {talk}
        </div>
      </>
    );
  }

  const { agent, agents } = profile;
  const [workload, hooks] = await Promise.all([getAgentWorkload(ctx, {}), listWebhooks(ctx, {})]);
  const parent = agent.parentAgentId ? agents.find((row) => row.id === agent.parentAgentId) : undefined;
  const children = agents.filter((row) => row.parentAgentId === agent.id && !row.archivedAt);
  const endsAt = agentAccessEnds({ accessExpiresAt: agent.accessEndsAt }, parent ? { accessExpiresAt: parent.accessEndsAt } : undefined);
  const status = agentStatus({ ...agent, accessExpiresAt: endsAt });
  const load = workload.find((row) => row.agent.id === agent.id);
  const hook = hooks.find((row) => row.agentId === agent.id);
  const canSetWebhook = status !== "revoked" && canRevoke(ctx.actor, agent, parent);

  return (
    <>
      {breadcrumb}
      <header className="mb-6 flex flex-wrap items-start gap-4">
        <span role="img" aria-label="Agent" className="grid size-12 shrink-0 place-items-center rounded-md bg-fill text-ink-2 ring-1 ring-rule ring-inset">
          <Bot className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-2xl font-bold tracking-display text-ink wrap-anywhere">{agent.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
            <MetaBadge meta={AGENT_STATUS_META} value={status} />
            <MetaBadge meta={ACCESS_LEVEL_META} value={agent.level} />
            <span>{AGENT_CONNECTION_META[agentConnection(agent)].label}</span>
            {parent && (
              <span>
                sub-agent of{" "}
                <Link href={routes.agentProfile(slug, parent.id)} className="font-semibold text-ink link">
                  {parent.name}
                </Link>
              </span>
            )}
          </p>
          {agent.purpose && <p className="mt-2 max-w-2xl text-sm text-ink-2 wrap-anywhere">{agent.purpose}</p>}
        </div>
        <ButtonLink href={routes.agents(slug, { focus: agent.id })} variant="ghost" size="sm">
          Show on Agents
        </ButtonLink>
      </header>
      <StatStrip className="mb-5 grid-cols-2 sm:grid-cols-4">
        <Stat label="Holding" value={load?.claimed ?? 0} hint="open tasks it claimed" href={routes.board(slug, { view: "table", agent: agent.id })} />
        <Stat label="Done" value={load?.completedLast7Days ?? 0} hint="in the last 7 days" />
        <Stat label="Messages kept" value={conversations ? sent : "–"} hint={lastTalked ? `last ${timeAgo(lastTalked)}` : undefined} />
        <Stat label="Last seen" value={agent.lastSeenAt ? timeAgo(agent.lastSeenAt) : "Never"} />
      </StatStrip>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          <Card className="min-w-0">
            <CardHeader title="Access" description="How it connects and how long it may act, by the same rule every request is held to." divided />
            <dl className="divide-y divide-rule">
              <Detail label="Level">{ACCESS_LEVEL_META[agent.level].label}</Detail>
              <Detail label="Connects with">
                {agent.sharesParentKey ? `${parent?.name ?? "Its parent"}'s key, naming itself` : AGENT_CONNECTION_META[agentConnection(agent)].label}
                {!agent.sharesParentKey && agent.tokenPrefix && <span className="block font-mono text-xs text-muted">{agent.tokenPrefix}…</span>}
              </Detail>
              <Detail label="Access ends">
                {agent.revokedAt ? `Revoked ${formatDay(agent.revokedAt)}` : endsAt ? `${formatDay(endsAt)} (${timeAgo(endsAt)})` : "No end date"}
              </Detail>
              <Detail label="Connected">{formatDay(agent.createdAt)}</Detail>
              <Detail label="Webhook">
                {hook ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <MetaBadge meta={WEBHOOK_STATE_META} value={webhookState(hook)} />
                    <span className="font-mono text-xs">{new URL(hook.url).host}</span>
                  </span>
                ) : (
                  <span className="block">None</span>
                )}
                {canSetWebhook && (
                  <Link href={routes.agentWebhook(slug, agent.id)} className="mt-1 flex w-fit items-center gap-1 text-xs font-semibold text-accent-ink link">
                    {hook ? <Pencil className="size-3.5" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
                    {hook ? "Edit webhook" : "Add webhook"}
                  </Link>
                )}
              </Detail>
            </dl>
          </Card>
          {children.length > 0 && (
            <Card className="min-w-0">
              <CardHeader title="Sub-agents" description={`${pluralize(children.length, "agent")} it runs. Each lapses with it and never has more access.`} divided />
              <ul className="divide-y divide-rule" aria-label="Sub-agents">
                {children.map((child) => {
                  const childStatus = agentStatus({ ...child, accessExpiresAt: agentAccessEnds({ accessExpiresAt: child.accessEndsAt }, { accessExpiresAt: agent.accessEndsAt }) });
                  return (
                    <li key={child.id}>
                      <Link href={routes.agentProfile(slug, child.id)} className={cx("flex items-center gap-2.5 px-5 py-2.5 transition-colors duration-(--dur-micro) hover:bg-fill")}>
                        <CornerDownRight className="size-3.5 shrink-0 text-faint" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{child.name}</span>
                        <MetaBadge meta={AGENT_STATUS_META} value={childStatus} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
        {talk}
      </div>
    </>
  );
}

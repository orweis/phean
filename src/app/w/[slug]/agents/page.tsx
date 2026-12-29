import { Archive, ArchiveRestore, CornerDownRight, KeyRound, Mail, Pencil, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { archiveAgentAction, archiveRevokedAgentsAction, revokeAgentAction, unarchiveAgentAction } from "@/app/w/[slug]/actions";
import { AgentsTabs } from "@/components/agent-messaging/agents-tabs";
import { ConnectAgentForm, SignInSetup } from "@/components/connect-agent-form";
import { ConnectAgentSection } from "@/components/connect-agent-section";
import { PageHeader } from "@/components/page-header";
import { ActionButton } from "@/components/ui/action-button";
import { ActorAvatar } from "@/components/ui/avatar";
import { Badge, MetaBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Popover } from "@/components/ui/popover";
import { FocusOnLoad } from "@/components/ui/focus-on-load";
import { ScrollX } from "@/components/ui/scroll-x";
import { EmptyState } from "@/components/ui/stat";
import { PINNED_CELL, TH } from "@/components/ui/table";
import { cx } from "@/lib/cx";
import {
  ACCESS_LEVEL_META,
  AGENT_EMAIL_STATE_META,
  agentEmailState,
  AGENT_CONNECTION_META,
  AGENT_STATUS_META,
  agentConnection,
  agentStatus,
  WEBHOOK_STATE_META,
  webhookState,
  type AgentStatus,
} from "@/lib/domain";
import { formatDay, pluralize, timeAgo } from "@/lib/format";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { mcpResourceUrl } from "@/server/config";
import { canRevoke, listAgents, type ListedAgent } from "@/server/domain/agents";
import { listEmails, type AgentEmail } from "@/server/domain/agent-emails";
import { getAgentWorkload } from "@/server/domain/overview";
import { can } from "@/server/domain/policy";
import { listHeldMessages } from "@/server/domain/agent-messaging";
import { listWebhooks, type Webhook } from "@/server/domain/webhooks";
import { absoluteUrl } from "@/server/web";

export const metadata: Metadata = { title: "Agents" };

const TD = "px-3 py-3 text-xs whitespace-nowrap text-muted";

/** What a connected agent gets. */
function WhatAgentsGet() {
  return (
    <div>
      <p className="text-xs font-semibold text-ink-2">What agents get</p>
      <ul className="mt-1.5 list-disc space-y-1.5 pl-4 text-xs text-ink-2 marker:text-faint">
        <li>An operating guide and prompts for syncing, scanning sources, and triage.</li>
        <li>Tools to capture, claim, and complete tasks, and to propose and plan goals.</li>
        <li>Shared memory, so one agent&apos;s findings are every agent&apos;s context.</li>
        <li>Mermaid views of the goal tree, board, and timeline.</li>
        <li>A webhook or an email address each, so a bot hears about your decisions and changes to the work it follows as they happen.</li>
      </ul>
      <p className="mt-3 text-xs text-muted">
        Read agents only look. Write agents also do the work. Admin agents also manage other agents. Only people approve, complete, or abandon goals.
      </p>
    </div>
  );
}

export default async function AgentsPage({ params, searchParams }: PageProps<"/w/[slug]/agents">) {
  const query = await searchParams;
  const focus = queryParam(query.focus);
  const { slug } = await params;
  const { ctx } = await requireWorkspace(slug);
  const [agents, workload, keyUrl, hooks, emails] = await Promise.all([
    listAgents(ctx, {}),
    getAgentWorkload(ctx, {}),
    // A fixed key has no audience: the database checks it on whatever host this deployment answers, so the
    // one the person is using works. OAuth tokens are bound to the configured address, so sign-in uses that.
    absoluteUrl(routes.mcp(slug)),
    listWebhooks(ctx, {}),
    listEmails(ctx, {}),
  ]);
  const held = can(ctx.actor, "guest:review") ? (await listHeldMessages(ctx, {})).length : 0;
  const signInUrl = mcpResourceUrl(slug);
  const loadById = new Map(workload.map((load) => [load.agent.id, load]));
  const hookByAgent = new Map(hooks.map((hook) => [hook.agentId, hook]));
  const emailByAgent = new Map(emails.map((email) => [email.agentId, email]));
  const canConnect = can(ctx.actor, "agent:connect");
  const canIssueKey = can(ctx.actor, "agent:issue_key");
  // Sub-agents sit right under the agent they work for.
  // Archiving is housekeeping for revoked agents, held to the same permission as revoking others' agents.
  const canManage = can(ctx.actor, "agent:manage");
  const byId = new Map(agents.map((agent) => [agent.id, agent]));
  // A link to one agent (from a pipeline's line) lands on its row, in whichever view lists it.
  const focused = focus ? byId.get(focus) : undefined;
  const showArchived = query.archived === "1" || Boolean(focused?.archivedAt);
  // Archived (revoked, filed away) agents have their own view; the list shows the rest.
  const listed = agents.filter((agent) => Boolean(agent.archivedAt) === showArchived);
  const listedIds = new Set(listed.map((agent) => agent.id));
  const archivedCount = agents.length - agents.filter((agent) => !agent.archivedAt).length;
  const revokedListed = listed.filter((agent) => agent.revokedAt).length;
  const children = new Map<string, ListedAgent[]>();
  for (const agent of listed) if (agent.parentAgentId) children.set(agent.parentAgentId, [...(children.get(agent.parentAgentId) ?? []), agent]);
  // A sub-agent whose parent is not in this view stands on its own row.
  const ordered = listed
    .filter((agent) => !agent.parentAgentId || !listedIds.has(agent.parentAgentId))
    .flatMap((agent) => [agent, ...(agent.parentAgentId ? [] : (children.get(agent.id) ?? []))]);
  const parents = agents.filter((agent) => !agent.parentAgentId && !agent.revokedAt).map(({ id, name }) => ({ id, name }));

  // The server's standing: a sub-agent lapses with its parent and never has more access than it, and an
  // approver who left or was demoted shows here exactly as every request is told.
  const rows = ordered.map((agent) => {
    const parent = agent.parentAgentId ? byId.get(agent.parentAgentId) : undefined;
    const endsAt = agent.accessEndsAt;
    const status = agentStatus({ ...agent, accessExpiresAt: endsAt });
    return {
      agent,
      parent,
      endsAt,
      endsWithParent: !!parent && endsAt !== null && endsAt.getTime() === parent.accessExpiresAt?.getTime() && endsAt.getTime() !== agent.accessExpiresAt?.getTime(),
      level: agent.level,
      status,
      // Drawn under its parent only when the parent is in this view too.
      nested: !!parent && listedIds.has(parent.id),
      // By the rule the revoke itself is held to; revoking a parent takes its sub-agents with it.
      revocable: status !== "revoked" && canRevoke(ctx.actor, agent, parent),
      // Only revoked agents are archived, and back again.
      archivable: canManage && status === "revoked" && !agent.archivedAt,
      unarchivable: canManage && !!agent.archivedAt,
    };
  });
  // Who may revoke an agent may also set up its webhook and email address (`configureWebhook` and `configureEmail` hold to the same rule).
  const hasActions = rows.some((row) => row.revocable || row.archivable || row.unarchivable);

  return (
    <>
      <PageHeader
        title="Agents"
        description="Every agent connected to this workspace shares its goals, tasks, and memory. Each is approved on its own, so its work is attributed and it can be cut off on its own. Agents can run sub-agents of their own, listed under them."
      />
      <AgentsTabs slug={slug} current="agents" held={held} />

      {/* The connect card leads only until the first agent is connected; then it folds to a bar and the agents lead. */}
      <ConnectAgentSection
        collapsed={agents.length > 0}
        title={canConnect ? "Connect an agent" : "How agents connect"}
        description={
          canConnect
            ? "Add Phean to your MCP client with just the URL. When the agent first connects, you approve it in your browser."
            : "A workspace member approves each agent in their browser when it first connects."
        }
        action={
          canIssueKey && (
            <Popover
              variant="ghost"
              icon={<KeyRound aria-hidden />}
              label={<span className="max-sm:sr-only">Key for a bot</span>}
              triggerClassName="max-sm:px-2"
              title="Fixed key for an unattended bot"
              className="sm:w-xl"
            >
              <ConnectAgentForm slug={slug} mcpUrl={keyUrl} parents={parents} />
            </Popover>
          )
        }
      >
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <SignInSetup slug={slug} mcpUrl={signInUrl} />
          </div>
          <div className="min-w-0 lg:border-l lg:border-rule lg:pl-6">
            <WhatAgentsGet />
          </div>
        </div>
      </ConnectAgentSection>

      <Card className="min-w-0">
        <CardHeader
          title={showArchived ? "Archived agents" : "Connected agents"}
          description={
            showArchived
              ? "Revoked agents filed away. Their past work keeps their name; unarchive one to list it again."
              : "Holding counts open tasks an agent has claimed; done counts the last 7 days."
          }
          action={
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canManage && !showArchived && revokedListed > 0 && (
                <ActionButton
                  action={archiveRevokedAgentsAction}
                  fields={{}}
                  workspace={slug}
                  confirm={`Archive ${pluralize(revokedListed, "revoked agent")}? They leave this list; the Archived view keeps them.`}
                  closeOnSuccess
                  size="sm"
                  variant="ghost"
                >
                  <Archive aria-hidden />
                  Archive revoked
                </ActionButton>
              )}
              {showArchived ? (
                <Link href={routes.agents(slug)} className="text-xs font-semibold text-accent-ink link whitespace-nowrap">
                  Back to agents
                </Link>
              ) : (
                archivedCount > 0 && (
                  <Link href={`${routes.agents(slug)}?archived=1`} className="text-xs font-semibold text-accent-ink link whitespace-nowrap">
                    Archived ({archivedCount})
                  </Link>
                )
              )}
            </div>
          }
        />
        {ordered.length === 0 && showArchived ? (
          <EmptyState icon={<Archive />} title="Nothing archived">
            Archive a revoked agent to file it away here.
          </EmptyState>
        ) : agents.length === 0 ? (
          <EmptyState art="spot-signal" title="No agents yet">
            Add Phean to your MCP client to connect your first agent.
          </EmptyState>
        ) : (
          <ScrollX>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule">
                  <th className={cx(TH, "pl-5 text-left", PINNED_CELL)}>Agent</th>
                  <th className={cx(TH, "text-left")}>Status</th>
                  <th className={cx(TH, "text-left")}>Access</th>
                  <th className={cx(TH, "text-left")}>Ends</th>
                  <th className={cx(TH, "text-right")}>Holding</th>
                  <th className={cx(TH, "text-right")}>Done</th>
                  <th className={cx(TH, "text-left max-sm:hidden")}>Hears by</th>
                  <th className={cx(TH, "text-left max-sm:hidden")}>Seen</th>
                  {hasActions && (
                    <th className="px-5 py-2.5">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {rows.map(({ agent, parent, nested, endsAt, endsWithParent, level, status, revocable, archivable, unarchivable }) => {
                  const load = loadById.get(agent.id);
                  const holding = load?.claimed ?? 0;
                  const running = (children.get(agent.id) ?? []).filter((child) => !child.revokedAt).length;
                  const hook = hookByAgent.get(agent.id);
                  const email = emailByAgent.get(agent.id);
                  return (
                    <tr
                      key={agent.id}
                      data-agent={agent.id}
                      data-parent={agent.parentAgentId ?? undefined}
                      data-focused={agent.id === focused?.id ? agent.id : undefined}
                      tabIndex={agent.id === focused?.id ? -1 : undefined}
                      aria-current={agent.id === focused?.id ? "true" : undefined}
                      className={cx(
                        "scroll-mt-2 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus data-focused:bg-accent-tint/30",
                        status === "revoked" && "text-muted",
                        nested && "bg-fill/40",
                      )}
                    >
                      <td className={cx("min-w-44 py-3 pr-3", nested ? "pl-10" : "pl-5", PINNED_CELL)}>
                        <div className="flex items-center gap-2.5">
                          {nested && <CornerDownRight className="size-3.5 shrink-0 text-faint" aria-hidden />}
                          <ActorAvatar type="agent" className="mt-0" />
                          <div className="min-w-0">
                            <p className={cx("font-semibold whitespace-nowrap", status !== "revoked" && "text-ink")}>
                              {agent.name}
                              {parent && <span className="sr-only">, sub-agent of {parent.name}</span>}
                            </p>
                            {agent.purpose && (
                              <p className="max-w-64 truncate text-xs text-ink-2" title={agent.purpose}>
                                {agent.purpose}
                              </p>
                            )}
                            {running > 0 && <p className="text-xs text-muted">Runs {pluralize(running, "sub-agent")}</p>}
                            {agent.sharesParentKey ? (
                              // Detected: it connects with its agent's credential and names itself, so it has none of its own.
                              <p className="text-xs whitespace-nowrap text-muted">Detected · shares {parent?.name}&apos;s key</p>
                            ) : (
                              agent.tokenPrefix && (
                                <p className="font-mono text-xs whitespace-nowrap text-muted max-sm:hidden" title={`Key starting ${agent.tokenPrefix}`}>
                                  {agent.tokenPrefix}…
                                </p>
                              )
                            )}
                            <p className="text-xs whitespace-nowrap text-muted sm:hidden">{agent.lastSeenAt ? `Seen ${timeAgo(agent.lastSeenAt)}` : "Never seen"}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <StatusCell slug={slug} agentId={agent.id} status={status} holding={holding} />
                      </td>
                      <td className="px-3 py-3 text-xs whitespace-nowrap">
                        <MetaBadge meta={ACCESS_LEVEL_META} value={level} />
                        <span className="mt-1 block text-muted">{AGENT_CONNECTION_META[agentConnection(agent)].label}</span>
                      </td>
                      <td className={TD}>
                        <AccessEnds endsAt={endsAt} revokedAt={agent.revokedAt} status={status} />
                        {endsWithParent && parent && <span className="block">with {parent.name}</span>}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-ink">{holding}</td>
                      <td className="px-3 py-3 text-right font-semibold text-ink">{load?.completedLast7Days ?? 0}</td>
                      <td className="px-3 py-3 text-xs max-sm:hidden">
                        <div className="space-y-2">
                          {(hook || !email) && <WebhookCell hook={hook} />}
                          {email && <EmailCell email={email} />}
                        </div>
                      </td>
                      <td className={cx(TD, "max-sm:hidden")}>
                        {agent.lastSeenAt ? `Seen ${timeAgo(agent.lastSeenAt)}` : "Never seen"}
                        <span className="block">connected {timeAgo(agent.createdAt)}</span>
                      </td>
                      {hasActions && (
                        <td className="px-5 py-3 text-right">
                          <div className="flex justify-end gap-1.5">
                            {revocable && (
                              <ButtonLink href={routes.agentWebhook(slug, agent.id)} size="sm" variant="ghost">
                                {hook ? <Pencil aria-hidden /> : <Plus aria-hidden />}
                                {hook ? "Edit webhook" : "Add webhook"}
                                <span className="sr-only"> for {agent.name}</span>
                              </ButtonLink>
                            )}
                            {revocable && (
                              <ButtonLink href={routes.agentEmail(slug, agent.id)} size="sm" variant="ghost">
                                <Mail aria-hidden />
                                {email ? "Edit email" : "Add email"}
                                <span className="sr-only"> for {agent.name}</span>
                              </ButtonLink>
                            )}
                            {archivable && (
                              <ActionButton
                                action={archiveAgentAction}
                                workspace={slug}
                                fields={{ agentId: agent.id }}
                                notice={`Archived ${agent.name}`}
                                undo={{ action: unarchiveAgentAction, fields: { agentId: agent.id }, done: `${agent.name} is back on the list.` }}
                                exits
                                size="sm"
                                variant="ghost"
                              >
                                <Archive aria-hidden />
                                Archive
                              </ActionButton>
                            )}
                            {unarchivable && (
                              <ActionButton
                                action={unarchiveAgentAction}
                                workspace={slug}
                                fields={{ agentId: agent.id }}
                                notice={`Put ${agent.name} back on the list`}
                                exits
                                size="sm"
                                variant="ghost"
                              >
                                <ArchiveRestore aria-hidden />
                                Unarchive
                              </ActionButton>
                            )}
                            {revocable && (
                              <ActionButton
                                action={revokeAgentAction}
                                workspace={slug}
                                fields={{ agentId: agent.id }}
                                analytics={{ event: "agent_revoke", params: { is_subagent: Boolean(agent.parentAgentId) } }}
                                confirm={
                                  running > 0
                                    ? `Revoke ${agent.name} and its ${pluralize(running, "sub-agent")}? They lose access immediately; their past work stays.`
                                    : `Revoke ${agent.name}? It loses access immediately; its past work stays.`
                                }
                                size="sm"
                                variant="danger"
                              >
                                Revoke
                              </ActionButton>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollX>
        )}
        {focused && <FocusOnLoad id={focused.id} />}
      </Card>
    </>
  );
}

function StatusCell({ slug, agentId, status, holding }: { slug: string; agentId: string; status: AgentStatus; holding: number }) {
  if (status !== "idle" || holding === 0) return <MetaBadge meta={AGENT_STATUS_META} value={status} />;
  // An idle agent sitting on work is the case a person needs to notice: show it, and lead to that work.
  return (
    <Link href={routes.board(slug, { agent: agentId })} className="rounded-full">
      <Badge tone="warning">Idle · holding {holding}</Badge>
      <span className="sr-only">: see the {pluralize(holding, "task")} it holds</span>
    </Link>
  );
}

/** When access ends: a fixed key has no end; an approval lasts until its date unless renewed. */
function AccessEnds({ endsAt, revokedAt, status }: { endsAt: Date | null; revokedAt: Date | null; status: AgentStatus }) {
  if (revokedAt) return <>Revoked {formatDay(revokedAt)}</>;
  if (!endsAt) return <>No end date</>;
  if (status === "expired") return <>Ended {formatDay(endsAt)}</>;
  return (
    <>
      Ends {formatDay(endsAt)}
      <span className="block">{timeAgo(endsAt)}</span>
    </>
  );
}

/** Which address an agent's events are emailed to and how that is doing. */
function EmailCell({ email }: { email: AgentEmail }) {
  const state = agentEmailState(email);
  const problem = email.disabledReason ?? email.lastError;
  return (
    <div className="space-y-1" title={problem ?? undefined}>
      <MetaBadge meta={AGENT_EMAIL_STATE_META} value={state} />
      <p className="max-w-56 truncate text-muted">{email.address}</p>
      {state !== "active" && problem && <p className="max-w-56 truncate text-muted">{problem}</p>}
    </div>
  );
}

/** Where an agent's webhook points and how it is doing; the last error shows on hover. */
function WebhookCell({ hook }: { hook: Webhook | undefined }) {
  if (!hook) return <span className="text-muted">None</span>;
  const state = webhookState(hook);
  const problem = hook.disabledReason ?? hook.lastError;
  return (
    <div className="space-y-1" title={problem ?? undefined}>
      <MetaBadge meta={WEBHOOK_STATE_META} value={state} />
      <p className="font-mono text-muted">{new URL(hook.url).host}</p>
      {state === "setup" ? (
        <p className="max-w-56 truncate text-muted">Needs {hook.missingHeaderNames.join(", ")}</p>
      ) : (
        state !== "active" && problem && <p className="max-w-56 truncate text-muted">{problem}</p>
      )}
    </div>
  );
}

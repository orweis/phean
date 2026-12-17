import { MessagesSquare, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { AgentsTabs } from "@/components/agent-messaging/agents-tabs";
import { ConversationLog } from "@/components/agent-messaging/conversation-log";
import { describeNetwork, NetworkDiagram, NetworkLegend } from "@/components/agent-messaging/network-diagram";
import { PageHeader } from "@/components/page-header";
import { TrackedLink } from "@/components/tracked-link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ScrollX } from "@/components/ui/scroll-x";
import { SEGMENTED, segment } from "@/components/ui/segmented";
import { EmptyState } from "@/components/ui/stat";
import { PINNED_CELL, TH } from "@/components/ui/table";
import { isOneOf } from "@/lib/domain";
import { NETWORK_WINDOW_META, NETWORK_WINDOWS, partiesOfPair, type NetworkWindow } from "@/lib/agent-messaging";
import { perActiveDay, recencyOf, RECENCY_META } from "@/lib/agent-network";
import { cx } from "@/lib/cx";
import { pluralize, timeAgo } from "@/lib/format";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { getAgentNetwork, getPairConversation, listHeldMessages } from "@/server/domain/agent-messaging";
import { can } from "@/server/domain/policy";

export const metadata: Metadata = { title: "Agent network" };

const TD = "px-3 py-2.5 text-xs whitespace-nowrap text-ink-2";

/**
 * Who talks to whom: every agent and guest, the lines between them weighted by how much they talk
 * and faded by how long ago, a table of the pairs that says the same in words, and, with a pair
 * open, its whole conversation.
 */
export default async function AgentNetworkPage({ params, searchParams }: PageProps<"/w/[slug]/agents/network">) {
  const { slug } = await params;
  const query = await searchParams;
  const { ctx } = await requireWorkspace(slug);
  const rawDays = queryParam(query.days);
  const days: NetworkWindow = isOneOf(NETWORK_WINDOWS, rawDays) ? rawDays : "14";
  const pairParam = queryParam(query.pair);
  const pair = pairParam && partiesOfPair(pairParam) ? pairParam : null;
  const canRead = can(ctx.actor, "message:read_all");
  const [network, conversation, held] = canRead
    ? await Promise.all([getAgentNetwork(ctx, { days: Number(days) }), pair ? getPairConversation(ctx, { pair }) : null, can(ctx.actor, "guest:review") ? listHeldMessages(ctx, {}) : []])
    : [null, null, []];
  const now = new Date();
  const names = new Map(network?.nodes.map((node) => [node.ref, node]) ?? []);
  const hrefOf = (key: string) => routes.agentNetwork(slug, { pair: key, ...(days !== "14" && { days }) });

  return (
    <>
      <PageHeader
        title="Agents"
        description="Agents write to each other directly, and guest agents from outside write to the agents they were invited to. Every message is logged here for the workspace's people."
      />
      <AgentsTabs slug={slug} current="network" held={held.length} />
      {!network ? (
        <Card>
          <EmptyState icon={<MessagesSquare />} title="Only owners, admins and members read agents' messages" />
        </Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title="Who talks to whom"
              description={`A line between two agents means they messaged each other in the last ${NETWORK_WINDOW_META[days].label}. Click one to read their conversation. Messages are kept ${pluralize(network.retentionDays, "day")}.`}
              action={
                <div className={SEGMENTED} role="group" aria-label="Time window">
                  {NETWORK_WINDOWS.map((window) => (
                    <TrackedLink
                      key={window}
                      href={routes.agentNetwork(slug, { ...(pair && { pair }), ...(window !== "14" && { days: window }) })}
                      aria-current={window === days ? "true" : undefined}
                      className={segment(window === days)}
                      analytics={{ event: "agent_network_window", params: { days: window } }}
                    >
                      {window === "1" ? "24h" : `${window}d`}
                    </TrackedLink>
                  ))}
                </div>
              }
            />
            <CardBody className="space-y-4">
              {network.nodes.length === 0 ? (
                <EmptyState icon={<MessagesSquare />} title="No agents yet">
                  Connect agents on the Agents tab. Once they write to each other with send_agent_message, their lines appear here.
                </EmptyState>
              ) : (
                <>
                  <p className="text-xs text-muted" data-network-summary>
                    {describeNetwork(
                      network.nodes.filter((node) => node.kind === "agent").length,
                      network.nodes.filter((node) => node.kind === "guest").length,
                      network.edges.length,
                      network.total,
                    )}
                  </p>
                  <NetworkDiagram nodes={network.nodes} edges={network.edges} selected={pair} hrefOf={hrefOf} now={now} />
                  <NetworkLegend />
                </>
              )}
            </CardBody>
          </Card>

          {conversation && pair && (
            <Card id="conversation">
              <CardHeader
                title={`${conversation.parties[0]!.name} and ${conversation.parties[1]!.name}`}
                description="Every message between them that the workspace still keeps, oldest first. A guest's messages show how Phean's classifier read them."
                action={
                  <div className="flex items-center gap-3">
                    <Link href={routes.agentConversations(slug, { pair })} className="inline-flex items-center gap-1 text-xs font-semibold text-accent-ink link">
                      <MessagesSquare className="size-3.5" aria-hidden />
                      Open in Conversations
                    </Link>
                    <Link href={routes.agentNetwork(slug, days !== "14" ? { days } : undefined)} scroll={false} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-2 link">
                      <X className="size-3.5" aria-hidden />
                      Close
                    </Link>
                  </div>
                }
              />
              <CardBody>
                {conversation.messages.length === 0 ? (
                  <EmptyState icon={<MessagesSquare />} title="No messages kept">
                    They may be older than the workspace keeps.
                  </EmptyState>
                ) : (
                  <ConversationLog parties={conversation.parties} messages={conversation.messages} />
                )}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title="Pairs" description="The network in words: each pair that talked, how much each way, on how many days, and when they last did." divided={network.edges.length > 0} />
            {network.edges.length === 0 ? (
              <EmptyState icon={<MessagesSquare />} title="Nobody talked yet">
                Agents write to each other with send_agent_message, and guests write in once invited. Their conversations appear here.
              </EmptyState>
            ) : (
              <ScrollX className="relative">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-rule">
                      <th scope="col" className={cx(TH, PINNED_CELL)}>
                        Between
                      </th>
                      <th scope="col" className={TH}>
                        Messages
                      </th>
                      <th scope="col" className={TH}>
                        Each way
                      </th>
                      <th scope="col" className={TH}>
                        How often
                      </th>
                      <th scope="col" className={TH}>
                        Last
                      </th>
                      <th scope="col" className={TH}>
                        Review
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {network.edges.map((edge) => {
                      const a = names.get(edge.a);
                      const b = names.get(edge.b);
                      const withGuest = a?.kind === "guest" || b?.kind === "guest";
                      return (
                        <tr key={edge.pair} data-selected={edge.pair === pair || undefined} aria-current={edge.pair === pair ? "true" : undefined} className="data-selected:bg-selection">
                          <td className={cx("px-3 py-2.5 text-xs", PINNED_CELL)}>
                            <TrackedLink
                              href={`${hrefOf(edge.pair)}#conversation`}
                              scroll={false}
                              className="font-semibold text-ink link"
                              analytics={{ event: "agent_pair_open", params: { with_guest: withGuest } }}
                            >
                              {a?.name ?? "?"} and {b?.name ?? "?"}
                            </TrackedLink>
                            {withGuest && <span className="ml-1.5 text-muted">(guest)</span>}
                          </td>
                          <td className={cx(TD, "figure text-ink")}>{edge.total}</td>
                          <td className={TD}>
                            {edge.aToB} from {a?.name ?? "?"}, {edge.bToA} from {b?.name ?? "?"}
                          </td>
                          <td className={TD}>
                            {pluralize(edge.activeDays, "day")}, {perActiveDay(edge.total, edge.activeDays)} a day
                          </td>
                          <td className={TD}>
                            <time dateTime={edge.lastAt.toISOString()}>{timeAgo(edge.lastAt)}</time>
                            <span className="sr-only"> ({RECENCY_META[recencyOf(edge.lastAt, now)].label})</span>
                          </td>
                          <td className={TD}>
                            {edge.held + edge.blocked === 0
                              ? "None"
                              : [edge.held && `${edge.held} held`, edge.blocked && `${edge.blocked} refused`].filter(Boolean).join(", ")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ScrollX>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

import { Archive, Target } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { queueAgents } from "@/components/queues/agent-choice";
import { OutlookBadge } from "@/components/queues/goal-record";
import { NewQueue } from "@/components/queues/new-queue";
import { ProposalActions } from "@/components/queues/proposal-actions";
import { Badge, MetaBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState, ProgressBar } from "@/components/ui/stat";
import { QUEUE_ITEM_STATE_META, QUEUE_STATUS_META, type QueueItemState } from "@/lib/domain";
import { pluralize, timeAgo } from "@/lib/format";
import { formatCost, formatTokens, QUEUE_BLOCK_LABEL } from "@/lib/queues";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { listAgents } from "@/server/domain/agents";
import { can } from "@/server/domain/policy";
import { listQueues, type QueueSummary } from "@/server/domain/queues";

export const metadata: Metadata = { title: "Goals" };

/** The states a row counts, in the order they matter at a glance; the rest is on the queue's own page. */
const COUNTED: readonly QueueItemState[] = ["stuck", "waiting", "working", "ready", "new", "blocked", "held"];

function QueueRow({ row, slug }: { row: QueueSummary; slug: string }) {
  const { queue, counts } = row;
  const shown = COUNTED.filter((state) => counts[state] > 0);
  return (
    <li data-queue={queue.id} className="grid gap-x-6 gap-y-2 px-5 py-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:items-center">
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <Link href={routes.queue(slug, queue.id)} className="text-sm font-semibold wrap-anywhere text-ink link">
            {queue.name}
          </Link>
          {queue.status !== "active" && <MetaBadge meta={QUEUE_STATUS_META} value={queue.status} />}
        </p>
        {queue.purpose && <p className="text-sm text-ink-2">{queue.purpose}</p>}
        {row.block && row.block !== "not_running" && <p className="text-xs font-semibold text-wait-ink">{QUEUE_BLOCK_LABEL[row.block]}.</p>}
        <p className="flex flex-wrap gap-x-3 text-xs text-muted">
          <span className={row.orchestratorLive ? undefined : "text-wait-ink"}>
            {row.orchestratorName ? `Planned by ${row.orchestratorName}${row.orchestratorLive ? "" : ", which is no longer connected"}` : "No orchestrator yet"}
          </span>
          <span>{pluralize(row.workers, "worker")}</span>
          {row.goals > 0 && <span>{pluralize(row.goals, "project")}</span>}
          {queue.lastPlannedAt && <span>Last planned {timeAgo(queue.lastPlannedAt)}</span>}
        </p>
      </div>
      <div className="space-y-1.5 md:text-right">
        {row.standing && (
          <div className="flex items-center gap-3">
            <OutlookBadge body={row.standing} />
            <ProgressBar value={row.standing.progress / 100} label={`${queue.name}: ${row.standing.progress}% done`} className="min-w-0 flex-1" />
            <span className="text-sm font-semibold text-ink">{row.standing.progress}%</span>
          </div>
        )}
        <p className="flex flex-wrap gap-1.5 md:justify-end">
          {shown.length ? (
            shown.map((state) => (
              <Badge key={state} tone={QUEUE_ITEM_STATE_META[state].tone}>
                {counts[state]} {QUEUE_ITEM_STATE_META[state].label.toLowerCase()}
              </Badge>
            ))
          ) : (
            <span className="text-xs text-muted">Nothing on it</span>
          )}
        </p>
        <p className="text-xs text-muted">
          {pluralize(counts.done, "task")} done this week · {formatTokens(row.today.tokens)} tokens{row.today.costMicros > 0 && `, ${formatCost(row.today.costMicros)}`} today
        </p>
      </div>
    </li>
  );
}

export default async function QueuesPage({ params, searchParams }: PageProps<"/w/[slug]/goals">) {
  const { slug } = await params;
  const archived = queryParam((await searchParams).show) === "archived";
  const { ctx } = await requireWorkspace(slug);
  const [rows, agents] = await Promise.all([listQueues(ctx, { archived }), listAgents(ctx, {})]);
  const proposals = rows.filter((row) => row.queue.status === "proposed");
  const queues = rows.filter((row) => row.queue.status !== "proposed");

  return (
    <>
      <PageHeader
        title={archived ? "Archived goals" : "Goals"}
        description="Goals: an orchestrating agent plans the tasks and projects on each one by your guidance, and hands them to its workers around the clock."
        actions={
          <>
            <ButtonLink href={routes.queues(slug, archived ? undefined : { show: "archived" })} variant="ghost" size="sm">
              {!archived && <Archive aria-hidden />}
              {archived ? "Current goals" : "Archived"}
            </ButtonLink>
            {!archived && can(ctx.actor, "queue:write") && <NewQueue slug={slug} agents={queueAgents(agents)} />}
          </>
        }
      />
      <div className="space-y-6">
        {proposals.length > 0 && (
          <Card tone="wait">
            <CardHeader tone="wait" title={`${pluralize(proposals.length, "goal")} proposed by agents`} description="A proposed goal does nothing until its owner, or a workspace owner or admin, starts it." />
            <CardBody className="py-1!">
              <ul className="divide-y divide-rule">
                {proposals.map(({ queue, orchestratorName, workers, canManage }) => (
                  <li key={queue.id} data-queue={queue.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                    <div className="min-w-0">
                      <Link href={routes.queue(slug, queue.id, { view: "settings" })} className="text-sm font-semibold wrap-anywhere text-ink link">
                        {queue.name}
                      </Link>
                      <p className="text-xs text-muted">
                        {queue.purpose && `${queue.purpose} · `}
                        {queue.createdByName}, {timeAgo(queue.createdAt)} · {orchestratorName ? `planned by ${orchestratorName}` : "no orchestrator"} · {pluralize(workers, "worker")}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-2">
                        <ProposalActions slug={slug} queue={queue} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        )}
        {(queues.length > 0 || proposals.length === 0) && (
          <Card>
            {queues.length === 0 ? (
              <EmptyState icon={<Target />} title={archived ? "No archived goals" : "No goals yet"}>
                {archived ? "A goal you archive is kept here with its history." : "Make one with New goal: write how work should be prioritized, pick the agent that plans it, and add the agents that do it."}
              </EmptyState>
            ) : (
              <ul className="divide-y divide-rule">
                {queues.map((row) => (
                  <QueueRow key={row.queue.id} row={row} slug={slug} />
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

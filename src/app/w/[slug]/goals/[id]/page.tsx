import { Archive, ChevronRight, Ellipsis, Pause, Play, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import { requestPlanAction, setQueueStatusAction } from "@/app/w/[slug]/actions";
import { queueAgents } from "@/components/queues/agent-choice";
import { GoalReviews } from "@/components/queues/goal-reviews";
import { ProposalActions } from "@/components/queues/proposal-actions";
import { QueuePlan } from "@/components/queues/queue-plan";
import { QueueSettings } from "@/components/queues/queue-settings";
import { QUEUE_TABS, QueueTabs } from "@/components/queues/queue-tabs";
import { QueueUsageView } from "@/components/queues/queue-usage";
import { ActionButton } from "@/components/ui/action-button";
import { MetaBadge } from "@/components/ui/badge";
import { CopyLinkButton } from "@/components/ui/copy-link-button";
import { Popover } from "@/components/ui/popover";
import { isOneOf, QUEUE_STATUS_META } from "@/lib/domain";
import { timeAgo } from "@/lib/format";
import { RECORD_KINDS } from "@/lib/goal-records";
import { QUEUE_BLOCK_LABEL } from "@/lib/queues";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { listAgents } from "@/server/domain/agents";
import { listGoals } from "@/server/domain/goals";
import { can } from "@/server/domain/policy";
import { listRecords, progressOver } from "@/server/domain/queue-records";
import { getQueue, listQueueEdits, queueUsage, type QueueView } from "@/server/domain/queues";
import { orNotFound } from "@/server/web";

const loadQueueView = cache(async (slug: string, queueId: string) => {
  const { ctx } = await requireWorkspace(slug);
  return orNotFound(getQueue(ctx, { queueId }));
});

export async function generateMetadata({ params }: PageProps<"/w/[slug]/goals/[id]">): Promise<Metadata> {
  const { slug, id } = await params;
  return { title: (await loadQueueView(slug, id)).queue.name };
}

/** Starting, pausing and archiving, and a fresh plan on demand. */
function QueueActions({ view, slug, canWrite }: { view: QueueView; slug: string; canWrite: boolean }) {
  const { queue, canManage } = view;
  const status = (to: "active" | "paused" | "archived") => ({
    action: setQueueStatusAction,
    workspace: slug,
    fields: { queueId: queue.id, status: to },
    analytics: { event: "queue_status", params: { status: to, was_proposal: false } } as const,
    closeOnSuccess: true,
    size: "menu" as const,
    variant: "ghost" as const,
  });
  if (queue.status === "proposed") return canManage && <ProposalActions slug={slug} queue={queue} />;
  return (
    <>
      {canWrite && queue.status === "active" && (view.orchestrator || view.backup) && (
        <ActionButton action={requestPlanAction} workspace={slug} fields={{ queueId: queue.id }} notice="Asked the orchestrator for a fresh plan" analytics={{ event: "queue_plan_now" }} size="sm" variant="secondary">
          <Sparkles aria-hidden />
          Plan now
        </ActionButton>
      )}
      <CopyLinkButton path={routes.queue(slug, queue.id)} subject="link to this goal" />
      {canManage && queue.status !== "archived" && (
        <Popover menu variant="ghost" label={<Ellipsis aria-hidden />} triggerLabel={`More actions for ${queue.name}`} triggerClassName="px-2">
          {queue.status === "active" ? (
            <ActionButton
              {...status("paused")}
              notice={`Paused “${queue.name}”: nothing more goes out`}
              undo={{ action: setQueueStatusAction, fields: { queueId: queue.id, status: "active" }, done: `“${queue.name}” is running again.`, analytics: status("active").analytics }}
            >
              <Pause aria-hidden />
              Pause
            </ActionButton>
          ) : (
            <ActionButton {...status("active")} notice={`“${queue.name}” is running again`}>
              <Play aria-hidden />
              Resume
            </ActionButton>
          )}
          <ActionButton {...status("archived")} confirm={`Archive “${queue.name}”? Everything comes off it and it cannot be brought back. Its tasks and projects stay in the workspace.`} notice={`Archived “${queue.name}”`}>
            <Archive aria-hidden />
            Archive
          </ActionButton>
        </Popover>
      )}
    </>
  );
}

export default async function QueuePage({ params, searchParams }: PageProps<"/w/[slug]/goals/[id]">) {
  const { slug, id } = await params;
  const query = await searchParams;
  const viewParam = queryParam(query.view);
  const tab = isOneOf(QUEUE_TABS, viewParam) ? viewParam : "plan";
  const days = queryParam(query.days) === "30" ? 30 : 7;
  const { ctx } = await requireWorkspace(slug);
  const view = await loadQueueView(slug, id);
  const { queue, block } = view;
  const kindParam = queryParam(query.kind);
  const kind = isOneOf(RECORD_KINDS, kindParam) ? kindParam : "status";
  const [goals, agents, usage, edits, records, history] = await Promise.all([
    tab === "plan" ? listGoals(ctx, {}) : [],
    tab === "settings" ? listAgents(ctx, {}) : [],
    tab === "usage" ? queueUsage(ctx, { queueId: id, days }) : null,
    tab === "settings" ? listQueueEdits(ctx, { queueId: id }) : [],
    tab === "reviews" ? listRecords(ctx, { queueId: id, kind, limit: 50 }) : [],
    tab === "reviews" && kind === "status" ? progressOver(ctx, { queueId: id }) : [],
  ]);
  const canWrite = can(ctx.actor, "queue:write");
  const chased = new Set(view.goals.map((goal) => goal.goalId));

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-3">
        <ol className="flex flex-wrap items-center gap-1 text-xs text-muted">
          <li>
            <Link href={routes.queues(slug)} className="hover:text-ink link">
              Goals
            </Link>
          </li>
          <li className="flex min-w-0 items-center gap-1">
            <ChevronRight className="size-3 text-faint" aria-hidden />
            <span aria-current="page" className="max-w-64 truncate text-ink-2">
              {queue.name}
            </span>
          </li>
        </ol>
      </nav>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-80">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="text-2xl font-bold wrap-anywhere text-ink">{queue.name}</h1>
            <MetaBadge meta={QUEUE_STATUS_META} value={queue.status} />
          </div>
          {queue.purpose && <p className="mt-1.5 max-w-3xl text-sm text-ink-2">{queue.purpose}</p>}
          <p className="mt-2 text-xs text-muted">
            {queue.lastPlannedAt ? `Last planned ${timeAgo(queue.lastPlannedAt)}` : "Not planned yet"} · {queue.status === "proposed" ? "proposed" : "made"} by {queue.createdByName} {timeAgo(queue.createdAt)}
          </p>
          {block && block !== "not_running" && <p className="mt-1 text-sm font-semibold text-wait-ink">{QUEUE_BLOCK_LABEL[block]}.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <QueueActions view={view} slug={slug} canWrite={canWrite} />
        </div>
      </div>

      <QueueTabs slug={slug} queueId={queue.id} tab={tab} />

      {tab === "plan" && <QueuePlan view={view} slug={slug} canWrite={canWrite} goals={goals.filter((goal) => goal.status === "active" && !chased.has(goal.id))} />}
      {tab === "reviews" && <GoalReviews view={view} slug={slug} canWrite={canWrite} kind={kind} records={records} recordId={queryParam(query.record)} history={history} />}
      {usage && <QueueUsageView usage={usage} slug={slug} queueId={queue.id} />}
      {tab === "settings" && <QueueSettings view={view} slug={slug} agents={queueAgents(agents)} edits={edits} />}
    </>
  );
}

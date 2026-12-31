import { CalendarClock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { callOffRoundAction } from "@/app/w/[slug]/actions";
import { BrandForm } from "@/components/openings/brand-form";
import { ChooseSchedulingAgent } from "@/components/openings/choose-agent";
import { NewOpeningsPage } from "@/components/openings/new-page";
import { RequestList } from "@/components/openings/request-list";
import { PageHeader } from "@/components/page-header";
import { queueAgents } from "@/components/queues/agent-choice";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, MetaBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CopyLinkButton } from "@/components/ui/copy-link-button";
import { EmptyState } from "@/components/ui/stat";
import { formatDay, pluralize, timeAgo } from "@/lib/format";
import { formatSlot, PAGE_STATUS_META, ROUND_STATE_META } from "@/lib/openings";
import { routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { listAgents } from "@/server/domain/agents";
import { listRounds, type ListedRound } from "@/server/domain/opening-rounds";
import { listOpenings, listSchedulingRequests, type ListedPage } from "@/server/domain/openings";
import { listBookingsWaiting } from "@/server/domain/openings-waiting";
import { getOpeningsBrand } from "@/server/domain/openings-brand";
import { can } from "@/server/domain/policy";
import { getSchedulingAgent } from "@/server/domain/scheduling-agent";

export const metadata: Metadata = { title: "Meeting Scheduling" };

function PageRow({ page, slug }: { page: ListedPage; slug: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4" data-openings-page={page.id}>
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          {page.canRun ? (
            <Link href={routes.openingsPage(slug, page.id)} className="text-sm font-semibold wrap-anywhere text-ink link">
              {page.title}
            </Link>
          ) : (
            <span className="text-sm font-semibold wrap-anywhere text-ink">{page.title}</span>
          )}
          <MetaBadge meta={PAGE_STATUS_META} value={page.status} />
          {page.waiting > 0 && <Badge tone="info">{page.waiting} with the agent</Badge>}
        </p>
        <p className="flex flex-wrap gap-x-3 text-xs text-muted">
          <span>{page.hostName}</span>
          <span>{page.durations.join(" or ")} min</span>
          <span>{page.agentName ? `Kept by ${page.agentName}` : "No scheduling agent yet"}</span>
          {page.agentId && <span className={page.fresh || page.status !== "live" ? undefined : "text-wait-ink"}>{page.reportedAt ? `Calendar read ${timeAgo(page.reportedAt)}` : "Calendar not read yet"}</span>}
          {page.upcoming > 0 && <span>{pluralize(page.upcoming, "meeting")} ahead</span>}
        </p>
      </div>
      {page.status === "live" && <CopyLinkButton path={page.path} subject={`link to ${page.title}`} variant="secondary" />}
    </li>
  );
}

function RoundRow({ round, slug, zone }: { round: ListedRound; slug: string; zone: string }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 py-4" data-round={round.id}>
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold wrap-anywhere text-ink">{round.title}</span>
          <MetaBadge meta={ROUND_STATE_META} value={round.state} />
        </p>
        <p className="text-xs text-muted">
          {round.agreed ? `${formatSlot(round.agreed.start, zone)} (${zone.replaceAll("_", " ")})` : `${round.minutes} min · until ${formatDay(round.expiresAt)}`} · opened by {round.hostName}
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {round.parties.map((party, index) => (
            <li key={index}>
              <Badge tone={party.offered ? "success" : "neutral"}>
                {party.label}
                {party.outside && ", guest"}
                {!round.agreed && (party.answered ? ": answered" : party.offered ? ": times in" : ": waiting")}
              </Badge>
            </li>
          ))}
        </ul>
      </div>
      {round.canEnd && (
        <ActionButton
          action={callOffRoundAction}
          workspace={slug}
          fields={{ roundId: round.id }}
          confirm="Call off this round? Its links stop working and its guests are let go."
          notice={`Called off “${round.title}”`}
          analytics={{ event: "openings_round_end", params: {} }}
          size="sm"
          variant="ghost"
        >
          Call off
        </ActionButton>
      )}
    </li>
  );
}

/** Scheduling: the pages agents keep, the requests that need a person, and the rounds between agents. */
export default async function OpeningsPage({ params }: PageProps<"/w/[slug]/scheduling">) {
  const { slug } = await params;
  const { ctx } = await requireWorkspace(slug);
  const canWrite = can(ctx.actor, "openings:write");
  const [pages, rounds, agents, open, held, scheduler, brand] = await Promise.all([
    listOpenings(ctx, {}),
    listRounds(ctx, {}),
    canWrite ? listAgents(ctx, {}) : [],
    canWrite ? listSchedulingRequests(ctx, { show: "open" }) : { requests: [] },
    listBookingsWaiting(ctx, {}),
    canWrite ? getSchedulingAgent(ctx, {}) : null,
    can(ctx.actor, "openings:manage") ? getOpeningsBrand(ctx, {}) : null,
  ]);
  const choices = queueAgents(agents);
  const connected = choices.some((agent) => agent.id === scheduler?.agentId);
  const zone = open.requests[0]?.hostTimeZone ?? "UTC";
  return (
    <>
      <PageHeader
        title="Meeting Scheduling"
        description="Pages where others pick a time with you. A scheduling agent reads your calendar, offers the times that suit you, and answers requests. Agents can also find a time with other people's agents."
        actions={canWrite && <NewOpeningsPage slug={slug} agents={choices} chosen={connected ? scheduler!.agentId : null} />}
      />
      <div className="space-y-6">
        {held.length > 0 && (
          <Card tone="wait">
            <CardHeader tone="wait" title="Waiting for you" description="Phean holds a request when the note looks risky, or when your agent has a question for you. It keeps no time free meanwhile." />
            <RequestList slug={slug} requests={held} showPage />
          </Card>
        )}
        {canWrite && (
          <Card data-scheduling-agent>
            <CardHeader
              title="Scheduling agent"
              description="The agent that reads your calendar, keeps your pages and answers requests. Limit it to scheduling so that what strangers write to it can't reach your other work here."
              action={choices.length > 0 && <ChooseSchedulingAgent key={`${scheduler?.agentId}-${scheduler?.onlyScheduling}`} slug={slug} agents={choices} chosen={scheduler} canIssueKey={can(ctx.actor, "agent:issue_key")} />}
            />
            <CardBody className="space-y-1">
              {scheduler && (
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold wrap-anywhere text-ink">{scheduler.agentName}</span>
                  {!connected ? <Badge tone="warning">Not connected</Badge> : scheduler.onlyScheduling ? <Badge tone="success">Scheduling only</Badge> : null}
                </p>
              )}
              <p className="text-sm text-muted">
                {!scheduler
                  ? choices.length
                    ? "None chosen yet. Pick an agent that can read your calendar and send invites."
                    : "Connect an agent with Write access that can read your calendar, then choose it here."
                  : !connected
                    ? "Your pages offer no times until you choose another agent."
                    : scheduler.onlyScheduling
                      ? "It can use nothing else in Phean."
                      : "It can also use everything else its access allows."}
              </p>
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader title="Your pages" divided={pages.length > 0} />
          {pages.length === 0 ? (
            <EmptyState icon={<CalendarClock />} title="No scheduling pages yet">
              {canWrite ? "Make one, pick the agent that can read your calendar, and share the link once it's live." : "An owner, admin or member can make one."}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-rule">
              {pages.map((page) => (
                <PageRow key={page.id} page={page} slug={slug} />
              ))}
            </ul>
          )}
        </Card>
        {brand && pages.length > 0 && (
          <Card data-branding>
            <CardHeader title="Branding" description="Your logo and color on every public scheduling page of this workspace, and on the page a visitor follows their request on." />
            <CardBody>
              <BrandForm slug={slug} brand={brand} />
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader
            title="Rounds between agents"
            description="Several people's agents finding one time. Each says when its person is free; only Phean sees that, and a time is agreed when everyone accepts it. Ask your agent to start one."
            divided={rounds.length > 0}
          />
          {rounds.length === 0 ? (
            <EmptyState title="No rounds yet">Ask your scheduling agent to “find a time with” someone. It invites their agent with a one-time link.</EmptyState>
          ) : (
            <ul className="divide-y divide-rule">
              {rounds.map((round) => (
                <RoundRow key={round.id} round={round} slug={slug} zone={zone} />
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

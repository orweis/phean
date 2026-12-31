import { GalleryVerticalEnd } from "lucide-react";
import type { Metadata } from "next";

import { AnsweredDecisions } from "@/components/answered-decisions";
import { DecisionKeys } from "@/components/decision-keys";
import { NotificationMute } from "@/components/notification-mute";
import { NotificationsPrompt } from "@/components/notifications-prompt";
import { OpenQuestions } from "@/components/open-questions";
import { BookingsWaiting } from "@/components/openings/bookings-waiting";
import { PageHeader } from "@/components/page-header";
import { PendingApprovals } from "@/components/pending-approvals";
import { TrackOnMount } from "@/components/track-on-mount";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FocusOnLoad } from "@/components/ui/focus-on-load";
import { EmptyState } from "@/components/ui/stat";
import { DELIVERED_OUTCOMES } from "@/lib/agent-sessions";
import { countBucket } from "@/lib/analytics";
import { pluralize } from "@/lib/format";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { vapidConfig } from "@/server/config";
import { listGoals } from "@/server/domain/goals";
import { isWorkspaceMuted } from "@/server/domain/notifications";
import { listBookingsWaiting } from "@/server/domain/openings-waiting";
import { can } from "@/server/domain/policy";
import { describePipelineRequests } from "@/server/domain/pipelines";
import { findRequest, listDecisions, type DecisionRecord } from "@/server/domain/tasks";

export const metadata: Metadata = { title: "Decisions" };

/** The answered card in one line: how many were settled, of which kind, and how many their agents have yet to pick up. */
function answeredSummary(closed: readonly DecisionRecord[]): string {
  const decided = closed.filter(({ request }) => request.kind === "decision").length;
  const kinds = [decided && pluralize(decided, "decision"), closed.length - decided && pluralize(closed.length - decided, "question")].filter(Boolean).join(" and ");
  const delivered = closed.filter(({ request }) => DELIVERED_OUTCOMES.includes(request.outcome));
  const waiting = delivered.filter(({ request }) => !request.collected).length;
  const pickup = waiting ? ` ${waiting} not picked up by ${waiting === 1 ? "its agent" : "their agents"} yet.` : delivered.length ? " Every answer has reached its agent." : "";
  return `${kinds} settled.${pickup}`;
}

/** The open requests' cards, under one keyboard selection when the person can answer. */
function OpenRequests({ canAnswer, children }: { canAnswer: boolean; children: React.ReactNode }) {
  return canAnswer ? (
    <DecisionKeys>
      <div className="space-y-6">{children}</div>
    </DecisionKeys>
  ) : (
    <>{children}</>
  );
}

export default async function DecisionsPage({ params, searchParams }: PageProps<"/w/[slug]/decisions">) {
  const { slug } = await params;
  const focus = queryParam((await searchParams).focus);
  const { ctx } = await requireWorkspace(slug);
  const [{ open, closed }, goals, bookings, linked, muted] = await Promise.all([
    listDecisions(ctx, {}),
    listGoals(ctx, {}),
    listBookingsWaiting(ctx, {}),
    // A link to one request: found wherever it is, even past the answers this page lists.
    focus ? findRequest(ctx, { requestId: focus }).catch(() => null) : null,
    // Only members get notifications, so only they have a mute.
    can(ctx.actor, "notify:subscribe") ? isWorkspaceMuted(ctx, {}) : null,
  ]);
  // Pipeline decisions hold a run until someone answers, so they are pinned first, in a group of their own.
  const pinned = open.filter((task) => task.inputRequest?.pipeline);
  const rest = open.filter((task) => !task.inputRequest?.pipeline);
  const contexts = pinned.length
    ? await describePipelineRequests(ctx, { requests: pinned.map((task) => ({ runId: task.inputRequest!.pipeline!.runId, stopId: task.inputRequest!.pipeline!.stopId })) })
    : {};
  const linkedElsewhere = linked?.record && !closed.some(({ request }) => request.id === focus) ? linked.record : null;
  const canAnswer = can(ctx.actor, "task:write");
  // Quick Decisions answers one card at a time; offered whenever something waits on this person.
  // A pipeline's decision counts only for its approvers, as Quick Decisions leaves it out for anyone else.
  const quickCount = rest.length + pinned.filter((task) => contexts[`${task.inputRequest!.pipeline!.runId}:${task.inputRequest!.pipeline!.stopId}`]?.mayDecide).length;
  const quick = canAnswer && quickCount > 0;
  const proposed = goals.filter((goal) => goal.status === "proposed");
  const decisions = open.filter((task) => task.inputRequest?.kind === "decision" && !task.inputRequest.pipeline).length;

  return (
    <>
      <PageHeader
        title="Decisions"
        description="Everything agents asked you to decide, answer or approve. Pick an option or write your answer; an agent that is waiting picks it up at once, others the next time they check in. With a request focused, number keys pick its options and J and K move between requests. Notifications for new requests are turned on per device, here or from your Account page; muting stops this workspace's on all of them."
        actions={
          quick || muted !== null ? (
            <>
              {quick && (
                <ButtonLink href={routes.quickDecisions(slug, { from: "button" })} variant="secondary" size="sm" className="max-sm:hidden" data-quick-start="button">
                  <GalleryVerticalEnd aria-hidden />
                  Quick Decisions
                </ButtonLink>
              )}
              {muted !== null && <NotificationMute slug={slug} workspaceName={ctx.tenant.name} muted={muted} />}
            </>
          ) : undefined
        }
      />
      <FocusOnLoad id={focus} />
      <TrackOnMount name="decision_view" params={{ pending_count_bucket: countBucket(open.length + bookings.length) }} />
      <div className="space-y-6">
        {/* On a phone the page leads with Quick Decisions; a link to one request (a notification's) still lands on it below. */}
        {quick && (
          <section aria-labelledby="quick-start-title" data-quick-start="phone" className="surface flex items-center gap-3 rounded-lg border border-wait/45 p-4 sm:hidden">
            <div className="min-w-0 flex-1">
              <h2 id="quick-start-title" className="text-sm font-semibold text-ink">
                Quick Decisions
              </h2>
              <p className="mt-0.5 text-xs text-ink-2">{pluralize(quickCount, "request")} waiting. One card at a time: tap or swipe to answer.</p>
            </div>
            <ButtonLink href={routes.quickDecisions(slug, { from: "phone" })} variant="primary" size="touch">
              Start
            </ButtonLink>
          </section>
        )}
        {muted !== null && <NotificationsPrompt publicKey={vapidConfig()?.publicKey ?? null} member />}
        {focus && !linked && (
          <p role="status" className="surface rounded-lg border border-rule px-4 py-3 text-sm text-ink-2">
            That question or decision is not in this workspace. It may have been in a task that was deleted, or the link is mistyped.
          </p>
        )}
        {linkedElsewhere && (
          <Card id="linked">
            <CardHeader title="Linked answer" description="The answered request this link points to, from further back than the list below." />
            <CardBody className="py-1">
              <AnsweredDecisions records={[linkedElsewhere]} slug={slug} focus={focus} />
            </CardBody>
          </Card>
        )}
        {/* One keyboard selection across the pinned pipeline decisions and the rest: J and K move through both. */}
        <OpenRequests canAnswer={canAnswer}>
        {pinned.length > 0 && (
          <Card id="pipelines" tone="wait" className="scroll-mt-2">
            <CardHeader
              tone="wait"
              title={`Pipelines: ${pluralize(pinned.length, "run")} waiting on you`}
              description="Each holds its run until you decide. Under each option, where the run goes next; at the time limit, the run takes its default."
            />
            <CardBody className="py-1">
              <OpenQuestions tasks={pinned} slug={slug} canAnswer={canAnswer} showGoal focus={focus} pipelines={contexts} keys={false} />
            </CardBody>
          </Card>
        )}
        {rest.length > 0 || (pinned.length === 0 && proposed.length === 0 && bookings.length === 0) ? (
          <Card id="questions" tone={rest.length ? "wait" : "plain"}>
            <CardHeader
              tone={rest.length ? "wait" : "plain"}
              divided={rest.length > 0}
              title={rest.length ? `${pluralize(rest.length, "request")} waiting on you` : "Nothing waiting on you"}
              description={
                rest.length
                  ? `${[decisions && pluralize(decisions, "decision"), rest.length - decisions && pluralize(rest.length - decisions, "question")].filter(Boolean).join(" and ")}, longest waiting first; snoozed ones wait at the back.`
                  : undefined
              }
            />
            {rest.length > 0 ? (
              <CardBody className="py-1">
                <OpenQuestions tasks={rest} slug={slug} canAnswer={canAnswer} showGoal focus={focus} keys={false} />
              </CardBody>
            ) : (
              <CardBody className="pt-0">
                <EmptyState art="spot-boulder" title="All clear">
                  When an agent needs your call, it shows up here with its context and links.{" "}
                  {closed.length > 0 && (
                    <a href="#answered" className="font-semibold text-ink-2 link">
                      See what you decided
                    </a>
                  )}
                </EmptyState>
              </CardBody>
            )}
          </Card>
        ) : null}
        </OpenRequests>
        <BookingsWaiting slug={slug} requests={bookings} className="scroll-mt-2" />
        {proposed.length > 0 && (
          <Card id="approvals" tone="wait" className="scroll-mt-2">
            <CardHeader
              tone="wait"
              title={`${pluralize(proposed.length, "project")} to approve`}
              description="Agents can propose projects; only people can approve them."
            />
            <CardBody className="py-1">
              <PendingApprovals goals={proposed} slug={slug} canDecide={can(ctx.actor, "goal:decide")} />
            </CardBody>
          </Card>
        )}
        <Card id="answered" className="scroll-mt-2">
          <CardHeader title="Answered" description="What was decided, newest first. Each is one line; open it for the full record, or open its task." />
          <CardBody className="py-1">
            {closed.length ? (
              <>
                <p className="border-b border-rule py-3 text-sm text-ink-2">{answeredSummary(closed)}</p>
                <AnsweredDecisions records={closed} slug={slug} focus={focus} />
              </>
            ) : (
              <p className="py-6 text-center text-sm text-muted">No answered questions yet.</p>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

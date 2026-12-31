import { ChevronDown, Compass, MessageCircle } from "lucide-react";
import Link from "next/link";

import { setLessonAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
import { formatDay, timeAgo } from "@/lib/format";
import type { ProgressPoint } from "@/lib/goal-journey";
import { audienceLabel, RECORD_CADENCE_META, RECORD_KIND_META, RECORD_KINDS, type RecordKind } from "@/lib/goal-records";
import { routes } from "@/lib/routes";
import type { GoalRecord, LessonView } from "@/server/domain/queue-records";
import type { QueueView } from "@/server/domain/queues";

import { TrackedLink } from "../tracked-link";
import { ActionButton } from "../ui/action-button";
import { ButtonLink } from "../ui/button";
import { Card, CardBody, CardHeader } from "../ui/card";
import { More } from "../ui/more";
import { segment, SEGMENTED } from "../ui/segmented";
import { EmptyState } from "../ui/stat";
import { GoalChat } from "./goal-chat";
import { GoalRecordView, OutlookBadge } from "./goal-record";

/** Earlier reviews listed at once; the rest is one press away. */
const EARLIER_SHOWN = 5;

const EMPTY: Record<RecordKind, { title: string; text: string }> = {
  status: { title: "No status yet", text: "The orchestrator writes one after its next run: how far along the goal is, what comes next, and when it expects to get there." },
  retro: { title: "No retro yet", text: "After a day of work the orchestrator scores itself and each worker, and turns what it learned into lessons." },
  strategy: { title: "No strategy yet", text: "After its first run the orchestrator steps back: where this leads, other ways to get there, and whether the opposite might be true." },
};

interface GoalReviewsProps {
  view: QueueView;
  slug: string;
  canWrite: boolean;
  kind: RecordKind;
  /** Reviews of this kind, latest first. */
  records: readonly GoalRecord[];
  /** The one to show; the latest when it is not there. */
  recordId?: string;
  /** The goal's progress over time, for a status. */
  history: readonly ProgressPoint[];
}

/** What the orchestrator makes of the goal: its reviews, the lessons that apply, and a conversation with it. */
export function GoalReviews({ view, slug, canWrite, kind, records, recordId, history }: GoalReviewsProps) {
  const { queue } = view;
  const at = Math.max(0, records.findIndex((record) => record.id === recordId));
  const record = records[at];
  const every = { status: queue.statusEvery, retro: queue.retroEvery, strategy: queue.strategyEvery }[kind];
  const href = (query: { kind: RecordKind; record?: string }) => routes.queue(slug, queue.id, { view: "reviews", ...query });
  const cadence = (
    <Link href={`${routes.queue(slug, queue.id, { view: "settings" })}#reviews`} className="font-semibold text-ink-2 underline underline-offset-2 hover:text-ink">
      {every === "off" ? "turned off" : RECORD_CADENCE_META[every].label.toLowerCase()}
    </Link>
  );
  // The latest is what the page shows by itself, so the list holds only what came before it.
  const earlier = records.slice(1);
  const row = (other: GoalRecord) => (
                <li key={other.id}>
                  <TrackedLink
                    href={href({ kind, record: other.id })}
                    aria-current={other === record ? "true" : undefined}
                    analytics={{ event: "goal_review_view", params: { kind, earlier: true } }}
                    className={cx("flex items-center gap-4 px-5 py-2.5 text-sm transition-colors duration-(--dur-micro) hover:bg-fill", other === record ? "bg-accent-tint font-semibold text-ink" : "text-ink-2")}
                  >
                    <span className="min-w-0 flex-1 max-sm:line-clamp-2 sm:truncate">{other.headline}</span>
                    <Glance record={other} />
                    <time dateTime={other.createdAt.toISOString()} className="w-20 shrink-0 text-right text-xs font-normal text-muted">
                      {timeAgo(other.createdAt)}
                    </time>
                  </TrackedLink>
                </li>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="min-w-0 space-y-6 lg:col-span-2">
        <div className="flex items-center justify-between gap-3">
          <nav aria-label="Kinds of review" className={cx(SEGMENTED, "w-fit max-w-full")}>
            {RECORD_KINDS.map((one) => (
              <TrackedLink key={one} href={href({ kind: one })} aria-current={one === kind ? "page" : undefined} analytics={one === kind ? undefined : { event: "goal_review_view", params: { kind: one, earlier: false } }} className={cx(segment(one === kind), "after:absolute after:inset-x-0 after:-inset-y-2")}>
                {RECORD_KIND_META[one].label}
              </TrackedLink>
            ))}
          </nav>
          {/* On a phone the conversation is below the review; this says it is there. */}
          <ButtonLink href="#chat" variant="secondary" size="sm" className="lg:hidden">
            <MessageCircle aria-hidden />
            Ask
          </ButtonLink>
        </div>
        <Card data-record={record?.id}>
          {record ? (
            <CardBody className="space-y-6">
              {at > 0 && (
                <p className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-fill px-3 py-2 text-sm text-ink-2">
                  Earlier {RECORD_KIND_META[kind].label.toLowerCase()}, {formatDay(record.createdAt)}
                  <TrackedLink href={href({ kind })} analytics={{ event: "goal_review_view", params: { kind, earlier: false } }} className="relative font-semibold text-accent-ink after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline">
                    See the latest
                  </TrackedLink>
                </p>
              )}
              <header className="space-y-1.5">
                {record.kind === "status" && <OutlookBadge body={record.body} />}
                <h2 className="text-lg font-semibold tracking-title wrap-anywhere text-ink">{record.headline}</h2>
                <p className="text-xs text-muted">
                  {record.agentName}, {timeAgo(record.createdAt)}
                  {at === 0 && (
                    <>
                      . {every === "off" ? "Now" : "Written"} {cadence}.
                    </>
                  )}
                </p>
              </header>
              <GoalRecordView record={record} earlier={records.slice(at + 1)} history={history.filter((point) => point.at <= record.createdAt)} now={at === 0 ? new Date() : record.createdAt} latest={at === 0} />
            </CardBody>
          ) : (
            <EmptyState icon={<Compass />} title={every === "off" ? `${RECORD_KIND_META[kind].label} is turned off` : EMPTY[kind].title}>
              {every === "off" ? <>It is {cadence} in Settings.</> : <>{EMPTY[kind].text} Written {cadence}.</>}
            </EmptyState>
          )}
        </Card>
        {earlier.length > 0 && (
          <Card>
            <CardHeader title="Earlier" />
            <ul className="divide-y divide-rule">{earlier.slice(0, EARLIER_SHOWN).map(row)}</ul>
            {earlier.length > EARLIER_SHOWN && (
              <More count={earlier.length - EARLIER_SHOWN} open={at > EARLIER_SHOWN}>
                <ul className="divide-y divide-rule border-t border-rule">{earlier.slice(EARLIER_SHOWN).map(row)}</ul>
              </More>
            )}
          </Card>
        )}
      </div>
      <div className="min-w-0 space-y-6">
        <GoalChat view={view} slug={slug} canWrite={canWrite} />
        <Lessons lessons={view.lessons} slug={slug} queueId={queue.id} canManage={view.canManage && queue.status !== "archived"} />
      </div>
    </div>
  );
}

/** One figure of an earlier review with its bar, so the list shows the trend: how far the goal was, or how the team did. */
function Glance({ record }: { record: GoalRecord }) {
  if (record.kind === "strategy") return null;
  const [value, label] = record.kind === "status" ? [record.body.progress, `${record.body.progress}%`] : [record.body.scores.team.score * 10, `${record.body.scores.team.score}/10`];
  return (
    <span className="flex shrink-0 items-center gap-2 text-xs font-normal text-ink-2">
      <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-fill max-sm:hidden">
        <span className="block h-full rounded-full bg-edge" style={{ width: `${value}%` }} />
      </span>
      <span className="w-8 text-right">{label}</span>
    </span>
  );
}

/** What retros taught, as it applies now. A person can take any off. */
function Lessons({ lessons, slug, queueId, canManage }: { lessons: readonly LessonView[]; slug: string; queueId: string; canManage: boolean }) {
  return (
    <Card>
      <CardHeader title="Lessons in use" description="What its retros taught. The orchestrator reads its own on every run, and workers get theirs with each task. Your guidance outranks them." />
      {lessons.length === 0 ? (
        <CardBody>
          <p className="text-sm text-muted">None yet. They come out of the retro.</p>
        </CardBody>
      ) : (
        <ul className="divide-y divide-rule">
          {lessons.map((lesson) => (
            <li key={lesson.id} data-lesson={lesson.id} className="space-y-1 px-5 py-3 has-[[data-exit][data-pending]]:opacity-60">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted">{audienceLabel(lesson.audience, lesson.agentName)}</p>
                {canManage && (
                  <ActionButton
                    action={setLessonAction}
                    workspace={slug}
                    fields={{ queueId, lessonId: lesson.id, active: "false" }}
                    exits
                    notice="Took the lesson off"
                    undo={{ action: setLessonAction, fields: { queueId, lessonId: lesson.id, active: "true" }, done: "The lesson applies again.", analytics: { event: "goal_lesson_change", params: { change: "put_back" } } }}
                    analytics={{ event: "goal_lesson_change", params: { change: "take_off" } }}
                    size="sm"
                    variant="ghost"
                    className="-my-1.5 -mr-3"
                    aria-label={`Take off “${lesson.text}”`}
                  >
                    Take off
                  </ActionButton>
                )}
              </div>
              <p className="text-sm wrap-anywhere text-ink">{lesson.text}</p>
              <details className="group/why text-xs text-muted">
                <summary className="relative flex w-fit cursor-pointer list-none items-center gap-1 font-semibold text-ink-2 after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-ink [&::-webkit-details-marker]:hidden">
                  Why
                  <ChevronDown aria-hidden className="size-3.5 transition-transform group-open/why:rotate-180" />
                </summary>
                <p className="mt-1 wrap-anywhere">{lesson.because}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

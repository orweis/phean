import { Compass } from "lucide-react";

import { setLessonAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
import { formatDay, timeAgo } from "@/lib/format";
import { audienceLabel, RECORD_CADENCE_META, RECORD_KIND_META, RECORD_KINDS, type RecordKind } from "@/lib/goal-records";
import { routes } from "@/lib/routes";
import type { GoalRecord, LessonView } from "@/server/domain/queue-records";
import type { QueueView } from "@/server/domain/queues";

import { TrackedLink } from "../tracked-link";
import { ActionButton } from "../ui/action-button";
import { ButtonLink } from "../ui/button";
import { Card, CardBody, CardHeader } from "../ui/card";
import { segment, SEGMENTED } from "../ui/segmented";
import { EmptyState } from "../ui/stat";
import { GoalChat } from "./goal-chat";
import { GoalRecordView, OutlookBadge } from "./goal-record";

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
}

/** What the orchestrator makes of the goal: its reviews, the lessons that apply, and a conversation with it. */
export function GoalReviews({ view, slug, canWrite, kind, records, recordId }: GoalReviewsProps) {
  const { queue } = view;
  const at = Math.max(0, records.findIndex((record) => record.id === recordId));
  const record = records[at];
  const every = { status: queue.statusEvery, retro: queue.retroEvery, strategy: queue.strategyEvery }[kind];
  const href = (query: { kind: RecordKind; record?: string }) => routes.queue(slug, queue.id, { view: "reviews", ...query });
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="min-w-0 space-y-6 lg:col-span-2">
        <nav aria-label="Kinds of review" className={cx(SEGMENTED, "w-fit max-w-full")}>
          {RECORD_KINDS.map((one) => (
            <TrackedLink key={one} href={href({ kind: one })} aria-current={one === kind ? "page" : undefined} analytics={one === kind ? undefined : { event: "goal_review_view", params: { kind: one, earlier: false } }} className={segment(one === kind)}>
              {RECORD_KIND_META[one].label}
            </TrackedLink>
          ))}
        </nav>
        <Card data-record={record?.id}>
          {record ? (
            <CardBody className="space-y-6">
              <header className="space-y-1.5">
                {record.kind === "status" && <OutlookBadge body={record.body} />}
                <h2 className="text-lg font-semibold tracking-title wrap-anywhere text-ink">{record.headline}</h2>
                <p className="text-xs text-muted">
                  {record.agentName}, {timeAgo(record.createdAt)}
                </p>
              </header>
              <GoalRecordView record={record} before={records[at + 1] ?? null} />
            </CardBody>
          ) : (
            <EmptyState icon={<Compass />} title={every === "off" ? `${RECORD_KIND_META[kind].label} is turned off` : EMPTY[kind].title}>
              {every === "off" ? "Choose how often in Settings." : EMPTY[kind].text}
            </EmptyState>
          )}
        </Card>
        {records.length > 1 && (
          <Card>
            <CardHeader title="Earlier" />
            <ul className="max-h-96 divide-y divide-rule overflow-y-auto">
              {records.map((other, index) => (
                <li key={other.id}>
                  <TrackedLink
                    href={href({ kind, ...(index > 0 && { record: other.id }) })}
                    scroll={false}
                    aria-current={index === at ? "true" : undefined}
                    analytics={{ event: "goal_review_view", params: { kind, earlier: index > 0 } }}
                    className={cx("flex items-baseline justify-between gap-4 px-5 py-2.5 text-sm transition-colors duration-(--dur-micro) hover:bg-fill", index === at ? "font-semibold text-ink" : "text-ink-2")}
                  >
                    <span className="min-w-0 truncate">{other.headline}</span>
                    <time dateTime={other.createdAt.toISOString()} className="shrink-0 text-xs font-normal text-muted">
                      {index === 0 ? "Latest" : formatDay(other.createdAt)}
                    </time>
                  </TrackedLink>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <p className="text-xs text-muted">
          {RECORD_KIND_META[kind].label}: {RECORD_CADENCE_META[every].label.toLowerCase()}.{" "}
          <ButtonLink href={routes.queue(slug, queue.id, { view: "settings" })} variant="ghost" size="sm">
            Change
          </ButtonLink>
        </p>
      </div>
      <div className="min-w-0 space-y-6">
        <GoalChat view={view} slug={slug} canWrite={canWrite} />
        <Lessons lessons={view.lessons} slug={slug} queueId={queue.id} canManage={view.canManage && queue.status !== "archived"} />
      </div>
    </div>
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
              <p className="text-xs wrap-anywhere text-muted">{lesson.because}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

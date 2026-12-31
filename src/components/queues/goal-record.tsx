import { ArrowRight, Check, ChevronDown, Circle } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { formatDueDate } from "@/lib/format";
import { audienceLabel, BELIEF_VERDICT_META, OUTLOOK_META, type RetroBody, type Score, type StatusBody, type StrategyBody } from "@/lib/goal-records";
import type { GoalRecord } from "@/server/domain/queue-records";

import { Badge, MetaBadge } from "../ui/badge";
import { ProgressBar } from "../ui/stat";

/** A part of a review under its own small heading; nothing at all when it has nothing to say. */
function Part({ title, children, small = false }: { title: string; children: ReactNode; small?: boolean }) {
  return (
    <section className="min-w-0 space-y-2">
      <h3 className={cx("font-semibold text-ink", small ? "text-sm" : "text-md")}>{title}</h3>
      {children}
    </section>
  );
}

function Lines({ title, items, small }: { title: string; items: readonly string[]; small?: boolean }) {
  if (items.length === 0) return null;
  return (
    <Part title={title} small={small}>
      <ul className="space-y-1.5 text-sm text-ink-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2 wrap-anywhere">
            <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-faint" />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** "12 Jan to 2 Feb", or the one date there is. */
function dateRange({ earliest, latest }: { earliest: string | null; latest: string | null }): string | null {
  if (earliest && latest && earliest !== latest) return `${formatDueDate(earliest)} to ${formatDueDate(latest)}`;
  const one = earliest ?? latest;
  return one && formatDueDate(one);
}

const SWOT = [
  ["strengths", "Strengths"],
  ["weaknesses", "Weaknesses"],
  ["opportunities", "Opportunities"],
  ["threats", "Threats"],
] as const;

function StatusView({ body, before }: { body: StatusBody; before: StatusBody | null }) {
  const { estimate, milestones, swot, progress } = body;
  const moved = before ? progress - before.progress : 0;
  const range = estimate && dateRange(estimate);
  const likely = estimate?.likely ?? estimate?.latest ?? estimate?.earliest ?? null;
  return (
    <div className="space-y-6">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="flex items-baseline gap-2">
            <span className="figure text-2xl font-bold text-ink">{progress}%</span>
            <span className="text-xs text-muted">done{moved !== 0 && `, ${moved > 0 ? "up" : "down"} ${Math.abs(moved)} since the one before`}</span>
          </p>
          <ProgressBar value={progress / 100} label={`${progress}% of the goal reached`} />
        </div>
        <div>
          {estimate && likely ? (
            <>
              <p className="flex items-baseline gap-2">
                <span className="figure text-2xl font-bold text-ink">{formatDueDate(likely)}</span>
                <span className="text-xs text-muted">most likely</span>
              </p>
              <p className="text-xs text-muted">
                {range && `${range}, `}
                {estimate.confidence} confidence. {estimate.basis}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">No date yet: too little to base one on.</p>
          )}
        </div>
      </div>
      {milestones.length > 0 && (
        <Part title="Milestones">
          <ol className="space-y-1.5">
            {milestones.map((milestone) => (
              <li key={milestone.title} className="flex items-start gap-2 text-sm">
                {milestone.done ? <Check aria-label="Reached" className="mt-0.5 size-4 shrink-0 text-arrive-ink" /> : <Circle aria-label="Ahead" className="mt-0.5 size-4 shrink-0 text-edge" />}
                <span className={cx("min-w-0 flex-1 wrap-anywhere", milestone.done ? "text-muted" : "text-ink")}>{milestone.title}</span>
                {milestone.by && <span className="shrink-0 text-xs text-muted">{formatDueDate(milestone.by)}</span>}
              </li>
            ))}
          </ol>
        </Part>
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        <Lines title="Next" items={body.next} />
        <Lines title="Done" items={body.done} />
      </div>
      <Lines title="Predictions" items={body.predictions} />
      {SWOT.some(([key]) => swot[key].length > 0) && (
        <details className="group border-t border-rule pt-4">
          <summary className="flex min-h-8 items-center gap-1.5 text-sm font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
            Strengths and risks
          </summary>
          <div className="mt-3 grid gap-x-6 gap-y-5 sm:grid-cols-2">
            {SWOT.map(([key, label]) => (
              <Lines key={key} title={label} items={swot[key]} small />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function ScoreRow({ name, score, before }: { name: string; score: Score; before: Score | null }) {
  const moved = before ? score.score - before.score : 0;
  return (
    <li className="grid grid-cols-[3.5rem_1fr] gap-3 py-2.5">
      <p>
        <span className="figure text-lg font-bold text-ink">{score.score}</span>
        <span className="text-xs text-muted"> /10</span>
      </p>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">
          {name}
          {moved !== 0 && <span className={cx("ml-2 text-xs", moved > 0 ? "text-arrive-ink" : "text-wait-ink")}>{moved > 0 ? `up ${moved}` : `down ${-moved}`}</span>}
        </p>
        <p className="text-sm wrap-anywhere text-ink-2">{score.why}</p>
      </div>
    </li>
  );
}

function RetroView({ body, before }: { body: RetroBody; before: RetroBody | null }) {
  const { scores, added, dropped } = body;
  return (
    <div className="space-y-6">
      <Part title="Scores">
        <ul className="divide-y divide-rule">
          <ScoreRow name="The team" score={scores.team} before={before?.scores.team ?? null} />
          <ScoreRow name="The orchestrator" score={scores.orchestrator} before={before?.scores.orchestrator ?? null} />
          {scores.workers.map((worker) => (
            <ScoreRow key={worker.agentId} name={worker.name} score={worker} before={before?.scores.workers.find((other) => other.agentId === worker.agentId) ?? null} />
          ))}
        </ul>
      </Part>
      {added.length > 0 && (
        <Part title="New lessons">
          <ul className="space-y-3">
            {added.map((lesson) => (
              <li key={lesson.lessonId} className="flex flex-wrap items-center gap-2 text-sm text-ink">
                <Badge>{audienceLabel(lesson.audience, lesson.name)}</Badge>
                <span className="min-w-0 wrap-anywhere">{lesson.text}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        <Lines title="Went well" items={body.wentWell} />
        <Lines title="Went badly" items={body.wentBadly} />
      </div>
      <Lines title="Lessons dropped" items={dropped.map(({ text, reason }) => `${text} (${reason})`)} />
    </div>
  );
}

function StrategyView({ body }: { body: StrategyBody }) {
  return (
    <div className="space-y-8">
      <Part title="Once this is reached">
        <p className="max-w-prose text-md whitespace-pre-line text-ink-2">{body.vision}</p>
      </Part>
      {body.ahead.length > 0 && (
        <Part title="The way there">
          <dl className="space-y-2 text-sm">
            {body.ahead.map(({ when, what }) => (
              <div key={when + what} className="grid gap-x-4 sm:grid-cols-[8rem_1fr]">
                <dt className="font-semibold text-ink">{when}</dt>
                <dd className="wrap-anywhere text-ink-2">{what}</dd>
              </div>
            ))}
          </dl>
        </Part>
      )}
      {body.directions.length > 0 && (
        <Part title="New directions">
          <ul className="space-y-4">
            {body.directions.map(({ title, why, firstStep }) => (
              <li key={title} className="space-y-1 text-sm">
                <p className="font-semibold wrap-anywhere text-ink">{title}</p>
                <p className="wrap-anywhere text-ink-2">{why}</p>
                <p className="flex gap-1.5 wrap-anywhere text-ink-2">
                  <ArrowRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                  <span className="min-w-0">First step: {firstStep}</span>
                </p>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {body.opposite.length > 0 && (
        <Part title="What if the opposite is true?">
          <ul className="space-y-4">
            {body.opposite.map(({ belief, opposite, evidence, verdict }) => (
              <li key={belief} className="space-y-1 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold wrap-anywhere text-ink">{belief}</span>
                  <MetaBadge meta={BELIEF_VERDICT_META} value={verdict} />
                </p>
                <p className="wrap-anywhere text-ink-2">Opposite: {opposite}</p>
                <p className="wrap-anywhere text-muted">{evidence}</p>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </div>
  );
}

/** One review whole. `before` is the one of its kind before it, to say what moved. */
export function GoalRecordView({ record, before }: { record: GoalRecord; before: GoalRecord | null }) {
  switch (record.kind) {
    case "status":
      return <StatusView body={record.body} before={before?.kind === "status" ? before.body : null} />;
    case "retro":
      return <RetroView body={record.body} before={before?.kind === "retro" ? before.body : null} />;
    case "strategy":
      return <StrategyView body={record.body} />;
  }
}

/** Whether the goal is on track, as a status has it. */
export function OutlookBadge({ body }: { body: StatusBody }) {
  return <MetaBadge meta={OUTLOOK_META} value={body.outlook} />;
}

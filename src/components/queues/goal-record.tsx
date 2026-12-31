import { ArrowRight, Check, ChevronDown, CornerDownRight, Minus } from "lucide-react";
import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { isPastDue } from "@/lib/dates";
import { formatDueDate } from "@/lib/format";
import { hasArrived, hasJourney, type ProgressPoint } from "@/lib/goal-journey";
import { audienceLabel, BELIEF_VERDICT_META, BELIEF_VERDICTS, OUTLOOK_META, type BeliefVerdict, type RetroBody, type Score, type StatusBody, type StrategyBody } from "@/lib/goal-records";
import type { GoalRecord } from "@/server/domain/queue-records";

import { GoalJourney } from "../charts/goal-journey";
import { RouteList, RouteMap } from "../charts/route";
import { ScoreMeter, ScoreTrend } from "../charts/score-meter";
import { MetaBadge } from "../ui/badge";
import { More } from "../ui/more";
import { ProgressBar } from "../ui/stat";

/** A part of a review under its own small heading. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3">
      <h3 className="text-md font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

/** A short list with one mark on every line; nothing at all when it is empty. */
function Marked({ title, items, mark }: { title: string; items: readonly string[]; mark: ReactNode }) {
  if (items.length === 0) return null;
  return (
    <Part title={title}>
      <ul className="space-y-2 text-sm text-ink-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5 wrap-anywhere">
            {mark}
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

const moved = (now: number, before: number) => (now === before ? null : `${now > before ? "up" : "down"} ${Math.abs(now - before)}`);

/** The quadrants in reading order: what helps on the left, what hurts on the right; now above, ahead below. */
const SWOT = [
  ["strengths", "Strengths"],
  ["weaknesses", "Weaknesses"],
  ["opportunities", "Opportunities"],
  ["threats", "Threats"],
] as const;

function Swot({ swot }: { swot: StatusBody["swot"] }) {
  if (!SWOT.some(([key]) => swot[key].length > 0)) return null;
  return (
    <Part title="Strengths and risks">
      <dl className="grid gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-2">
        {SWOT.map(([key, label]) => (
          <div key={key} className={cx("bg-panel px-4 py-3", swot[key].length === 0 && "max-sm:hidden")}>
            <dt className="text-xs font-semibold text-muted">{label}</dt>
            {swot[key].length === 0 ? (
              <dd className="mt-1 text-sm text-muted">None named</dd>
            ) : (
              swot[key].map((item) => (
                <dd key={item} className="mt-1 text-sm wrap-anywhere text-ink-2">
                  {item}
                </dd>
              ))
            )}
          </div>
        ))}
      </dl>
    </Part>
  );
}

function Figure({ value, unit, late = false, children }: { value: string; unit: string; late?: boolean; children?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="figure text-3xl font-bold text-ink">{value}</span>
        <span className={cx("text-sm", late ? "font-semibold text-late-ink" : "text-ink-2")}>{unit}</span>
      </p>
      {children && <p className="mt-0.5 text-xs text-muted">{children}</p>}
    </div>
  );
}

interface StatusViewProps {
  body: StatusBody;
  before: StatusBody | null;
  history: readonly ProgressPoint[];
  now: Date;
  latest: boolean;
}

function StatusView({ body, before, history, now, latest }: StatusViewProps) {
  const { estimate } = body;
  const range = estimate && dateRange(estimate);
  const likely = estimate?.likely ?? estimate?.latest ?? estimate?.earliest ?? null;
  const arrived = hasArrived(body);
  const past = isPastDue(likely, now);
  const change = before && moved(body.progress, before.progress);
  const figures = (
    <>
        <Figure value={`${body.progress}%`} unit="done">
          {change && `${change} since the last status`}
        </Figure>
        {arrived ? null : estimate && likely ? (
          <Figure value={formatDueDate(likely)} unit={past ? "has passed" : "most likely"} late={past}>
            {range}
          </Figure>
        ) : (
          <p className="text-sm text-muted">No date yet: too little to base one on.</p>
        )}
    </>
  );
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        {hasJourney(history, body) ? (
          <GoalJourney history={history} body={body} now={now} latest={latest}>
            {figures}
          </GoalJourney>
        ) : (
          <div className="space-y-4">
            {figures}
            <ProgressBar value={body.progress / 100} label={`${body.progress}% of the goal reached`} />
          </div>
        )}
        {!arrived && estimate && likely && (
          <p className="max-w-prose text-sm text-ink-2">
            <span className="font-semibold text-ink">{`${estimate.confidence[0]!.toUpperCase()}${estimate.confidence.slice(1)} confidence.`}</span> {estimate.basis}
          </p>
        )}
      </div>
      {body.done.length + body.next.length > 0 && (
        <div className="grid gap-8 sm:grid-cols-2">
          {body.done.length > 0 && (
            <Part title="Done">
              <RouteList items={body.done} stop="done" />
            </Part>
          )}
          {body.next.length > 0 && (
            <Part title="Next">
              <RouteList items={body.next} stop="ahead" />
            </Part>
          )}
        </div>
      )}
      {(body.predictions.length > 0 || SWOT.some(([key]) => body.swot[key].length > 0)) && (
        <details className="group border-t border-rule pt-4">
          <summary className="flex min-h-8 items-center gap-1.5 text-sm font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
            Predictions, strengths and risks
          </summary>
          <div className="mt-4 space-y-8">
            <Marked title="Predictions" items={body.predictions} mark={<CornerDownRight aria-hidden className="text-muted" />} />
            <Swot swot={body.swot} />
          </div>
        </details>
      )}
    </div>
  );
}

function ScoreRow({ name, score, before, trend }: { name: string; score: Score; before: Score | null; trend: readonly (number | null)[] }) {
  const change = before && moved(score.score, before.score);
  // One retro has no trend, so its rows keep no room for one.
  const trended = trend.length > 1;
  return (
    <li className={cx("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 py-4 first:pt-0 last:pb-0", trended ? "sm:grid-cols-[9rem_minmax(0,1fr)_5rem_5rem]" : "sm:grid-cols-[9rem_minmax(0,1fr)_5rem]")}>
      <p className="text-sm font-semibold wrap-anywhere text-ink">{name}</p>
      <ScoreMeter score={score.score} before={before?.score ?? null} className="max-sm:order-1 max-sm:col-span-2" />
      <p className="text-right whitespace-nowrap">
        <span className="figure text-lg font-bold text-ink">{score.score}</span>
        <span className="text-xs text-muted"> /10</span>
        {change && <span className={cx("block text-xs font-semibold", score.score > before!.score ? "text-arrive-ink" : "text-wait-ink")}>{change}</span>}
      </p>
      {trended && (
        <div className="mr-1.5 max-sm:hidden">
          <ScoreTrend scores={trend} label={`${name}, score at each retro`} />
        </div>
      )}
      <p className="text-sm wrap-anywhere text-ink-2 max-sm:order-2 max-sm:col-span-2 sm:col-span-2 sm:col-start-2">{score.why}</p>
    </li>
  );
}

/** Scores over time reach back this many retros. */
const TREND = 12;
/** Workers whose scores show at once; the rest is one press away. */
const WORKERS_SHOWN = 4;

const scoreOf = (retro: RetroBody, agentId: string): Score | null => retro.scores.workers.find((worker) => worker.agentId === agentId) ?? null;

function RetroView({ body, earlier }: { body: RetroBody; /** The retros before it, latest first. */ earlier: readonly RetroBody[] }) {
  const { scores, added, dropped } = body;
  const run = [body, ...earlier.slice(0, TREND - 1)].reverse();
  const row = (key: string, name: string, of: (retro: RetroBody) => Score | null) => (
    <ScoreRow key={key} name={name} score={of(body)!} before={earlier[0] ? of(earlier[0]) : null} trend={run.map((retro) => of(retro)?.score ?? null)} />
  );
  const worker = ({ agentId, name }: RetroBody["scores"]["workers"][number]) => row(agentId, name, (retro) => scoreOf(retro, agentId));
  // Those to look at first: whose score moved most, then the lowest.
  const shift = (one: { agentId: string; score: number }) => Math.abs(one.score - ((earlier[0] && scoreOf(earlier[0], one.agentId)?.score) ?? one.score));
  const order = scores.workers.length > WORKERS_SHOWN ? [...scores.workers].sort((a, b) => shift(b) - shift(a) || a.score - b.score) : scores.workers;
  const [shown, rest] = [order.slice(0, WORKERS_SHOWN), order.slice(WORKERS_SHOWN)];
  return (
    <div className="space-y-8">
      <Part title="Scores">
        <ul className="divide-y divide-rule">
          {row("team", "The team", (retro) => retro.scores.team)}
          {row("orchestrator", "The orchestrator", (retro) => retro.scores.orchestrator)}
          {shown.map(worker)}
        </ul>
        {rest.length > 0 && (
          <More count={rest.length}>
            <ul className="divide-y divide-rule border-t border-rule pt-4">{rest.map(worker)}</ul>
          </More>
        )}
      </Part>
      {added.length > 0 && (
        <Part title="New lessons">
          <ul className="space-y-3">
            {added.map((lesson) => (
              <li key={lesson.lessonId} className="grid items-center gap-x-3 gap-y-1.5 text-sm sm:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1.2fr)]">
                <p className="wrap-anywhere text-muted">{lesson.because}</p>
                <ArrowRight aria-hidden className="size-4 text-muted max-sm:rotate-90" />
                <div className="space-y-1 rounded-md bg-fill px-3.5 py-3">
                  <p className="font-semibold wrap-anywhere text-ink">{lesson.text}</p>
                  <p className="text-xs text-muted">{audienceLabel(lesson.audience, lesson.name)}</p>
                </div>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <div className="grid gap-8 empty:hidden sm:grid-cols-2">
        <Marked title="Went well" items={body.wentWell} mark={<Check aria-hidden className="text-arrive-ink" />} />
        <Marked title="Went badly" items={body.wentBadly} mark={<Minus aria-hidden className="text-wait-ink" />} />
      </div>
      <Marked title="Lessons dropped" items={dropped.map(({ text, reason }) => `${text} (${reason})`)} mark={<Minus aria-hidden className="text-muted" />} />
    </div>
  );
}

/** Which way the evidence leans, on a scale from the belief to its opposite. */
function Lean({ verdict }: { verdict: BeliefVerdict }) {
  const at = BELIEF_VERDICTS.indexOf(verdict);
  return (
    <div className="space-y-1.5">
      <div aria-hidden className="relative h-4 w-full min-w-20">
        <span className="absolute inset-x-2 top-1/2 border-t-2 border-edge" />
        {BELIEF_VERDICTS.map((stop, index) => (
          <span
            key={stop}
            className={cx("absolute top-1/2 -translate-1/2 rounded-full", index === at ? "size-4 border-3 border-accent bg-panel" : "size-2 bg-edge ring-2 ring-panel")}
            style={{ left: `calc(0.5rem + (100% - 1rem) * ${index / 2})` }}
          />
        ))}
      </div>
      <p className={cx("text-xs font-semibold text-ink", ["text-left", "text-center", "text-right"][at])}>{BELIEF_VERDICT_META[verdict].label}</p>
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
          <RouteMap stops={body.ahead.map(({ when, what }, index) => ({ key: when + what, stop: index === body.ahead.length - 1 ? "end" : "ahead", title: when, text: what }))} />
        </Part>
      )}
      {body.directions.length > 0 && (
        <Part title="New directions">
          <ul className="grid gap-4 sm:grid-cols-2">
            {body.directions.map(({ title, why, firstStep }) => (
              <li key={title} className="flex flex-col gap-1 rounded-md border border-rule p-4 text-sm">
                <p className="font-semibold wrap-anywhere text-ink">{title}</p>
                <p className="wrap-anywhere text-ink-2">{why}</p>
                <p className="mt-auto flex gap-2 pt-3 wrap-anywhere text-ink">
                  <CornerDownRight aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
                  <span className="min-w-0">
                    <span className="sr-only">First step: </span>
                    {firstStep}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {body.opposite.length > 0 && (
        <Part title="What if the opposite is true?">
          <ul className="divide-y divide-rule">
            {body.opposite.map(({ belief, opposite, evidence, verdict }) => (
              <li key={belief} className="grid gap-x-6 gap-y-3 py-4 text-sm first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)]">
                <div>
                  <p className="text-xs text-muted">We believe</p>
                  <p className="font-semibold wrap-anywhere text-ink">{belief}</p>
                </div>
                <div className="sm:pt-1">
                  <Lean verdict={verdict} />
                </div>
                <div>
                  <p className="text-xs text-muted">The opposite</p>
                  <p className="font-semibold wrap-anywhere text-ink">{opposite}</p>
                </div>
                <p className="wrap-anywhere text-ink-2 sm:col-span-3">{evidence}</p>
              </li>
            ))}
          </ul>
        </Part>
      )}
    </div>
  );
}

interface GoalRecordViewProps {
  record: GoalRecord;
  /** The ones of its kind before it, latest first, to say what moved. */
  earlier: readonly GoalRecord[];
  /** The goal's progress up to it. */
  history: readonly ProgressPoint[];
  /** Today for the latest one, and when it was written for an earlier one. */
  now: Date;
  latest: boolean;
}

/** One review whole. */
export function GoalRecordView({ record, earlier, history, now, latest }: GoalRecordViewProps) {
  switch (record.kind) {
    case "status":
      return <StatusView body={record.body} before={earlier.flatMap((other) => (other.kind === "status" ? [other.body] : []))[0] ?? null} history={history} now={now} latest={latest} />;
    case "retro":
      return <RetroView body={record.body} earlier={earlier.flatMap((other) => (other.kind === "retro" ? [other.body] : []))} />;
    case "strategy":
      return <StrategyView body={record.body} />;
  }
}

/** Whether the goal is on track, as a status has it. */
export function OutlookBadge({ body }: { body: Pick<StatusBody, "outlook"> }) {
  return <MetaBadge meta={OUTLOOK_META} value={body.outlook} />;
}

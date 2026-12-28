import type { ReactNode } from "react";

import { cx } from "@/lib/cx";
import { change, type DayWindow } from "@/lib/backoffice";
import { dayOf } from "@/lib/dates";
import { formatDay, formatDuration, pluralize } from "@/lib/format";
import { formatCost, formatTokens } from "@/lib/queues";
import { routes } from "@/lib/routes";
import type { QueueUsage } from "@/server/domain/queue-usage";

import { WeekBars } from "../charts/week-bars";
import { TrackedLink } from "../tracked-link";
import { Card, CardBody, CardHeader } from "../ui/card";
import { ScrollX } from "../ui/scroll-x";
import { segment, SEGMENTED } from "../ui/segmented";
import { Stat, StatStrip } from "../ui/stat";
import { PINNED_CELL, TH } from "../ui/table";

const MINUTE = 60_000;
const minutes = (value: number | null) => (value === null || value === 0 ? "–" : formatDuration(value * MINUTE));
const cost = (micros: number) => (micros > 0 ? formatCost(micros) : "–");
/** "+20% on the 7 days before": the same length of time just before, or that there is nothing to compare with. */
function against(current: number, previous: number, days: number): string {
  const fraction = change(current, previous);
  if (fraction === null) return `none the ${days} days before`;
  const points = Math.round(fraction * 100);
  return points === 0 ? `as the ${days} days before` : `${points > 0 ? "+" : "−"}${Math.abs(points)}% on the ${days} days before`;
}
const dayLabel = (window: DayWindow) => formatDay(dayOf(window.to));

interface SpendRow {
  key: string;
  name: ReactNode;
  tokens: number;
  costMicros: number;
  minutes: number;
  tasks: number;
}

/** Who or what spent it, most tokens first, with each one's share as a bar beside its figure. */
function SpendTable({ caption, of, rows, total }: { caption: string; of: string; rows: readonly SpendRow[]; total: number }) {
  return (
    <ScrollX>
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-rule">
            <th scope="col" className={cx(TH, "pl-5 text-left", PINNED_CELL)}>
              {of}
            </th>
            {["Tokens", "Cost", "Time", "Tasks"].map((label) => (
              <th key={label} scope="col" className={cx(TH, "text-right last:pr-5")}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-rule last:border-b-0">
              <th scope="row" className={cx("min-w-36 py-2.5 pr-3 pl-5 text-left font-semibold text-ink", PINNED_CELL)}>
                {row.name}
                <span aria-hidden className="mt-1 block h-1 rounded-full bg-fill">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${total ? (row.tokens / total) * 100 : 0}%` }} />
                </span>
              </th>
              <td className="figure px-3 text-right text-ink">{formatTokens(row.tokens)}</td>
              <td className="figure px-3 text-right text-ink-2">{cost(row.costMicros)}</td>
              <td className="figure px-3 text-right whitespace-nowrap text-ink-2">{minutes(row.minutes)}</td>
              <td className="figure pr-5 pl-3 text-right text-ink-2">{row.tasks}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

/** What the queue spent and got done over a week or a month, in the numbers its agents reported. */
export function QueueUsageView({ usage, slug, queueId }: { usage: QueueUsage; slug: string; queueId: string }) {
  const { total, before, days } = usage;
  const windows = usage.byDay.map(({ day }) => ({ from: day, to: day }));
  const reported = total.tasks > 0;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-2">
          As agents report it. {usage.done > 0 && `${usage.doneReported} of ${pluralize(usage.done, "finished task")} came with a report.`}
        </p>
        <nav aria-label="Time window" className={SEGMENTED}>
          {[7, 30].map((window) => (
            <TrackedLink
              key={window}
              href={routes.queue(slug, queueId, { view: "usage", ...(window === 7 ? {} : { days: String(window) }) })}
              analytics={window === days ? undefined : { event: "queue_usage_window", params: { days: window === 7 ? "7" : "30" } }}
              aria-current={window === days ? "page" : undefined}
              className={segment(window === days)}
            >
              {window} days
            </TrackedLink>
          ))}
        </nav>
      </div>

      <StatStrip className="grid-cols-2 sm:grid-cols-4">
        <Stat label="Tasks done" value={usage.done} hint={against(usage.done, before.done, days)} />
        <Stat label="Tokens" value={formatTokens(total.tokens)} hint={against(total.tokens, before.tokens, days)} />
        <Stat label="Cost" value={formatCost(total.costMicros)} hint={against(total.costMicros, before.costMicros, days)} />
        <Stat label="Typical task" value={usage.medianMinutes === null ? "None yet" : formatDuration(usage.medianMinutes * MINUTE)} hint="from handed out to done" />
      </StatStrip>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Tasks done per day" description="Days start at 00:00 UTC. The latest day is still running." />
          <CardBody>
            <WeekBars label="Tasks done" unit="Day" windows={windows} values={usage.byDay.map((day) => day.done)} labelOf={dayLabel} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Tokens per day" />
          <CardBody>
            <WeekBars label="Tokens" unit="Day" windows={windows} values={usage.byDay.map((day) => day.tokens)} format={formatTokens} labelOf={dayLabel} />
          </CardBody>
        </Card>
      </div>

      {reported ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="By agent" />
            <SpendTable caption="Usage by agent" of="Agent" total={total.tokens} rows={usage.byAgent.map((row) => ({ ...row, key: row.agentId, name: row.agentName }))} />
          </Card>
          <Card>
            <CardHeader title="By model" />
            <SpendTable caption="Usage by model" of="Model" total={total.tokens} rows={usage.byModel.map((row) => ({ ...row, key: row.model, name: row.model }))} />
          </Card>
        </div>
      ) : (
        <p className="text-sm text-muted">No agent reported what its work cost in these {days} days. Agents add it when they finish or release a task.</p>
      )}
    </div>
  );
}

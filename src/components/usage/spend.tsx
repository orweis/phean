import type { ReactNode } from "react";

import { change, type DayWindow } from "@/lib/backoffice";
import { cx } from "@/lib/cx";
import { dayOf } from "@/lib/dates";
import { formatDay, formatDuration } from "@/lib/format";
import { formatCost, formatTokens } from "@/lib/queues";
import type { Tracked } from "@/lib/tracked";
import type { SpendOver } from "@/server/domain/usage-reports";

import { WeekBars } from "../charts/week-bars";
import { TrackedLink } from "../tracked-link";
import { Card, CardBody, CardHeader } from "../ui/card";
import { ScrollX } from "../ui/scroll-x";
import { segment, SEGMENTED } from "../ui/segmented";
import { PINNED_CELL, TH } from "../ui/table";

const MINUTE = 60_000;
export const spentTime = (value: number | null) => (value === null || value === 0 ? "–" : formatDuration(value * MINUTE));
const cost = (micros: number) => (micros > 0 ? formatCost(micros) : "–");
/** "+20% on the 7 days before": the same length of time just before, or that there is nothing to compare with. */
export function against(current: number, previous: number, days: number): string {
  const fraction = change(current, previous);
  if (fraction === null) return `none the ${days} days before`;
  const points = Math.round(fraction * 100);
  return points === 0 ? `as the ${days} days before` : `${points > 0 ? "+" : "−"}${Math.abs(points)}% on the ${days} days before`;
}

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
              <td className="figure px-3 text-right whitespace-nowrap text-ink-2">{spentTime(row.minutes)}</td>
              <td className="figure pr-5 pl-3 text-right text-ink-2">{row.tasks}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

/** The time window a usage view covers, as links. */
export function UsageWindow({ days, hrefOf, event }: { days: number; hrefOf: (days?: string) => string; event: "usage_window" | "queue_usage_window" }) {
  return (
    <nav aria-label="Time window" className={SEGMENTED}>
      {(["7", "30"] as const).map((window) => (
        <TrackedLink
          key={window}
          href={hrefOf(window === "7" ? undefined : window)}
          analytics={Number(window) === days ? undefined : ({ event, params: { days: window } } satisfies Tracked)}
          aria-current={Number(window) === days ? "page" : undefined}
          className={segment(Number(window) === days)}
        >
          {window} days
        </TrackedLink>
      ))}
    </nav>
  );
}

/** One figure of every day in the window, as bars. */
export function DayBars({ title, description, usage, of, format }: { title: string; description?: string; usage: SpendOver; of: "done" | "tokens" | "costMicros"; format?: (value: number) => string }) {
  const windows = usage.byDay.map(({ day }): DayWindow => ({ from: day, to: day }));
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody>
        <WeekBars label={title.replace(/ per day$/, "")} unit="Day" windows={windows} values={usage.byDay.map((day) => day[of])} format={format} labelOf={(window) => formatDay(dayOf(window.to))} />
      </CardBody>
    </Card>
  );
}

/** Who spent it and on which model. */
export function SpendTables({ usage }: { usage: SpendOver }) {
  const { total } = usage;
  return (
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
  );
}

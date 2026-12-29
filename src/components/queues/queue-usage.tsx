import { formatDuration, pluralize } from "@/lib/format";
import { formatCost, formatTokens } from "@/lib/queues";
import { routes } from "@/lib/routes";
import type { SpendOver } from "@/server/domain/usage-reports";

import { Stat, StatStrip } from "../ui/stat";
import { against, DayBars, SpendTables, UsageWindow } from "../usage/spend";

/** What the queue spent and got done over a week or a month, in the numbers its agents reported. */
export function QueueUsageView({ usage, slug, queueId }: { usage: SpendOver; slug: string; queueId: string }) {
  const { total, before, days } = usage;
  const reported = total.tasks > 0;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-2">
          As agents report it. {usage.done > 0 && `${usage.doneReported} of ${pluralize(usage.done, "finished task")} came with a report.`}
        </p>
        <UsageWindow days={days} event="queue_usage_window" hrefOf={(window) => routes.queue(slug, queueId, { view: "usage", days: window })} />
      </div>

      <StatStrip className="grid-cols-2 sm:grid-cols-4">
        <Stat label="Tasks done" value={usage.done} hint={against(usage.done, before.done, days)} />
        <Stat label="Tokens" value={formatTokens(total.tokens)} hint={against(total.tokens, before.tokens, days)} />
        <Stat label="Cost" value={formatCost(total.costMicros)} hint={against(total.costMicros, before.costMicros, days)} />
        <Stat label="Typical task" value={usage.medianMinutes === null ? "None yet" : formatDuration(usage.medianMinutes * 60_000)} hint="from handed out to done" />
      </StatStrip>

      <div className="grid gap-6 lg:grid-cols-2">
        <DayBars title="Tasks done per day" description="Days start at 00:00 UTC. The latest day is still running." usage={usage} of="done" />
        <DayBars title="Tokens per day" usage={usage} of="tokens" format={formatTokens} />
      </div>

      {reported ? (
        <SpendTables usage={usage} />
      ) : (
        <p className="text-sm text-muted">No agent reported what its work cost in these {days} days. Agents add it when they finish or release a task.</p>
      )}
    </div>
  );
}

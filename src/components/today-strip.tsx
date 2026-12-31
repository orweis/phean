import { OPEN_TASK_STATUSES } from "@/lib/domain";
import { pluralize } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { WorkspaceStats } from "@/server/domain/overview";

import { FlowStat } from "./charts/flow-bar";
import { Stat, StatStrip } from "./ui/stat";

/** Open work by station, then the figures that say whether the line is on time: the top of the On the line card. */
export function TodayStrip({ stats, slug }: { stats: WorkspaceStats; slug: string }) {
  return (
    <section aria-label="Today on the line">
      <StatStrip className="grid-cols-3 lg:grid-cols-[minmax(0,2.2fr)_repeat(3,minmax(0,1fr))]" inCard>
        <FlowStat
          label="Open work by status"
          figure={pluralize(stats.openTasks, "task")}
          counts={stats.tasksByStatus}
          stations={OPEN_TASK_STATUSES}
          hrefFor={(status) => routes.tasksByStatus(slug, status)}
        />
        <Stat label="Late" value={stats.overdue} tone={stats.overdue ? "danger" : undefined} hint="past due, still open" href={stats.overdue ? "#late" : undefined} />
        <Stat label="Due this week" value={stats.dueThisWeek} hint="next 7 days" href={routes.timeline(slug)} />
        <Stat
          label="Done, last 7 days"
          value={stats.doneLast7Days}
          tone={stats.doneLast7Days ? "success" : undefined}
          hint="on the timeline"
          href={routes.timeline(slug, { days: "14" })}
        />
      </StatStrip>
    </section>
  );
}

import { Gauge } from "lucide-react";

import { cx } from "@/lib/cx";
import { formatDuration, timeAgo } from "@/lib/format";
import { formatAmount, hasRenewed, LIMIT_STATE_META, limitState, runsOutAt, until, windowPassed, type BeyondPlan, type LimitState, type PlanLimit } from "@/lib/usage";
import type { UsageOverview } from "@/server/domain/agent-usage";

import { MetaBadge } from "../ui/badge";
import { Card, CardHeader } from "../ui/card";
import { EmptyState } from "../ui/stat";

type Plan = UsageOverview["plans"][number];

const FILL: Record<LimitState, string> = {
  ok: "bg-accent",
  fast: "bg-wait",
  near: "bg-wait",
  beyond: "bg-late",
  spent: "bg-late",
  renewed: "bg-accent",
};

/** What is known of when a limit renews: "renews in 2 h 5 min", "renews every 7 d", or that it did. */
function renewal(limit: PlanLimit, now: Date): string | null {
  if (hasRenewed(limit, now)) return `renewed ${timeAgo(limit.resetsAt, now)}, not reported on since`;
  if (limit.resetsAt) return `renews ${until(new Date(limit.resetsAt), now)}`;
  return limit.windowMinutes ? `renews every ${formatDuration(limit.windowMinutes * 60_000)}` : null;
}

/** One limit: how much is used as a bar, with a mark where an even pace would be now, and the same in words. */
function Limit({ limit, plan, now }: { limit: PlanLimit; plan: Plan; now: Date }) {
  const state = limitState(limit, plan, now);
  const renewed = state === "renewed";
  const used = renewed ? 0 : Math.min(100, limit.usedPercent);
  const passed = renewed ? null : windowPassed(limit, now);
  const out = renewed ? null : runsOutAt(limit, plan.reportedAt);
  const percent = `${Math.round(limit.usedPercent)}%`;
  const label = `${limit.name}${limit.only ? `, ${limit.only} only` : ""}`;
  const details = [
    limit.used !== null && limit.limit !== null && !renewed && `${formatAmount(limit.used, limit.unit === "usd" ? "usd" : null)} of ${formatAmount(limit.limit, limit.unit)}`,
    renewal(limit, now),
    out && (out > now ? `at this pace it runs out ${until(out, now)}` : "at the pace of the last report it has run out"),
  ].filter(Boolean);
  return (
    <li data-limit={limit.name} data-state={state} className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-sm text-ink">
          <span className="font-semibold">{limit.name}</span>
          {limit.only && <span className="text-muted"> · {limit.only} only</span>}
        </p>
        <p className="flex items-center gap-2 text-sm">
          <span className="figure text-ink">{renewed ? `was ${percent}` : `${percent} used`}</span>
          {state !== "ok" && <MetaBadge meta={LIMIT_STATE_META} value={state} />}
        </p>
      </div>
      <div className="relative" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used)} aria-valuetext={renewed ? `Renewed; was ${percent} used` : `${percent} used, ${LIMIT_STATE_META[state].label.toLowerCase()}`}>
        <div className="h-2 overflow-hidden rounded-full bg-fill">
          <div className={cx("h-full rounded-full motion-safe:animate-reveal-x", FILL[state])} style={{ width: `${used}%` }} />
        </div>
        {passed !== null && passed < 1 && <span aria-hidden title={`${Math.round(passed * 100)}% of the window has passed`} className="absolute -top-0.5 h-3 w-0.5 rounded-full bg-ink-2" style={{ left: `${passed * 100}%` }} />}
      </div>
      {details.length > 0 && <p className="text-xs text-muted first-letter:uppercase">{details.join(" · ")}</p>}
    </li>
  );
}

/** Usage past the plan's limits: whether it is on, and how much of it there is. */
function Beyond({ beyond, now }: { beyond: BeyondPlan; now: Date }) {
  const { used, limit, balance, unit } = beyond;
  const renewed = hasRenewed(beyond, now);
  const parts = beyond.enabled
    ? [
        used !== null && !renewed && (limit !== null ? `${formatAmount(used, unit)} of ${formatAmount(limit, unit)} spent` : `${formatAmount(used, unit)} spent, no cap reported`),
        (used === null || renewed) && limit !== null && `up to ${formatAmount(limit, unit)}`,
        balance !== null && `${formatAmount(balance, unit)} prepaid left`,
        beyond.resetsAt && (renewed ? "renewed since the last report" : `renews ${until(new Date(beyond.resetsAt), now)}`),
      ].filter(Boolean)
    : ["work stops at the limits"];
  return (
    <p data-beyond={beyond.enabled ? "on" : "off"} className="border-t border-rule pt-3 text-xs text-ink-2">
      <span className="font-semibold text-ink">Past the limits: {beyond.enabled ? "on" : "off"}</span>
      {parts.length > 0 && ` · ${parts.join(" · ")}`}
    </p>
  );
}

/** What is left of every plan the agents reported on, a card each. */
export function Plans({ plans, now }: { plans: readonly Plan[]; now: Date }) {
  if (plans.length === 0) {
    return (
      <Card>
        <CardHeader title="Plan limits" />
        <EmptyState icon={<Gauge />} title="No limits reported yet">
          When an agent reports, its limits show here with how much is used, when each one renews, and what is spent past them.
        </EmptyState>
      </Card>
    );
  }
  return (
    <section aria-labelledby="plan-limits" className="space-y-3">
      <h2 id="plan-limits" className="text-md font-semibold tracking-title text-ink">
        Plan limits
      </h2>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {plans.map((plan) => (
          <Card key={plan.key} data-plan={plan.name}>
            <header className="border-b border-rule/70 px-5 py-3.5">
              <h3 className="text-sm font-semibold text-ink">{plan.name || `${plan.agents[0]}'s plan`}</h3>
              <p className="text-xs text-muted">
                {plan.name && `${plan.agents.join(", ")} · `}reported {timeAgo(plan.reportedAt, now)}
                {plan.agents.length > 1 && ` by ${plan.agents[0]}`}
              </p>
            </header>
            <div className="space-y-4 px-5 py-4">
              {plan.limits.length > 0 ? (
                <ul className="space-y-4">
                  {plan.limits.map((limit, index) => (
                    <Limit key={index} limit={limit} plan={plan} now={now} />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">It has no limits its agent can see.</p>
              )}
              {plan.beyond && <Beyond beyond={plan.beyond} now={now} />}
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}

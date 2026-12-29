import type { Metadata } from "next";

import { AgentsTabs } from "@/components/agent-messaging/agents-tabs";
import { PageHeader } from "@/components/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Stat, StatStrip } from "@/components/ui/stat";
import { Plans } from "@/components/usage/plans";
import { Reporting } from "@/components/usage/reporting";
import { against, DayBars, SpendTables, spentTime, UsageWindow } from "@/components/usage/spend";
import { formatCost, formatTokens } from "@/lib/queues";
import { queryParam, routes } from "@/lib/routes";
import { limitState } from "@/lib/usage";
import { requireWorkspace } from "@/server/auth/session";
import { listHeldMessages } from "@/server/domain/agent-messaging";
import { getUsage } from "@/server/domain/agent-usage";
import { can } from "@/server/domain/policy";

export const metadata: Metadata = { title: "Agent usage" };

/**
 * What every agent uses, on a queue or not: what is left of its plans and when they renew, what it
 * spent, and when it was asked to say so. Until someone asks, asking comes first.
 */
export default async function AgentUsagePage({ params, searchParams }: PageProps<"/w/[slug]/agents/usage">) {
  const { slug } = await params;
  const { ctx } = await requireWorkspace(slug);
  const days = queryParam((await searchParams).days) === "30" ? 30 : 7;
  const [overview, held] = await Promise.all([getUsage(ctx, { days }), can(ctx.actor, "guest:review") ? listHeldMessages(ctx, {}) : []]);
  const now = new Date();
  const { spend, plans, reporters } = overview;
  const { total, before } = spend;
  const tight = plans.flatMap((plan) => plan.limits.map((limit) => limitState(limit, plan, now))).filter((state) => state !== "ok" && state !== "renewed").length;
  const nobodyAsked = reporters.every((reporter) => reporter.every === "off");
  const reporting = <Reporting overview={overview} slug={slug} now={now} />;

  return (
    <>
      <PageHeader
        title="Agents"
        description="What your agents use and what is left of their plans, in the numbers they report. Phean does not measure or estimate any of it."
        actions={
          !nobodyAsked && (
            <ButtonLink href="#reporting" variant="ghost" size="sm">
              When agents report
            </ButtonLink>
          )
        }
      />
      <AgentsTabs slug={slug} current="usage" held={held.length} />
      <div className="space-y-6">
        {nobodyAsked && reporting}
        <Plans plans={plans} now={now} />
        <section aria-labelledby="usage-spent" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="usage-spent" className="text-md font-semibold tracking-title text-ink">
              Used
            </h2>
            <UsageWindow days={days} event="usage_window" hrefOf={(window) => routes.agentUsage(slug, { days: window })} />
          </div>
          <StatStrip className="grid-cols-2 sm:grid-cols-4">
            <Stat label="Tokens" value={formatTokens(total.tokens)} hint={against(total.tokens, before.tokens, days)} />
            <Stat label="Cost" value={formatCost(total.costMicros)} hint={against(total.costMicros, before.costMicros, days)} />
            <Stat label="Time worked" value={spentTime(total.minutes)} hint={`${spend.doneReported} of ${spend.done} tasks reported`} />
            <Stat label="Limits to watch" value={tight} hint="spent or close to it" tone={tight ? "warning" : undefined} />
          </StatStrip>
          {spend.byAgent.some((row) => row.tokens || row.costMicros || row.minutes) ? (
            <>
              <div className="grid gap-6 lg:grid-cols-2">
                <DayBars title="Tokens per day" description="Days start at 00:00 UTC. The latest day is still running." usage={spend} of="tokens" format={formatTokens} />
                <DayBars title="Cost per day" usage={spend} of="costMicros" format={formatCost} />
              </div>
              <SpendTables usage={spend} />
            </>
          ) : (
            <p className="text-sm text-muted">No agent reported what it used in these {days} days.</p>
          )}
        </section>
        {!nobodyAsked && reporting}
      </div>
    </>
  );
}

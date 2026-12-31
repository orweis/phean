import { DAY_MS } from "./dates";
import type { Tone } from "./domain";
import { formatDuration } from "./format";

/**
 * What agents say is left of their own plans, and when they were asked to say it. Phean never
 * measures or estimates either: these rules only read reports, and say when one is out of date.
 * Client-safe.
 */

const MINUTE_MS = 60_000;

export const USAGE_UNITS = ["tokens", "usd", "credits", "requests", "messages", "minutes"] as const;
export type UsageUnit = (typeof USAGE_UNITS)[number];

export const USAGE_LIMITS = { plans: 8, limits: 12, name: 60, note: 1000 } as const;

/** One limit of a plan as its agent reported it: "5-hour", "Weekly". */
export interface PlanLimit {
  name: string;
  /** Above 100 when the plan counts what goes past it. */
  usedPercent: number;
  used: number | null;
  limit: number | null;
  unit: UsageUnit | null;
  /** How long the window is; null for one that does not renew, or whose length the agent cannot see. */
  windowMinutes: number | null;
  /** ISO. When this window ends and the limit is whole again. */
  resetsAt: string | null;
  /** What it covers, when that is not everything: one model, one feature. */
  only: string | null;
}

/** Work past the plan's limits: extra usage, credits, on-demand spending. */
export interface BeyondPlan {
  enabled: boolean;
  used: number | null;
  limit: number | null;
  /** Prepaid and still there. */
  balance: number | null;
  unit: UsageUnit;
  resetsAt: string | null;
}

export interface ReportedPlan {
  name: string;
  limits: PlanLimit[];
  beyond: BeyondPlan | null;
  reportedAt: Date;
}

// Limits

/** A limit reported without a renewal time is trusted this long. */
const TRUST_MS = DAY_MS / 4;
/** From here a limit is worth a look. */
export const NEAR_PERCENT = 80;
/** Less of the window than this says nothing about the pace. */
const PACE_FROM = 0.1;

/** `renewed`: its window ended after the report, so what is used now is unknown. */
export const LIMIT_STATES = ["ok", "fast", "near", "beyond", "spent", "renewed"] as const;
export type LimitState = (typeof LIMIT_STATES)[number];

export const LIMIT_STATE_META: Record<LimitState, { label: string; tone: Tone }> = {
  ok: { label: "On track", tone: "success" },
  fast: { label: "Runs out early", tone: "warning" },
  near: { label: "Nearly spent", tone: "warning" },
  beyond: { label: "On extra usage", tone: "danger" },
  spent: { label: "Spent", tone: "danger" },
  renewed: { label: "Renewed", tone: "neutral" },
};

const at = (iso: string | null) => (iso ? new Date(iso) : null);

/** Whether a plan can still pay for work past its limits. */
export function beyondOpen(beyond: BeyondPlan | null): boolean {
  if (!beyond?.enabled) return false;
  if (beyond.limit !== null && beyond.used !== null && beyond.used >= beyond.limit) return false;
  return beyond.balance === null || beyond.balance > 0;
}

export const hasRenewed = (limit: Pick<PlanLimit, "resetsAt">, now: Date) => limit.resetsAt !== null && new Date(limit.resetsAt) <= now;

/** How much of the window had passed at `when`, 0 to 1; null when the report does not say. */
export function windowPassed(limit: Pick<PlanLimit, "windowMinutes" | "resetsAt">, when: Date): number | null {
  const end = at(limit.resetsAt);
  if (!end || !limit.windowMinutes) return null;
  const length = limit.windowMinutes * MINUTE_MS;
  return Math.min(1, Math.max(0, 1 - (end.getTime() - when.getTime()) / length));
}

/** When the limit runs out if work goes on as it did up to the report; null when it lasts until it renews, or no one can tell. */
export function runsOutAt(limit: PlanLimit, reportedAt: Date): Date | null {
  const passed = windowPassed(limit, reportedAt);
  if (passed === null || passed < PACE_FROM || limit.usedPercent <= 0 || limit.usedPercent >= 100) return null;
  const lasts = passed * (100 / limit.usedPercent);
  if (lasts >= 1) return null;
  return new Date(new Date(limit.resetsAt!).getTime() - (1 - lasts) * limit.windowMinutes! * MINUTE_MS);
}

export function limitState(limit: PlanLimit, plan: Pick<ReportedPlan, "beyond" | "reportedAt">, now: Date): LimitState {
  if (hasRenewed(limit, now)) return "renewed";
  if (limit.usedPercent >= 100) return beyondOpen(plan.beyond) ? "beyond" : "spent";
  if (limit.usedPercent >= NEAR_PERCENT) return "near";
  return runsOutAt(limit, plan.reportedAt) ? "fast" : "ok";
}

/** What a queue balances by: the least any limit of the plan leaves, and until when. */
export interface Allowance {
  /** 0 to 100. */
  left: number;
  resetsAt: Date | null;
  /** Nothing is left of the plan itself, and it pays for more. */
  beyond: boolean;
}

/** Where one plan stands: its general limits that still count, and what they leave. */
export interface PlanStanding<P extends ReportedPlan = ReportedPlan> extends Allowance {
  plan: P;
  /** The limits that count now; empty when every one has renewed since the report. */
  limits: PlanLimit[];
}

/**
 * The plan an agent works on: with several, the one with the most left. A plan is as spent as its
 * tightest limit. Limits on one model or feature do not stop the agent, so they do not count, nor do
 * limits that have renewed since, or old reports that never said when they would. Null when nothing
 * reported can still be trusted.
 */
export function standingPlan<P extends ReportedPlan>(plans: readonly P[], now: Date): PlanStanding<P> | null {
  const each = plans.flatMap((plan): PlanStanding<P>[] => {
    const standing = plan.limits.filter((limit) => !limit.only && (limit.resetsAt ? !hasRenewed(limit, now) : now.getTime() - plan.reportedAt.getTime() < TRUST_MS));
    if (standing.length === 0) return plan.limits.some((limit) => !limit.only && hasRenewed(limit, now)) ? [{ plan, limits: [], left: 100, resetsAt: null, beyond: false }] : [];
    const left = Math.max(0, Math.min(...standing.map((limit) => 100 - limit.usedPercent)));
    // Work goes on once the last of the spent limits renews.
    const tightest = standing.filter((limit) => Math.max(0, 100 - limit.usedPercent) === left);
    const ends = tightest.map((limit) => at(limit.resetsAt)?.getTime() ?? plan.reportedAt.getTime() + TRUST_MS);
    return [{ plan, limits: standing, left: Math.round(left), resetsAt: new Date(Math.max(...ends)), beyond: left === 0 && beyondOpen(plan.beyond) }];
  });
  return each.sort((a, b) => b.left - a.left || Number(b.beyond) - Number(a.beyond))[0] ?? null;
}

/** What an agent has left, of the plan it works on. */
export function allowanceOf(plans: readonly ReportedPlan[], now: Date): Allowance | null {
  const standing = standingPlan(plans, now);
  return standing && { left: standing.left, resetsAt: standing.resetsAt, beyond: standing.beyond };
}

/** A plan several agents may draw on: what was said of it last, and by whom. */
export interface SharedPlan extends ReportedPlan {
  key: string;
  /** The agent that reported last. */
  reportedBy: string;
  /** Every agent that says it works on this plan, the latest to report first. */
  agentIds: string[];
}

/**
 * Agents of one person that name the same plan share it, so the latest word on it counts for all of
 * them. A plan without a name is its agent's own.
 */
export function sharedPlans(rows: readonly (ReportedPlan & { agentId: string; ownerId: string | null })[]): SharedPlan[] {
  const plans = new Map<string, SharedPlan>();
  for (const { agentId, ownerId, ...plan } of [...rows].sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime())) {
    const key = plan.name && ownerId ? `${ownerId}|${plan.name.toLowerCase()}` : `${agentId}|${plan.name.toLowerCase()}`;
    const known = plans.get(key);
    if (known) known.agentIds.push(agentId);
    else plans.set(key, { ...plan, key, reportedBy: agentId, agentIds: [agentId] });
  }
  return [...plans.values()];
}

const numbers = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat("en", { style: "currency", currency: "USD" });

/** "$12.40", "3.2M tokens". */
export function formatAmount(value: number, unit: UsageUnit | null): string {
  if (unit === "usd") return dollars.format(value);
  return unit ? `${numbers.format(value)} ${unit}` : numbers.format(value);
}

/** "in 2 h 5 min": how far off a moment is. */
export const until = (when: Date, now: Date) => `in ${formatDuration(Math.max(MINUTE_MS, when.getTime() - now.getTime()))}`;

// When agents report

/** When a person asked agents to report. `off`: not asked, so an agent reports only with a queue's tasks. */
export const USAGE_CADENCES = ["off", "task", "session", "hourly", "six_hours", "daily"] as const;
export type UsageCadence = (typeof USAGE_CADENCES)[number];

export const USAGE_CADENCE_META: Record<UsageCadence, { label: string; minutes: number | null; instruction: string }> = {
  off: { label: "Not asked", minutes: null, instruction: "" },
  task: { label: "With each task they finish", minutes: null, instruction: "Report your usage and limits each time you finish or let go of a task." },
  session: { label: "At the end of each session", minutes: null, instruction: "Report your usage and limits at the end of each session." },
  hourly: { label: "Every hour while they work", minutes: 60, instruction: "While you work, report your usage and limits every hour, and once more when you stop." },
  six_hours: { label: "Every 6 hours while they work", minutes: 360, instruction: "While you work, report your usage and limits every 6 hours, and once more when you stop." },
  daily: { label: "Once a day", minutes: 1440, instruction: "Report your usage and limits once a day, on every day you work." },
};

/** What a person asked for: when, and anything else in their own words. */
export interface UsageReporting {
  every: UsageCadence;
  note: string;
}
export const NO_REPORTING: UsageReporting = { every: "off", note: "" };

/** The instruction as an agent reads it; empty when it was not asked. */
export const reportingInstruction = ({ every, note }: UsageReporting) => (every === "off" ? "" : [USAGE_CADENCE_META[every].instruction, note].filter(Boolean).join(" "));

/** The same, to paste to an agent: it names the skill, since a chat may not have it at hand. */
export const reportingPrompt = (reporting: UsageReporting) =>
  `${reportingInstruction(reporting)} Use Phean's report_usage tool, as the phean-usage skill (skill://phean-usage/SKILL.md) explains: what you used since your last report, and every limit of your plan you can see, with how much is used and when it renews. Never estimate a number you cannot see.`;

/** What Phean knows of an agent's reporting. */
export interface ReporterState extends UsageReporting {
  live: boolean;
  lastSeenAt: Date | null;
  lastReportedAt: Date | null;
  remindedAt: Date | null;
}

export const REPORT_STANDINGS = ["not_asked", "never", "late", "reported"] as const;
export type ReportStanding = (typeof REPORT_STANDINGS)[number];
export const REPORT_STANDING_META: Record<ReportStanding, { label: string; tone: Tone }> = {
  not_asked: { label: "Not asked", tone: "neutral" },
  never: { label: "No report yet", tone: "warning" },
  late: { label: "Late", tone: "warning" },
  reported: { label: "Reports", tone: "success" },
};

/** An agent seen this little after a report was only finishing it. */
const SETTLE_MS = 5 * MINUTE_MS;
const time = (when: Date | null) => when?.getTime() ?? 0;

/** Whether it worked since `when`. */
const workedSince = (agent: Pick<ReporterState, "lastSeenAt">, when: number) => time(agent.lastSeenAt) > when + (when ? SETTLE_MS : 0);

/** Whether a report is overdue: an interval was asked for, it passed, and the agent worked meanwhile. */
function overdue(agent: ReporterState, now: Date): boolean {
  const { minutes } = USAGE_CADENCE_META[agent.every];
  const last = time(agent.lastReportedAt);
  return minutes !== null && workedSince(agent, last) && now.getTime() - last >= minutes * MINUTE_MS;
}

export function reportStanding(agent: ReporterState, now: Date): ReportStanding {
  if (!agent.lastReportedAt) return agent.every === "off" ? "not_asked" : "never";
  return overdue(agent, now) ? "late" : "reported";
}

/** Whether to remind an agent now: overdue, and not reminded within the interval. One that did nothing since has nothing to say. */
export function reminderDue(agent: ReporterState, now: Date): boolean {
  const { minutes } = USAGE_CADENCE_META[agent.every];
  return agent.live && overdue(agent, now) && workedSince(agent, time(agent.remindedAt)) && now.getTime() - time(agent.remindedAt) >= minutes! * MINUTE_MS;
}

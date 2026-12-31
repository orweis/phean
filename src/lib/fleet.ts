import type { AgentStatus } from "./domain";
import { DAY_MS } from "./dates";
import { timeAgo } from "./format";
import { limitState, standingPlan, type LimitState, type PlanLimit, type SharedPlan } from "./usage";

/**
 * The fleet on the Overview: where each agent stands, which come first, and what its plan has left.
 * Pure rules over what the server read. Client-safe.
 */

/** Most urgent first; an agent is in the first that holds. */
export const FLEET_STATES = ["needs_you", "ended", "approver_left", "quiet", "working", "unstarted", "free"] as const;
export type FleetState = (typeof FLEET_STATES)[number];

export const FLEET_STATE_LABELS: Record<FleetState, string> = {
  needs_you: "Needs you",
  ended: "Access ended",
  approver_left: "Approver left",
  quiet: "Gone quiet",
  working: "Working",
  unstarted: "Not started",
  free: "Free",
};

export function fleetState({ status, asks, holding, seen }: { status: AgentStatus; asks: number; holding: number; seen: boolean }): FleetState {
  if (asks > 0) return "needs_you";
  if (status === "expired") return "ended";
  if (status === "approver_left") return "approver_left";
  if (holding === 0) return seen ? "free" : "unstarted";
  return status === "active" ? "working" : "quiet";
}

/** What the board says of an agent's plan. */
export type FleetPlan =
  | {
      state: LimitState;
      plan: string;
      /** Null once every limit has renewed: what is used now is unknown. */
      limit: PlanLimit | null;
      reportedAt: Date;
      /** Other agents on the same plan. */
      sharedWith: number;
    }
  | { state: "stale"; reportedAt: Date };

/** The worst news first. */
const WORRY: readonly LimitState[] = ["spent", "beyond", "near", "fast", "ok", "renewed"];

/** The plan an agent works on, by the limit that should worry a person most; null when nothing was reported. */
export function fleetPlan(plans: readonly SharedPlan[], now: Date): FleetPlan | null {
  if (plans.length === 0) return null;
  const standing = standingPlan(plans, now);
  if (!standing) return { state: "stale", reportedAt: new Date(Math.max(...plans.map((plan) => plan.reportedAt.getTime()))) };
  const { plan, limits } = standing;
  const said = { plan: plan.name, reportedAt: plan.reportedAt, sharedWith: plan.agentIds.length - 1 };
  const [worst] = limits
    .map((limit) => ({ limit, state: limitState(limit, plan, now) }))
    .sort((a, b) => WORRY.indexOf(a.state) - WORRY.indexOf(b.state) || b.limit.usedPercent - a.limit.usedPercent);
  return worst ? { ...said, ...worst } : { ...said, state: "renewed", limit: null };
}

/** A stretch of time in its largest unit, for a line with no room for more: "40 min", "5 h", "3 d". */
export function roughly(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} d`;
}

/** Whether a plan is worth a person's look. */
export const planWorries = (plan: FleetPlan | null): boolean => plan !== null && ["spent", "beyond", "near", "fast"].includes(plan.state);

interface Standing {
  state: FleetState;
  plan: FleetPlan | null;
  lastSeenAt: Date | null;
}

/** An agent that cannot go on, or stopped, without having asked anything. */
export const inTrouble = ({ state, plan }: Pick<Standing, "state" | "plan">) => state === "ended" || state === "approver_left" || state === "quiet" || (state !== "needs_you" && plan?.state === "spent");

/** Who needs a person, then who is in trouble (a spent plan after one gone quiet), then who works, then who is free; the last seen first. */
export function byFleetOrder(a: Standing, b: Standing): number {
  const rank = (one: Standing) => (inTrouble(one) && FLEET_STATES.indexOf(one.state) > FLEET_STATES.indexOf("quiet") ? FLEET_STATES.indexOf("quiet") + 0.5 : FLEET_STATES.indexOf(one.state));
  return rank(a) - rank(b) || (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0);
}

/** Rows shown before the rest fold, on a phone and from there up. */
export const FLEET_ROWS = { phone: 3, wide: 6 } as const;

/** The words that unfold the board, saying what is behind them. Empty when nothing is. */
export function foldedLabel(rows: readonly Pick<Standing, "state" | "plan">[], shown: number): string {
  const folded = rows.slice(shown);
  if (folded.length === 0) return "";
  const asking = folded.filter((row) => row.state === "needs_you").length;
  const troubled = folded.filter(inTrouble).length;
  const extra = folded.filter((row) => row.state !== "needs_you" && !inTrouble(row) && row.plan?.state === "beyond").length;
  const more = [asking > 0 && `${asking} more ${asking === 1 ? "needs" : "need"} you`, troubled > 0 && `${troubled} more in trouble`, extra > 0 && `${extra} more on extra usage`].filter(Boolean);
  return `Show all ${rows.length} agents${more.length ? `: ${more.join(", ")}` : ""}`;
}

/** From here the end of an agent's access is worth a look. */
const ENDS_SOON_MS = 3 * DAY_MS;

/** How long an agent may go on, in words, and whether that is worth a look. */
export function accessLeft(endsAt: Date | null, now: Date): { words: string; soon: boolean } {
  if (!endsAt) return { words: "no end date", soon: false };
  const left = endsAt.getTime() - now.getTime();
  if (left <= 0) return { words: `ended ${timeAgo(endsAt, now)}`, soon: true };
  const days = Math.floor(left / DAY_MS);
  return { words: days < 1 ? `ends ${timeAgo(endsAt, now)}` : `for ${days} more ${days === 1 ? "day" : "days"}`, soon: left < ENDS_SOON_MS };
}

/** An agent whose access ended this long ago, holding nothing, is no longer of the fleet. */
export const GONE_AFTER_MS = 7 * DAY_MS;

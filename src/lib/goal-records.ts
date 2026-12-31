import type { EnumMeta, PlanReason } from "./domain";

/**
 * What a goal's orchestrator writes when it steps back from planning (docs/queues/REVIEWS.md): a
 * status, a retro and a strategy, each on its own clock. A goal here is a `queue` in the code. The
 * rules for when one is due are pure and client-safe; judging is the orchestrator's.
 */
export const RECORD_KINDS = ["status", "retro", "strategy"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const RECORD_KIND_META: Record<RecordKind, EnumMeta> = {
  status: { label: "Status", tone: "neutral" },
  retro: { label: "Retro", tone: "neutral" },
  strategy: { label: "Strategy", tone: "neutral" },
};

export const RECORD_CADENCES = ["every_run", "6h", "12h", "day", "3d", "week", "off"] as const;
export type RecordCadence = (typeof RECORD_CADENCES)[number];
export const RECORD_CADENCE_META: Record<RecordCadence, EnumMeta> = {
  every_run: { label: "After every run, at least daily", tone: "neutral" },
  "6h": { label: "Every 6 hours", tone: "neutral" },
  "12h": { label: "Every 12 hours", tone: "neutral" },
  day: { label: "Once a day", tone: "neutral" },
  "3d": { label: "Every 3 days", tone: "neutral" },
  week: { label: "Once a week", tone: "neutral" },
  off: { label: "Never", tone: "neutral" },
};
/** A retro or a strategy after every run would cost more than it teaches. */
export const SLOW_CADENCES = RECORD_CADENCES.filter((cadence) => cadence !== "every_run");
export const cadencesOf = (kind: RecordKind): readonly RecordCadence[] => (kind === "status" ? RECORD_CADENCES : SLOW_CADENCES);

const HOUR_MS = 3_600_000;
const CADENCE_HOURS: Record<Exclude<RecordCadence, "off">, number> = { every_run: 24, "6h": 6, "12h": 12, day: 24, "3d": 72, week: 168 };

/** An owed record that was asked for and not written is asked for again after this long. */
export const ASK_AGAIN_MINUTES = 60;

export const RECORD_REASON = { status: "status_due", retro: "retro_due", strategy: "strategy_due" } as const satisfies Record<RecordKind, PlanReason>;

/** What the rules read of a goal's records. */
export interface RecordClock {
  every: Readonly<Record<RecordKind, RecordCadence>>;
  /** When the latest of each kind was written. */
  last: Readonly<Partial<Record<RecordKind, Date>>>;
  /** When each was last asked for. */
  asked: Readonly<Partial<Record<RecordKind, Date>>>;
  lastPlannedAt: Date | null;
  createdAt: Date;
}

/**
 * The records owed now. Nothing is owed before the first run, which has nothing to look back on; the
 * first retro waits for a whole interval of work.
 */
export function dueRecords({ every, last, lastPlannedAt, createdAt }: Omit<RecordClock, "asked">, now: Date): RecordKind[] {
  if (!lastPlannedAt) return [];
  return RECORD_KINDS.filter((kind) => {
    const cadence = every[kind];
    if (cadence === "off") return false;
    const written = last[kind];
    if (cadence === "every_run" && (!written || lastPlannedAt > written)) return true;
    const since = written ?? (kind === "retro" ? createdAt : null);
    return !since || now.getTime() - since.getTime() >= CADENCE_HOURS[cadence] * HOUR_MS;
  });
}

/** Of the records owed, those to ask for now: each once, then hourly until it is written. */
export function recordsToAsk(clock: RecordClock, now: Date): RecordKind[] {
  return dueRecords(clock, now).filter((kind) => {
    const asked = clock.asked[kind];
    const written = clock.last[kind];
    return !asked || (written && written > asked) || now.getTime() - asked.getTime() >= ASK_AGAIN_MINUTES * 60_000;
  });
}

export const OUTLOOKS = ["on_track", "at_risk", "off_track", "reached", "unclear"] as const;
export type Outlook = (typeof OUTLOOKS)[number];
export const OUTLOOK_META: Record<Outlook, EnumMeta> = {
  on_track: { label: "On track", tone: "success" },
  at_risk: { label: "At risk", tone: "warning" },
  off_track: { label: "Off track", tone: "danger" },
  reached: { label: "Reached", tone: "success" },
  unclear: { label: "Too early to say", tone: "neutral" },
};

export const CONFIDENCES = ["low", "medium", "high"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

export const BELIEF_VERDICTS = ["holds", "shaken", "overturned"] as const;
export type BeliefVerdict = (typeof BELIEF_VERDICTS)[number];
export const BELIEF_VERDICT_META: Record<BeliefVerdict, EnumMeta> = {
  holds: { label: "Still holds", tone: "neutral" },
  shaken: { label: "In doubt", tone: "neutral" },
  overturned: { label: "Overturned", tone: "neutral" },
};

export const LESSON_AUDIENCES = ["orchestrator", "team", "worker"] as const;
export type LessonAudience = (typeof LESSON_AUDIENCES)[number];

export const RECORD_LIMITS = { headline: 200, line: 300, paragraph: 1200, list: 8, swot: 4, workers: 50, lessonsPerAudience: 12, message: 2000, chat: 30 } as const;

export interface StatusBody {
  outlook: Outlook;
  /** How far along the goal is, in percent, in the orchestrator's judgment. */
  progress: number;
  done: string[];
  next: string[];
  milestones: { title: string; by: string | null; done: boolean }[];
  estimate: { earliest: string | null; likely: string | null; latest: string | null; confidence: Confidence; basis: string } | null;
  predictions: string[];
  swot: { strengths: string[]; weaknesses: string[]; opportunities: string[]; threats: string[] };
}

export interface Score {
  score: number;
  why: string;
}

export interface RetroBody {
  scores: { orchestrator: Score; team: Score; workers: (Score & { agentId: string; name: string })[] };
  wentWell: string[];
  wentBadly: string[];
  /** The lessons it added and dropped, as they read then. */
  added: { lessonId: string; audience: LessonAudience; name: string | null; text: string; because: string }[];
  dropped: { lessonId: string; text: string; reason: string }[];
}

export interface StrategyBody {
  vision: string;
  ahead: { when: string; what: string }[];
  directions: { title: string; why: string; firstStep: string }[];
  /** Ipcha mistabra: what the plan rests on, and the case for its opposite. */
  opposite: { belief: string; opposite: string; evidence: string; verdict: BeliefVerdict }[];
}

export interface RecordBodies {
  status: StatusBody;
  retro: RetroBody;
  strategy: StrategyBody;
}

/** A record's kind with its own body, so code that checks the kind knows the body. */
export type RecordContent = { [Kind in RecordKind]: { kind: Kind; body: RecordBodies[Kind] } }[RecordKind];

/** "The orchestrator", "Everyone", or the worker's name. */
export const audienceLabel = (audience: LessonAudience, name: string | null) => (audience === "orchestrator" ? "Orchestrator" : audience === "team" ? "Everyone" : (name ?? "A former worker"));

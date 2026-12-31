/**
 * Openings: scheduling pages an agent keeps up to date, and rounds where several people's agents find
 * a time together. Plain data and pure maths, client-safe, read by the schema, the services, the
 * pages, both MCP endpoints and the phean-meeting-scheduling skill.
 *
 * The agent that reads a person's calendar reports when they are busy (never what with), and Phean
 * works out which times to offer: inside the page's hours, clear of buffers, beside other meetings
 * rather than in the middle of a free stretch, and only a few a day, so the page never gives away how
 * full or empty a calendar is.
 */

import type { Tone } from "./domain";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const OPENINGS_LIMITS = {
  title: 80,
  description: 500,
  handle: 40,
  location: 200,
  /** Places one page may offer. */
  locations: 8,
  brandName: 60,
  brandUrl: 200,
  /** A logo as stored, a PNG in base64. The form scales one down to `LOGO_PX` first. */
  logo: 300_000,
  visitorName: 80,
  email: 200,
  note: 1000,
  reply: 1000,
  /** What an agent asks its person about a request, and their answer. */
  question: 300,
  /** Lengths one page may offer. */
  durations: 4,
  /** Blocks one availability report may carry. */
  busy: 1000,
  preferences: 60,
  /** Stretches one report may comment on, and the length of a comment. */
  comments: 60,
  comment: 90,
  /** Windows a visitor or a round's party may offer at once. */
  windows: 20,
  /** Times an agent may propose back. */
  proposals: 5,
  horizonDays: 90,
  /** Requests waiting for an answer before a page stops taking more. */
  openPerPage: 20,
  /** Requests waiting from one email address, on one page. */
  openPerEmail: 2,
  /** Requests from one client address an hour, and to one page a day. */
  requestsPerHour: 5,
  requestsPerPagePerDay: 40,
  /** Codes emailed an hour, to one address and for one client address; and tries at a code in half an hour. */
  codesPerEmail: 3,
  codesPerCaller: 6,
  /** How often a visitor may move one meeting. */
  movesPerDay: 10,
  codeTries: 5,
  /** Reads of public pages and requests over MCP from one client address a minute. */
  readsPerMinute: 60,
  /** Everyone in a round, the host included. */
  parties: 8,
  /** Rounds one agent may have under way. */
  liveRounds: 20,
  /** How often one party may change the times it offered: each change can teach it something about the others. */
  offers: 4,
  /** Times a round shows when everyone has offered. */
  candidates: 5,
  roundDaysMax: 14,
  /** Days a finished request is kept, with the visitor's name and email. */
  keepDays: 90,
} as const;

/** The end of a page's address, `/book/<handle>`: lowercase words joined by hyphens. */
export const HANDLE_PATTERN = `[a-z0-9](?:[a-z0-9\\-]{1,${OPENINGS_LIMITS.handle - 2}}[a-z0-9])`;

/** The cookie that remembers a visitor's verified email address, and for how long. */
export const VISITOR_COOKIE = "phean-visitor";
export const VISITOR_PASS_DAYS = 7;

/** A request's own secret, the end of the link its visitor follows it by. */
export const REQUEST_TOKEN_PREFIX = "pho_";

// Pages

export const PAGE_STATUSES = ["draft", "live", "paused"] as const;
export type PageStatus = (typeof PAGE_STATUSES)[number];
export const PAGE_STATUS_META: Record<PageStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  live: { label: "Live", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
};

/** Who says yes to a time picked on the page: Phean at once, or the scheduling agent after a look at the calendar. */
export const CONFIRM_MODES = ["instant", "agent"] as const;
export type ConfirmMode = (typeof CONFIRM_MODES)[number];
export const CONFIRM_META: Record<ConfirmMode, { label: string; hint: string }> = {
  instant: { label: "At once", hint: "While the agent's report is fresh. After that, the agent checks first." },
  agent: { label: "After the agent checks", hint: "The time is kept free until the agent answers." },
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export interface OpeningRules {
  /** IANA zone the hours are in. */
  timeZone: string;
  /** Weekdays offered, 0 for Sunday. */
  days: number[];
  /** Wall-clock hours, "09:00". */
  from: string;
  to: string;
  /** Minutes kept clear before and after each meeting. */
  bufferBefore: number;
  bufferAfter: number;
  minNoticeHours: number;
  horizonDays: number;
  /** A day with this many meetings, from the calendar or booked here, offers no more. */
  maxPerDay: number;
  /** Times shown a day, at most. */
  offerPerDay: number;
  /** How old the agent's report may get before Phean asks for a new one. */
  refreshHours: number;
}

const SUNDAY_WEEK = new Set(["Asia/Jerusalem", "Asia/Riyadh", "Asia/Kuwait", "Asia/Qatar", "Africa/Cairo", "Asia/Amman"]);

export function defaultRules(timeZone: string): OpeningRules {
  return {
    timeZone,
    days: SUNDAY_WEEK.has(timeZone) ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5],
    from: "09:00",
    to: "17:00",
    bufferBefore: 10,
    bufferAfter: 10,
    minNoticeHours: 12,
    horizonDays: 21,
    maxPerDay: 5,
    offerPerDay: 6,
    refreshHours: 4,
  };
}

/** A report this many times older than the page's refresh interval no longer confirms anything by itself. */
export const STALE_AFTER_REFRESHES = 3;

export function isFresh(reportedAt: Date | null, rules: Pick<OpeningRules, "refreshHours">, now = new Date()): boolean {
  return Boolean(reportedAt && now.getTime() - reportedAt.getTime() <= rules.refreshHours * STALE_AFTER_REFRESHES * HOUR);
}

/** A visit asks the agent for its calendar again only when the last report, and the last time it was asked, are both older than this. */
export const VISIT_REFRESH_MS = 15 * MINUTE;
/** How long visitors are told that the agent is looking. After that it counts as not answering. */
export const REFRESH_WAIT_MS = 5 * MINUTE;
/** Times a day visits may wake one page's agent, and pages one client address may wake an hour. */
export const VISIT_REFRESH_LIMITS = { perPagePerDay: 40, perCallerPerHour: 20 } as const;

/** How true the times on a page are. `checking`: the agent was asked and has not reported yet. */
export interface Freshness {
  state: "checking" | "current" | "old";
  /** When the agent last read the calendar. */
  readAt: string | null;
}

export function freshnessOf({ reportedAt, remindedAt }: { reportedAt: Date | null; remindedAt: Date | null }, now = new Date()): Freshness {
  const since = (at: Date) => now.getTime() - at.getTime();
  const waiting = remindedAt && (!reportedAt || remindedAt > reportedAt) && since(remindedAt) < REFRESH_WAIT_MS;
  return { state: waiting ? "checking" : reportedAt && since(reportedAt) < VISIT_REFRESH_MS ? "current" : "old", readAt: reportedAt?.toISOString() ?? null };
}

// Availability, as the agent reports it

export const BUSY_KINDS = ["meeting", "travel", "focus", "hold"] as const;
export type BusyKind = (typeof BUSY_KINDS)[number];

/** A stretch of time, in ISO instants. */
export interface Span {
  start: string;
  end: string;
}
/** Time that is taken. It says what kind, never what it is. */
export interface BusyBlock extends Span {
  kind: BusyKind;
  /** Minutes to keep clear on both sides of this one, when the page's own buffers are wrong for it. */
  buffer?: number;
}
/** Time the agent would rather fill, or rather keep. */
export interface Preference extends Span {
  prefer: boolean;
}

/** A line visitors read beside the times in a stretch: "This one might start a few minutes late." */
export interface TimeComment extends Span {
  text: string;
}

export interface Availability {
  /** The stretch the report covers. Nothing outside it is offered. */
  from: string;
  to: string;
  busy: BusyBlock[];
  preferences: Preference[];
  /** Public, unlike the rest of the report. Missing from reports made before comments existed. */
  comments?: TimeComment[];
}

// Requests

/**
 * Where a request stands. `held`: the visitor's words need a person's look. `pending`: the agent has
 * to answer. `proposed`: the agent offered other times and the visitor has to pick.
 */
export const REQUEST_STATES = ["held", "pending", "proposed", "confirmed", "declined", "cancelled", "expired", "blocked"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];
export const REQUEST_STATE_META: Record<RequestState, { label: string; tone: Tone }> = {
  held: { label: "Held for review", tone: "warning" },
  pending: { label: "With the agent", tone: "info" },
  proposed: { label: "Other times offered", tone: "info" },
  confirmed: { label: "Confirmed", tone: "success" },
  declined: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
  blocked: { label: "Blocked", tone: "danger" },
};
/** States that still wait on someone. */
export const OPEN_REQUEST_STATES = ["held", "pending", "proposed"] as const satisfies readonly RequestState[];
/** States whose time nobody else may take. A held one keeps nothing: a stranger could block a calendar with it. */
export const RESERVING_STATES = ["pending", "confirmed"] as const satisfies readonly RequestState[];

export const REQUEST_ANSWERS = ["confirm", "propose", "decline", "cancel", "ask_person"] as const;
export type RequestAnswer = (typeof REQUEST_ANSWERS)[number];

// Rounds

export const ROUND_STATES = ["collecting", "choosing", "agreed", "expired", "called_off"] as const;
export type RoundState = (typeof ROUND_STATES)[number];
export const ROUND_STATE_META: Record<RoundState, { label: string; tone: Tone }> = {
  collecting: { label: "Collecting times", tone: "info" },
  choosing: { label: "Choosing", tone: "info" },
  agreed: { label: "Agreed", tone: "success" },
  expired: { label: "Expired", tone: "neutral" },
  called_off: { label: "Called off", tone: "neutral" },
};
export const LIVE_ROUND_STATES = ["collecting", "choosing"] as const satisfies readonly RoundState[];

// Time zones

const zoneFormats = new Map<string, Intl.DateTimeFormat>();
function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  let format = zoneFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    zoneFormats.set(timeZone, format);
  }
  return format;
}

/** The wall clock in a zone at an instant, as if it were UTC milliseconds. */
function wallClock(at: number, timeZone: string): number {
  const part: Record<string, number> = {};
  for (const { type, value } of zoneFormat(timeZone).formatToParts(at)) part[type] = Number(value);
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!);
}

/** The calendar day in a zone at an instant, "2027-01-04". */
export function dayIn(at: number, timeZone: string): string {
  return new Date(wallClock(at, timeZone)).toISOString().slice(0, 10);
}

/** The instant a zone's clock shows `time` on `day`. A time the clocks skip lands just after the gap. */
export function instantOf(day: string, time: string, timeZone: string): number {
  const wall = Date.parse(`${day}T${time}:00Z`);
  const first = wall - (wallClock(wall, timeZone) - wall);
  return wall - (wallClock(first, timeZone) - first);
}

export const addDays = (day: string, count: number) => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10);
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

// Which times to offer

export interface Slot extends Span {
  /** One of the best few, by how well it fits the day around it. */
  best?: boolean;
  /** What the scheduling agent wants whoever takes it to know. */
  comment?: string;
}

interface Taken {
  start: number;
  end: number;
  before: number;
  after: number;
  meeting: boolean;
}

interface Scored {
  start: number;
  end: number;
  day: string;
  score: number;
}

/** Whether the agent's report still says anything about the times ahead. */
export const coversAhead = (availability: Availability | null, now: number): availability is Availability => availability !== null && Date.parse(availability.to) > now;

/**
 * What visitors choose from: the agent's last report or, when there is none that reaches past now,
 * every hour the page keeps. Nobody waits for an agent to see times; it checks those before they are
 * confirmed (`coversAhead`).
 */
export function shownAvailability(availability: Availability | null, rules: Pick<OpeningRules, "horizonDays">, now: number): Availability {
  if (coversAhead(availability, now)) return availability;
  return { from: new Date(now).toISOString(), to: new Date(now + rules.horizonDays * DAY).toISOString(), busy: [], preferences: [] };
}

export interface OpeningsInput {
  rules: OpeningRules;
  minutes: number;
  availability: Availability | null;
  /** Times already taken on this page (`RESERVING_STATES`). */
  booked: readonly Span[];
  now: number;
}

const STEP = 30 * MINUTE;
/** Free time shorter than this between two things is hard to use. */
const SCRAP = 40 * MINUTE;
const LONG_STRETCH = 90 * MINUTE;

function takenTimes({ rules, availability, booked }: OpeningsInput): Taken[] {
  const page = { before: rules.bufferBefore * MINUTE, after: rules.bufferAfter * MINUTE };
  const blocks = (availability?.busy ?? []).map((block): Taken => {
    // Travel and focus time already carry their own margins; a meeting or a hold gets the page's.
    const own = block.buffer !== undefined ? { before: block.buffer * MINUTE, after: block.buffer * MINUTE } : block.kind === "meeting" || block.kind === "hold" ? { before: page.after, after: page.before } : { before: 0, after: 0 };
    return { start: Date.parse(block.start), end: Date.parse(block.end), ...own, meeting: block.kind === "meeting" };
  });
  const own = booked.map((span): Taken => ({ start: Date.parse(span.start), end: Date.parse(span.end), before: page.after, after: page.before, meeting: true }));
  // A booking the agent has since put in the calendar comes back as a busy block: count it once.
  const unreported = own.filter((mine) => !blocks.some((block) => block.start <= mine.start && block.end >= mine.end));
  return [...blocks, ...unreported].sort((a, b) => a.start - b.start);
}

/**
 * Every time that would work, scored by how well it fits: beside another meeting is good, leaving a
 * scrap of unusable time or splitting a long free stretch is bad, and the agent's preferences weigh most.
 */
export function workableTimes(input: OpeningsInput): Scored[] {
  const { rules, minutes, availability, now } = input;
  if (!availability) return [];
  const length = minutes * MINUTE;
  const earliest = Math.max(now + rules.minNoticeHours * HOUR, Date.parse(availability.from));
  const latest = Math.min(now + rules.horizonDays * DAY, Date.parse(availability.to));
  const taken = takenTimes(input);
  const preferences = availability.preferences.map((item) => ({ start: Date.parse(item.start), end: Date.parse(item.end), prefer: item.prefer }));
  const times: Scored[] = [];
  let day = dayIn(earliest, rules.timeZone);
  for (; ; day = addDays(day, 1)) {
    const opens = instantOf(day, rules.from, rules.timeZone);
    const closes = instantOf(day, rules.to, rules.timeZone);
    if (opens >= latest) break;
    if (!rules.days.includes(weekdayOf(day))) continue;
    const today = taken.filter((item) => item.end > opens - 2 * HOUR && item.start < closes + 2 * HOUR);
    if (today.filter((item) => item.meeting && item.end > opens && item.start < closes).length >= rules.maxPerDay) continue;
    for (let start = opens; start + length <= closes; start += STEP) {
      const end = start + length;
      if (start < earliest || end > latest) continue;
      if (today.some((item) => start < item.end + item.after && end > item.start - item.before)) continue;
      const previous = today.filter((item) => item.end <= start).at(-1);
      const next = today.find((item) => item.start >= end);
      const gapBefore = start - (previous ? Math.max(opens, previous.end + previous.after) : opens);
      const gapAfter = (next ? Math.min(closes, next.start - next.before) : closes) - end;
      let score = 0;
      if (previous && gapBefore < STEP) score += 2;
      if (next && gapAfter < STEP) score += 2;
      if (previous && gapBefore >= STEP && gapBefore < SCRAP) score -= 2;
      if (next && gapAfter >= STEP && gapAfter < SCRAP) score -= 2;
      if (gapBefore >= LONG_STRETCH && gapAfter >= LONG_STRETCH) score -= 1.5;
      if ((start - opens) % HOUR === 0) score += 0.25;
      for (const item of preferences) if (start < item.end && end > item.start) score += item.prefer ? 4 : -4;
      times.push({ start, end, day, score });
    }
  }
  return times;
}

const slotOf = ({ start, end }: { start: number; end: number }): Slot => ({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });

/** What the agent says about a time: its first comment on any part of it. */
export function commentOn(availability: Availability | null, time: Span): string | undefined {
  const start = Date.parse(time.start);
  const end = Date.parse(time.end);
  return availability?.comments?.find((item) => start < Date.parse(item.end) && end > Date.parse(item.start))?.text;
}

export function withComment(availability: Availability | null, slot: Slot): Slot {
  const comment = commentOn(availability, slot);
  return comment ? { ...slot, comment } : slot;
}

/** The times a page shows: the best few of each day, spread out, in order, with the three best marked. */
export function offeredTimes(input: OpeningsInput): Slot[] {
  const byDay = new Map<string, Scored[]>();
  for (const time of workableTimes(input)) byDay.set(time.day, [...(byDay.get(time.day) ?? []), time]);
  const picked: Scored[] = [];
  for (const times of byDay.values()) {
    const left = [...times];
    const chosen: Scored[] = [];
    while (left.length && chosen.length < input.rules.offerPerDay) {
      // An overlapping start adds less choice than one elsewhere in the day.
      const worth = (time: Scored) => time.score - 1.5 * chosen.filter((other) => time.start < other.end && time.end > other.start).length;
      let index = 0;
      for (let i = 1; i < left.length; i++) if (worth(left[i]!) > worth(left[index]!)) index = i;
      chosen.push(...left.splice(index, 1));
    }
    picked.push(...chosen);
  }
  const best = new Set<Scored>();
  for (const time of [...picked].sort((a, b) => b.score - a.score || a.start - b.start)) {
    if (best.size === 3 || time.score <= 0.25) break;
    if (![...best].some((other) => other.day === time.day)) best.add(time);
  }
  return picked.sort((a, b) => a.start - b.start).map((time) => withComment(input.availability, { ...slotOf(time), ...(best.has(time) && { best: true }) }));
}

const fits = (time: { start: number; end: number }, windows: readonly Span[]) => windows.some((window) => time.start >= Date.parse(window.start) && time.end <= Date.parse(window.end));

/** The workable times inside someone else's free windows, best first: what an agent picks from to answer a request. */
export function matchingTimes(input: OpeningsInput, windows: readonly Span[], count = 5): Slot[] {
  return workableTimes(input)
    .filter((time) => fits(time, windows))
    .sort((a, b) => b.score - a.score || a.start - b.start)
    .slice(0, count)
    .sort((a, b) => a.start - b.start)
    .map((time) => withComment(input.availability, slotOf(time)));
}

/** Overlapping and touching spans joined, in order. */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const merged: { start: number; end: number }[] = [];
  for (const span of spans.map((item) => ({ start: Date.parse(item.start), end: Date.parse(item.end) })).sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push(span);
  }
  return merged.map((span) => ({ start: new Date(span.start).toISOString(), end: new Date(span.end).toISOString() }));
}

/** Where every party is free. */
export function sharedWindows(parties: readonly (readonly Span[])[]): Span[] {
  const [first, ...rest] = parties.map(mergeSpans);
  if (!first) return [];
  return rest.reduce<Span[]>((shared, theirs) => {
    const next: Span[] = [];
    for (const a of shared) {
      for (const b of theirs) {
        const start = Math.max(Date.parse(a.start), Date.parse(b.start));
        const end = Math.min(Date.parse(a.end), Date.parse(b.end));
        if (start < end) next.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
      }
    }
    return next;
  }, first);
}

/**
 * The few times a round puts to everyone, once every party has offered: on the half hour, inside every
 * party's windows, spread over the days rather than bunched on the first.
 */
export function roundCandidates(parties: readonly (readonly Span[])[], minutes: number, now: number, count: number = OPENINGS_LIMITS.candidates): Slot[] {
  const length = minutes * MINUTE;
  const byDay = new Map<string, Slot[]>();
  for (const window of sharedWindows(parties)) {
    const end = Date.parse(window.end);
    // On the half hour where the window allows one, else from its own start.
    const aligned = Math.ceil(Math.max(Date.parse(window.start), now + HOUR) / STEP) * STEP;
    const first = aligned + length <= end ? aligned : Math.max(Date.parse(window.start), now + HOUR);
    for (let start = first; start + length <= end; start += Math.max(length, STEP)) {
      const slot = slotOf({ start, end: start + length });
      const day = slot.start.slice(0, 10);
      byDay.set(day, [...(byDay.get(day) ?? []), slot]);
    }
  }
  const picked: Slot[] = [];
  for (let turn = 0; picked.length < count; turn++) {
    const before = picked.length;
    for (const slots of byDay.values()) if (slots[turn] && picked.length < count) picked.push(slots[turn]!);
    if (picked.length === before) break;
  }
  return picked.sort((a, b) => a.start.localeCompare(b.start));
}

/** A time in words, in one zone: "Mon, Jan 4, 14:30". */
export function formatSlot(start: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(start));
}

/** The lines a meeting's calendar invite carries, so whoever has it can move the meeting or call it off. */
export const inviteText = ({ reschedule, cancel }: { reschedule: string; cancel: string }): string => `Need another time? Reschedule: ${reschedule}\nCan't make it? Cancel: ${cancel}`;

/** A calendar file for one confirmed meeting. Text is escaped and folded nowhere: every line is short or tolerated long. */
export function calendarFile({ id, title, start, end, location, description = "", now }: { id: string; title: string; start: Date; end: Date; location: string; description?: string; now: Date }): string {
  const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const text = (value: string) => value.replace(/[\\;,]/g, (mark) => `\\${mark}`).replace(/\r\n|\r|\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Phean//Openings//EN",
    "BEGIN:VEVENT",
    `UID:${id}@phean`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${text(title)}`,
    ...(location ? [`LOCATION:${text(location)}`] : []),
    ...(description ? [`DESCRIPTION:${text(description)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

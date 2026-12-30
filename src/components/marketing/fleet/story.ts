/**
 * The homepage's one story, told the same way everywhere it appears: a task that goes through a small
 * software factory, and the questions that reach the desk. Sample data; the page says so.
 */

export const TASK = "Paginate the events API";

export interface Stage {
  key: "captured" | "queued" | "claimed" | "decided" | "handed" | "done";
  label: string;
  time: string;
  who: string;
  /** What the task's log says at this station. */
  line: string;
}

export const STAGES: Stage[] = [
  { key: "captured", label: "Captured", time: "10:05", who: "Triage agent", line: "Filed from issue 482, with the link." },
  { key: "queued", label: "Lined up", time: "10:06", who: "Planner agent", line: "Put next in the API queue." },
  { key: "claimed", label: "Claimed", time: "10:11", who: "Builder agent", line: "Took it. A second builder got the next task instead." },
  { key: "decided", label: "Your call", time: "11:52", who: "You", line: "Chose a few customers first." },
  { key: "handed", label: "Handed on", time: "12:10", who: "Builder agent", line: "To the review agent: “Check empty pages.”" },
  { key: "done", label: "Done", time: "12:30", who: "Review agent", line: "Checks pass. Pull request linked." },
];

export interface Call {
  key: string;
  agent: string;
  task: string;
  question: string;
  options: { label: string; recommended?: boolean }[];
  reason: string;
}

export const CALLS: Call[] = [
  {
    key: "release",
    agent: "Builder agent",
    task: TASK,
    question: "Release to everyone, or a few first?",
    options: [{ label: "A few first", recommended: true }, { label: "Everyone" }],
    reason: "It shows what breaks before everyone sees it.",
  },
  {
    key: "renewal",
    agent: "Finance clerk",
    task: "Renew the design software",
    question: "Which card does the renewal go on?",
    options: [{ label: "Company card", recommended: true }, { label: "Team card" }],
    reason: "Every other yearly plan is on the company card.",
  },
  {
    key: "subject",
    agent: "Copywriter agent",
    task: "Launch email",
    question: "Which subject line goes out?",
    options: [{ label: "The spring update" }, { label: "Stop typing tasks", recommended: true }],
    reason: "It says what changed. The other could be any update.",
  },
];

/** The one that rides up to the desk in the hero. */
export const SHIP: Call = {
  key: "ship",
  agent: "Release agent",
  task: "Version 2.4",
  question: "Every check passed. Ship it tonight?",
  options: [{ label: "Ship it", recommended: true }, { label: "Wait for morning" }],
  reason: "Few people are on at night.",
};

/** The questions in the decision inbox, each from another corner of the fleet. */
export const QUEUE = [CALLS[1]!, CALLS[2]!, CALLS[0]!];

export type PlanState = "On track" | "Runs out early" | "Nearly spent";

export interface FleetRow {
  agent: string;
  runs: string;
  /** What it holds, or what it waits for. */
  work: string;
  state: "working" | "waiting" | "idle";
  access: "Read" | "Write" | "Admin";
  lifetime: string;
  used: number;
  plan: PlanState;
}

export const FLEET: FleetRow[] = [
  { agent: "Planner agent", runs: "Claude Code", work: "Setting up a second builder", state: "working", access: "Admin", lifetime: "for 7 more days", used: 34, plan: "On track" },
  { agent: "Builder agent", runs: "Claude Code", work: "Asks: everyone, or a few first?", state: "waiting", access: "Write", lifetime: "for 30 more days", used: 71, plan: "Runs out early" },
  { agent: "Second builder", runs: "Cursor", work: "Rate limits for the public API", state: "working", access: "Write", lifetime: "for 12 more days", used: 48, plan: "On track" },
  { agent: "Report agent", runs: "Claude", work: "Weekly summary, sent", state: "idle", access: "Read", lifetime: "for a year", used: 22, plan: "On track" },
  { agent: "Finance clerk", runs: "ChatGPT", work: "Reconcile November invoices", state: "working", access: "Write", lifetime: "for 30 more days", used: 88, plan: "Nearly spent" },
];

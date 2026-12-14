/**
 * Where a person picks a task back up with the agent working on it: the agent's session (a link
 * to the conversation or message, its ids, a command that resumes it) and the question it is
 * waiting on. Stored as JSON on the task; client-safe.
 */

/**
 * Schemes a resume link may use: the web, and the desktop apps agents run in. Links are agent
 * input rendered for people to click, so any other scheme (javascript:, data:, file:) is refused.
 */
export const RESUME_URL_SCHEMES = ["https", "http", "cursor", "vscode", "vscode-insiders", "windsurf", "zed", "claude", "slack", "msteams"] as const;

/** Sessions kept per task, newest first: one per agent. */
export const MAX_SESSIONS = 8;

export interface AgentSession {
  agentId: string;
  agentName: string;
  /** Where the session lives: "Claude Code", "Cursor", "Slack". */
  app: string | null;
  /** Opens the conversation or message: the one-click way back. */
  url: string | null;
  sessionId: string | null;
  messageId: string | null;
  /** A shell command that resumes the session, for clients without links. */
  command: string | null;
  /** Where things stand, in the agent's words. */
  brief: string;
  /** ISO timestamp of the last time the agent linked it. */
  linkedAt: string;
}

/** What a reference points at, so people can tell a link back to the conversation from a source. */
export const LINK_KINDS = ["conversation", "source", "doc", "other"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** Links kept per task, and per question. */
export const MAX_LINKS = 10;

/** A reference an agent leaves for people to click: the conversation, the email, the doc. */
export interface TaskLink {
  url: string;
  title: string;
  kind: LinkKind;
}

/** "question" asks for information; "decision" asks a person to choose, usually between options. */
export const REQUEST_KINDS = ["question", "decision"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

/** A question an agent needs a person to answer before it can go on. */
/**
 * A request a pipeline asked (a person stop's decision, or what to do about a stop that failed), so
 * the Decisions page can badge and sort it and a notification can say "Pipeline". Its asker is the
 * workspace's pipelines agent, named after the pipeline.
 */
export interface PipelineRequestRef {
  pipelineId: string;
  pipelineName: string;
  runId: string;
  runNumber: number;
  /** The run's name when it was asked ("Issue 42: AI agents roundup"), if it had one. */
  runName?: string;
  /** The stop's id in the run's definition, and its name. */
  stopId: string;
  stopName: string;
}

export interface InputRequest {
  /** Stable id for the request; older rows were backfilled by migration 0003. */
  id: string;
  kind: RequestKind;
  /** A headline naming the call ("Globex #4471: 5% discount or escalate"); lists fall back to the task's title. */
  title?: string;
  question: string;
  /** What happened, the agent's recommendation and why, in a few sentences; read in full before answering. */
  summary?: string;
  /** The full context: the facts, the trade-offs, and the agent's recommendation. */
  context: string;
  /**
   * "markdown" when the agent wrote `context` as Markdown (every request asked through request_input
   * since summaries came in); absent on older rows and on a pipeline's own requests, which show as plain text.
   */
  format?: "markdown";
  /** Answers to pick from; a person may still write their own. */
  options: string[];
  /** Whether a person may pick several of the options; absent on single-choice requests. */
  multiple?: boolean;
  /**
   * The positions of the options the agent recommends, in option order: one at most on a
   * single-choice request, any number on one that takes several. Absent when it recommends none.
   */
  recommended?: number[];
  links: TaskLink[];
  agentId: string;
  agentName: string;
  /** The agent whose key it asked through, when the asker is one of its sub-agents (the bot behind a hub). */
  viaAgentName?: string;
  /** ISO timestamp. */
  askedAt: string;
  /** ISO timestamp a person last snoozed it: it waits behind everything asked before then. */
  snoozedAt?: string;
  /** Set when a pipeline asked it; only the pipeline engine sets it. */
  pipeline?: PipelineRequestRef;
}

/** The options the agent recommends, by label, in option order; empty when it recommends none. */
export function recommendedOptions(request: Pick<InputRequest, "options" | "recommended">): string[] {
  const wanted = new Set(request.recommended ?? []);
  return request.options.filter((_, index) => wanted.has(index));
}

/** Where an open request stands in the queue: when it was asked, or when it was last snoozed. */
export function queuedAt(request: Pick<InputRequest, "askedAt" | "snoozedAt">): string {
  return request.snoozedAt ?? request.askedAt;
}

/**
 * How a request ended: a person answered in Phean, or said it was answered elsewhere; the agent
 * resolved it itself; or the task moved on (completed, released, out of progress) and closed it.
 */
export const REQUEST_OUTCOMES = ["answered", "answered_elsewhere", "resolved", "closed"] as const;
export type RequestOutcome = (typeof REQUEST_OUTCOMES)[number];

/** A closed request, kept on the task so people see what they decided and agents collect it once. */
export interface InputAnswer extends InputRequest {
  outcome: RequestOutcome;
  /** The person's answer; empty unless the outcome is "answered". */
  answer: string;
  /** The options a person ticked on a request that takes several. */
  choices?: string[];
  answeredByName: string | null;
  /** The person who answered, on answers recorded since Phean keeps it: only they may take the answer back. */
  answeredByUserId?: string;
  /** ISO timestamp the request closed. */
  closedAt: string;
  /** Whether the asking agent has collected it. Only a person's answer waits to be collected. */
  collected: boolean;
}

/** Closed requests kept per task, newest first. */
export const MAX_ANSWERS = 20;

/** Outcomes a person produced, which the asking agent must learn about. */
export const DELIVERED_OUTCOMES: readonly RequestOutcome[] = ["answered", "answered_elsewhere"];

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

const schemeOf = (url: URL) => url.protocol.slice(0, -1);

export function isResumeUrl(value: string): boolean {
  const url = parseUrl(value);
  return url !== null && (RESUME_URL_SCHEMES as readonly string[]).includes(schemeOf(url));
}

/**
 * `value` as an http(s) link, normalized the way a browser reads it, or null. Web links open in a
 * new tab; app links open their app. Also turns a task's source reference into a link when it is one.
 */
export function webUrl(value: string): string | null {
  const url = parseUrl(value);
  return url && (schemeOf(url) === "https" || schemeOf(url) === "http") ? url.href : null;
}

/** The agent's new session first, replacing its previous one, so each agent has one place to resume. */
export function withSession(sessions: readonly AgentSession[], next: AgentSession): AgentSession[] {
  return [next, ...sessions.filter((session) => session.agentId !== next.agentId)].slice(0, MAX_SESSIONS);
}

/** Whether linking `next` points somewhere new, rather than refreshing the brief or the message. */
export function movesSession(previous: AgentSession | undefined, next: AgentSession): boolean {
  return !previous || previous.url !== next.url || previous.sessionId !== next.sessionId || previous.command !== next.command;
}

export function resumeLabel(session: Pick<AgentSession, "app">): string {
  return session.app ? `Resume in ${session.app}` : "Resume conversation";
}

/** Who asked, as people read it: the bot behind a shared key, then the agent it asked through. */
export function askerName(request: Pick<InputRequest, "agentName" | "viaAgentName">): string {
  return request.viaAgentName ? `${request.agentName} (via ${request.viaAgentName})` : request.agentName;
}

/** The app a question was asked in, unless it only repeats the asker's own name ("Grok Bot asked in Grok Bot"). */
export function askedInApp(request: Pick<InputRequest, "agentName" | "viaAgentName">, app: string | null | undefined): string | null {
  const same = (name: string | undefined) => Boolean(name && app && name.trim().toLowerCase() === app.trim().toLowerCase());
  return app && !same(request.agentName) && !same(request.viaAgentName) ? app : null;
}

/** The session of the agent that asked, which is where its question is best answered. */
export function sessionOfAsker(sessions: readonly AgentSession[], request: Pick<InputRequest, "agentId">): AgentSession | undefined {
  return sessions.find((session) => session.agentId === request.agentId);
}

/** The options an answer picks: those ticked on a multiple-choice request, else the one it matches. */
export function chosenOptions(record: Pick<InputAnswer, "options" | "answer" | "choices">): string[] {
  if (record.choices) return record.choices;
  const one = record.answer ? chosenOption(record, record.answer) : null;
  return one ? [one] : [];
}

/** Whether `answer` picks one of the request's options, compared the way people type. */
export function chosenOption(request: Pick<InputRequest, "options">, answer: string): string | null {
  const wanted = answer.trim().toLowerCase();
  return request.options.find((option) => option.trim().toLowerCase() === wanted) ?? null;
}

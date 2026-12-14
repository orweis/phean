/**
 * How a request reads: its title, its summary and its full context, with the fallbacks older
 * requests and a pipeline's own requests need, and the outline of a Markdown context. Client-safe.
 */
import type { InputRequest } from "./agent-sessions";
import { headingId } from "./docs";

type Readable = Pick<InputRequest, "title" | "summary" | "context" | "format">;

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** A line that starts a block of its own, so the line before it needs no forced break. */
const BLOCK = /^ {0,3}(#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s|>|\||`{3,}|~{3,}|[-*_]{3,}\s*$)/;
/** A line after which Markdown starts a new block anyway, or a forced break would read wrong. */
const ENDS_BLOCK = /^ {0,3}(#{1,6}\s|\||`{3,}|~{3,})/;
const TOP_HEADING = /^ {0,3}(#{1,2})\s+(.+?)(?:\s+#+)?\s*$/;

/**
 * A Markdown context as it reads in Phean: a lone line break is kept as a line break, as people
 * expect from a chat, rather than joining the two lines (never inside a fenced code block, and never
 * before a line that starts its own block: a list item, a heading, a table row, a quote).
 */
export function contextMarkdown(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let fenced = false;
  return lines
    .map((line, index) => {
      if (FENCE.test(line)) {
        fenced = !fenced;
        return line;
      }
      const next = lines[index + 1];
      if (fenced || next === undefined || !line.trim() || !next.trim()) return line;
      if (ENDS_BLOCK.test(line) || BLOCK.test(next) || / {2,}$|\\$/.test(line)) return line;
      return `${line}  `;
    })
    .join("\n");
}

/** A heading's words without Markdown marks: `code`, **strong**, _emphasis_, [links](…). */
export function plainHeading(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim();
}

export interface OutlineEntry {
  /** The anchor the heading takes, unique within the context. */
  id: string;
  text: string;
}

/**
 * The top-level sections of a Markdown context (`#` and `##` headings outside code), in order, each
 * with a unique anchor under `prefix`. `MarkdownView` gives the same headings these ids, in order.
 */
export function contextOutline(text: string, prefix: string): OutlineEntry[] {
  const seen = new Map<string, number>();
  const entries: OutlineEntry[] = [];
  let fenced = false;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    const match = fenced ? null : TOP_HEADING.exec(line);
    if (!match) continue;
    const words = plainHeading(match[2]!);
    const base = headingId(words) || "section";
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    entries.push({
      id: `${prefix}${count > 1 ? `${base}-${count}` : base}`,
      text: words,
    });
  }
  return entries;
}

/** The request's headline: the agent's title, or the task's when it gave none. */
export function requestTitle(request: Pick<InputRequest, "title">, taskTitle: string): string {
  return request.title?.trim() || taskTitle;
}

/** Markdown marks stripped from a paragraph, for a summary taken from the context. */
function plainParagraph(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/^ {0,3}(>\s?|[-*+]\s|\d{1,9}[.)]\s)/, ""))
    .join("\n")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .trim();
}

/**
 * What to read before answering: the agent's summary, in full; or, when it gave none, the first
 * paragraph of the context that is not a heading or code, which the page clamps (`fallback`).
 */
export function requestSummary(request: Readable): { text: string; fallback: boolean } | null {
  const summary = request.summary?.trim();
  if (summary) return { text: summary, fallback: false };
  const context = request.context.replace(/\r\n?/g, "\n").trim();
  if (!context) return null;
  if (request.format !== "markdown") return { text: context.split(/\n\s*\n/)[0]!, fallback: true };
  for (const block of withoutCode(context).split(/\n\s*\n/)) {
    // A heading's line, a table and a rule are not something to read first; text under a heading is.
    const lines = block.split("\n").filter((line) => line.trim() && !/^ {0,3}(#{1,6}\s|\||[-*_]{3,}\s*$)/.test(line));
    const text = plainParagraph(lines.join("\n"));
    if (text) return { text, fallback: true };
  }
  return null;
}

/** A Markdown text with its fenced code blocks taken out. */
function withoutCode(text: string): string {
  let fenced = false;
  return text
    .split("\n")
    .filter((line) => {
      if (FENCE.test(line)) {
        fenced = !fenced;
        return false;
      }
      return !fenced;
    })
    .join("\n");
}

/** Whether a context has more to read than its fallback summary already shows. */
export function hasMoreContext(request: Readable): boolean {
  const context = request.context.trim();
  if (!context) return false;
  const summary = requestSummary(request);
  return !summary || !summary.fallback || summary.text.length < context.length;
}

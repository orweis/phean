"use client";

import type { InputRequest } from "@/lib/agent-sessions";
import { cx } from "@/lib/cx";
import { contextMarkdown, contextOutline, requestSummary, type OutlineEntry } from "@/lib/request-context";

import { MarkdownView } from "./documents/markdown-view";

type Readable = Pick<InputRequest, "id" | "summary" | "context" | "format">;

/** The anchor prefix for one request's sections, so two requests on one page never share an id. */
export const sectionPrefix = (request: Pick<InputRequest, "id">) => `ctx-${request.id}-`;

/** The sections of a request's Markdown context, for an outline; none for plain text. */
export function requestOutline(request: Readable): OutlineEntry[] {
  return request.format === "markdown" ? contextOutline(request.context, sectionPrefix(request)) : [];
}

/**
 * What to read before answering, under the question: the agent's summary in full, or the start of its
 * context clamped to three lines when it wrote none.
 */
export function RequestSummary({ request, className }: { request: Readable; className?: string }) {
  const summary = requestSummary(request);
  if (!summary) return null;
  return (
    <p
      data-request-summary={summary.fallback ? "fallback" : "agent"}
      className={cx("text-sm whitespace-pre-line wrap-anywhere text-ink-2", summary.fallback && "line-clamp-3", className)}
    >
      {summary.text}
    </p>
  );
}

/**
 * A request's full context: Markdown when the agent wrote it so (its sections anchored for the
 * outline when `anchored`, diagrams shown as code), otherwise plain text as it was written.
 */
export function RequestContextBody({ request, anchored = false, className }: { request: Readable; anchored?: boolean; className?: string }) {
  if (!request.context.trim()) return null;
  if (request.format !== "markdown") return <p className={cx("text-sm whitespace-pre-line wrap-anywhere text-ink-2", className)}>{request.context}</p>;
  return (
    <div data-request-context className={cx("text-sm wrap-anywhere", className)}>
      <MarkdownView source={contextMarkdown(request.context)} diagrams={false} anchors={anchored ? requestOutline(request).map((entry) => entry.id) : undefined} />
    </div>
  );
}

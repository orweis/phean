"use client";

import { ChevronLeft, ChevronRight, FileText, PenLine, Send } from "lucide-react";
import Link from "next/link";

import { cx } from "@/lib/cx";
import { DOCUMENT_FORMAT_META } from "@/lib/documents";
import type { ContextTab, QuickItem } from "@/lib/quick-decisions";
import { requestTitle, type OutlineEntry } from "@/lib/request-context";
import { routes } from "@/lib/routes";

import { TaskLinks } from "../agent-sessions";
import { RecommendedTag } from "../recommended-tag";
import { RequestContextBody, requestOutline, RequestSummary } from "../request-context";
import { Button, buttonClasses } from "../ui/button";
import { SEGMENTED, segment } from "../ui/segmented";
import { Composer } from "./composer";
import type { QuickController } from "./controller";

/** The back link at the top of a Quick Decisions screen: one tap to where the person came from. */
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} scroll={false} className={buttonClasses("ghost", "sm", "-ml-2 h-11 px-2")}>
      <ChevronLeft aria-hidden />
      {children}
    </Link>
  );
}

/**
 * The answers, held at the bottom of the full context so the person can answer while reading: every
 * option as a capsule, wrapping onto as many rows as they need so none hides behind a scroll (the
 * recommended one filled), or for a request that takes several one Send naming the picks carried
 * over from the card, and Other… for a written answer.
 */
function AnswerDock({ item, ctl }: { item: QuickItem; ctl: QuickController }) {
  const recommended = new Set(item.request.recommended ?? []);
  const { request } = item;
  const other = (
    <Composer
      item={item}
      onSend={(answer) => ctl.answerText(item, answer, "dock")}
      label={request.options.length ? "Other…" : "Answer"}
      icon={<PenLine aria-hidden />}
      variant={request.options.length ? "secondary" : "primary"}
      size="touch"
    />
  );
  return (
    <div
      role="group"
      aria-label="Answer"
      data-answer-dock
      className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 mt-6 flex flex-wrap items-center gap-1.5 rounded-3xl p-1.5 lg:hidden"
    >
      {/* The glass is a layer of its own, not the dock: a backdrop filter would trap the composer's sheet inside it. */}
      <div aria-hidden className="glass-float absolute inset-0 -z-10 rounded-3xl" />
      {request.options.length === 0 ? (
        <div className="flex-1 [&_summary]:w-full">{other}</div>
      ) : request.multiple ? (
        <>
          <Button variant="primary" size="touch" className="min-w-0 flex-1" disabled={!ctl.picksOf(item).length} onClick={() => ctl.send(item, "dock")}>
            <Send aria-hidden />
            <span className="truncate">{ctl.picksOf(item).length ? (ctl.sendLabel(item) ?? "") : "Pick on the card first"}</span>
          </Button>
          {other}
        </>
      ) : (
        <>
          {request.options.map((option, index) => (
              <Button
                key={option}
                variant={recommended.has(index) ? "primary" : "secondary"}
                size="touch"
                className="max-w-full"
                data-option={index + 1}
                onClick={() => ctl.answerOption(item, index, "dock")}
              >
                <span className="truncate">{option}</span>
                {recommended.has(index) && <RecommendedTag tone="filled" compact />}
              </Button>
            ))}
          {other}
        </>
      )}
    </div>
  );
}

/**
 * "On this page": a jump to each section of the agent's context, and (beside the card) to the files
 * and links. The pane scrolls itself, so a jump scrolls it there and moves focus to the section.
 */
function Outline({ entries, wide }: { entries: readonly OutlineEntry[]; wide: readonly OutlineEntry[] }) {
  if (entries.length + wide.length < 2) return null;
  return (
    <nav aria-label="Sections" data-context-outline className={cx("flex flex-wrap items-center gap-1.5", entries.length < 2 && "max-lg:hidden")}>
      <span className="text-xs font-semibold text-muted">On this page</span>
      {[...entries, ...wide].map((entry) => (
        <a
          key={entry.id}
          href={`#${entry.id}`}
          // Files and links are sections of the pane only on a wide screen; on a phone they are tabs.
          className={buttonClasses("secondary", "sm", cx("max-w-full", wide.includes(entry) && "max-lg:hidden"))}
          onClick={(event) => {
            const target = document.getElementById(entry.id);
            if (!target) return;
            event.preventDefault();
            target.setAttribute("tabindex", "-1");
            target.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
            target.focus({ preventScroll: true });
          }}
        >
          <span className="truncate">{entry.text}</span>
        </a>
      ))}
    </nav>
  );
}

/**
 * A request's full context: the question, then the context as the agent wrote it, the task's files
 * and the request's links. On a phone it is a screen of its own, with a tab for each and a dock for
 * answering; on a wide screen it is the pane beside the card, every section one under another, since
 * the card already shows the question, the summary and the answers.
 */
export function ContextView({ slug, item, tab, count, ctl }: { slug: string; item: QuickItem; tab: ContextTab; count: string; ctl: QuickController }) {
  const { request } = item;
  const outline = requestOutline(request);
  const sections: OutlineEntry[] = [
    ...(item.documents.length ? [{ id: "quick-files", text: `Files (${item.documents.length})` }] : []),
    ...(request.links.length ? [{ id: "quick-links", text: `Links (${request.links.length})` }] : []),
  ];
  /** On a phone only the chosen tab shows; on a wide screen every section does. */
  const panel = (id: ContextTab) => cx(tab !== id && "max-lg:hidden");
  const tabs: { id: ContextTab; label: string }[] = [
    { id: "context", label: "Context" },
    { id: "files", label: `Files (${item.documents.length})` },
    { id: "links", label: `Links (${request.links.length})` },
  ];
  return (
    <section aria-labelledby="quick-context-question" data-quick-context={request.id} className="mx-auto flex w-full max-w-xl flex-1 flex-col lg:mx-0 lg:max-w-3xl">
      <div className="flex items-center justify-between gap-3 lg:hidden">
        <BackLink href={ctl.href({ request: request.id })}>Decision</BackLink>
        <span className="text-sm font-semibold text-muted tabular-nums">{count}</span>
      </div>
      <p className="mt-3 text-sm text-muted lg:hidden">
        <span className="font-semibold text-ink-2">{item.asker}</span> asks
      </p>
      <h1 id="quick-context-question" className="mt-1 text-xl font-semibold text-pretty wrap-anywhere text-ink lg:hidden">
        {request.question}
      </h1>
      {/* Beside the card, which shows the question, the pane goes by the request's title. */}
      <h2
        id="quick-context-heading"
        tabIndex={-1}
        className="hidden text-lg font-semibold text-pretty wrap-anywhere text-ink outline-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus lg:block"
      >
        <span className="block text-xs font-semibold tracking-wide text-muted uppercase">Full context</span>
        {requestTitle(request, item.title)}
      </h2>
      <nav aria-label="Context, files and links" className={cx(SEGMENTED, "mt-4 w-full lg:hidden")}>
        {tabs.map(({ id, label }) => {
          const query = { request: request.id, view: "context" as const, tab: id === "context" ? undefined : id };
          return (
            <Link
              key={id}
              href={ctl.href(query)}
              scroll={false}
              replace
              aria-current={tab === id ? "page" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                // A tab is only the URL: the page needs no new read.
                event.preventDefault();
                ctl.replace(query);
              }}
              className={cx(segment(tab === id), "flex min-h-11 flex-1 items-center justify-center")}
            >
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-4 min-h-48 flex-1 lg:space-y-6">
        <div className={cx("space-y-4", panel("context"))}>
          {/* The agent's summary: beside the card it is on the card; on a phone this screen stands alone. A summary taken from the context would only repeat it. */}
          {request.summary && <RequestSummary request={request} className="text-ink lg:hidden" />}
          <Outline entries={outline} wide={sections} />
          {request.context ? (
            <RequestContextBody request={request} anchored className="max-w-[72ch] text-ink" />
          ) : (
            <p className="text-sm text-muted">{request.agentName} gave no more context than the question.</p>
          )}
          {item.pipeline && item.pipeline.steps.length > 0 && (
            <ul aria-label="What each answer leads to" className="space-y-1 text-xs text-ink-2">
              {item.pipeline.steps.map((step) => (
                <li key={step.option}>
                  <span className="font-semibold text-ink">{step.option}</span> <span aria-hidden>→</span>
                  <span className="sr-only"> leads to</span> {step.next}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">
            On the task{" "}
            <Link href={routes.task(slug, item.taskId)} className="inline-flex min-h-11 items-center font-semibold text-ink-2 link">
              {item.title}
            </Link>
          </p>
        </div>
        {/* Beside the card an empty section is left out; a phone's tab still says there is nothing. */}
        <div className={cx(panel("files"), !item.documents.length && "lg:hidden")}>
          <h3 id="quick-files" tabIndex={-1} className="mb-2 hidden text-sm font-semibold text-ink outline-none lg:block">
            Files
          </h3>
          {item.documents.length ? (
            <ul aria-label="Files" className="divide-y divide-rule rounded-lg border border-rule surface">
              {item.documents.map((document) => (
                <li key={document.id}>
                  <Link
                    href={ctl.href({ request: request.id, view: "file", file: document.id })}
                    scroll={false}
                    data-document={document.id}
                    className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm hover:bg-fill"
                  >
                    <FileText className="size-4 shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink">{document.title}</span>
                    <span className="text-xs text-muted">{DOCUMENT_FORMAT_META[document.format].label}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No files on this request&apos;s task.</p>
          )}
        </div>
        <div className={cx(panel("links"), !request.links.length && "lg:hidden")}>
          <h3 id="quick-links" tabIndex={-1} className="mb-2 hidden text-sm font-semibold text-ink outline-none lg:block">
            Links
          </h3>
          {request.links.length ? <TaskLinks links={request.links} size="touch" /> : <p className="text-sm text-muted">No links on this request.</p>}
        </div>
      </div>
      <AnswerDock item={item} ctl={ctl} />
    </section>
  );
}

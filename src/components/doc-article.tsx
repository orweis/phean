import { ChevronDown } from "lucide-react";
import Link from "next/link";

import { MarkdownView } from "@/components/documents/markdown-view";
import { headingId } from "@/lib/docs";
import { routes } from "@/lib/routes";
import { DOC_SECTIONS, type DocPage } from "@/server/docs";

import { Art, type ArtId } from "./marketing/art";

type Neighbour = Pick<DocPage, "slug" | "title" | "description"> | undefined;

const hrefOf = (slug: string) => (slug === "index" ? routes.docs() : routes.docs(slug));

/** Who sits on the line under a page's title: one agent to a section. */
const SEATED: Record<(typeof DOC_SECTIONS)[number]["title"], ArtId> = {
  "Start here": "agent-sit",
  Agents: "agent-peek",
  "Using Phean": "agent-carry",
  "Building on Phean": "agent-sit",
  "Running Phean": "agent-sleep",
};

/** One docs page: where it is, its title and summary, the Markdown in a reading column, its outline beside it on wide screens, and the pages either side. */
export function DocArticle({ page, previous, next }: { page: DocPage; previous: Neighbour; next: Neighbour }) {
  const section = DOC_SECTIONS.find((candidate) => (candidate.slugs as readonly string[]).includes(page.slug))!;
  const seat = SEATED[section.title];
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_12rem] xl:gap-14">
      <article className="max-w-[44rem] min-w-0">
        <header className="relative border-b border-edge/40 pb-7 sm:pr-32">
          <nav aria-label="Breadcrumb" className="text-sm text-ink-2">
            <ol className="flex gap-2">
              <li><Link href={routes.docs()} className="font-semibold text-ink link">Docs</Link></li>
              <li aria-hidden className="text-muted">/</li>
              <li>{section.title}</li>
            </ol>
          </nav>
          <h1 className="display mt-4 text-[clamp(2.125rem,4vw,3rem)] text-ink">{page.title}</h1>
          {page.description && <p className="mt-3 text-md sm:text-lg text-pretty text-ink-2">{page.description}</p>}
          <span aria-hidden data-seat={seat} className="doc-seat"><Art id={seat} sizes="8rem" decorative eager /></span>
        </header>
        {page.outline.length > 1 && (
          <details className="group mt-5 rounded-lg border border-rule bg-panel/80 xl:hidden">
            <summary className="flex h-11 items-center justify-between px-4 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
              On this page
              <ChevronDown aria-hidden className="size-4 text-muted motion-safe:transition-transform group-open:rotate-180" />
            </summary>
            <ul className="px-4 pb-3">
              {page.outline.map(({ id, title }) => (
                <li key={id}>
                  <a href={`#${id}`} className="flex min-h-11 items-center text-sm text-ink-2 hover:text-accent-ink">{title}</a>
                </li>
              ))}
            </ul>
          </details>
        )}
        <div className="docs-body mt-8" data-docs-body data-section={headingId(section.title)}>
          <MarkdownView source={page.body} headings="anchored" agentMarks />
        </div>
        {(previous || next) && (
          <nav aria-label="More docs" className="mt-16">
            {next && (
              <Link href={hrefOf(next.slug)} className="group surface hover-lift block rounded-xl border border-rule/80 p-6 sm:p-7">
                <span className="text-sm text-muted">Next</span>
                <span className="mt-1 block font-display text-xl font-bold tracking-title text-ink group-hover:text-accent-ink">{next.title}</span>
                <span className="mt-1.5 line-clamp-2 text-sm text-ink-2">{next.description}</span>
              </Link>
            )}
            {previous && (
              <p className="mt-5 text-sm text-muted">
                Before this:{" "}
                <Link href={hrefOf(previous.slug)} className="relative font-semibold text-accent-ink link after:absolute after:-inset-3">{previous.slug === "index" ? "Docs front page" : previous.title}</Link>
              </p>
            )}
          </nav>
        )}
      </article>
      {page.outline.length > 1 && (
        <aside className="hidden xl:block">
          <nav aria-label="On this page" className="sticky top-24 pt-1">
            <h2 className="text-xs font-semibold text-muted">On this page</h2>
            <ul className="mt-3 space-y-2">
              {page.outline.map(({ id, title }) => (
                <li key={id}>
                  <a href={`#${id}`} className="block text-sm leading-snug text-ink-2 hover:text-accent-ink">{title}</a>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      )}
    </div>
  );
}

"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";

import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";

export interface DocsEntry {
  slug: string;
  title: string;
  description: string;
  outline: { id: string; title: string }[];
}

interface Hit {
  href: string;
  title: string;
  /** The page a section is on. */
  page?: string;
}

const MOST = 7;

/** Pages first by title, then the sections whose heading matches, then pages by description; every word must be found. */
export function findDocs(entries: readonly DocsEntry[], query: string): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const has = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const byTitle = entries.filter(({ title }) => has(title));
  const sections = entries.flatMap(({ slug, title, outline }) => outline.filter((section) => has(section.title) || (has(`${title} ${section.title}`) && !has(title))).map((section) => ({ href: `${routes.docs(slug)}#${section.id}`, title: section.title, page: title })));
  const byText = entries.filter((entry) => !byTitle.includes(entry) && has(`${entry.title} ${entry.description}`));
  const page = ({ slug, title }: DocsEntry): Hit => ({ href: routes.docs(slug), title });
  return [...byTitle.map(page), ...sections, ...byText.map(page)].slice(0, MOST);
}

/** Finds a page or a section of one as you type. Enter opens the first; the results are plain links, so Tab walks them. */
export function DocsSearch({ entries, floating = false, className }: { entries: readonly DocsEntry[]; /** The results lie over the page rather than push it down. */ floating?: boolean; className?: string }) {
  const [query, setQuery] = useState("");
  const id = useId();
  const hits = findDocs(entries, query);
  return (
    <form
      role="search"
      className={cx("relative", className)}
      onSubmit={(event) => {
        event.preventDefault();
        event.currentTarget.querySelector<HTMLAnchorElement>("a")?.click();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setQuery("");
      }}
    >
      <label htmlFor={id} className="sr-only">
        Search the docs
      </label>
      <span className="relative block">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
        <input id={id} type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the docs" className="h-11 w-full rounded-full border border-edge bg-panel pr-4 pl-10 text-sm text-ink placeholder:text-muted" />
      </span>
      <div aria-live="polite" className={cx(floating && query.trim() !== "" && "absolute inset-x-0 top-full z-20 mt-2 rounded-xl border border-rule surface p-2 shadow-(--shadow-float)")}>
        {query.trim() !== "" &&
          (hits.length === 0 ? (
            <p className="px-3.5 pt-3 text-sm text-ink-2">Nothing in the docs matches “{query.trim()}”.</p>
          ) : (
            <ul className="pt-2">
              {hits.map(({ href, title, page }, index) => (
                <li key={href}>
                  <Link href={href} onClick={() => setQuery("")} className={cx("flex min-h-11 flex-col justify-center rounded-md px-3.5 py-1.5 text-sm font-semibold hover:bg-accent-tint", index === 0 ? "bg-fill text-ink" : "text-ink-2")}>
                    {title}
                    {page && <span className="text-xs font-normal text-muted">{page}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </form>
  );
}

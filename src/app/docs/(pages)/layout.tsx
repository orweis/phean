import { Menu } from "lucide-react";

import { DocsNav, type DocsNavSection } from "@/components/docs-nav";
import { DOC_SECTIONS, loadDocIndex } from "@/server/docs";

/** A page to read: a band of the site's sky behind its head, the sections down the left, and the page in a reading column. */
export default async function DocsReadingLayout({ children }: LayoutProps<"/docs">) {
  const pages = await loadDocIndex();
  const titles = new Map(pages.map((page) => [page.slug, page.slug === "index" ? "Overview" : page.title]));
  const sections: DocsNavSection[] = DOC_SECTIONS.map((section) => ({
    title: section.title,
    pages: section.slugs.map((slug) => ({ slug, title: titles.get(slug) ?? slug })),
  }));

  return (
    <>
      <div aria-hidden className="sky-band" />
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-14">
        <details className="group surface mt-4 rounded-lg border border-rule/80 lg:hidden">
          <summary className="flex h-11 items-center gap-2 px-4 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
            <Menu aria-hidden className="size-4 text-muted" />
            All docs pages
          </summary>
          <div className="border-t border-rule px-1 py-4">
            <DocsNav sections={sections} />
          </div>
        </details>
        <aside className="hidden lg:block">
          <div className="sticky top-16 -ml-3 max-h-[calc(100dvh-4rem)] overflow-y-auto py-10">
            <DocsNav sections={sections} />
          </div>
        </aside>
        <main id="content" tabIndex={-1} className="min-w-0 py-8 outline-none lg:py-10">{children}</main>
      </div>
    </>
  );
}

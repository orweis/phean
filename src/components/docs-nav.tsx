"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";

export interface DocsNavSection {
  title: string;
  pages: { slug: string; title: string }[];
}

/** The docs sidebar: sections of pages, the current one marked by a tint, a heavier weight and `aria-current`, never by colour alone. */
export function DocsNav({ sections }: { sections: DocsNavSection[] }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  // The rail scrolls on its own: a page far down the list is brought into its view, without moving the page.
  useEffect(() => {
    const here = nav.current?.querySelector<HTMLElement>("[aria-current]");
    const rail = nav.current?.parentElement;
    if (!here || !rail || rail.scrollHeight <= rail.clientHeight) return;
    const top = here.getBoundingClientRect().top - rail.getBoundingClientRect().top;
    if (top < 40 || top > rail.clientHeight - 80) rail.scrollTop += top - rail.clientHeight / 2;
  }, [pathname]);
  return (
    <nav ref={nav} aria-label="Docs" className="space-y-6">
      {sections.map((section) => (
        <div key={section.title}>
          <h2 className="px-3 text-xs font-semibold text-muted">{section.title}</h2>
          <ul className="mt-1.5 space-y-0.5">
            {section.pages.map(({ slug, title }) => {
              const href = slug === "index" ? routes.docs() : routes.docs(slug);
              const current = pathname === href;
              return (
                <li key={slug}>
                  <Link
                    href={href}
                    aria-current={current ? "page" : undefined}
                    data-selected={current || undefined}
                    className={cx(
                      "relative block rounded-md px-3 py-1.5 text-sm",
                      current
                        ? "bg-accent-tint font-semibold text-accent-ink"
                        : "text-ink-2 hover:bg-fill hover:text-ink",
                    )}
                  >
                    {title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

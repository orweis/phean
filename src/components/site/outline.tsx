import { ChevronRight } from "lucide-react";

export interface OutlineItem {
  id: string;
  title: string;
}

/** A long page's own contents, folded above the text on a phone; `OutlineList` stands beside it from 64rem. */
export function OutlineFold({ title, items }: { title: string; items: OutlineItem[] }) {
  if (items.length < 2) return null;
  return (
    <details className="group mb-8 rounded-2xl border border-rule bg-panel lg:hidden">
      <summary className="flex h-12 items-center justify-between px-4 text-md font-semibold text-ink [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronRight aria-hidden className="size-4 text-muted transition-transform group-open:rotate-90" />
      </summary>
      <ul className="border-t border-rule px-4 py-2 text-md">
        {items.map(({ id, title }) => (
          <li key={id}>
            <a href={`#${id}`} className="flex min-h-11 items-center py-1 text-ink-2 hover:text-ink">
              {title}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The same contents as a column beside the text. */
export function OutlineList({ title, items }: { title: string; items: OutlineItem[] }) {
  if (items.length < 2) return null;
  return (
    <nav aria-label={title}>
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      <ul className="mt-2 border-l border-rule">
        {items.map(({ id, title }) => (
          <li key={id}>
            <a href={`#${id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-sm text-ink-2 hover:border-edge hover:text-ink">
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

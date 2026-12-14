"use client";

import { AlarmClock, Workflow } from "lucide-react";
import type { MouseEvent } from "react";

import { cx } from "@/lib/cx";
import type { QuickItem } from "@/lib/quick-decisions";
import { requestTitle } from "@/lib/request-context";

import type { QuickController } from "./controller";

/**
 * The queue beside the card on a wide screen: every waiting request by its title, in the order the
 * cards come, the one on screen marked. Picking one shows it without reloading the page; J and K
 * move through the same list.
 */
export function QueueList({
  items,
  currentId,
  ctl,
  snoozed,
  className,
}: {
  items: readonly QuickItem[];
  currentId: string | null;
  ctl: QuickController;
  snoozed: Readonly<Record<string, string>>;
  className?: string;
}) {
  return (
    <nav aria-label="Waiting requests" data-quick-list className={cx("min-h-0 flex-col", className)}>
      <h2 className="px-2 pb-2 text-xs font-semibold tracking-wide text-muted uppercase">Waiting · {items.length}</h2>
      <ol className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain pr-1">
        {items.map((item) => {
          const selected = item.request.id === currentId;
          const title = requestTitle(item.request, item.title);
          const isSnoozed = Boolean(snoozed[item.request.id] ?? item.request.snoozedAt);
          return (
            <li key={item.request.id}>
              <a
                href={ctl.href({ request: item.request.id })}
                data-queue-item={item.request.id}
                data-selected={selected || undefined}
                aria-current={selected ? "true" : undefined}
                onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                  // A new tab or window keeps the link's own behaviour.
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                  event.preventDefault();
                  ctl.select(item, "click");
                }}
                className={cx(
                  "relative block rounded-md px-3 py-2 outline-none hover:bg-fill focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus",
                  // Selected: an accent bar and a tint, never a hue alone (and aria-current for a screen reader).
                  "before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-transparent",
                  "data-selected:bg-accent-tint/35 data-selected:before:bg-accent",
                )}
              >
                <span className="line-clamp-2 text-sm font-semibold text-pretty wrap-anywhere text-ink">{title}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                  {item.request.pipeline && (
                    <>
                      <Workflow className="size-3 shrink-0" aria-hidden />
                      <span className="sr-only">Pipeline, </span>
                    </>
                  )}
                  {isSnoozed && (
                    <>
                      <AlarmClock className="size-3 shrink-0" aria-hidden />
                      <span className="sr-only">Snoozed, </span>
                    </>
                  )}
                  <span className="min-w-0 truncate">
                    {item.asker} · {item.age}
                  </span>
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

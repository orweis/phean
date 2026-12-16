"use client";

import { Bot, BookOpen, Brain, CalendarRange, FileText, KanbanSquare, LayoutDashboard, MessagesSquare, Scale, Target, Workflow, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";

import { useChipRail } from "@/components/ui/chip-rail";
import { track } from "@/lib/analytics";
import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";
import { currentPage, sectionOf, WORKSPACE_SECTIONS, workspacePage, type WorkspacePageKey, type WorkspaceSectionKey } from "@/lib/workspace-pages";

/** Counts shown on the tab rail, so the extent of what waits is visible from every page. */
export interface NavCounts {
  /** Agent questions and decisions, and goals to approve: what the Decisions page lists as waiting. */
  decisions: number;
  inbox: number;
  /** Conversations a comms agent marked as needing the person, and accounts waiting to be allowed. */
  messages: number;
}

/**
 * Each section's icon and count. One count per number: what waits on a person is counted on
 * Decisions alone (Overview used to repeat it), in ember; the inbox is a neutral count on Work.
 */
const SECTION_EXTRAS: Record<WorkspaceSectionKey, { icon: typeof Bot; count?: keyof NavCounts; quiet?: boolean }> = {
  overview: { icon: LayoutDashboard },
  decisions: { icon: Scale, count: "decisions" },
  work: { icon: KanbanSquare, count: "inbox", quiet: true },
  messages: { icon: MessagesSquare, count: "messages" },
  knowledge: { icon: BookOpen },
  agents: { icon: Bot },
};

/** The icons of the pages inside a section, on its second row. */
const PAGE_ICONS: Partial<Record<WorkspacePageKey, typeof Bot>> = {
  tasks: KanbanSquare,
  goals: Target,
  timeline: CalendarRange,
  documents: FileText,
  memory: Brain,
  agents: Bot,
  pipelines: Workflow,
};

const COUNT_LABELS: Record<keyof NavCounts, string> = {
  decisions: "waiting on you",
  inbox: "in the inbox",
  messages: "need you",
};

/**
 * The workspace's navigation: six sections on the tab rail, and the pages of the open section on a
 * quieter row beneath it (Work: Tasks, Goals, Timeline). A clicked tab turns active at once, before
 * its page arrives, so two tabs never look active together; on phones the rail scrolls the active
 * tab into view. While anything waits on the person, a Decide button at the rail's end opens Quick
 * Decisions from every page.
 */
export function WorkspaceNav({ slug, counts }: { slug: string; counts: NavCounts }) {
  const pathname = usePathname();
  const [clicked, setClicked] = useState<{ from: string; to: string } | null>(null);
  const rail = useRef<HTMLElement>(null);
  const heading = clicked && clicked.from === pathname ? clicked.to : null;
  const where = heading ?? pathname;
  const page = currentPage(slug, where);
  const open = sectionOf(page?.key);

  useChipRail(rail, where);

  const follow = (target: string, key: string) => (event: React.MouseEvent) => {
    if (target === pathname) return;
    track("tab_open", { tab: key });
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) setClicked({ from: pathname, to: target });
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <nav ref={rail} aria-label="Workspace" className="chip-rail relative -mx-1 flex min-w-0 flex-1 gap-0.5 after:block after:w-1 after:shrink-0 after:content-['']">
          {WORKSPACE_SECTIONS.map((section) => {
            const { icon: Icon, ...extra } = SECTION_EXTRAS[section.key];
            const target = workspacePage(section.pages[0]).href(slug);
            const active = open?.key === section.key;
            const count = extra.count ? counts[extra.count] : 0;
            return (
              <Link
                key={section.key}
                href={target}
                onClick={follow(target, section.key)}
                aria-current={active ? (page?.key === section.pages[0] ? "page" : "true") : undefined}
                className={cx(
                  "relative my-1 flex h-9 items-center gap-1.5 rounded-full px-3 text-sm whitespace-nowrap transition-colors duration-(--dur-micro)",
                  active ? "bg-accent-tint font-semibold text-accent-ink" : "text-ink-2 hover:bg-fill hover:text-ink",
                )}
              >
                <Icon className="size-4" aria-hidden />
                {section.label}
                {count > 0 && extra.count && (
                  <span
                    className={cx(
                      "min-w-4.5 rounded-full px-1.5 text-center text-xs leading-4.5 font-bold",
                      extra.quiet ? "bg-fill text-ink-2" : "bg-signal text-on-signal",
                      extra.quiet && active && "bg-panel",
                    )}
                  >
                    {count}
                    <span className="sr-only"> {COUNT_LABELS[extra.count]}</span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        {counts.decisions > 0 && (
          <Link
            href={routes.quickDecisions(slug, { from: "rail" })}
            className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-signal px-3 text-sm font-semibold text-on-signal shadow-sm transition-colors duration-(--dur-micro) hover:bg-signal-2 max-sm:px-2.5"
          >
            <Zap className="size-4" aria-hidden />
            <span className="max-sm:sr-only">Decide</span>
            <span className="sr-only">: {counts.decisions} waiting on you, one at a time</span>
          </Link>
        )}
      </div>
      {open && open.pages.length > 1 && (
        <nav aria-label={open.label} className="-mx-1 flex gap-1 overflow-x-auto pb-1">
          {open.pages.map((key) => {
            const sub = workspacePage(key);
            const Icon = PAGE_ICONS[key];
            const target = sub.href(slug);
            const here = page?.key === key;
            return (
              <Link
                key={key}
                href={target}
                onClick={follow(target, key)}
                aria-current={here ? "page" : undefined}
                className={cx(
                  "relative flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] whitespace-nowrap transition-colors duration-(--dur-micro)",
                  "after:absolute after:inset-x-2.5 after:-bottom-1 after:h-0.5 after:rounded-full after:content-['']",
                  here ? "font-semibold text-ink after:bg-accent" : "text-ink-2 hover:bg-fill hover:text-ink",
                )}
              >
                {Icon && <Icon className="size-3.5" aria-hidden />}
                {sub.label}
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}

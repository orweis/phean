"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type KeyboardEvent } from "react";

import { cx } from "@/lib/cx";
import { GOAL_STATUS_META, type GoalStatus } from "@/lib/domain";
import { matchScore } from "@/lib/suggestions";
import { NO_PROJECT } from "@/lib/task-views";
import { sendTracked } from "@/lib/tracked";

import { STATION_MARK } from "./goal-tree";
import { Popover } from "./ui/popover";

export interface ProjectOption {
  id: string;
  title: string;
  depth: number;
  status: GoalStatus;
  /** Open tasks in the project and its sub-projects. */
  open: number;
}

interface ProjectFilterProps {
  projects: readonly ProjectOption[];
  /** The project in force, `none`, or nothing for all. */
  selected?: string;
  /** Open tasks in no project. */
  unfiled: number;
  /** Where every project is listed with its progress. */
  allHref: string;
}

/** With more projects than this, or with finished ones out of sight, the panel gets a box to find one by name. */
const SEARCH_FROM = 7;

const ROW = "flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-ink-2 hover:bg-fill hover:text-ink pointer-coarse:min-h-11";

/**
 * Narrows the Tasks page to one project through `?project=`, or to tasks in none. Each option is a
 * link that keeps the page's other filters. Finished projects with nothing open stay out of the way until a search finds them.
 */
export function ProjectFilter({ projects, selected, unfiled, allHref }: ProjectFilterProps) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState("");

  const current = projects.find((project) => project.id === selected);
  const hrefFor = (project?: string) => {
    const next = new URLSearchParams(params);
    // `goal` is the parameter's old name, still honoured in old links.
    next.delete("goal");
    if (project) next.set("project", project);
    else next.delete("project");
    const search = next.toString();
    return search ? `${pathname}?${search}` : pathname;
  };
  const isOpen = (project: ProjectOption) => project.status === "active" || project.status === "proposed";
  const searching = query.trim() !== "";
  const shown = projects.filter((project) => (searching ? matchScore(project.title, query) > 0 : isOpen(project) || project.open > 0 || project.id === selected));
  const picked = () => sendTracked({ event: "filter_apply", params: { filter: "goal" } });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-option]")];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? rows[at + 1] : at > 0 ? rows[at - 1] : event.currentTarget.querySelector<HTMLElement>("input");
      next?.focus();
    } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      if (searching) rows[0]?.click();
    }
  };

  const option = (key: string, href: string, on: boolean, label: React.ReactNode, count?: number, depth = 0) => (
    <li key={key}>
      <Link href={href} data-option aria-current={on || undefined} onClick={on ? undefined : picked} className={cx(ROW, on && "font-semibold text-ink")} style={{ paddingLeft: `${0.625 + depth}rem` }}>
        {label}
        {count !== undefined && (
          <span className="ml-auto shrink-0 pl-2 text-xs font-normal text-muted">
            {count}
            {/* The first count says what they all are. */}
            <span className={cx(key !== "all" && "sr-only")}> open</span>
          </span>
        )}
        <Check aria-hidden className={cx("size-4 shrink-0 text-accent", count === undefined && "ml-auto", !on && "invisible")} />
      </Link>
    </li>
  );

  return (
    <Popover
      look="capsule"
      title="Project"
      triggerLabel={`Filter by project: ${current?.title ?? (selected === NO_PROJECT ? "No project" : "All projects")}`}
      className="sm:w-88"
      triggerClassName="w-64 max-sm:w-full"
      label={
        <>
          <span className="shrink-0 text-ink-2">Project:</span>
          <span className="min-w-0 flex-1 truncate text-left font-semibold text-ink">{current?.title ?? (selected === NO_PROJECT ? "No project" : "All projects")}</span>
          <ChevronDown className="size-3.5 shrink-0 text-ink-2" aria-hidden />
        </>
      }
    >
      <div onKeyDown={onKeyDown}>
        {(projects.length > SEARCH_FROM || projects.some((project) => !isOpen(project))) && (
          <label className="mb-2 flex h-9 items-center gap-2 rounded-md bg-fill px-2.5 has-focus-visible:outline-2 has-focus-visible:outline-focus pointer-coarse:h-11">
            <Search aria-hidden className="size-4 shrink-0 text-muted" />
            <span className="sr-only">Find a project</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a project"
              className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted pointer-coarse:text-md"
            />
          </label>
        )}
        <ul aria-label="Projects" className="-mx-1.5 max-h-72 max-sm:max-h-[50dvh] overflow-y-auto overscroll-contain">
          {!searching && option("all", hrefFor(), !selected, "All projects", projects.reduce((sum, project) => sum + (project.depth === 0 ? project.open : 0), unfiled))}
          {!searching && (unfiled > 0 || selected === NO_PROJECT) && option("none", hrefFor(NO_PROJECT), selected === NO_PROJECT, "No project", unfiled)}
          {shown.map((project) =>
            option(
              project.id,
              hrefFor(project.id),
              project.id === selected,
              <>
                <span aria-hidden className={cx("size-3 shrink-0 rounded-full", STATION_MARK[project.status])} />
                <span className="min-w-0 truncate">{project.title}</span>
                {project.status !== "active" && <span className="shrink-0 text-xs font-normal text-muted">{GOAL_STATUS_META[project.status].label}</span>}
              </>,
              project.open,
              searching ? 0 : project.depth,
            ),
          )}
        </ul>
        {searching && shown.length === 0 && <p className="px-1 py-2 text-sm text-muted">No project by that name.</p>}
        <p className="mt-2 border-t border-rule pt-2.5">
          <Link href={allHref} className="text-xs font-semibold text-accent-ink link">
            Open the Projects view
          </Link>
        </p>
      </div>
    </Popover>
  );
}

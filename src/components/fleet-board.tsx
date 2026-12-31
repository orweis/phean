import { Bot, CirclePause, KeyRound, UserX, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { cx } from "@/lib/cx";
import { addDays, isPastDue } from "@/lib/dates";
import { ACCESS_LEVEL_META, AGENT_CONNECTION_META, longerLifetimes } from "@/lib/domain";
import { accessLeft, FLEET_ROWS, FLEET_STATE_LABELS, foldedLabel, planWorries, roughly, type FleetPlan, type FleetState } from "@/lib/fleet";
import { formatLongDay, pluralize, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { Tracked } from "@/lib/tracked";
import { hasRenewed, LIMIT_STATE_META } from "@/lib/usage";
import type { FleetAgent } from "@/server/domain/fleet";

import { ExtendAccess } from "./extend-access";
import { AgentMark, markForApp } from "./marketing/agent-logo";
import { Art } from "./marketing/art";
import { TrackedLink } from "./tracked-link";
import { ButtonLink, buttonClasses } from "./ui/button";
import { EmptyState } from "./ui/stat";
import { TrackedAnchor } from "./ui/tracked-anchor";

const opened = (target: "answer" | "task" | "tasks" | "agent" | "agents" | "all" | "fewer"): Tracked => ({ event: "fleet_open", params: { target } });

/** The states that move on their own are a dot; the ones to look into, an icon in the waiting ink. Ember is the asker's alone. */
const DOTS: Partial<Record<FleetState, string>> = { needs_you: "bg-signal", working: "bg-accent", unstarted: "ring-[1.5px] ring-edge ring-inset", free: "bg-faint" };
const TROUBLE: Partial<Record<FleetState, LucideIcon>> = { ended: KeyRound, approver_left: UserX, quiet: CirclePause };

function State({ agent }: { agent: FleetAgent }) {
  const Icon = TROUBLE[agent.state];
  const [ask] = agent.asks;
  const when = ask ? `asked ${timeAgo(ask.askedAt)}` : agent.lastSeenAt && `seen ${timeAgo(agent.lastSeenAt)}`;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
      {Icon ? <Icon aria-hidden className="size-3.5 text-wait-ink" /> : <span aria-hidden className={cx("mx-0.5 size-2.5 rounded-full", DOTS[agent.state])} />}
      <span className={cx("font-semibold", Icon ? "text-wait-ink" : "text-ink-2")}>{FLEET_STATE_LABELS[agent.state]}</span>
      {when && (
        <>
          <span aria-hidden>·</span>
          {when}
        </>
      )}
    </p>
  );
}

/** Short facts on one line, breaking only between them. Between lg and xl, where columns are narrow, the last takes its own line. */
function Facts({ facts }: { facts: readonly (string | null)[] }) {
  return facts
    .filter((fact) => fact !== null)
    .map((fact, index, all) => (
      <Fragment key={fact}>
        {index > 0 && " "}
        <span className={cx("sm:whitespace-nowrap", index > 0 && index === all.length - 1 && "lg:max-xl:block lg:max-xl:[&>i]:hidden")}>
          {index > 0 && <i className="not-italic">· </i>}
          {fact}
        </span>
      </Fragment>
    ));
}

const WORK = "line-clamp-2 min-w-0 text-sm wrap-anywhere text-ink";

/** The one line that matters: what it asks, else what it holds, else what it last did. */
function Work({ agent, slug, now }: { agent: FleetAgent; slug: string; now: Date }) {
  const [ask] = agent.asks;
  if (ask) return <p className={WORK}>Asks: {ask.words}</p>;
  const [task] = agent.holding;
  if (task) {
    return (
      <p className={WORK}>
        <TrackedLink analytics={opened("task")} href={routes.task(slug, task.id)} scroll={false} className="hover:underline hover:underline-offset-2">
          {task.title}
        </TrackedLink>
        {isPastDue(task.dueDate, now) && <span className="font-semibold text-late-ink"> · Late</span>}
      </p>
    );
  }
  if (agent.finished) {
    return (
      <p className={cx(WORK, "text-ink-2")}>
        Finished{" "}
        <TrackedLink analytics={opened("task")} href={routes.task(slug, agent.finished.id)} scroll={false} className="hover:underline hover:underline-offset-2">
          “{agent.finished.title}”
        </TrackedLink>
      </p>
    );
  }
  if (agent.state === "unstarted") {
    return (
      <p className={cx(WORK, "text-ink-2")}>
        Has not called Phean yet.{" "}
        <TrackedLink analytics={opened("agent")} href={routes.agents(slug, { focus: agent.id })} className="link">
          See its setup<span className="sr-only">: {agent.name}</span>
        </TrackedLink>
      </p>
    );
  }
  return <p className={cx(WORK, "text-ink-2")}>{agent.purpose || "Holds nothing"}</p>;
}

/** How many more it asks or holds than the line shows, linked to them. */
function More({ agent, slug }: { agent: FleetAgent; slug: string }) {
  const { asks, holding } = agent;
  const more = asks.length > 1 ? { href: routes.decisions(slug), words: `and ${asks.length - 1} more to answer` } : asks.length === 0 && holding.length > 1 ? { href: routes.board(slug, { agent: agent.id }), words: `and ${holding.length - 1} more` } : null;
  if (!more) return null;
  return (
    <TrackedLink analytics={opened("tasks")} href={more.href} className="text-xs text-muted link">
      {more.words}
      <span className="sr-only"> for {agent.name}</span>
    </TrackedLink>
  );
}

const MINUTE_MS = 60_000;

const FILL: Partial<Record<FleetPlan["state"], string>> = { fast: "bg-wait", near: "bg-wait", beyond: "bg-wait", spent: "bg-late" };
const PLAN_INK: Partial<Record<FleetPlan["state"], string>> = { fast: "text-wait-ink", near: "text-wait-ink", beyond: "text-wait-ink", spent: "text-late-ink" };

/** What an agent's plan has left, as it last said: the word, the figure, and a bar that only repeats them. */
function Plan({ plan, now }: { plan: FleetPlan | null; now: Date }) {
  if (!plan) return <p className="text-xs text-muted">Not reported</p>;
  const age = now.getTime() - plan.reportedAt.getTime();
  const reported = age < MINUTE_MS ? "reported just now" : `reported ${roughly(age)} ago`;
  if (plan.state === "stale" || !plan.limit) {
    return (
      <p className="text-xs text-muted">
        <span className="block text-sm font-semibold text-ink-2">{plan.state === "stale" ? "Out of date" : LIMIT_STATE_META.renewed.label}</span>
        {reported}
      </p>
    );
  }
  const { limit, state } = plan;
  const used = `${Math.round(limit.usedPercent)}%`;
  const renews = planWorries(plan) && limit.resetsAt && !hasRenewed(limit, now) ? `renews in ${roughly(new Date(limit.resetsAt).getTime() - now.getTime())}` : null;
  const shared = plan.sharedWith > 0 ? `shared with ${pluralize(plan.sharedWith, "agent")}` : null;
  return (
    <div data-plan={state} title={[plan.plan, shared].filter(Boolean).join(", ") || undefined}>
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span className={cx("font-semibold", PLAN_INK[state] ?? "text-ink")}>{LIMIT_STATE_META[state].label}</span>
        <span className="figure text-ink-2">
          {used}
          <span className="sr-only"> used of {[plan.plan, limit.name].filter(Boolean).join(", ")}</span>
        </span>
      </p>
      <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-rule">
        <span className={cx("block h-full rounded-full motion-safe:animate-reveal-x", FILL[state] ?? "bg-accent")} style={{ width: `${Math.min(100, limit.usedPercent)}%` }} />
      </span>
      <p className="mt-1 text-xs text-muted"><Facts facts={[limit.name, renews, reported]} /></p>
    </div>
  );
}

interface AccessProps {
  agent: FleetAgent;
  slug: string;
  canConnect: boolean;
  now: Date;
}

/** How far an agent's access goes, and the way to more where it ended or is about to. */
function Access({ agent, slug, canConnect, now }: AccessProps) {
  const left = accessLeft(agent.accessEndsAt, now);
  const gone = agent.approverLeft;
  const choices = left.soon && !gone && agent.extendFrom ? longerLifetimes(agent.extendFrom, now.getTime()).map((days) => ({ days, endsOn: formatLongDay(addDays(now, days)) })) : [];
  return (
    <>
      <p className="text-sm font-semibold text-ink">{ACCESS_LEVEL_META[agent.level].label}</p>
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs max-lg:justify-end">
        <p className={left.soon || gone ? "font-semibold text-wait-ink" : "text-muted"}>{gone ? "approver left" : left.words}</p>
        {choices.length > 0 && <ExtendAccess slug={slug} agent={{ id: agent.id, name: agent.name }} ended={agent.accessEndsAt! <= now} subagents={agent.liveSubagents} choices={choices} />}
      </div>
      {gone && canConnect && (
        <TrackedLink analytics={opened("agent")} href={routes.agents(slug, { focus: agent.id })} className="text-xs font-semibold text-accent-ink link">
          Connect again<span className="sr-only">: {agent.name}</span>
        </TrackedLink>
      )}
    </>
  );
}

function Name({ agent, slug }: { agent: FleetAgent; slug: string }) {
  const family = agent.parentName ? `sub-agent of ${agent.parentName}` : agent.subagents > 0 ? `runs ${pluralize(agent.subagents, "more agent")}` : null;
  return (
    <>
      <TrackedLink analytics={opened("agent")} href={routes.agents(slug, { focus: agent.id })} className="font-display text-md leading-tight font-bold tracking-title wrap-anywhere text-ink hover:underline hover:underline-offset-2">
        {agent.name}
      </TrackedLink>
      <span className="mt-0.5 flex items-start gap-x-1.5 text-xs text-muted [&>svg]:mt-0.5">
        {agent.app && <AgentMark mark={markForApp(agent.app)} name={agent.app} className="size-3.5" />}
        <span>
          <Facts facts={[agent.app ?? (family ? null : AGENT_CONNECTION_META[agent.connection].label), family]} />
        </span>
      </span>
    </>
  );
}

interface FleetBoardProps {
  fleet: readonly FleetAgent[];
  slug: string;
  /** Every row, not the first few. */
  all: boolean;
  /** The tasks whose requests are answered further down this page, where Answer leads. */
  answeredHere: ReadonlySet<string>;
  canAnswer: boolean;
  canConnect: boolean;
  now?: Date;
}

const HEAD = "px-5 pt-1 pb-2.5 text-left text-xs font-semibold text-muted";
const CELL = "max-lg:block lg:px-5 lg:py-3 lg:align-middle";

/**
 * The whole fleet on one board, as the homepage draws it: who each agent is, what it is on, how far its
 * access goes and what its plan has left, whoever needs a person first. A table that stacks on a phone,
 * so its roles are spelled out: a table laid out as blocks loses them.
 */
export function FleetBoard({ fleet, slug, all, answeredHere, canAnswer, canConnect, now = new Date() }: FleetBoardProps) {
  const asking = fleet.filter((agent) => agent.state === "needs_you").length;
  const rows = all ? fleet : fleet.slice(0, FLEET_ROWS.wide);
  const folds: [label: string, className: string][] = all ? [] : [[foldedLabel(fleet, FLEET_ROWS.phone), "lg:hidden"], [foldedLabel(fleet, FLEET_ROWS.wide), "max-lg:hidden"]];
  return (
    <section id="fleet" aria-labelledby="fleet-title" className="surface relative scroll-mt-2 rounded-xl border border-rule/80">
      {/* The crew the homepage perches on this board, over its edge and clear of the header's buttons. */}
      <span aria-hidden className="pointer-events-none absolute right-[21%] bottom-full w-36 translate-y-[12%] max-xl:hidden">
        <Art id="agent-peek" sizes="9rem" decorative eager className="h-auto w-full" />
      </span>
      <header className="flex items-baseline justify-between gap-4 px-5 pt-4 pb-2">
        <h2 id="fleet-title" className="font-display text-lg font-bold tracking-title text-ink">
          The fleet
          {fleet.length > 0 && (
            <span className="ml-2.5 font-sans text-xs max-sm:ml-0 max-sm:block font-normal tracking-normal text-muted">
              {pluralize(fleet.length, "agent")}
              {asking > 0 && `, ${asking} ${asking === 1 ? "needs" : "need"} you`}
            </span>
          )}
        </h2>
        {fleet.length > 0 && (
          <TrackedLink analytics={opened("agents")} href={routes.agents(slug)} className="relative shrink-0 text-xs font-semibold text-ink-2 link after:absolute after:-inset-3">
            Manage agents
          </TrackedLink>
        )}
      </header>
      {fleet.length === 0 ? (
        <EmptyState art="spot-signal" title="No agents yet">
          <p>Connect the agents you already run. Each shows here with what it is on, how far its access goes and what its plan has left.</p>
          {canConnect && (
            <ButtonLink href={routes.agents(slug)} variant="primary" className="mt-4">
              <Bot aria-hidden />
              Connect an agent
            </ButtonLink>
          )}
        </EmptyState>
      ) : (
        <table role="table" aria-labelledby="fleet-title" className="w-full border-collapse max-lg:block lg:table-fixed">
          <thead role="rowgroup" className="max-lg:sr-only">
            <tr role="row">
              {(
                [
                  ["Agent", "lg:w-[23%]"],
                  ["Working on", ""],
                  ["Access", "lg:w-[16%]"],
                  ["Plan", "lg:w-[25%]"],
                ] as const
              ).map(([title, width]) => (
                <th key={title} role="columnheader" scope="col" className={cx(HEAD, width)}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-lg:block">
            {rows.map((agent, index) => (
              <FleetRow key={agent.id} agent={agent} slug={slug} foldedOnPhone={!all && index >= FLEET_ROWS.phone} answeredHere={answeredHere} canAnswer={canAnswer} canConnect={canConnect} now={now} />
            ))}
          </tbody>
        </table>
      )}
      {folds.map(([label, className]) =>
        label ? (
          <Fold key={className} href={`${routes.workspace(slug)}?fleet=all`} target="all" className={className}>
            {label}
          </Fold>
        ) : null,
      )}
      {all && fleet.length > FLEET_ROWS.phone && (
        <Fold href={routes.workspace(slug)} target="fewer" className={cx(fleet.length <= FLEET_ROWS.wide && "lg:hidden")}>
          Show fewer
        </Fold>
      )}
    </section>
  );
}

function Fold({ href, target, className, children }: { href: string; target: "all" | "fewer"; className?: string; children: ReactNode }) {
  return (
    <p className={cx("border-t border-rule/70 px-5 py-3", className)}>
      <TrackedLink analytics={opened(target)} href={href} scroll={false} className="relative text-xs font-semibold text-accent-ink link after:absolute after:-inset-3">
        {children}
      </TrackedLink>
    </p>
  );
}

function FleetRow({ agent, slug, foldedOnPhone, answeredHere, canAnswer, canConnect, now }: Omit<FleetBoardProps, "fleet" | "all"> & { agent: FleetAgent; foldedOnPhone: boolean; now: Date }) {
  const [ask] = agent.asks;
  return (
    <tr
      role="row"
      data-agent={agent.id}
      data-state={agent.state}
      className={cx(
        "border-t border-rule/70 max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:gap-x-4 max-lg:gap-y-2 max-lg:px-5 max-lg:py-4",
        agent.state === "needs_you" && "bg-signal-tint/50",
        foldedOnPhone && "max-lg:hidden",
      )}
    >
      <th role="rowheader" scope="row" className={cx(CELL, "text-left font-normal")}>
        <Name agent={agent} slug={slug} />
      </th>
      <td role="cell" className={cx(CELL, "max-lg:col-span-2 max-lg:row-start-2")}>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-0.5">
            <State agent={agent} />
            <div className="flex flex-wrap items-baseline gap-x-2 lg:flex-nowrap lg:[&>a]:shrink-0">
              <Work agent={agent} slug={slug} now={now} />
              <More agent={agent} slug={slug} />
            </div>
          </div>
          {ask && (
            <TrackedAnchor
              analytics={opened("answer")}
              href={answeredHere.has(ask.taskId) ? `#task-${ask.taskId}` : routes.request(slug, ask.requestId)}
              className={buttonClasses("tinted", "sm")}
            >
              {canAnswer ? "Answer" : "View question"}
              <span className="sr-only">
                {" "}
                {agent.name}: {ask.words}
              </span>
            </TrackedAnchor>
          )}
        </div>
      </td>
      <td role="cell" className={cx(CELL, "max-lg:text-right")}>
        <Access agent={agent} slug={slug} canConnect={canConnect} now={now} />
      </td>
      {/* A phone shows a plan only when it is a worry. */}
      <td role="cell" className={cx(CELL, "max-lg:col-span-2", !planWorries(agent.plan) && "max-lg:hidden")}>
        <Plan plan={agent.plan} now={now} />
      </td>
    </tr>
  );
}

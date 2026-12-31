import { Bot } from "lucide-react";

import { AgentMark, AGENTS } from "@/components/marketing/agent-logo";
import { cx } from "@/lib/cx";

import { FLEET, type FleetRow } from "./story";

const STATE: Record<FleetRow["state"], { label: string; dot: string }> = {
  working: { label: "Working", dot: "bg-accent" },
  waiting: { label: "Needs you", dot: "bg-signal" },
  idle: { label: "Free", dot: "bg-faint" },
};

function Runs({ name }: { name: string }) {
  const agent = AGENTS.find((candidate) => candidate.name === name);
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-ink-2">
      {agent?.mark ? <AgentMark mark={agent.mark} name={agent.name} className="size-3.5" /> : <Bot aria-hidden className="size-3.5" />}
      {name}
    </span>
  );
}

/** How much of its plan an agent has used: the figure, the word for it, and a bar that only repeats them. */
function Plan({ used, plan }: Pick<FleetRow, "used" | "plan">) {
  return (
    <div className="w-full min-w-0">
      <p className="flex justify-between gap-3 text-sm">
        <span className={cx("font-semibold", plan === "On track" ? "text-ink" : "text-wait-ink")}>{plan}</span>
        <span className="figure text-ink-2">
          {used}%<span className="md:sr-only"> of its token plan</span>
        </span>
      </p>
      <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-rule">
        <span className={cx("fleet-bar block h-full rounded-full", plan === "On track" ? "bg-accent" : "bg-wait")} style={{ width: `${used}%` }} />
      </span>
    </div>
  );
}

/** The fleet on one page: who each agent is, what it holds, how far its access goes and what its plan has left. */
export function FleetBoard() {
  return (
    <div className="fleet-board">
      <table className="w-full border-collapse text-left max-md:block">
        <caption className="sr-only">A sample fleet of five agents: what each works on, its access and how much of its plan it has used</caption>
        <thead className="max-md:sr-only">
          <tr className="text-sm text-ink-2">
            {["Agent", "Working on", "Access", "Token plan this week"].map((head) => (
              <th key={head} scope="col" className="px-6 pt-5 pb-3 font-semibold">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-md:block">
          {FLEET.map((row) => (
            <tr
              key={row.agent}
              data-state={row.state}
              className="fleet-row max-md:nth-[n+4]:hidden border-t border-rule max-md:grid max-md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-md:gap-x-5 max-md:gap-y-3 max-md:px-5 max-md:py-5 max-md:first:border-t-0"
            >
              <th scope="row" className="font-normal max-md:block md:px-6 md:py-4">
                <span className="block font-display text-lg leading-tight font-bold tracking-title text-ink">{row.agent}</span>
                <span className="mt-1 block">
                  <Runs name={row.runs} />
                </span>
              </th>
              <td className="max-md:col-span-2 max-md:row-start-2 md:px-6 md:py-4">
                <span className="flex items-center gap-2 text-sm text-ink-2">
                  <span aria-hidden className={cx("size-2.5 rounded-full", STATE[row.state].dot)} />
                  {STATE[row.state].label}
                </span>
                <span className="mt-0.5 block text-md text-ink">{row.work}</span>
              </td>
              <td className="max-md:text-right md:px-6 md:py-4">
                <span className="block text-md font-semibold text-ink">{row.access}</span>
                <span className="block text-sm text-ink-2">{row.lifetime}</span>
              </td>
              <td className="max-md:col-span-2 md:w-64 md:px-6 md:py-4">
                <Plan used={row.used} plan={row.plan} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-rule px-5 py-4 text-sm text-ink-2 md:hidden">
        And{" "}
        {FLEET.slice(3)
          .map(({ agent }) => agent)
          .join(" and ")}
        .
      </p>
    </div>
  );
}

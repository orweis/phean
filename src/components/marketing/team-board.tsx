import { Check } from "lucide-react";

import { ActorAvatar } from "@/components/ui/avatar";
import { cx } from "@/lib/cx";

import type { UseCase } from "./content";

/** One look at a team's fleet: the question on top, then what is under way and what is finished. Sample data. */
export function TeamBoard({ useCase }: { useCase: UseCase }) {
  const { ask, working, done } = useCase.board;
  return (
    <div className="grid content-start gap-4 lg:content-stretch lg:grid-rows-[1fr_auto]">
      <div className="product-frame flex flex-col justify-center p-5 sm:p-7">
        <p className="flex items-center gap-2 text-sm font-semibold text-wait-ink">
          <span aria-hidden className="size-2 rounded-full bg-wait" />
          Waiting on you
        </p>
        <p className="mt-4 flex items-center gap-2 text-sm text-ink-2">
          <ActorAvatar type="agent" className="mt-0" />
          <span>
            <b className="font-semibold text-ink">{ask.agent}</b> on {ask.task}
          </span>
        </p>
        <p className="mt-2 font-display text-2xl leading-tight font-bold tracking-title text-ink sm:text-3xl">{ask.question}</p>
        <ul aria-label="Options" className="mt-5 flex flex-wrap gap-2">
          {ask.options.map(({ label, recommended }) => (
            <li key={label} className={cx("inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold", recommended ? "bg-signal text-on-signal" : "bg-fill text-ink")}>
              {label}
              {recommended && <span className="font-normal">(recommended)</span>}
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Lane title="Working now" rows={working} />
        <Lane title="Done this morning" rows={done} finished />
      </div>
    </div>
  );
}

function Lane({ title, rows, finished = false }: { title: string; rows: { agent: string; task: string }[]; finished?: boolean }) {
  return (
    <section aria-label={title} className="rounded-2xl bg-panel p-5 shadow-card">
      <h4 className="text-sm font-semibold text-ink-2">{title}</h4>
      <ul className="mt-3 grid gap-3">
        {rows.map(({ agent, task }) => (
          <li key={task} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5">
            {finished ? <Check aria-hidden className="mt-0.5 size-4 text-station-done" /> : <span aria-hidden className="mt-1.5 ml-1 size-2 rounded-full bg-accent" />}
            <span>
              <span className="block text-md leading-snug font-semibold text-ink">{task}</span>
              <span className="block text-sm text-ink-2">{agent}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

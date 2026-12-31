import { Check } from "lucide-react";

import type { UseCase } from "./content";

/** One look at a team's fleet: what is under way, what is finished, and one question for a person with what came of the answer. Sample data. */
export function TeamBoard({ useCase }: { useCase: UseCase }) {
  const { ask, working, done } = useCase.board;
  const picked = ask.options.find((option) => option.recommended)?.label;
  return (
    <div className="product-frame flex flex-col self-start lg:mt-1">
      <div className="grid gap-x-8 gap-y-6 p-5 sm:grid-cols-2 sm:p-7">
        <Lane title="Working now" rows={working} />
        <Lane title="Done this morning" rows={done} finished />
      </div>
      <div className="border-t-2 border-signal p-5 sm:p-7">
        <p className="text-sm text-ink-2">
          <b className="font-semibold text-ink">{ask.agent}</b> asked you
        </p>
        <p className="mt-1 font-display text-2xl leading-tight font-bold tracking-title text-ink">{ask.question}</p>
        <dl className="mt-5 grid gap-3">
          <div className="flex items-start gap-3">
            <dt className="w-16 shrink-0 pt-1.5 text-sm text-ink-2">You</dt>
            <dd className="rounded-full bg-signal px-4 py-1.5 text-sm font-semibold text-on-signal">{picked}</dd>
          </div>
          <div className="flex items-start gap-3">
            <dt className="w-16 shrink-0 pt-0.5 text-sm text-ink-2">Then</dt>
            <dd className="flex gap-2 text-md font-semibold text-ink">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-station-done" />
              {ask.after}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

function Lane({ title, rows, finished = false }: { title: string; rows: { agent: string; task: string }[]; finished?: boolean }) {
  return (
    <section aria-label={title}>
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

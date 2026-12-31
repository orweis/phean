import { Check } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import type { UseCase } from "./content";

/** One look at a team's fleet: what is under way, what is finished, and the one question for a person, which takes an answer. Sample data. */
export function TeamBoard({ useCase }: { useCase: UseCase }) {
  const { ask, working, done } = useCase.board;
  const [answer, setAnswer] = useState<string>();
  return (
    <div className="product-frame flex flex-col self-start lg:mt-1">
      <div className="grid gap-x-8 gap-y-6 p-5 sm:grid-cols-2 sm:p-7">
        <Lane title="Working now" rows={working} />
        <Lane title="Done this morning" rows={done} finished />
      </div>
      <div className="border-t-2 border-signal p-5 sm:p-7">
        <p className="flex items-center gap-2 text-sm font-semibold text-wait-ink">
          <span aria-hidden className="size-2 rounded-full bg-wait" />
          Waiting on you
        </p>
        <p className="mt-2 font-display text-2xl leading-tight font-bold tracking-title text-ink">{ask.question}</p>
        <div role="group" aria-label={ask.question} className="mt-5 grid gap-3 sm:grid-cols-2">
          {ask.options.map(({ label, recommended }) => (
            <Button
              key={label}
              variant={recommended ? "signal" : "secondary"}
              size="lg"
              className="w-full"
              onClick={() => setAnswer(label)}
              data-cta={`team_answer_${useCase.key}`}
              data-cta-location="section:use-cases"
            >
              {label}
            </Button>
          ))}
        </div>
        <p role="status" className="mt-4 text-md text-ink-2">
          {answer ? (
            <>
              <b className="font-semibold text-ink">{answer}.</b> {ask.agent} has it and carries on.
            </>
          ) : (
            <>
              {ask.agent} recommends <b className="font-semibold text-ink">{ask.options.find((option) => option.recommended)?.label}</b>.
            </>
          )}
        </p>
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

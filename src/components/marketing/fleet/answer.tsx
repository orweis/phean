"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";

import { cx } from "@/lib/cx";

/** One question and its answer, in a <dl>. A phone folds the answers but the ones `shown`, and each opens at a tap. */
export function Answer({ question, answer, shown = false }: { question: string; answer: string; shown?: boolean }) {
  const [open, setOpen] = useState(shown);
  const id = useId();
  return (
    <div className="max-sm:border-b max-sm:border-rule">
      <dt className="text-md font-semibold text-ink">
        <span className="max-sm:hidden">{question}</span>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center justify-between gap-4 text-left sm:hidden">
          {question}
          <ChevronDown aria-hidden className={cx("size-4 shrink-0 text-muted transition-transform duration-(--dur-short)", open && "rotate-180")} />
        </button>
      </dt>
      <dd id={id} className={cx("text-md leading-relaxed text-ink-2 max-sm:pb-4 sm:mt-1.5", !open && "max-sm:hidden")}>
        {answer}
      </dd>
    </div>
  );
}

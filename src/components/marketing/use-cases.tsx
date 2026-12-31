"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { useChipRail } from "@/components/ui/chip-rail";
import { segment, SEGMENTED } from "@/components/ui/segmented";
import { cx } from "@/lib/cx";

import { anchorForUseCase } from "@/components/site/site-links";

import { DayNightArt, type ArtId, type NightArtId } from "./art";
import { USE_CASES } from "./content";
import { TeamBoard } from "./team-board";

/** Each team's picture of its fleet at work. */
const SCENE: Record<string, { day: ArtId; night: NightArtId }> = {
  assistants: { day: "assistants", night: "assistants-night" },
  marketing: { day: "make-marketing", night: "make-marketing-night" },
  software: { day: "make-software", night: "make-software-night" },
  operations: { day: "make-operations", night: "make-operations-night" },
  founders: { day: "make-founders", night: "make-founders-night" },
};

/**
 * The teams Phean is for, as tabs (the WAI-ARIA tabs pattern: arrow keys move between them): its
 * picture, and one look at its board: what waits on a person, what is under way, what is finished.
 */
export function UseCases() {
  const [selected, setSelected] = useState(0);
  const rail = useRef<HTMLDivElement>(null);
  useChipRail(rail, selected);
  const id = useId();
  const current = USE_CASES[selected]!;
  const scene = SCENE[current.key]!;

  // The site's menus link each use case as an anchor (`#use-case-software`): select the tab the address names.
  useEffect(() => {
    const fromHash = () => {
      const index = USE_CASES.findIndex((useCase) => `#${anchorForUseCase(useCase.key)}` === window.location.hash);
      if (index >= 0) setSelected(index);
    };
    const initial = setTimeout(fromHash, 0);
    window.addEventListener("hashchange", fromHash);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("hashchange", fromHash);
    };
  }, []);

  // Arrow keys move between tabs, Home and End jump to the ends (the APG tabs pattern).
  const onKeyDown = (event: KeyboardEvent) => {
    const last = USE_CASES.length - 1;
    const next = { ArrowRight: selected === last ? 0 : selected + 1, ArrowLeft: selected === 0 ? last : selected - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSelected(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  };

  return (
    <div className="relative">
      {/* Where each use case's anchor lands: the top of the tabs, under the sticky bar. */}
      {USE_CASES.map((useCase) => (
        <span key={useCase.key} id={anchorForUseCase(useCase.key)} aria-hidden className="absolute -top-24" />
      ))}
      <div
        ref={rail}
        role="tablist"
        aria-label="Who runs a fleet of agents"
        onKeyDown={onKeyDown}
        className={cx(SEGMENTED, "chip-rail w-fit max-w-full max-sm:flex-wrap max-sm:rounded-3xl *:min-h-11 *:shrink-0 *:px-4.5! *:text-sm!")}
      >
        {USE_CASES.map((useCase, index) => (
          <button
            key={useCase.key}
            id={`${id}-tab-${index}`}
            role="tab"
            type="button"
            aria-selected={selected === index}
            aria-controls={`${id}-panel`}
            tabIndex={selected === index ? 0 : -1}
            onClick={() => setSelected(index)}
            className={segment(selected === index)}
          >
            {useCase.label}
          </button>
        ))}
      </div>

      <div id={`${id}-panel`} role="tabpanel" tabIndex={0} aria-labelledby={`${id}-tab-${selected}`} className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          <h3 className="display text-[clamp(1.75rem,3.2vw,2.75rem)] text-ink">{current.headline}</h3>
          <div className="art-window mt-8">
            <DayNightArt key={current.key} id={scene.day} night={scene.night} sizes="(min-width: 1280px) 35rem, (min-width: 1024px) 45vw, 100vw" className="aspect-[3/2] h-auto w-full object-cover" />
          </div>
        </div>
        <TeamBoard key={current.key} useCase={current} />
      </div>
    </div>
  );
}

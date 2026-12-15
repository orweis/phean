import type { ReactNode } from "react";

import { Art, type ArtId } from "./art";

const SCENES: { art: ArtId; title: string; body: string }[] = [
  { art: "frieze-push", title: "Agents push", body: "They capture the work from email, chat and issues, claim it so no two collide, and roll it uphill all day." },
  { art: "frieze-call", title: "You make the call", body: "At the top they stop and ask: one question, its options and their recommendation. You answer in a tap." },
  { art: "frieze-again", title: "The next one is waiting", body: "The boulder rolls back down. It always will. This time you are not the one chasing it." },
];

/**
 * The name, told as a red-figure frieze in three scenes. On a large screen the section holds while
 * the band passes with the scroll (`.frieze` in site.css); everywhere else the scenes sit in a grid.
 * The pictures are not lazy: those waiting off the band's edge would only start loading as they arrive.
 */
export function NameFrieze({ intro }: { intro: ReactNode }) {
  return (
    <div className="frieze">
      <div className="frieze-pin">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">{intro}</div>
        <figure className="mt-10">
          <figcaption className="sr-only">The name as a vase painting: three AI agents rolling a boulder up a hill, stopping for a person&apos;s call, then running after it as it rolls back down.</figcaption>
          <ol className="frieze-track">
            {SCENES.map(({ art, title, body }) => (
              <li key={title} className="bg-dusk">
                <Art id={art} eager sizes="(min-width: 64rem) 64vw, (min-width: 48rem) 33vw, 100vw" className="block h-auto w-full border-b-4 border-signal" />
                <h3 className="mt-5 font-display text-2xl font-bold tracking-title text-dusk-ink">{title}</h3>
                <p className="mt-1.5 max-w-md text-md text-dusk-muted">{body}</p>
              </li>
            ))}
          </ol>
        </figure>
      </div>
    </div>
  );
}

import type { ReactNode } from "react";

import { cx } from "@/lib/cx";

import { Art, type ArtId } from "./art";

const AGENT_SIZES = "(min-width: 64rem) 12vw, 22vw";

/** One agent walking: two drawings held in turn, over the shade of its feet. */
function Walker({ place }: { place: "lead" | "mid" | "tail" }) {
  return (
    <span className="walker" data-place={place}>
      <span className="walker-body">
        <Art id="agent-push-a" sizes={AGENT_SIZES} eager decorative frame="a" />
        <Art id="agent-push-b" sizes={AGENT_SIZES} eager decorative frame="b" />
      </span>
    </span>
  );
}

/**
 * The hill and the crew on it (`.hill` in site.css). The picture's slope is one exact straight line,
 * so the crew stands on it at any width and moves along it with a single translate, the boulder
 * turning by the distance it has rolled. `climb` says what moves it: `loop` pushes up, slips back and
 * starts again for as long as the page is open; `scroll` ties the climb to the section's scroll.
 */
export function Hill({ climb, night = false, children, className, label }: { climb: "loop" | "scroll"; night?: boolean; children?: ReactNode; className?: string; /** What the scene shows; without it the scene is decoration. */ label?: string }) {
  return (
    <div data-demo className={cx("hill", className)} data-climb={climb} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {!night && <Art id="hill-light" sizes="(min-width: 64rem) 100vw, 190vw" priority={climb === "loop"} decorative className="hill-ground art-light" />}
      <Art id="hill-dark" sizes="(min-width: 64rem) 100vw, 190vw" priority={climb === "loop" && !night} decorative className={cx("hill-ground", !night && "art-dark")} />
      <div className="crew">
        <div className="crew-climb">
          <span className="boulder-glow" />
          <Walker place="tail" />
          <Walker place="mid" />
          <Walker place="lead" />
          <Art id="boulder" sizes="(min-width: 64rem) 18vw, 34vw" eager decorative className="boulder" />
        </div>
      </div>
      {children}
    </div>
  );
}

const SEATS = {
  /** Looking over the edge, paws on it. */
  peek: "agent-peek",
  /** Sitting on the edge, legs over it. */
  sit: "agent-sit",
  orb: "agent-orb",
  /** Asleep along it. */
  sleep: "agent-sleep",
} as const satisfies Record<string, ArtId>;

/** An agent at home on the top edge of whatever it is placed in (a `relative` box). It breathes; that is all it does. */
export function Perched({ as, className, decorative = true }: { as: keyof typeof SEATS; className?: string; decorative?: boolean }) {
  return (
    <span data-demo data-seat={as} className={cx("perched", className)}>
      <Art id={SEATS[as]} sizes="(min-width: 64rem) 16rem, 10rem" decorative={decorative} />
    </span>
  );
}

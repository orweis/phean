import type { CSSProperties, ReactNode } from "react";

import { cx } from "@/lib/cx";

import { Art, type ArtId } from "./art";
import { CrewDriver } from "./crew-driver";
import { crewPose, type Part } from "./crew-pose";

const SIZES: Record<Part["kind"], string> = {
  body: "(min-width: 64rem) 7vw, 12vw",
  arm: "(min-width: 64rem) 6vw, 9vw",
  leg: "(min-width: 64rem) 7vw, 10vw",
  boulder: "(min-width: 64rem) 18vw, 34vw",
  glow: "",
  light: "",
};

/**
 * The hill and the crew on it (`.hill` in site.css). The picture's slope is one exact straight line,
 * so the crew stands on it at any width. Each agent is in parts, and `crewPose` says where every part
 * is for how far they have pushed; `CrewDriver` moves them as the page scrolls. `climb` is `scroll`
 * where the visitor's scrolling pushes the boulder up, `hold` where they just hold it there, and
 * `pointer` where each move of the mouse pushes it a paced step, over the top and again from the
 * bottom (holding it, where there is no mouse).
 */
export function Hill({ climb, night = false, children, className, label, priority = false }: { climb: "scroll" | "hold" | "pointer"; night?: boolean; priority?: boolean; children?: ReactNode; className?: string; /** What the scene shows; without it the scene is decoration. */ label?: string }) {
  const rest = crewPose(0).parts;
  const light = rest.find(({ kind }) => kind === "light");
  return (
    <div className={cx("hill", className)} data-climb={climb} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {!night && <Art id="hill-light" sizes="(min-width: 64rem) 100vw, 150vw" priority={priority} decorative className="hill-ground art-light" />}
      <Art id="hill-dark" sizes="(min-width: 64rem) 100vw, 150vw" priority={priority && !night} decorative className={cx("hill-ground", !night && "art-dark")} />
      <div className="crew">
        {rest.filter(({ kind }) => kind !== "light").map(({ id, art, kind, tall, far, transform }) => (
          <span key={id} data-part={id} data-kind={kind} data-far={far || undefined} className="part" style={{ "--tall": `${tall}cqw`, transform } as CSSProperties}>
            {kind !== "glow" && <Art id={art} sizes={SIZES[kind]} eager decorative />}
            {kind === "boulder" && light && <span data-part={light.id} className="boulder-light" style={{ transform: light.transform }} />}
          </span>
        ))}
      </div>
      {children}
      <CrewDriver />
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

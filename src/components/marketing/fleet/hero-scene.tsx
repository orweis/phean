import type { CSSProperties } from "react";

import { Art, type ArtId } from "@/components/marketing/art";

import { CREW_PHONE, CREW_WIDE, THINGS_PHONE, THINGS_WIDE, type Lying, type Standing } from "./hero-crew";

const place = (x: number, y: number, size: number, at?: number) => ({ "--x": x, "--y": y, "--size": size, "--at": at }) as CSSProperties;

/** The figures themselves, or what they hold: the same bodies in the same places, moving together, but over the belt. */
function Figures({ crew, held = false }: { crew: Standing[]; held?: boolean }) {
  return crew.map(({ place: stands, x, y, height, at, holds }, index) => (
    <span key={index} className="hero-agent" data-place={stands} data-holds={holds ? "" : undefined} style={place(x, y, height, at)}>
      <span className="hero-agent-body" data-held={held ? "" : undefined}>
        {held && holds && <span className="hero-thing" data-thing={holds.thing} style={place(holds.x, holds.y, holds.width)} />}
      </span>
    </span>
  ));
}

/** One hill and all that is on it, back to front: the scene, those behind the belts, the belts again over them, what lies on the belts, and those before them. */
function Scene({ day, night, sizes, crew, things, className }: { day: ArtId; night: ArtId; sizes: string; crew: Standing[]; things: Lying[]; className: string }) {
  return (
    <div className={`hero-scene ${className}`}>
      <Art id={day} sizes={sizes} priority className="hero-picture art-light" />
      <Art id={night} sizes={sizes} priority className="hero-picture art-dark" />
      <div aria-hidden>
        <span className="hero-foot" />
        <Figures crew={crew.filter((figure) => figure.place === "rear")} />
        <div className="hero-belts">
          <Art id={day} sizes={sizes} decorative className="hero-picture art-light" />
          <Art id={night} sizes={sizes} decorative className="hero-picture art-dark" />
        </div>
        {things.map(({ thing, x, y, width }, index) => (
          <span key={index} className="hero-thing" data-thing={thing} style={place(x, y, width)} />
        ))}
        <Figures held crew={crew.filter((figure) => figure.holds)} />
        <span className="hero-desk" />
        <span className="hero-desk-light" />
        <Figures crew={crew.filter((figure) => figure.place === "front")} />
        <span className="hero-haze" />
      </div>
    </div>
  );
}

/** The hero's picture, in pieces, so that everyone on it can move: a wide one, and the phone's own. */
export function HeroScene() {
  return (
    <>
      <Scene day="hero-day" night="hero-night" sizes="(min-width: 64rem) 100vw, 130vw" crew={CREW_WIDE} things={THINGS_WIDE} className="max-md:hidden" />
      <Scene day="hero-phone-day" night="hero-phone-night" sizes="100vw" crew={CREW_PHONE} things={THINGS_PHONE} className="md:hidden" />
    </>
  );
}

/** The one at the foot of the line, who stands before the stone rather than behind it. */
export function HeroSender() {
  return (
    <>
      {[CREW_WIDE, CREW_PHONE].map((crew, index) => (
        <div key={index} aria-hidden data-front className={`hero-scene ${index === 0 ? "max-md:hidden" : "md:hidden"}`}>
          <Figures crew={crew.filter((figure) => figure.place === "foot")} />
        </div>
      ))}
    </>
  );
}

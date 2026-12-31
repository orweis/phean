import type { CSSProperties } from "react";

import { Art, type ArtId } from "@/components/marketing/art";

import { JOBS, CREW_PHONE, CREW_WIDE, THINGS_PHONE, THINGS_WIDE, type Lying, type Standing } from "./hero-crew";

const place = (x: number, y: number, size: number, at?: number) => ({ "--x": x, "--y": y, "--size": size, "--at": at }) as CSSProperties;

/** The figures themselves, or their hands and what is in them: the same bodies in the same places, moving together, but over the belt. */
function Figures({ crew, held = false, empty = false }: { crew: Standing[]; held?: boolean; empty?: boolean }) {
  return crew.map(({ place: stands, x, y, height, at, job, main }, index) => (
    <span
      key={index}
      className="hero-agent"
      data-place={stands}
      data-job={job}
      data-seat={main && x}
      data-turned={!job && index % 3 === 0 && stands !== "foot" ? "" : undefined}
      data-calm={!main && index % 2 === 1 ? "" : undefined}
      style={place(x, y, height, at)}
    >
      <span className="hero-agent-body" data-held={held ? "" : undefined}>
        {held && !empty && job && (
          <>
            {JOBS[job].map(({ thing, x, y, width }, index) => (
              <span key={index} className="hero-thing" data-thing={thing} style={place(x, y, width)} />
            ))}
            <span className="hero-arms">
              <span className="hero-arm" data-arm="far" />
              <span className="hero-arm" data-arm="near" />
            </span>
          </>
        )}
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
        <span className="hero-belt" />
        {things.map(({ thing, x, y, width }, index) => (
          <span key={index} className="hero-thing" data-thing={thing} style={place(x, y, width)} />
        ))}
        <Figures held crew={crew.filter((figure) => figure.place === "rear")} />
        <span className="hero-desk" />
        <span className="hero-desk-light" />
        <Figures crew={crew.filter((figure) => figure.place === "front")} />
        <Figures crew={crew.filter((figure) => figure.place === "foot")} />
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

/** Hands round the stone: of the one at the foot of the line, and of whoever along it sets the stone down. */
export function HeroSender() {
  return (
    <>
      {[CREW_WIDE, CREW_PHONE].map((crew, index) => (
        <div key={index} aria-hidden data-front className={`hero-scene hero-hands ${index === 0 ? "max-md:hidden" : "md:hidden"}`}>
          <Figures held empty crew={crew.filter((figure) => figure.main)} />
          <Figures held crew={crew.filter((figure) => figure.place === "foot")} />
        </div>
      ))}
    </>
  );
}

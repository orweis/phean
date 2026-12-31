"use client";

import { useState, type CSSProperties } from "react";

import { Art } from "@/components/marketing/art";
import { Button } from "@/components/ui/button";

import { PIPELINE, STOPS, type Stop } from "./story";
import { usePlayOnce } from "./use-play-once";

type Answer = "send" | "hold";

interface Wire {
  d: string;
  /** When the work sets out along it, in seconds; the last two wait for the visitor. */
  at?: number;
  answer?: Answer;
}

/** The line, once across a wide screen and once down a phone, each in its own drawing's units. */
const LINES: { cut: "wide" | "tall"; width: number; height: number; wires: Wire[] }[] = [
  {
    cut: "wide",
    width: 1200,
    height: 480,
    wires: [
      { d: "M120 190C270 190 270 80 430 80", at: 0.5 },
      { d: "M120 190C270 190 270 310 430 310", at: 0.5 },
      { d: "M430 80C590 80 590 190 750 190", at: 1.7 },
      { d: "M430 310C590 310 590 190 750 190", at: 1.7 },
      { d: "M750 190C910 190 910 80 1070 80", answer: "send" },
      { d: "M750 190C910 190 910 310 1070 310", answer: "hold" },
    ],
  },
  {
    cut: "tall",
    width: 176,
    height: 760,
    wires: [
      { d: "M88 48C88 110 46 100 46 176", at: 0.5 },
      { d: "M88 48C88 120 130 130 130 200V280", at: 0.5 },
      { d: "M46 176V256C46 340 88 330 88 412", at: 1.7 },
      { d: "M130 280C130 350 88 350 88 412", at: 1.7 },
      { d: "M88 412C88 500 46 510 46 600", answer: "send" },
      { d: "M88 412C88 500 130 510 130 610V700", answer: "hold" },
    ],
  },
];

function Station({ stop, off, children }: { stop: Stop; off?: boolean; children?: React.ReactNode }) {
  const [x, y] = stop.wide;
  const [tallX, tallY] = stop.tall;
  const style = { "--x": x / 1200, "--y": y / 480, "--tall-x": `${tallX}px`, "--tall-y": `${tallY}px`, "--at": `${stop.at}s` } as CSSProperties;
  return (
    <li className="pipe-stop" data-stop={stop.key} data-off={off || undefined} style={style}>
      <span aria-hidden data-night className="pipe-disc">
        <Art id={stop.art} sizes="8rem" decorative className={stop.art === "agent-sleep" ? "h-auto w-[94%]" : "h-[88%] w-auto"} />
      </span>
      <div className="min-w-0">
        <h3 className="lg:mt-3 font-display text-lg leading-tight font-bold tracking-title text-ink sm:text-xl">{stop.who}</h3>
        <p className="mt-1 text-md leading-snug text-ink-2">{stop.does}</p>
        {children}
      </div>
    </li>
  );
}

/**
 * One run of a pipeline. The work leaves the first stop, splits in two, meets again at the visitor, and waits
 * there: the last stretch is only travelled once they answer. It plays once and stands finished after.
 */
export function PipelineLine() {
  const scene = usePlayOnce<HTMLDivElement>(0.35);
  const [answer, setAnswer] = useState<Answer>();

  return (
    <div ref={scene} data-pipeline>
      <p className="text-md text-ink-2">
        The pipeline: <span className="font-semibold text-ink">{PIPELINE.name}</span>, {PIPELINE.starts}
      </p>
      <div className="pipe">
        {LINES.map(({ cut, width, height, wires }) => (
          <svg key={cut} aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" data-cut={cut} className="pipe-wires">
            {wires.map(({ d }) => (
              <path key={d} d={d} className="pipe-wire" />
            ))}
            {wires.map(({ d, at, answer: branch }) =>
              branch && branch !== answer ? null : (
                <g key={d} data-branch={branch} style={{ "--at": `${at ?? 0}s`, "--path": `path("${d}")` } as CSSProperties}>
                  <path d={d} pathLength={1} className="pipe-lit" />
                  <image href="/marketing/hero-parcel.webp" x={-32} y={-23} width={64} height={46} className="pipe-work" />
                </g>
              ),
            )}
          </svg>
        ))}
        <ol aria-label={`The stops of the ${PIPELINE.name} pipeline`}>
          {STOPS.map((stop) => (
            <Station key={stop.key} stop={stop} off={stop.answer && stop.answer !== answer}>
              {stop.key === "you" && (
                <div role="group" aria-label="Send this issue?" className="mt-3 flex flex-wrap gap-2.5 lg:justify-center">
                  {PIPELINE.options.map(({ key, label }, index) => (
                    <Button
                      key={key}
                      size="lg"
                      variant={(answer ? answer === key : index === 0) ? "primary" : "secondary"}
                      aria-pressed={answer ? answer === key : undefined}
                      onClick={() => setAnswer(key)}
                      className="max-lg:px-4"
                      data-cta="pipeline_answer"
                      data-cta-location="section:pipelines"
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              )}
            </Station>
          ))}
        </ol>
      </div>
      <p role={answer ? "status" : undefined} className="pipe-says text-center text-md text-ink">
        {answer ? PIPELINE.options.find(({ key }) => key === answer)!.says : PIPELINE.waits}
      </p>
    </div>
  );
}

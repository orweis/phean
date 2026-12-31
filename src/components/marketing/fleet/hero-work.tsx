"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import { JOBS, type Job } from "./hero-crew";

/** Someone who can be given another job, in the order they stand. */
interface Worker {
  main: boolean;
  job: () => Job;
  /** Whether they are in the scene that shows: the wide one or the phone's. */
  here: () => boolean;
  change: (job: Job) => void;
}

const crew = new Set<Worker>();
const STOW = 420;
const FETCH = 500;

const oneOf = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];

/**
 * Gives someone another job: at random, but not the one who changed last, nor a job that is being done
 * next to them. Those on the main belt only change while no stone is on its way (`rest`).
 */
let last: Worker | undefined;
export function changeJobs(rest: boolean) {
  const here = [...crew].filter((worker) => worker.here());
  const free = here.filter((worker) => worker !== last && worker.main === rest);
  const worker = oneOf(free.length > 0 ? free : here.filter(({ main }) => !main));
  if (!worker) return;
  const at = here.indexOf(worker);
  const near = [here[at - 1], worker, here[at + 1]].map((one) => one?.job());
  const job = oneOf((Object.keys(JOBS) as Job[]).filter((one) => !near.includes(one)));
  last = worker;
  if (job) worker.change(job);
}

/** What someone at a belt works on, and the arms that do it (`.hero-arms` in site.css). */
export function Work({ job: first, main = false, pitch = 0 }: { job: Job; main?: boolean; pitch?: number }) {
  const [job, setJob] = useState(first);
  const [shift, setShift] = useState<"stow" | "fetch" | "done">();
  const now = useRef(first);
  const arms = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const worker: Worker = {
      main,
      job: () => now.current,
      here: () => arms.current?.offsetParent != null,
      change: (next) => {
        now.current = next;
        // The hands go down from wherever they are.
        for (const arm of arms.current?.children ?? []) (arm as HTMLElement).style.setProperty("--from", getComputedStyle(arm).rotate.replace("none", "0deg"));
        setShift("stow");
        timer = setTimeout(() => {
          setJob(next);
          setShift("fetch");
          timer = setTimeout(() => setShift("done"), FETCH);
        }, STOW);
      },
    };
    crew.add(worker);
    return () => {
      clearTimeout(timer);
      crew.delete(worker);
    };
  }, [main]);

  return (
    <>
      {JOBS[job].map(({ thing, x, y, width, lift }, index) => (
        <span
          key={`${job}${index}`}
          className="hero-thing"
          data-thing={thing}
          data-shift={shift}
          style={{ "--x": x, "--y": +(y - pitch * x).toFixed(3), "--size": width, "--lift": lift } as CSSProperties}
        />
      ))}
      {job === "music" && (
        <span
          className="hero-notes"
          data-shift={shift}
          style={{ "--x": JOBS.music[0].x, "--y": +(JOBS.music[0].y - pitch * JOBS.music[0].x).toFixed(3), "--size": JOBS.music[0].width } as CSSProperties}
        />
      )}
      <span ref={arms} className="hero-arms" data-job={job} data-shift={shift}>
        <span className="hero-arm" data-arm="far" />
        <span className="hero-arm" data-arm="near" />
      </span>
    </>
  );
}

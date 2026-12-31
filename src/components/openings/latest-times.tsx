"use client";

import { Check, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";

import { timeAgo } from "@/lib/format";
import type { Freshness } from "@/lib/openings";
import { routes } from "@/lib/routes";

/** How often it asks for news: often in the first minute, when most agents answer, then less. */
const SOON_MS = 4_000;
const LATER_MS = 10_000;
const SOON_FOR_MS = 60_000;

export interface LatestTimesState {
  freshness: Freshness;
  /** New times came in while the page was open. */
  updated: boolean;
}

/**
 * Opening a scheduling page asks the host's agent to read the calendar again. This follows that
 * until it is done, and brings the new times in.
 */
export function useLatestTimes(handle: string, initial: Freshness): LatestTimesState {
  const router = useRouter();
  const [freshness, setFreshness] = useState(initial);
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    const url = routes.bookFreshness(handle);
    const began = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (method: "GET" | "POST"): Promise<Freshness | null> => {
      try {
        const response = await fetch(url, { method, cache: "no-store", signal: stop.signal });
        return response.ok ? ((await response.json()) as Freshness) : null;
      } catch {
        return null;
      }
    };
    const follow = async (method: "GET" | "POST", waited: boolean) => {
      // A tab opened in the background is not someone scheduling yet.
      const news = document.visibilityState === "visible" ? await ask(method) : null;
      if (stop.signal.aborted) return;
      if (news) setFreshness(news);
      if (news && news.state !== "checking") {
        if (news.state === "current" && waited) {
          setUpdated(true);
          startTransition(() => router.refresh());
        }
        return;
      }
      const next = news ? "GET" : method;
      timer = setTimeout(() => void follow(next, waited || news?.state === "checking"), Date.now() - began < SOON_FOR_MS ? SOON_MS : LATER_MS);
    };
    void follow("POST", false);
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [handle, router]);

  return { freshness, updated };
}

/** Says that new times are on their way, and when they are there. Nobody has to wait for it. */
export function LatestTimes({ freshness, updated, hostName, anyTimes, checked }: LatestTimesState & { hostName: string; anyTimes: boolean; checked: boolean }) {
  return (
    <div role="status" data-times={updated ? "updated" : freshness.state} className="min-h-5 text-xs text-muted">
      {freshness.state === "checking" ? (
        <p className="flex items-start gap-2">
          <LoaderCircle aria-hidden className="mt-0.5 size-3.5 shrink-0 text-accent-ink motion-safe:animate-spin" />
          <span>
            <span className="font-semibold text-ink-2">Getting the latest times from {hostName}&apos;s agent.</span>{anyTimes && (checked ? " You can pick one meanwhile." : " Pick one meanwhile, and the agent confirms it.")}
          </span>
        </p>
      ) : updated ? (
        <p className="flex items-center gap-2 font-semibold text-arrive-ink">
          <Check aria-hidden className="size-3.5 shrink-0 motion-safe:animate-tick" />
          Times are up to date
        </p>
      ) : !checked && anyTimes ? (
        <p>{hostName}&apos;s agent checks the calendar before it confirms a time.</p>
      ) : (
        freshness.readAt && <p suppressHydrationWarning>Calendar checked {timeAgo(freshness.readAt)}</p>
      )}
    </div>
  );
}

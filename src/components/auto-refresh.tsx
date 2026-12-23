"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef } from "react";

import { pluralize } from "@/lib/format";

import { useStatus } from "./ui/status-region";

/** At most one "what changed" notice a minute, so a busy workspace does not chatter. */
const ANNOUNCE_EVERY_MS = 60_000;
/** A refresh waits this long for a sign of life first. */
const REACH_MS = 5_000;
/** A change counts as the refresh's news only this soon after the refresh asked for it. */
const REFRESH_SETTLES_MS = 5_000;

/** Whether anything on the page holds words a person has typed and not sent, or is being typed in now. */
function typing(): boolean {
  const field = (element: Element | null): element is HTMLInputElement | HTMLTextAreaElement =>
    element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !["hidden", "checkbox", "radio", "button", "submit"].includes(element.type));
  if (field(document.activeElement)) return true;
  return [...document.querySelectorAll("textarea, input")].some((element) => field(element) && element.value !== element.defaultValue);
}

/** Whether Phean answers now. */
async function reachable(): Promise<boolean> {
  if (!navigator.onLine) return false;
  try {
    return (await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(REACH_MS) })).ok;
  } catch {
    return false;
  }
}

/**
 * Re-renders the current server page on an interval while the tab is visible, so agent work shows
 * up live. The refresh runs in a transition, so open panels, focus and scroll stay where they are.
 * A refresh that gets no reply makes Next load the whole page again, which on a phone with a weak
 * signal throws away an open form. So it asks first whether Phean answers, and leaves the page alone
 * while a person is typing.
 * Given `waiting` (requests waiting on a person), it says when new ones arrive, and nothing otherwise.
 */
export function AutoRefresh({ seconds = 15, waiting }: { seconds?: number; waiting?: number }) {
  const router = useRouter();
  const status = useStatus();
  const seen = useRef(waiting);
  const lastSaid = useRef(0);
  const refreshedAt = useRef(0);

  useEffect(() => {
    let stopped = false;
    const quiet = () => stopped || document.visibilityState !== "visible" || typing();
    const id = setInterval(async () => {
      if (quiet() || !(await reachable()) || quiet()) return;
      refreshedAt.current = Date.now();
      startTransition(() => router.refresh());
    }, seconds * 1000);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [router, seconds]);

  useEffect(() => {
    if (waiting === undefined) return;
    const before = seen.current ?? waiting;
    seen.current = waiting;
    const arrived = waiting - before;
    // Only news the background refresh brought: a person's own Undo also raises the count, and
    // its notice already says what happened.
    const fromRefresh = Date.now() - refreshedAt.current < REFRESH_SETTLES_MS;
    if (arrived <= 0 || !status || !fromRefresh || status.isShowing() || Date.now() - lastSaid.current < ANNOUNCE_EVERY_MS) return;
    lastSaid.current = Date.now();
    status.announce({ message: `${pluralize(arrived, "new request")} waiting on you.` });
  }, [waiting, status]);

  return null;
}

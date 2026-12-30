"use client";

import { useSyncExternalStore } from "react";

const never = () => () => undefined;

/** The visitor's own time zone. The server cannot know it, so the first render uses `fallback`. */
export function useBrowserZone(fallback: string): string {
  return useSyncExternalStore(
    never,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || fallback,
    () => fallback,
  );
}

/** Every zone the browser knows, with `current` among them. */
export function timeZones(current: string): string[] {
  const known = Intl.supportedValuesOf("timeZone");
  return known.includes(current) ? known : [current, ...known];
}

export const zoneLabel = (zone: string) => zone.replaceAll("_", " ");

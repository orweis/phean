"use client";

import { useEffect, useSyncExternalStore } from "react";

const MAKES = [
  { id: "glass", label: "Today" },
  { id: "felt", label: "Felt" },
  { id: "stone", label: "Boulder glass" },
] as const;

const CHANGED = "keys-try";
const subscribe = (tell: () => void) => {
  window.addEventListener(CHANGED, tell);
  return () => window.removeEventListener(CHANGED, tell);
};
const asked = () => new URLSearchParams(location.search).get("keys");

/** TRYOUT: with `?keys` in the address, a switch between makes of the site's buttons (`keys-try.css`). It goes once one is chosen. */
export function KeysTry() {
  const make = useSyncExternalStore(subscribe, asked, () => null);
  const shown = MAKES.find(({ id }) => id === make)?.id ?? "glass";

  useEffect(() => {
    if (make === null) return;
    document.documentElement.dataset.keys = shown;
    return () => {
      delete document.documentElement.dataset.keys;
    };
  }, [make, shown]);

  if (make === null) return null;
  return (
    <>
      {/* Roughens a felt edge into fibres. */}
      <svg aria-hidden width="0" height="0" className="absolute">
        <filter id="key-fuzz" x="-5%" y="-10%" width="110%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.32" numOctaves="3" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="2.6" xChannelSelector="R" yChannelSelector="G" />
          <feGaussianBlur stdDeviation="0.3" />
        </filter>
      </svg>
      <div role="group" aria-label="Button designs" className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 gap-1 rounded-full bg-raised p-1 shadow-float ring-1 ring-rule">
        {MAKES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === shown}
            className="h-11 rounded-full px-4 text-sm font-semibold whitespace-nowrap text-ink-2 aria-pressed:bg-accent-tint aria-pressed:text-accent-ink"
            onClick={() => {
              history.replaceState(null, "", `?keys=${id}`);
              window.dispatchEvent(new Event(CHANGED));
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

"use client";

import { useEffect } from "react";

/** Turns the site's bar to night while a night band (a `data-night` section) is behind it, so the two read as one. */
export function NightBar() {
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".glass-bar");
    if (!bar) return;
    const behind = new Set<Element>();
    let observer: IntersectionObserver | undefined;
    const watch = () => {
      observer?.disconnect();
      behind.clear();
      // Only a line at the bar's middle counts as being behind it.
      const line = Math.round(bar.offsetHeight / 2);
      observer = new IntersectionObserver(
        (entries) => {
          for (const { target, isIntersecting } of entries) behind[isIntersecting ? "add" : "delete"](target);
          bar.toggleAttribute("data-over-night", behind.size > 0);
        },
        { rootMargin: `-${line}px 0px -${Math.max(0, innerHeight - line - 1)}px 0px` },
      );
      for (const band of document.querySelectorAll("section[data-night], footer[data-night]")) observer.observe(band);
    };
    watch();
    addEventListener("resize", watch);
    return () => {
      removeEventListener("resize", watch);
      observer?.disconnect();
      bar.removeAttribute("data-over-night");
    };
  }, []);
  return null;
}

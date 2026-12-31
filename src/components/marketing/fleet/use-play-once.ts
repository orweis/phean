"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Plays a scene once, the first time enough of it is on screen. The server sends the scene finished, so
 * it stands finished without a script or with reduced motion; with motion, it is set back to its first
 * frame (`data-scene="ready"`) while still out of sight, then `playing`. The CSS does the moving.
 */
export function usePlayOnce<T extends HTMLElement>(threshold = 0.45): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const scene = ref.current;
    if (!scene || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Already seen (a restored scroll position, a deep link past it): leave it finished rather than rewind it.
    if (scene.getBoundingClientRect().top < innerHeight * 0.6) return;
    scene.dataset.scene = "ready";
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        // A scene taller than the screen never shows its whole share, so filling a third of the screen counts too.
        if (entry.intersectionRatio < threshold && entry.intersectionRect.height < innerHeight * 0.3) return;
        scene.dataset.scene = "playing";
        observer.disconnect();
      },
      { threshold: [0, 0.1, 0.2, 0.3, threshold, 0.6] },
    );
    observer.observe(scene);
    return () => observer.disconnect();
  }, [threshold]);
  return ref;
}

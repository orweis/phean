"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

/**
 * Whether the page is in its dark appearance. Mermaid draws with concrete colours, so it needs the
 * resolved appearance: the person's choice from `<html data-appearance>`, or the device's under System.
 */
function isDark(): boolean {
  const chosen = document.documentElement.dataset.appearance;
  if (chosen === "dark") return true;
  if (chosen === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * Fits a drawing's frame to what it holds. Mermaid measures the drawing before its shapes are in
 * place, so its own frame can cut a chart off. The width goes to `--natural` too: a phone draws the
 * chart that wide and scrolls, since squeezed to fit its words are too small to read.
 */
function fitFrame(holder: HTMLElement): void {
  const svg = holder.querySelector("svg");
  const box = svg?.getBBox();
  if (!svg || !box?.width) return;
  const width = Math.ceil(box.width + 2 * FRAME);
  svg.setAttribute("viewBox", `${box.x - FRAME} ${box.y - FRAME} ${width} ${Math.ceil(box.height + 2 * FRAME)}`);
  svg.style.maxWidth = `${width}px`;
  holder.style.setProperty("--natural", `${width}px`);
}

/** The space around a drawing, in its own units: room for strokes and arrowheads. */
const FRAME = 8;

/**
 * A Mermaid diagram from its source, drawn in the browser. Mermaid loads only when a diagram is on
 * the page, and runs in strict mode, which sanitizes what it draws. If the source does not parse,
 * the source is shown with the reason, so a person can fix it.
 */
export function MermaidDiagram({ source }: { source: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const holder = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = holder.current;
    if (!svg || !element) return;
    fitFrame(element);
    // Drawn out of sight (the phone editor's Preview tab), it has no size to fit until it is shown.
    if (element.clientWidth) return;
    const shown = new ResizeObserver(() => {
      if (!element.clientWidth) return;
      fitFrame(element);
      shown.disconnect();
    });
    shown.observe(element);
    return () => shown.disconnect();
  }, [svg]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Labels are SVG text: measured as HTML, a phone browser lays a small chart out four times too large.
        const { default: mermaid } = await import("mermaid");
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: isDark() ? "dark" : "neutral", fontFamily: getComputedStyle(document.body).fontFamily, htmlLabels: false, flowchart: { htmlLabels: false } });
        const { svg: drawn } = await mermaid.render(id, source);
        if (!cancelled) {
          setSvg(drawn);
          setProblem(null);
        }
      } catch (error) {
        if (!cancelled) setProblem(error instanceof Error ? error.message : "The diagram could not be drawn.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, source]);

  if (problem) {
    return (
      <figure data-diagram="error" className="rounded-md border border-late/40 bg-late-tint p-3">
        <figcaption className="text-xs font-semibold text-late-ink">This diagram could not be drawn: {problem.split("\n")[0]}</figcaption>
        <pre className="mt-2 overflow-x-auto font-mono text-xs text-ink">{source}</pre>
      </figure>
    );
  }
  return (
    <figure data-diagram={svg ? "drawn" : "loading"} className="overflow-x-auto rounded-md border border-rule bg-panel p-3">
      {svg ? (
        // Mermaid's strict security level sanitizes the SVG it returns.
        <div ref={holder} role="img" aria-label="Diagram" className="[&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full max-sm:[&_svg]:w-(--natural)! max-sm:[&_svg]:max-w-none!" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <p className="py-6 text-center text-xs text-muted">Drawing the diagram…</p>
      )}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-ink-2 link">Diagram source</summary>
        <pre className="mt-1 overflow-x-auto font-mono text-ink-2">{source}</pre>
      </details>
    </figure>
  );
}

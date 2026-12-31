import { cx } from "@/lib/cx";

const TOP = 10;
const STEPS = Array.from({ length: TOP }, (_, index) => index + 1);

/**
 * A score out of ten as ten cells. What it gained since the last one is green, what it lost is an
 * outline, so the move reads from form as well as hue; the figure beside it says both in words.
 */
export function ScoreMeter({ score, before, className }: { score: number; before: number | null; className?: string }) {
  return (
    <div aria-hidden data-chart="score-meter" className={cx("flex h-3 gap-0.5 motion-safe:animate-reveal-x", className)}>
      {STEPS.map((step) => (
        <span
          key={step}
          className={cx(
            "flex-1 rounded-xs",
            step <= score ? (before !== null && step > before ? "bg-arrive" : "bg-accent") : before !== null && step <= before ? "border border-dashed border-edge" : "bg-fill",
          )}
        />
      ))}
    </div>
  );
}

/** Scores over the last retros as a line on a fixed scale of ten, the latest marked. Two make a line; one draws nothing. */
export function ScoreTrend({ scores, label, className }: { /** Oldest first; null where it was not scored. */ scores: readonly (number | null)[]; label: string; className?: string }) {
  const points = scores.flatMap((score, index) => (score === null ? [] : [{ x: scores.length > 1 ? (index / (scores.length - 1)) * 100 : 100, y: 100 - (score / TOP) * 100, score }]));
  if (points.length < 2) return null;
  const last = points.at(-1)!;
  return (
    <div role="img" aria-label={`${label}: ${points.map((point) => point.score).join(", ")}`} title={points.map((point) => point.score).join(", ")} className={cx("relative h-8 border-b border-rule", className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full overflow-visible">
        <path d={`M${points.map(({ x, y }) => `${x},${y}`).join("L")}`} className="fill-none stroke-edge" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span aria-hidden className="absolute size-2.5 -translate-1/2 rounded-full bg-accent ring-2 ring-panel" style={{ left: `${last.x}%`, top: `${last.y}%` }} />
    </div>
  );
}

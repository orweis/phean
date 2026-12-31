import Link from "next/link";
import type { ReactNode } from "react";

import type { Tone } from "@/lib/domain";
import { cx } from "@/lib/cx";

import { Art, type ArtId } from "../marketing/art";

const VALUE_TONES: Partial<Record<Tone, string>> = {
  danger: "text-late-ink",
  warning: "text-wait-ink",
  success: "text-arrive-ink",
  info: "text-move-ink",
};

/** A row of figures separated by hairlines; each cell is a `Stat`. */
export function StatStrip({ children, className, inCard = false }: { children: ReactNode; className?: string; /** The top of a card, ruled off from what follows, rather than a card itself. */ inCard?: boolean }) {
  return <div className={cx("grid gap-px bg-rule", inCard ? "border-b border-rule/70" : "card-shadow overflow-hidden rounded-lg border border-rule/80", className)}>{children}</div>;
}

interface StatProps {
  label: string;
  value: number | string;
  hint?: ReactNode;
  /** Highlights the value, e.g. danger when something is late. */
  tone?: Tone;
  href?: string;
}

export function Stat({ label, value, hint, tone, href }: StatProps) {
  const body = (
    <>
      <span className="block text-xs text-muted">{label}</span>
      <span className={cx("figure mt-1 block text-2xl font-bold", (tone && VALUE_TONES[tone]) || "text-ink")}>
        {value}
      </span>
      {hint && <span className="line-clamp-2 text-xs text-muted">{hint}</span>}
    </>
  );
  const className = "block min-w-0 bg-panel px-5 py-4";
  return href ? (
    <Link href={href} className={cx(className, "transition-colors duration-(--dur-micro) hover:bg-fill")}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

export function ProgressBar({ value, className, label }: { value: number; className?: string; label?: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cx("h-1.5 overflow-hidden rounded-full bg-fill", className)}
    >
      <div className={cx("h-full rounded-full motion-safe:animate-reveal-x", pct === 100 ? "bg-arrive" : "bg-accent")} style={{ width: `${pct}%` }} />
    </div>
  );
}

interface EmptyStateProps {
  icon?: ReactNode;
  /**
   * A small spot illustration in place of the icon, for the few empty states that are a moment rather
   * than a gap (nothing waits on you; no agent yet). Never on a working surface or in a list's gap.
   */
  art?: Extract<ArtId, "spot-boulder" | "spot-signal">;
  title: string;
  children?: ReactNode;
}

export function EmptyState({ icon, art, title, children }: EmptyStateProps) {
  return (
    <div className={cx("flex flex-col items-center px-6 text-center", art ? "pt-4 pb-8" : "py-8")}>
      {art ? (
        <Art id={art} sizes="7rem" decorative className="mb-3 h-auto w-28" />
      ) : (
        icon && <div className="mb-2.5 flex size-10 items-center justify-center rounded-full bg-fill text-muted [&_svg]:size-5">{icon}</div>
      )}
      <p className="text-sm font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 max-w-sm text-xs text-muted">{children}</div>}
    </div>
  );
}

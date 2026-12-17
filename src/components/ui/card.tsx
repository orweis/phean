import type { ComponentProps, ReactNode } from "react";

import { cx } from "@/lib/cx";

import { InfoTip } from "./info-tip";

export type PanelTone = "plain" | "wait" | "late";

const PANEL_TONES: Record<PanelTone, string> = {
  plain: "border-rule/80",
  wait: "border-wait/45",
  late: "border-late/30",
};

/**
 * A toned header is a breath of its tone that fades into the panel, lit along its top edge in the tone itself,
 * so the card reads as waiting or late at a glance without a band of colour across the page. The wash
 * sits between the tint and the panel, so the tone's ink holds its contrast on it in every theme.
 */
const HEADER_TONES: Record<PanelTone, string> = {
  plain: "border-rule",
  wait: "border-wait/30 bg-wait-tint/35 shadow-[inset_0_2px_0_var(--color-wait)]",
  late: "border-late/20 bg-late-tint/40 shadow-[inset_0_2px_0_var(--color-late)]",
};

/** On a tinted header, grey would wash out; the description takes the tone's ink instead. */
const DESCRIPTION_TONES: Record<PanelTone, string> = {
  plain: "text-muted",
  wait: "text-wait-ink",
  late: "text-late-ink",
};

export function Card({ className, tone = "plain", ...props }: ComponentProps<"section"> & { tone?: PanelTone }) {
  return <section data-tone={tone} className={cx("surface min-w-0 rounded-lg border", PANEL_TONES[tone], className)} {...props} />;
}

interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  tone?: PanelTone;
  /** Without the rule under the header, for a card whose body reads as part of it (an empty state). */
  divided?: boolean;
}

export function CardHeader({ title, description, action, tone = "plain", divided = true }: CardHeaderProps) {
  return (
    <header
      className={cx(
        "flex items-start justify-between gap-4 rounded-t-[calc(var(--radius-lg)-1px)] px-5",
        divided ? "border-b py-3.5" : "pt-4 pb-1",
        HEADER_TONES[tone],
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <h2 className="text-md font-semibold tracking-title text-ink">{title}</h2>
          {description && (
            <InfoTip about={typeof title === "string" ? title : "this section"} className={DESCRIPTION_TONES[tone]}>
              {description}
            </InfoTip>
          )}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("px-5 py-4", className)} {...props} />;
}

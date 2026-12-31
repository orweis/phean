import type { ComponentProps, ReactNode } from "react";

import { cx } from "@/lib/cx";

import { InfoTip } from "./info-tip";

export type PanelTone = "plain" | "wait" | "late";

const PANEL_TONES: Record<PanelTone, string> = {
  plain: "border-rule/80",
  wait: "border-wait/25",
  late: "border-late/20",
};

/**
 * A toned card keeps a white header: its tone is the card's softened border and a dot beside the title,
 * so two toned cards side by side read as panels first, never as bands of alarm.
 */
const HEADER_TONES: Record<PanelTone, string> = {
  plain: "border-rule/70",
  wait: "border-wait/25",
  late: "border-late/20",
};

/** The tone's mark beside the title: a dot in the tone, beside words that already say it (Waiting on you, Late). */
const TONE_DOTS: Record<Exclude<PanelTone, "plain">, string> = {
  wait: "bg-wait",
  late: "bg-late",
};

/** On a toned card the description takes the tone's ink. */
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
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-[calc(var(--radius-lg)-1px)] px-5",
        divided ? "border-b py-3.5" : "pt-4 pb-1",
        HEADER_TONES[tone],
      )}
    >
      {/* The title keeps room for a word or two; an action too wide to sit beside it takes a line of its own. */}
      <div className="min-w-0 flex-1 basis-36">
        <div className="flex items-center gap-1">
          {tone !== "plain" && <span aria-hidden data-tone-dot className={cx("mr-1 size-2 shrink-0 rounded-full", TONE_DOTS[tone])} />}
          <h2 className="text-md font-semibold tracking-title text-ink">{title}</h2>
          {description && (
            <InfoTip about={typeof title === "string" ? title : "this section"} className={DESCRIPTION_TONES[tone]}>
              {description}
            </InfoTip>
          )}
        </div>
      </div>
      {action && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cx("px-5 py-4", className)} {...props} />;
}

import { ChartColumn, Compass, ListOrdered, SlidersHorizontal } from "lucide-react";

import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";

import { TrackedLink } from "../tracked-link";
import { ChipRail } from "../ui/chip-rail";
import { segment, SEGMENTED } from "../ui/segmented";

export const QUEUE_TABS = ["plan", "reviews", "usage", "settings"] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];

const TABS: { key: QueueTab; label: string; icon: typeof ListOrdered }[] = [
  { key: "plan", label: "Plan", icon: ListOrdered },
  { key: "reviews", label: "Reviews", icon: Compass },
  { key: "usage", label: "Usage", icon: ChartColumn },
  { key: "settings", label: "Settings", icon: SlidersHorizontal },
];

/** Plan · Reviews · Usage · Settings, as one segmented control of links, each its own URL. */
export function QueueTabs({ slug, queueId, tab }: { slug: string; queueId: string; tab: QueueTab }) {
  return (
    <ChipRail label="Queue views" selected={tab} glide className={cx(SEGMENTED, "mb-5 w-fit max-w-full")}>
      {TABS.map(({ key, label, icon: Icon }) => (
        <TrackedLink
          key={key}
          href={routes.queue(slug, queueId, key === "plan" ? undefined : { view: key })}
          analytics={key === tab ? undefined : { event: "queue_tab", params: { tab: key } }}
          aria-current={key === tab ? "page" : undefined}
          className={cx(segment(key === tab), "inline-flex items-center gap-1.5 whitespace-nowrap")}
        >
          <Icon aria-hidden className="size-3.5" />
          {label}
        </TrackedLink>
      ))}
    </ChipRail>
  );
}

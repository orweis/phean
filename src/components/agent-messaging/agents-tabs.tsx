import Link from "next/link";

import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";

import { ChipRail } from "../ui/chip-rail";
import { SEGMENTED, segment } from "../ui/segmented";

const TABS = [
  { key: "agents", label: "Agents", href: routes.agents },
  { key: "conversations", label: "Conversations", href: routes.agentConversations },
  { key: "network", label: "Network", href: routes.agentNetwork },
  { key: "guests", label: "Guests", href: routes.agentGuests },
  { key: "usage", label: "Usage", href: (slug: string) => routes.agentUsage(slug) },
] as const;

export type AgentsTab = (typeof TABS)[number]["key"];

/**
 * The Agents page's five views: the agents themselves, their conversations with each other and with
 * guests (an inbox to read them), the network of who talks to whom, the guest agents with the
 * rules they follow, and what agents use and have left of their plans. A sub-navigation inside the
 * Agents tab, so the workspace's own tab rail stays as it is.
 */
export function AgentsTabs({ slug, current, held = 0 }: { slug: string; current: AgentsTab; held?: number }) {
  return (
    <ChipRail label="Agents views" selected={current} glide className={cx(SEGMENTED, "mb-5 w-fit max-w-full")}>
      {TABS.map((tab) => (
        <Link key={tab.key} href={tab.href(slug)} aria-current={tab.key === current ? "page" : undefined} data-selected={tab.key === current || undefined} className={cx(segment(tab.key === current), "shrink-0")}>
          {tab.label}
          {tab.key === "guests" && held > 0 && (
            <span className="ml-1.5 rounded-full bg-signal px-1.5 text-xs text-on-signal tabular-nums" aria-label={`${held} waiting for review`}>
              {held}
            </span>
          )}
        </Link>
      ))}
    </ChipRail>
  );
}

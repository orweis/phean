import type { CSSProperties } from "react";

import { cx } from "@/lib/cx";
import { FLEET_STATE_LABELS, type FleetState } from "@/lib/fleet";
import { routes } from "@/lib/routes";
import type { FleetAgent } from "@/server/domain/fleet";

import { Art, type ArtId } from "./marketing/art";
import { TrackedAnchor } from "./ui/tracked-anchor";

type Pose = "asks" | "works" | "free" | "quiet";

/** How an agent stands on the hill: its state, never a mood of its own. */
const POSES: Record<FleetState, Pose> = {
  needs_you: "asks",
  working: "works",
  free: "free",
  unstarted: "free",
  quiet: "quiet",
  ended: "quiet",
  approver_left: "quiet",
};

const FIGURES: Record<Pose, ArtId> = { asks: "agent-card", works: "agent-carry", free: "agent-sit", quiet: "agent-sleep" };

/** How many stand on the hill: a wide window, a tablet and a phone (`data-last` and `data-extra` in scene.css). */
const CROWD = 5;
const ON_TABLET = 4;
const ON_PHONE = 3;

/** Where each stands, in percent of the window, from the top of the hill down; closer together as more come. */
function places(count: number, from: number, span: number): number[] {
  const step = count > 1 ? Math.min(span / (count - 1), span / 2.6) : 0;
  return Array.from({ length: count }, (_, index) => from - index * step);
}

/** The hill at the head of a page, day or night with the appearance, melting into the ground below. */
export function SceneGround() {
  return (
    <div aria-hidden className="scene-ground">
      <Art id="hill-light" sizes="(min-width: 48rem) 100vw, 215vw" decorative eager className="art-light" />
      <Art id="hill-dark" sizes="(min-width: 48rem) 100vw, 215vw" decorative eager className="art-dark" />
    </div>
  );
}

/**
 * The overview's one moment: the workspace's own agents on the website's hill, whoever needs a person at the
 * top. A pose is a state, so answering a question puts its agent back to work here too. The board under it
 * says all of this in words, so to a screen reader and the keyboard the hill is a picture; a pointer can
 * open whoever it is on.
 */
export function FleetScene({ fleet, slug, answeredHere }: { fleet: readonly FleetAgent[]; slug: string; answeredHere: ReadonlySet<string> }) {
  const crowd = fleet.slice(0, CROWD);
  const wide = places(crowd.length, 85, 38);
  const phone = places(Math.min(crowd.length, ON_PHONE), 82, 66);
  return (
    <div className="scene" data-fleet-scene aria-hidden>
      <SceneGround />
      {crowd.map((agent, index) => {
        const [ask] = agent.asks;
        const pose = POSES[agent.state];
        const href = ask ? (answeredHere.has(ask.taskId) ? `#task-${ask.taskId}` : routes.request(slug, ask.requestId)) : routes.agents(slug, { focus: agent.id });
        return (
          <TrackedAnchor
            // A new pose is a new figure, so a change of state lands on the hill.
            key={`${agent.id}:${pose}`}
            analytics={{ event: "fleet_open", params: { target: ask ? "answer" : "agent" } }}
            href={href}
            tabIndex={-1}
            title={`${agent.name}: ${FLEET_STATE_LABELS[agent.state]}`}
            data-pose={pose}
            data-extra={index >= ON_PHONE || undefined}
            data-last={index >= ON_TABLET || undefined}
            className="fleet-member"
            style={{ "--wide-x": wide[index], "--phone-x": phone[index] ?? 0, "--i": crowd.length - index } as CSSProperties}
          >
            <span className="fleet-figure">
              <Art id={FIGURES[pose]} sizes="7rem" decorative eager />
            </span>
            <span className={cx("fleet-tag glass-float flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", ask ? "text-wait-ink" : "text-ink-2")}>
              {ask && <span className="size-1.5 shrink-0 rounded-full bg-signal" />}
              <span className="truncate">{agent.name}</span>
            </span>
          </TrackedAnchor>
        );
      })}
    </div>
  );
}

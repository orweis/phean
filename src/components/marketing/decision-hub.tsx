import { Bot, MessageCircleQuestionMark, Scale } from "lucide-react";
import type { CSSProperties } from "react";

import { Badge } from "@/components/ui/badge";

import { Art } from "./art";

/** Agents from four teams, and the request each is waiting on a person for. */
const FLEET = [
  { agent: "Copywriter agent", team: "Marketing", kind: "decision", ask: "Which subject line goes out?" },
  { agent: "Builder agent", team: "Engineering", kind: "decision", ask: "Cursor or offset pagination?" },
  { agent: "Finance clerk", team: "Finance", kind: "question", ask: "What is the PO number for Northwind?" },
  { agent: "Recruiting agent", team: "People", kind: "decision", ask: "Which candidates get interviews?" },
] as const;

/** The plush lanes from each agent (at 12.5%, 37.5%, 62.5%, 87.5% of the height) to the inbox's middle, tucked under both. */
const LANES = FLEET.map((_, index) => 12.5 + index * 25).map((from) => ({ from, d: `M-19 ${from} H0 C50 ${from} 50 50 100 50 H125` }));

/**
 * Many agents, one place to ask: requests from four teams' agents travel into a single Decisions
 * inbox, each a little ember boulder rolling along a soft violet lane (`.lanes` in site.css). The lanes
 * and the boulders are decorative and loop (`data-demo`); the agents and
 * the inbox are a list a screen reader reads as it is.
 */
export function DecisionHub() {
  return (
    <div data-demo className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1.1fr)]">
      <ul aria-label="Agents from four teams" className="space-y-3">
        {FLEET.map(({ agent, team }) => (
          <li key={agent} className="flex items-center gap-3 rounded-lg bg-dusk-2/70 px-4 py-3 ring-1 ring-dusk-muted/20">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-dusk text-dusk-ink">
              <Bot aria-hidden className="size-4" />
            </span>
            <span>
              <span className="block text-sm font-semibold text-dusk-ink">{agent}</span>
              <span className="block text-xs text-dusk-muted">{team}</span>
            </span>
          </li>
        ))}
      </ul>

      <div aria-hidden className="lanes">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {(["shade", "plush", "light"] as const).map((layer) =>
            LANES.map(({ from, d }) => <path key={`${layer}-${from}`} d={d} data-layer={layer} fill="none" vectorEffect="non-scaling-stroke" />),
          )}
        </svg>
        {LANES.map(({ from }, index) => (
          <span key={from} className="lane-boulder" style={{ "--from": from, "--beat": [0, 0.5, 0.25, 0.75][index] } as CSSProperties}>
            <Art id="boulder" sizes="2rem" decorative />
          </span>
        ))}
        <svg className="absolute size-0">
          <filter id="lane-fur" x="-20%" y="-5%" width="140%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.35" numOctaves="2" seed="4" />
            <feDisplacementMap in="SourceGraphic" scale="3.5" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      </div>

      <div className="product-frame relative z-10">
        <div className="flex items-center justify-between gap-3 border-b border-rule bg-wait-tint px-4 py-3">
          <p className="text-sm font-semibold text-ink">
            Decisions
            <span className="block text-xs font-normal text-wait-ink">{"Each with its options, the agent's context and recommendation, and its session"}</span>
          </p>
          <span className="rounded-full bg-signal px-2 text-xs leading-5 font-bold text-on-signal">
            4<span className="sr-only"> waiting on you</span>
          </span>
        </div>
        <ul aria-label="Waiting on you" className="divide-y divide-rule">
          {FLEET.map(({ agent, kind, ask }) => (
            <li key={agent} className="px-4 py-3">
              <p className="flex flex-wrap items-center gap-2">
                <Badge tone={kind === "decision" ? "warning" : "neutral"}>
                  {kind === "decision" ? <Scale aria-hidden /> : <MessageCircleQuestionMark aria-hidden />}
                  {kind === "decision" ? "Decision" : "Question"}
                </Badge>
                <span className="text-sm font-semibold text-ink">{ask}</span>
              </p>
              <p className="mt-1 text-xs text-muted">{agent}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

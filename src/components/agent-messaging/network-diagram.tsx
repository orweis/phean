import Link from "next/link";

import { layoutNetwork, RECENCY_META, type LayoutEdge, type LayoutNode, type PlacedEdge, type PlacedNode } from "@/lib/agent-network";
import { cx } from "@/lib/cx";
import { pluralize } from "@/lib/format";

import { ScrollX } from "../ui/scroll-x";

interface NetworkDiagramProps {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  /** The open pair, drawn selected. */
  selected?: string | null;
  /** Where clicking a line goes: that pair's conversation. */
  hrefOf: (pair: string) => string;
  now: Date;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("");

function Edge({ edge, guest, selected, href }: { edge: PlacedEdge; guest: boolean; selected: boolean; href: string }) {
  const d = `M ${edge.x1} ${edge.y1} Q ${edge.cx} ${edge.cy} ${edge.x2} ${edge.y2}`;
  // The point half way along the curve, for the marker of what waits or was refused.
  const mid = { x: 0.25 * edge.x1 + 0.5 * edge.cx + 0.25 * edge.x2, y: 0.25 * edge.y1 + 0.5 * edge.cy + 0.25 * edge.y2 };
  return (
    <Link href={href} scroll={false} tabIndex={-1} data-pair={edge.pair} data-selected={selected || undefined} className="group/edge">
      {/* A wide invisible line, so a thin one is easy to hit. */}
      <path d={d} className="fill-none stroke-transparent" strokeWidth={Math.max(14, edge.width + 8)} />
      <path
        d={d}
        className={cx(
          "fill-none transition-[stroke] duration-(--dur-micro)",
          selected ? "stroke-ink" : guest ? "stroke-ink-2 group-hover/edge:stroke-ink" : "stroke-accent group-hover/edge:stroke-accent-ink",
        )}
        strokeWidth={edge.width}
        strokeLinecap="round"
        strokeDasharray={guest ? "6 5" : undefined}
        opacity={selected ? 1 : RECENCY_META[edge.recency].opacity}
      />
      {(edge.held > 0 || edge.blocked > 0) && (
        <circle cx={mid.x} cy={mid.y} r={5} className={cx("stroke-panel", edge.blocked > 0 ? "fill-late" : "fill-wait-ink")} strokeWidth={2} data-flag={edge.blocked > 0 ? "blocked" : "held"} />
      )}
    </Link>
  );
}

function Node({ node }: { node: PlacedNode }) {
  const guest = node.kind === "guest";
  return (
    <g data-node={node.ref} data-kind={node.kind}>
      <circle cx={node.x} cy={node.y} r={node.r} className={cx("stroke-2", guest ? "fill-fill stroke-ink-2" : "fill-accent-tint stroke-accent")} strokeDasharray={guest ? "4 3" : undefined} />
      <text x={node.x} y={node.y + 4} textAnchor="middle" className={cx("text-[11px] font-semibold", guest ? "fill-ink-2" : "fill-accent-ink")}>
        {initials(node.name)}
      </text>
      <text x={node.labelX} y={node.labelY} textAnchor={node.anchor} className="fill-ink stroke-panel text-[12px] font-semibold [paint-order:stroke]" strokeWidth={4} strokeLinejoin="round">
        {node.name.length > 22 ? `${node.name.slice(0, 21)}…` : node.name}
      </text>
      {guest && (
        <text x={node.labelX} y={node.labelY + 14} textAnchor={node.anchor} className="fill-muted stroke-panel text-[11px] [paint-order:stroke]" strokeWidth={4} strokeLinejoin="round">
          guest
        </text>
      )}
    </g>
  );
}

/** The narrowest a large network is drawn; past that it scrolls. */
const MIN_WIDTH = 544;
const PADDING = 16;
/** About how wide a label's letter is, enough to keep every name inside the drawing. */
const LETTER = 7.5;

/** The part of the drawing its nodes and their names take, so a small network fills a phone instead of scrolling past blank space. */
function drawnBox(nodes: readonly PlacedNode[], whole: { width: number; height: number }) {
  if (!nodes.length) return { x: 0, y: 0, ...whole };
  const spans = nodes.map((node) => {
    const label = Math.min(node.name.length, 22) * LETTER;
    const from = node.anchor === "start" ? node.labelX : node.anchor === "end" ? node.labelX - label : node.labelX - label / 2;
    return { left: Math.min(node.x - node.r, from), right: Math.max(node.x + node.r, from + label), top: Math.min(node.y - node.r, node.labelY - 12), bottom: Math.max(node.y + node.r, node.labelY + 18) };
  });
  const x = Math.min(...spans.map((span) => span.left)) - PADDING;
  const y = Math.min(...spans.map((span) => span.top)) - PADDING;
  return { x, y, width: Math.max(...spans.map((span) => span.right)) + PADDING - x, height: Math.max(...spans.map((span) => span.bottom)) + PADDING - y };
}

/**
 * Who talks to whom, drawn: agents on a ring (sub-agents beside their parent), guests outside it on
 * dashed rings. A line's width is how much a pair talks, its strength how recently, and a dot on it
 * marks messages held for review (amber) or refused (red). Clicking a line opens that pair's log.
 * The drawing is decorative: the table under it says the same in words, with the same links.
 */
export function NetworkDiagram({ nodes, edges, selected, hrefOf, now }: NetworkDiagramProps) {
  const layout = layoutNetwork(nodes, edges, now);
  const box = drawnBox(layout.nodes, layout);
  const kinds = new Map(layout.nodes.map((node) => [node.ref, node.kind]));
  return (
    <ScrollX start="middle">
      <svg viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} className="mx-auto block h-auto w-full max-w-3xl" style={{ minWidth: Math.min(MIN_WIDTH, box.width * 0.8) }} aria-hidden="true" data-network>
        {layout.edges.map((edge) => (
          <Edge key={edge.pair} edge={edge} guest={kinds.get(edge.a) === "guest" || kinds.get(edge.b) === "guest"} selected={edge.pair === selected} href={hrefOf(edge.pair)} />
        ))}
        {layout.nodes.map((node) => (
          <Node key={node.ref} node={node} />
        ))}
      </svg>
    </ScrollX>
  );
}

/** The legend under the diagram, in words. */
export function NetworkLegend() {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-2" aria-label="How to read the network">
      <li className="flex items-center gap-1.5">
        <span className="h-1 w-6 rounded-full bg-accent" aria-hidden />
        Between agents: thicker means more messages
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-0 w-6 border-t-2 border-dashed border-ink-2" aria-hidden />
        With a guest
      </li>
      <li className="flex items-center gap-1.5">
        <span className="flex gap-0.5" aria-hidden>
          <span className="h-1 w-2 rounded-full bg-accent" />
          <span className="h-1 w-2 rounded-full bg-accent opacity-60" />
          <span className="h-1 w-2 rounded-full bg-accent opacity-30" />
        </span>
        Fainter means longer ago
      </li>
      <li className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full bg-wait-ink" aria-hidden />
        Held for review
      </li>
      <li className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-full bg-late" aria-hidden />
        Blocked or rejected
      </li>
    </ul>
  );
}

export const describeNetwork = (agents: number, guests: number, pairs: number, messages: number) =>
  `${pluralize(agents, "agent")}${guests ? ` and ${pluralize(guests, "guest")}` : ""}; ${pluralize(pairs, "pair")} talking, ${pluralize(messages, "message")}.`;

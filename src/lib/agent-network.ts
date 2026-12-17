/**
 * The agent network's geometry: where each agent and guest sits, how thick each line between two
 * of them is (how much they talk), and how fresh it is (how recently). Pure, so the server renders
 * the diagram as SVG and the maths is unit tested; the page only draws what this returns.
 *
 * Workspace agents sit on a circle, a sub-agent beside its parent; guests sit on a ring outside it,
 * each near the agents it talks to, so a glance tells inside from outside.
 */

export interface LayoutNode {
  ref: string;
  name: string;
  kind: "agent" | "guest";
  /** The agent this one is a sub-agent of, to keep a family side by side. */
  parentRef?: string | null;
  sent: number;
  received: number;
}

export interface LayoutEdge {
  pair: string;
  a: string;
  b: string;
  total: number;
  held: number;
  blocked: number;
  lastAt: Date;
}

export type Recency = "today" | "week" | "older";

export const RECENCY_META: Record<Recency, { label: string; opacity: number }> = {
  today: { label: "In the last day", opacity: 1 },
  week: { label: "In the last week", opacity: 0.6 },
  older: { label: "Earlier", opacity: 0.3 },
};

export interface PlacedNode extends LayoutNode {
  x: number;
  y: number;
  r: number;
  /** Where its label goes: beside the node, on the side away from the middle. */
  anchor: "middle" | "start" | "end";
  labelX: number;
  labelY: number;
}

export interface PlacedEdge extends LayoutEdge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** A slight curve, so lines between neighbours do not run under other nodes. */
  cx: number;
  cy: number;
  width: number;
  recency: Recency;
}

export interface NetworkLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
}

export const NETWORK_SIZE = { width: 760, height: 560 } as const;
const MIN_R = 14;
const MAX_R = 26;
const MIN_W = 1.5;
const MAX_W = 9;

export function recencyOf(lastAt: Date, now: Date): Recency {
  const age = now.getTime() - lastAt.getTime();
  if (age <= 86_400_000) return "today";
  return age <= 7 * 86_400_000 ? "week" : "older";
}

/** Line width by message count, on a log scale so one chatty pair does not drown the rest. */
export function edgeWidth(total: number, max: number): number {
  if (max <= 0 || total <= 0) return MIN_W;
  return Math.round((MIN_W + (MAX_W - MIN_W) * (Math.log1p(total) / Math.log1p(max))) * 10) / 10;
}

/** Node size by messages sent and received, by area. */
export function nodeRadius(volume: number, max: number): number {
  if (max <= 0) return MIN_R;
  return Math.round(MIN_R + (MAX_R - MIN_R) * Math.sqrt(volume / max));
}

/** Agents in ring order: alphabetical families, each parent followed by its sub-agents. */
export function ringOrder(nodes: readonly LayoutNode[]): LayoutNode[] {
  const agents = nodes.filter((node) => node.kind === "agent");
  const refs = new Set(agents.map((node) => node.ref));
  const byName = (a: LayoutNode, b: LayoutNode) => a.name.localeCompare(b.name);
  const roots = agents.filter((node) => !node.parentRef || !refs.has(node.parentRef)).sort(byName);
  return roots.flatMap((root) => [root, ...agents.filter((node) => node.parentRef === root.ref).sort(byName)]);
}

const round = (value: number) => Math.round(value * 10) / 10;

function labelFor(x: number, y: number, r: number, cx: number): Pick<PlacedNode, "anchor" | "labelX" | "labelY"> {
  // Beside the node, away from the middle: lines leave a node towards the others, rarely sideways, so
  // a label there stays clear of them (and of a guest's line, which leaves outwards).
  const right = x >= cx;
  return { anchor: right ? "start" : "end", labelX: round(x + (right ? r + 8 : -(r + 8))), labelY: round(y + 4) };
}

export function layoutNetwork(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], now = new Date()): NetworkLayout {
  const { width, height } = NETWORK_SIZE;
  const centerX = width / 2;
  const centerY = height / 2;
  const guests = nodes.filter((node) => node.kind === "guest").sort((a, b) => a.name.localeCompare(b.name));
  const ring = ringOrder(nodes);
  // With guests outside, the agents' ring shrinks to leave them room.
  const inner = guests.length ? 150 : 195;
  // Far enough out that a guest's line, and the marker halfway along it, show clearly.
  const outer = 255;
  const maxVolume = Math.max(0, ...nodes.map((node) => node.sent + node.received));
  const angles = new Map<string, number>();
  const placed = new Map<string, PlacedNode>();
  const place = (node: LayoutNode, angle: number, radius: number) => {
    const x = round(centerX + radius * Math.cos(angle));
    const y = round(centerY + radius * Math.sin(angle));
    const r = nodeRadius(node.sent + node.received, maxVolume);
    angles.set(node.ref, angle);
    placed.set(node.ref, { ...node, x, y, r, ...labelFor(x, y, r, centerX) });
  };
  if (ring.length === 1 && guests.length === 0) place(ring[0]!, -Math.PI / 2, 0);
  else ring.forEach((node, index) => place(node, -Math.PI / 2 + (2 * Math.PI * index) / ring.length, inner));

  // Each guest goes outside the agents it talks to (the mean of their angles), then guests too close are spread apart.
  const wanted = guests.map((guest) => {
    const partners = edges.flatMap((edge) => (edge.a === guest.ref ? [edge.b] : edge.b === guest.ref ? [edge.a] : [])).filter((ref) => angles.has(ref));
    if (partners.length === 0) return { guest, angle: Math.PI / 2 };
    const sin = partners.reduce((sum, ref) => sum + Math.sin(angles.get(ref)!), 0);
    const cos = partners.reduce((sum, ref) => sum + Math.cos(angles.get(ref)!), 0);
    return { guest, angle: Math.atan2(sin, cos) };
  });
  wanted.sort((a, b) => a.angle - b.angle);
  const gap = Math.min((2 * Math.PI) / Math.max(1, wanted.length), 0.45);
  for (let index = 1; index < wanted.length; index++) {
    const previous = wanted[index - 1]!;
    if (wanted[index]!.angle - previous.angle < gap) wanted[index]!.angle = previous.angle + gap;
  }
  for (const { guest, angle } of wanted) place(guest, angle, outer);

  const maxTotal = Math.max(0, ...edges.map((edge) => edge.total));
  const placedEdges = edges.flatMap((edge): PlacedEdge[] => {
    const from = placed.get(edge.a);
    const to = placed.get(edge.b);
    if (!from || !to) return [];
    // Bend the line a little towards the centre, more for long lines across the ring.
    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    const pull = 0.18;
    return [
      {
        ...edge,
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
        cx: round(midX + (centerX - midX) * pull),
        cy: round(midY + (centerY - midY) * pull),
        width: edgeWidth(edge.total, maxTotal),
        recency: recencyOf(edge.lastAt, now),
      },
    ];
  });
  // Thin and old lines first, so the busy, fresh ones draw on top.
  placedEdges.sort((a, b) => RECENCY_META[a.recency].opacity - RECENCY_META[b.recency].opacity || a.total - b.total);
  return { width, height, nodes: [...placed.values()], edges: placedEdges };
}

/** Messages per day the pair was active, to one decimal: how often they talk when they do. */
export function perActiveDay(total: number, activeDays: number): number {
  return activeDays > 0 ? Math.round((total / activeDays) * 10) / 10 : 0;
}

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { contrast } from "@/lib/color";

const CSS = readFileSync(path.join(__dirname, "..", "src", "app", "site.css"), "utf8");

/** The colours a rule sets, from its opening line to the first line that closes or nests. */
function tokens(opening: string): Record<string, string> {
  const start = CSS.indexOf(opening);
  expect(start, opening).toBeGreaterThan(-1);
  const body = CSS.slice(start + opening.length, CSS.indexOf("}", start));
  const own = body.split("@variant")[0]!;
  return Object.fromEntries([...own.matchAll(/--color-([\w-]+):\s*(oklch\([^)]*\));/g)].map(([, name, value]) => [name!, value!]));
}

const light = tokens("  [data-site] {\n");
const dark = { ...light, ...tokens("    @variant dark {\n") };
const clay = { ...light, ...tokens("  [data-site] [data-clay] {\n") };

/** Text the site sets on a ground: 4.5:1 (WCAG 1.4.3). */
const TEXT: [string, string][] = [
  ["ink", "paper"],
  ["ink", "panel"],
  ["ink", "fill"],
  ["ink-2", "paper"],
  ["ink-2", "panel"],
  ["ink-2", "fill"],
  ["muted", "paper"],
  ["muted", "panel"],
  ["accent-ink", "paper"],
  ["accent-ink", "panel"],
  ["accent-ink", "accent-tint"],
  ["on-accent", "accent"],
  ["on-accent", "accent-2"],
  ["on-signal", "signal"],
  ["on-signal", "signal-2"],
  ["dusk-ink", "dusk"],
  ["dusk-ink", "dusk-2"],
  ["dusk-muted", "dusk"],
  ["dusk-muted", "dusk-2"],
  ["signal", "dusk"],
];

const ratio = (set: Record<string, string>, over: string, under: string) => contrast(set[over]!, set[under]!);

describe("the public site's pigments", () => {
  for (const [name, set] of [["light", light], ["dark", dark]] as const) {
    it(`keep every text pair at 4.5:1 in ${name}`, () => {
      for (const [over, under] of TEXT) expect(ratio(set, over, under), `${over} on ${under}`).toBeGreaterThanOrEqual(4.5);
      for (const under of ["paper", "panel"]) {
        expect(ratio(set, "focus", under), `focus on ${under}`).toBeGreaterThanOrEqual(3);
        expect(ratio(set, "edge", under), `edge on ${under}`).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it("keep the words on clay at 4.5:1", () => {
    for (const over of ["ink", "ink-2", "muted", "accent-ink"]) {
      expect(ratio(clay, over, "clay"), `${over} on clay`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(clay, over, "fill"), `${over} on clay's fill`).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio(clay, "on-accent", "accent"), "a button on clay").toBeGreaterThanOrEqual(4.5);
  });
});

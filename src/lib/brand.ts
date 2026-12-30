import { contrast, hexToOklch } from "./color";

/**
 * A host's own colour on their public scheduling pages. Any colour can come in, so the shades around
 * it are worked out here: the button keeps the colour as it is, with whichever of black and white
 * reads on it, and text in it is moved lighter or darker until it reads (WCAG 1.4.3), in light and in dark.
 */

const TEXT = 4.6;
const MARK = 3.05;
const WHITE = "oklch(100% 0 0)";
const BLACK = "oklch(0% 0 0)";
/** The surfaces text sits on: the darkest light one and the lightest dark one it meets (`fill`), and dark's panel. */
const LIGHT_FILL = "oklch(92% 0.01 75)";
const DARK_FILL = "oklch(27.5% 0.018 268)";
const DARK_PANEL = "oklch(21% 0.016 268)";

const write = (l: number, c: number, h: number) => `oklch(${(l * 100).toFixed(2)}% ${c.toFixed(4)} ${h.toFixed(2)})`;

/** The first shade, stepping the lightness from `l` by `step`, that stands out enough from every one of `against`. */
function shade(l: number, c: number, h: number, step: number, against: readonly string[], ratio: number): string {
  for (let light = l; light > 0 && light < 1; light += step) {
    const color = write(light, c, h);
    if (against.every((other) => contrast(color, other) >= ratio)) return color;
  }
  return step < 0 ? BLACK : WHITE;
}

const labelOn = (color: string) => (contrast(WHITE, color) >= TEXT || contrast(WHITE, color) >= contrast(BLACK, color) ? WHITE : BLACK);
const lightnessOf = (color: string) => Number(/^oklch\(([\d.]+)%/.exec(color)![1]) / 100;

export interface BrandShades {
  accent: string;
  /** The button under a pointer. */
  "accent-2": string;
  "accent-ink": string;
  "accent-tint": string;
  "on-accent": string;
  focus: string;
}

export function brandShades(hex: string): { light: BrandShades; dark: BrandShades } {
  const { l, c, h } = hexToOklch(hex);
  const make = (accent: string, tint: string, ink: string): BrandShades => {
    const label = labelOn(accent);
    // Away from the label, so hovering never makes it harder to read.
    const hover = Math.min(1, Math.max(0, lightnessOf(accent) + (label === WHITE ? -0.05 : 0.05)));
    return { accent, "accent-2": write(hover, c, h), "accent-ink": ink, "accent-tint": tint, "on-accent": label, focus: ink };
  };
  const lightTint = write(0.93, Math.min(c * 0.25, 0.035), h);
  const darkTint = write(0.3, Math.min(c * 0.4, 0.05), h);
  return {
    light: make(write(l, c, h), lightTint, shade(Math.min(l, 0.6), c, h, -0.01, [lightTint, LIGHT_FILL], TEXT)),
    dark: make(shade(l, c, h, 0.01, [DARK_PANEL], MARK), darkTint, shade(Math.max(l, 0.6), Math.min(c, 0.14), h, 0.01, [darkTint, DARK_FILL], TEXT)),
  };
}

/** The shades as CSS variables over the theme's own. `light-dark()` follows the page's `color-scheme`, as the themes do. */
export function brandVariables(hex: string): Record<`--color-${string}`, string> {
  const { light, dark } = brandShades(hex);
  return Object.fromEntries((Object.keys(light) as (keyof BrandShades)[]).map((name) => [`--color-${name}`, `light-dark(${light[name]}, ${dark[name]})`]));
}

/** The longest side of a stored logo. */
export const LOGO_PX = { width: 480, height: 160 } as const;

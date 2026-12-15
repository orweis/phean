import localFont from "next/font/local";
import type { ComponentProps } from "react";

import { cx } from "@/lib/cx";

/**
 * The site's display face: Commissioner, a humanist sans by a Greek type designer whose flare axis
 * opens its terminals like cut letters. Self-hosted, and loaded only on the pages under this shell;
 * the app keeps its own.
 */
const commissioner = localFont({
  src: "../../../node_modules/@fontsource-variable/commissioner/files/commissioner-latin-flar-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-commissioner",
  adjustFontFallback: "Arial",
});

/** The public site's ground: everything inside is painted in its pigments (app/site.css), whatever the theme. */
export function SiteShell({ className, ...props }: ComponentProps<"div">) {
  return <div data-site className={cx("min-h-dvh", commissioner.variable, className)} {...props} />;
}

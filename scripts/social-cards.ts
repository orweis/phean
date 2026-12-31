/**
 * Draws the link-preview cards in public/social (see src/lib/social.ts): one per docs page, and one
 * each for the app, an invitation, the blog's lists and the privacy policy. Each is the dusk hill
 * with the page's words on the left and one of the crew on the slope, rendered by Chrome as a
 * 1200x630 JPEG. Run `pnpm social` after adding or retitling a docs page.
 *
 * The site's own card is the homepage's hero by night, photographed from a running site:
 * `SITE_URL=http://localhost:3000 pnpm social home`.
 *
 * Uses the system Chrome (`CHROME_PATH`, or Playwright's `chrome` channel).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { chromium } from "@playwright/test";

import { type ArtId } from "../src/components/marketing/art";
import { MARK } from "../src/components/logo";
import { DOC_SECTIONS, loadDoc } from "../src/server/docs";
import { SOCIAL_CARDS, SOCIAL_IMAGE_SIZE, docsCard, type SocialCard } from "../src/lib/social";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public", "social");
const HOST = "phean.ai";

/** One of the crew, where it stands: `x` is its centre, `feet` how far below the slope its base sits (art often has air under the feet). */
interface Pose {
  art: ArtId;
  file: string;
  height: number;
  x: number;
  feet?: number;
  /** Anchored to the bottom edge instead of the slope, for art drawn cut off at its base. */
  bottom?: boolean;
  tilt?: number;
}

const POSES = {
  wave: { art: "agent-sit", file: "agent-sit-480.webp", height: 250, x: 1010, feet: 18 },
  orb: { art: "agent-orb", file: "agent-orb-480.webp", height: 300, x: 1015, feet: 14 },
  card: { art: "agent-card", file: "agent-card-480.webp", height: 330, x: 1020, feet: 10 },
  carry: { art: "agent-carry", file: "agent-carry-480.webp", height: 290, x: 1010, feet: 10 },
  peek: { art: "agent-peek", file: "agent-peek-640.webp", height: 190, x: 1000, bottom: true },
  sleep: { art: "agent-sleep", file: "agent-sleep-480.webp", height: 150, x: 1000, feet: 22, tilt: -13 },
  person: { art: "person", file: "person-480.webp", height: 300, x: 1030, feet: 8 },
} satisfies Record<string, Pose>;

/** Each docs section's crew member. */
const SECTION_POSE: Record<(typeof DOC_SECTIONS)[number]["title"], keyof typeof POSES> = {
  "Start here": "wave",
  Agents: "carry",
  "Using Phean": "orb",
  "Building on Phean": "card",
  "Running Phean": "person",
};

interface Card {
  id: SocialCard;
  eyebrow: string;
  title: string;
  description: string;
  path: string;
  pose: keyof typeof POSES;
}

const STATIC: Record<(typeof SOCIAL_CARDS)[number], Omit<Card, "id">> = {
  app: {
    eyebrow: "Your workspace",
    title: "Open it in Phean",
    description: "The tasks your agents run, and the calls waiting on you, in one place.",
    path: "",
    pose: "card",
  },
  invite: {
    eyebrow: "Invitation",
    title: "You're invited to a Phean workspace",
    description: "Join the people who make the calls while the agents do the tasks.",
    path: "",
    pose: "person",
  },
  blog: {
    eyebrow: "Blog",
    title: "Agents, assistants and the calls that stay yours",
    description: "Notes on running AI agents and personal assistants from the Phean team.",
    path: "/blog",
    pose: "peek",
  },
  privacy: {
    eyebrow: "Legal",
    title: "Privacy policy",
    description: "How Phean collects, uses and protects information about the people and agents who use it.",
    path: "/privacy",
    pose: "sleep",
  },
};

async function cards(): Promise<Card[]> {
  const docs = await Promise.all(
    DOC_SECTIONS.flatMap((section) =>
      section.slugs.map(async (slug) => {
        const page = await loadDoc(slug);
        return {
          id: docsCard(slug),
          eyebrow: slug === "index" ? "Docs" : `Docs · ${section.title}`,
          title: page.title,
          description: page.description,
          path: slug === "index" ? "/docs" : `/docs/${slug}`,
          pose: SECTION_POSE[section.title],
        };
      }),
    ),
  );
  return [...Object.entries(STATIC).map(([id, card]) => ({ id: id as SocialCard, ...card })), ...docs];
}

const dataUrl = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString("base64")}`;
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const FONTS = {
  display: dataUrl(path.join(ROOT, "node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-opsz-normal.woff2"), "font/woff2"),
  text: dataUrl(path.join(ROOT, "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"), "font/woff2"),
};
const HILL = dataUrl(path.join(ROOT, "public/marketing/hill-dark-2560.webp"), "image/webp");
const art = (file: string) => dataUrl(path.join(ROOT, "public/marketing", file), "image/webp");

const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="${MARK.hill}" fill="#8d71e6"/><circle cx="${MARK.boulder.cx}" cy="${MARK.boulder.cy}" r="${MARK.boulder.r}" fill="#d96533"/><path d="${MARK.lit}" fill="#fa934e"/></svg>`;

/** The slope's crest on the hill art, as drawn at 1200 wide: y at x. */
const crest = (x: number) => 612 - 0.262 * x;

function html(card: Card): string {
  const pose: Pose = POSES[card.pose];
  const base = pose.bottom ? 630 : crest(pose.x) + (pose.feet ?? 0);
  const titleSize = card.title.length > 44 ? 58 : card.title.length > 26 ? 66 : 76;
  return `<!doctype html><html><head><style>
@font-face { font-family: Display; src: url(${FONTS.display}) format("woff2"); font-weight: 200 800; }
@font-face { font-family: Text; src: url(${FONTS.text}) format("woff2"); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: #281856 url(${HILL}) center 62% / 1200px auto no-repeat; font-family: Text; color: #f3eff0; }
.glow { position: absolute; left: ${pose.x - 260}px; top: ${base - pose.height - 140}px; width: 520px; height: 520px; border-radius: 50%; background: radial-gradient(closest-side, rgba(250,147,78,0.20), rgba(250,147,78,0)); }
.crew { position: absolute; left: ${pose.x}px; top: ${base}px; height: ${pose.height}px; transform: translate(-50%, -100%) rotate(${pose.tilt ?? 0}deg); transform-origin: 50% 100%; filter: drop-shadow(0 10px 24px rgba(20,10,50,0.45)); }
.copy { position: absolute; left: 64px; top: 56px; width: 700px; }
.brand { display: flex; align-items: center; gap: 14px; font-family: Display; font-weight: 700; font-size: 34px; letter-spacing: -0.01em; }
.brand svg { width: 44px; height: 44px; }
.eyebrow { margin-top: 44px; font-weight: 600; font-size: 22px; letter-spacing: 0.08em; text-transform: uppercase; color: #a9b2f6; }
h1 { margin-top: 14px; font-family: Display; font-weight: 700; font-size: ${titleSize}px; line-height: 1.02; letter-spacing: -0.025em; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; text-wrap: balance; }
p { margin-top: 20px; max-width: 600px; font-size: 25px; line-height: 1.35; color: #cfc8ea; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.url { position: absolute; left: 64px; bottom: 34px; font-weight: 600; font-size: 21px; color: #b9b0de; letter-spacing: 0.01em; }
</style></head><body>
<div class="glow"></div>
<img class="crew" src="${art(pose.file)}" alt="">
<div class="copy">
  <div class="brand">${MARK_SVG}Phean</div>
  <div class="eyebrow">${escape(card.eyebrow)}</div>
  <h1>${escape(card.title)}</h1>
  ${card.description ? `<p>${escape(card.description)}</p>` : ""}
</div>
<div class="url">${HOST}${escape(card.path)}</div>
</body></html>`;
}

/** The homepage's hero with only its headline: the first question on the desk, the crew at work. */
const HOME_CARD = `
  header, nextjs-portal, .hero-ask, [data-consent], .fleet-hero h1 ~ * { display: none !important; }
  .fleet-hero { height: 630px; }
  .fleet-hero > :first-child { padding: 56px 0 0 60px !important; max-width: none !important; }
  .fleet-hero h1 { font-size: 84px !important; }
  .fleet-hero h1::before { content: "Phean"; display: flex; align-items: center; height: 44px; margin-bottom: 34px; padding-left: 58px; font-size: 34px; letter-spacing: -0.01em; background: url("data:image/svg+xml,${encodeURIComponent(MARK_SVG)}") 0 0 / 44px no-repeat; }
`;

const only = process.argv.slice(2);
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
const page = await browser.newPage({ viewport: SOCIAL_IMAGE_SIZE, deviceScaleFactor: 1 });
mkdirSync(OUT, { recursive: true });
if (only.includes("home")) {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(process.env.SITE_URL ?? "http://localhost:3000", { waitUntil: "load" });
  await page.addStyleTag({ content: HOME_CARD });
  await page.evaluate(() => document.fonts.ready);
  // The first stone is on the desk by now, and nobody has answered for the visitor yet.
  await page.waitForTimeout(6200);
  const target = path.join(ROOT, "public/marketing/og-home-1200x630.jpg");
  writeFileSync(target, await page.screenshot({ type: "jpeg", quality: 88 }));
  console.log(`Wrote ${path.relative(process.cwd(), target)}`);
}
for (const card of await cards()) {
  if (only.length > 0 && !only.includes(card.id)) continue;
  await page.setContent(html(card), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const target = path.join(OUT, `${card.id}.jpg`);
  writeFileSync(target, await page.screenshot({ type: "jpeg", quality: 84 }));
  console.log(`Wrote ${path.relative(process.cwd(), target)}`);
}
await browser.close();

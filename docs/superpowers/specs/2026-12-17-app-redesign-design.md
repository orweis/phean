# The app, redrawn: a calm desk that moves when the work does

Date: 2026-12-17 · Scope: the signed-in app (`/w/[slug]`, `/workspaces`, `/account`), not the marketing site.

## Ask

Or asked for a design overhaul of the app: a clean, modern look, animation throughout, guided by
Meta's Astryx components, Hallmark, Impeccable, unslop and the Wondel design skills, with three
polish passes each checked by an independent critic.

## What stays

- The six-section navigation (Overview, Decisions, Work, Messages, Knowledge, Agents) and every
  page, control, URL and behaviour.
- The four themes and their palettes, light and dark, and every contrast pair `tests/themes.test.ts`
  checks. Or kept the original palette the last time a redesign proposed another, so the colours
  are not the lever here.
- The display face for page titles, SF Pro / Inter for everything else, the three weights.
- Glass only on the functional layer (the header, menus, popovers, the phone sheet).

## Direction (unslop's five lines)

- **Product.** A decision center where people answer the questions a fleet of AI agents asks them.
- **Character.** Calm, exact, alive.
- **World.** An operations desk at the end of the day: paper, a lamp, the boulder on its slope.
- **Moments.** The open-work bar on the overview and the board's lanes: the work itself, in its
  station colours, drawn and moved with care.
- **Signature.** Things glide to where they belong: the tab's light slides to the tab you chose,
  a lane's bar fills in, a count ticks over when it changes.

## The look (Astryx and Impeccable's Operate mode)

Astryx's lesson is restraint with a soft physical layer: neutral grounds, white containers on a
12px corner with a faint two-step shadow, dark text on pale controls, density from type not from
lines. Phean keeps its own tokens and adopts the structure:

1. **The ground is flat.** The two colour glows behind the app go; the ground is the theme's
   paper, so the content carries the colour. (The marketing site keeps its glows.)
2. **Cards sit on the ground,** not in it: 12px corners (8px for task cards and inputs, 16px for menus), a softer hairline, and a two-step neutral
   shadow (`--shadow-card`, a 1px contact shadow and a 2 to 8px spread at a few percent) in light.
   In dark there is no shadow; the panel's lit top edge stays. This replaces the Flat Content Rule
   with a Soft Layer Rule: one card shadow, never stacked, never on hover, never on glass.
3. **Toned cards whisper.** Waiting and late cards keep a faint tone on the border and a tone dot
   before the title; the header is white, so the cards read as white panels first.
4. **The header is one quiet band** of glass; the tab rail's active capsule becomes a single light
   that glides between tabs, and the section's second row gets a gliding underline.
5. **Rows answer the pointer:** table rows and list rows take a fill on hover; board cards deepen
   their shadow, never move, and never repaint their border (a late or handing-off edge stays).
6. **Page titles** step up to 2rem with the display face's tight tracking.

## Motion (Impeccable `animate`, Hallmark § 5, Astryx's motion tokens)

Thesis: motion says where things went. No loop decorates; every movement starts from a cause.

Tokens (globals.css): `--ease-out` (arrivals, Astryx's standard curve `cubic-bezier(0.24, 1, 0.4,
1)` is close to ours; we keep `cubic-bezier(0.16, 1, 0.3, 1)`), `--ease-exit`
(`cubic-bezier(0.3, 0, 0.6, 0.6)`, for leaving), `--dur-micro` 120ms, `--dur-short` 220ms,
`--dur-long` 420ms.

| Where | What moves | Why |
| --- | --- | --- |
| Tab rail | The active light glides to the clicked tab (`clip-path`, 320ms) | Continuity: you see where you went |
| Section row | The underline glides between Tasks, Goals, Timeline | Same |
| Page change | The page's blocks fade in, 30ms apart (opacity only, so fixed children stay fixed) | Arrival, once per navigation |
| Open-work bar | The bar draws in from the left (a clip-path reveal); so do progress bars and the drop line | The moment: the work, drawn |
| Counts | A changed count slides its new figure in, never on first paint | A number changed, look |
| Board cards | Hover: the shadow deepens; Edit, Resume and ⋯ appear (fine pointers) | It can be picked up |
| Peek | Slides in from the right edge (side) or rises (center) | Where it came from |
| Status notices | Rise from the bottom with a short settle | Something happened |
| Menus, popovers | Grow from their anchor (kept) | |
| Skeletons | A slow sheen replaces the pulse | Loading, without blinking |
| Rows | New rows fade in where they land (`@starting-style`) | Something arrived |
| Disclosures | Open and close on their height (`::details-content`) | Where the content went |
| Ticks | A box a person ticks pops once | It took |
| Segmented controls | The raised segment glides like the tab light | Continuity |

Reduced motion: every transition and animation ends at once (the global rule in globals.css); the
tab light jumps, the bar is drawn, nothing rises. Content is visible with no script and no
animation, since each entrance is a CSS animation from a visible end state.

## Checks

`pnpm check`, `pnpm build`, the Playwright suite (axe waits for animations to settle), and
before/after screenshots at 1440x900 and 390x844 in light and dark. Three polish passes, each
reviewed by a fresh critic subagent working only from the screenshots and the diff.

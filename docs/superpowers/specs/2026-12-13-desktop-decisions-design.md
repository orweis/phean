# Quick Decisions on the desktop, and clearer requests: design

Date: 2026-12-13. Written against `main` at 2fb7262.

## The ask

Or, 2026-12-13: "A quick decisions screen for *desktop* (using the larger screen room), making it easier to decide with context right in front (without having to, or very little need to switch screens). Part of the new design would be to improve the skills of how agents report and request decisions: with clearer titles, clearer briefs, and more easy to navigate full context."

Two parts, which depend on each other: the screen can only show a clear title and a summary if agents send them, and agents only need to send them if a screen shows them.

## Where things stand

- **Quick Decisions** (`/w/[slug]/decisions/quick`) is built for a phone: one card at a time in a `max-w-xl` column. The card shows the asker, the question, three clamped lines of `context`, file chips and links. Everything else is a separate screen: `?view=context` (tabs for Context, Files, Links) and `?view=file` (one file). On a 1440px monitor the person sees a narrow card in a sea of empty space, and reads context by leaving the card.
- **The Decisions page** is a list of rows. Each row repeats the task title, the question, and the whole `context` as plain text.
- **A request** (`InputRequest`, JSONB on `tasks`) has `question` (up to 1,000 characters) and `context` (up to 5,000, rendered as plain text with line breaks). There is no short name for it: lists fall back to the task title, which names the work ("Chase Globex invoices"), not the call ("Globex #4471: discount or escalate?"). There is no summary that is guaranteed short: agents put one line or five paragraphs in `context`, and the card shows the first three lines of whichever it is.

## Part 1: what a request carries

Two new optional fields on `request_input`, stored on `InputRequest` (JSONB, so no migration; old rows simply lack them):

| Field | Limit | What it is | Shown |
| --- | --- | --- | --- |
| `title` | 80 chars | A headline naming the call: the subject and the choice. "Globex #4471: 5% discount or escalate", "Courier for the signed contracts". Not a sentence, not the task title. | The queue list on the desktop, over the question on the card and on the Decisions page, the context pane's heading. |
| `summary` | 400 chars | One to three sentences a person reads before answering: what happened, what the agent recommends, and why. Everything needed to answer in most cases. | In full, under the question, on the card (phone and desktop) and on the Decisions page. Never clamped. |

`question` stays as it is: the one concrete question. `context` becomes the **full context**, and is now Markdown:

- Rendered with `MarkdownView` (GitHub-flavoured, no raw HTML, safe links), so agents can use `##` sections, lists, tables and links.
- Sections the skill recommends, in this order, each optional: `## Situation`, `## Options` (one bullet per option with its consequence), `## Recommendation`, `## Risks`, `## Sources`. The desktop pane turns `##` headings into an outline that jumps to each section.
- Old plain-text contexts keep their line breaks: before rendering, lone line breaks outside code blocks, lists, tables and quotes become hard breaks (`contextMarkdown` in `lib/request-context.ts`, unit tested). So nothing already in the database renders worse than today.

Fallbacks, so old requests and pipelines read well: no `title` shows the task title (as today); no `summary` shows the first paragraph of `context`, clamped to three lines (as today). Pipeline person stops ask through `requestInput` without a title or brief, and get these fallbacks; their run and stop line already names them.

The answer payloads agents get back (`collect_answers`, `get_task`) carry the request as stored, so `title` and `summary` come back to them with no extra work. The push payload and the native apps' contracts are left alone in this change (a later, additive change can let a notification lead with `title`).

**Why not more fields.** Per-option consequences (`optionNotes`) were considered: they belong in `## Options` for now, which the pane shows beside the answers. If agents use that section consistently, a structured field can follow.

## Part 2: the desktop screen

Same route, same URL state, same answers, snoozes, undo and keys as the phone. From the `lg` breakpoint (1024px) up, the screen becomes three panes that fill the window, each scrolling on its own:

```
┌────────────────┬──────────────────────────┬─────────────────────────────────────┐
│ ✕ Quick Decisions          3 of 7 ▬▬▬▬▬▬▬ │                                     │
├────────────────┼──────────────────────────┼─────────────────────────────────────┤
│ QUEUE          │  (card)                  │  FULL CONTEXT                       │
│ ▌Globex #4471: │  Billing bot · 2h ago    │  Globex #4471: 5% or escalate       │
│   5% or escal… │  GLOBEX #4471: 5% OR ... │  On this page: Situation · Options  │
│   Billing · 2h │  Offer Globex 5% to      │  · Recommendation · Files (2) ·     │
│ Courier for t… │  settle, or escalate?    │  Links (3)                          │
│   Ops · 5h     │  They paid on time for…  │                                     │
│ Launch email … │  (brief, in full)        │  ## Situation                       │
│   ◆ Pipeline   │                          │  …                                  │
│ …              │  [Offer 5% · Recommended]│  ## Options                         │
│                │  [Escalate to their CFO] │  …                                  │
│                │  [Write another answer]  │  Files: Draft reply.md  →(opens     │
│                │  [Snooze] [Send …]       │  here, in the pane)                 │
└────────────────┴──────────────────────────┴─────────────────────────────────────┘
```

1. **Queue** (left, 15rem): every waiting request in queue order (`quickOrder`, so pipelines first, then longest waiting). Each row: the title (two lines at most), the asker and age, a Pipeline mark, a snoozed mark. The one on screen is marked with `data-selected` and `aria-current`. Clicking a row shows it (`?request=`, replaced, so Back is not flooded); `J`/`K` move down and up, as on the Decisions page. An answered or snoozed request leaves the list as the card leaves today.
2. **Decision** (middle, 20 to 28rem): today's card, unchanged in behaviour (it still swipes with a mouse, and → / ← / 1-9 / S still work), with the title over the question and the summary in full under it. The file chips, links and "Read full context" are hidden here at `lg`, because the third pane shows them. The bar under it keeps Snooze and Send; its Context button is hidden at `lg`.
3. **Full context** (right, the rest): the title, an outline ("On this page") linking to each `##` section, Files and Links; then the context as Markdown, a pipeline's "what each answer leads to", the files as a list, the links, and the task the request is on. A file opens **inside the pane** (`?request=…&file=…`): its title, kind, Download, and the file drawn as the document page draws it, with "Back to context" (and `Esc`). `C` moves focus to the pane.

Below `lg` nothing changes: the phone card, and the context and file screens. The phone's context screen also gets the summary, the Markdown rendering and the outline, because the same component draws it.

Rules from AGENTS.md this keeps: one layout that responds to width, not a desktop fork (the native desktop app gets it with no change); selection marked with `data-selected` and `aria-current`; no key bound while typing; the `?` legend lists the new keys; tokens only; the 375px checks still pass because the phone layout is untouched.

### The Decisions page

Each row leads with the request's title (falling back to the task title as today, still linking to the task), shows the summary under the question, and puts a long context in a "Full context" disclosure rendered as Markdown. When there is no brief, the context shows as today, now through Markdown.

## Part 3: what agents are taught

- **`request_input`** (`AskInput`): `title` and `summary` with descriptions written for the agent; `context` described as Markdown full context with the recommended sections.
- **Server guidance** ("Asking the human" in `guidance.ts`): one line on title, question, brief and context, in that order.
- **`phean-decisions` skill**: section 2 becomes "Write the request: title, question, brief, full context", with what makes a good title (subject + the call, under 80 characters, no "Decision needed:"), a summary (what happened, your recommendation and why, under 400 characters, readable without anything else), and a full-context template with the five sections; a table of weak and strong titles; the example request gains `title`, `summary` and a sectioned `context`. A "Reporting a decision" note: when you report what was decided, quote the title and link the request.
- **`phean-comms` skill**: a decision from a message gets a title naming the sender and the ask ("Dana (Globex): extend the trial?"), a summary quoting the line that asks, and the message as a `source` link.
- **Docs** (`content/docs/decisions.md`): the new fields, and Quick Decisions on a wide screen.

## Analytics

- `decision_ask` gains `with_title` and `with_summary` (booleans), to see whether agents adopt them.
- `quick_queue_select` (`via`: `click` or `keyboard`) when a person picks a request from the desktop queue.
- `quick_context_open` and `quick_file_open` stay; the pane's file preview counts as `quick_file_open`.

## Not in this change

The push payload and native contracts, a structured `optionNotes`, reordering the queue by anything but its current order, and resizable panes.

## After review (supersedes the sections above where they differ)

A sub-agent reviewed this design against the code and AGENTS.md before any code was written. What changed:

1. **`brief` is `summary`.** `request_input` already takes `session.brief` ("where things stand"), and `LIMITS.brief` and the agent-brief memory use the word too. Documents call the same idea `summary`. The limits are `LIMITS.requestTitle` (80, with the skill advising under 60 so it fits two lines of the queue) and `LIMITS.requestSummary` (400).
2. **Answers carry the title.** `collect_answers` and `wait_for_answers` return a hand-built `CollectedAnswer`, so `title` is added to it (additive), and the skill's "quote the title when you report" works.
3. **Markdown only where it was written as Markdown.** Rendering old plain text or a pipeline's text (which embeds free-text failure reasons and earlier stops' notes) as Markdown could turn indented lines into code blocks and `#` into headings. So a request stores `format: "markdown"` when an agent asks through `request_input` from now on; old rows and the pipeline engine's requests have none and render as plain text exactly as today. In a Markdown context lone line breaks still become hard breaks, so agents that write plain text lose nothing.
4. **Pipelines get a title.** The engine passes `title` (the stop's name and the run's label), so their queue rows don't read as a bare subtask title.
5. **The summary fallback** is the first paragraph that is not a heading, with Markdown marks stripped.
6. **One tree, the same URLs.** Nothing renders twice. The full-context pane *is* the phone's context screen (`ContextView`): below `lg` it is the full screen it is today when `view` is `context` or `file`; from `lg` it is the right column, always shown, with its back link, repeated question and answer dock hidden. `view=file` opens the file in that pane. `C` still goes to `view=context`, which at `lg` moves focus to the pane. The card column is hidden below `lg` when the view is not the card.
7. **Selection stays on the client.** Picking a row or pressing `J`/`K` updates `?request=` with `history.replaceState` (which Next integrates with `useSearchParams`), so it does not re-run the page's server reads. The view, tab and file are read from the URL on the client too, so a stale server prop never shows the wrong view.
8. **Answering moves on to the next one in line**, not back to the top of the queue, when a request was picked.
9. **Layout.** Two columns at `lg` (the card, and the context taking the rest), and the queue rail from `xl` (1280px). Below `xl` the queue is still reachable with `J`/`K` and the count. The whole grid caps at 100rem and the context at a readable measure, for very wide screens.
10. **No mouse swipes on wide screens.** At `lg` and up with a fine pointer, a mouse drag on the card selects text and never answers; the arrow keys and buttons do. Touch still swipes.
11. **Mermaid stays off in request contexts.** `MarkdownView` takes `diagrams={false}`, so a request's context never loads the diagram library; heading anchors take a per-request prefix and are deduplicated.
12. **The Decisions page shows the whole context**, as today (through Markdown when it is Markdown), with the title and summary added. No `<details>` disclosure, because the page's keys stop inside an open one.
13. **Comms.** A decision from a message gets a title naming the sender and the ask and a summary that **paraphrases** the message (never quotes it: requests are seen by every member, and the account may be private or summary-only), and is linked to the message with `messageId` on capture or `link_message`. `title` and `summary` stay out of the activity log's event data.
14. **Analytics.** `quick_queue_select` counts clicks only (keys already count through `keyboard_shortcut`). The pane's file preview fires `quick_file_open` as today because it uses `view=file`.
15. **Also updated:** DESIGN.md's Quick Decisions section, the `?` legend (J/K, C, Esc), the keys line in the docs, and the seed data, so demos and read-only tests show titles, summaries and sections.
16. **Guidance.** Sections are optional for short asks, and `## Recommendation` is dropped (it repeats the summary and `recommended`): `## Situation`, `## Options`, `## Risks`, `## Sources`. Longer than 5,000 characters goes in a document. The example's question carries only the question, its facts move to the summary. Tests assert the guidance names title and summary, the skill quotes the limits, and the example sets both.

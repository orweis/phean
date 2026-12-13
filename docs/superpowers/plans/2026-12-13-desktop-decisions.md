# Quick Decisions on the desktop: plan

Design: [../specs/2026-12-13-desktop-decisions-design.md](../specs/2026-12-13-desktop-decisions-design.md). One pull request; each step keeps `pnpm check` green.

## 1. The request's new fields

- `LIMITS.requestTitle = 80`, `LIMITS.requestSummary = 400` in `lib/domain.ts`.
- `InputRequest.title?` and `InputRequest.brief?` in `lib/agent-sessions.ts`.
- `AskInput.title` and `AskInput.brief` (optional, trimmed; empty means absent) and a new `context` description in `server/domain/schemas.ts`.
- `requestInput` stores them only when given; `decision_ask` gets `with_title`, `with_summary` (`lib/analytics.ts`, `docs/ANALYTICS.md`).
- Tests: `tests/` case that `request_input` stores and returns `title` and `summary`, and refuses ones over the limits.

## 2. Context as Markdown, with an outline

- `lib/request-context.ts` (client-safe, unit tested in `tests/request-context.test.ts`):
  - `contextMarkdown(text)`: lone line breaks become hard breaks, except inside fenced code, and around list items, table rows, quotes and headings.
  - `contextOutline(text)`: the `##` headings, with ids from `headingId` under a prefix.
  - `requestTitle(request, taskTitle)` and `requestSummary(request)`: the fallbacks.
- `MarkdownView` gains an optional `anchorPrefix`, giving shifted headings ids (`${prefix}${headingId(text)}`) for the outline to link to.
- `components/request-context.tsx`: `ContextBody` (Markdown through `contextMarkdown`), `ContextOutline` (jump links).

## 3. The desktop screen

- `components/quick-decisions/queue-list.tsx`: the queue pane (links with `replace`, `scroll={false}`, `data-selected`, `aria-current`).
- `components/quick-decisions/context-pane.tsx`: the full-context pane, with the inline file preview.
- `quick-decisions.tsx`: three-pane grid from `lg`, list and pane `hidden lg:flex`; `J`/`K` (next and previous in queue order), `C` focuses the pane at `lg`, `Esc` closes a pane file; `quick_queue_select`.
- `quick-card.tsx`: title over the question, brief in full; chips, links and Read full context `lg:hidden`. Bar's Context button `lg:hidden`.
- `context-view.tsx` (phone): brief, Markdown context and outline.
- Quick page (`decisions/quick/page.tsx`): load the file whenever `?file=` names a file of the named request, whatever the view.
- `keyboard-shortcuts.tsx`: J/K rows for Quick Decisions, and C's new meaning.
- `open-questions.tsx` (Decisions page): title, brief, Markdown context in a disclosure when there is a summary.

## 4. What agents are taught

- `server/mcp/guidance.ts` "Asking the human".
- `skills/phean-decisions/SKILL.md`: write-the-request section, title table, context template, example with `title`, `summary`.
- `skills/phean-comms/SKILL.md`: decisions from messages.
- `content/docs/decisions.md`: fields, wide-screen layout.
- `tests/skills.test.ts`: checks the example (already parses `AskInput`) and that the skill and guidance name `title` and `summary` (already, through `AskInput.shape`).

## 5. Tests and checks

- Unit: `tests/request-context.test.ts`; request fields in the tasks/MCP tests.
- e2e: `e2e/quick-decisions.spec.ts` gains "on a wide screen": the queue lists titles, J/K and clicks move the selection, the summary shows in full, the pane's outline jumps to a section, a file opens in the pane and Esc closes it, an answer from the middle pane moves to the next request. Axe and cut-off checks at 1440px.
- `pnpm check`, `pnpm build`, `pnpm test:e2e` (quick decisions, decisions and quality specs at least).

## After review

The design's "After review" section changes this plan: `summary` for `brief`; `format: "markdown"` on new agent requests; the engine's pipeline title; `CollectedAnswer.title`; one tree with `ContextView` as the pane; client-side selection with `history.replaceState`; rail from `xl`; mouse swipes off at `lg`; `diagrams={false}`; DESIGN.md, legend, docs and seed data.

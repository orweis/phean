# The Overview, led by the fleet

Asked for on 2026-12-31: build the homepage's "The whole fleet, on one page." board for real, put it on top of the Overview, and rework the whole Overview around it.

## What a person comes for

A few visits a day, a minute or two each. In order:

1. Who needs me, and what do they ask? 2. Is anyone stuck, quiet, out of access or out of plan? 3. What is late? 4. What moves next, and which goals does it serve?

Today the page answers 1, then leaves 2 to a workload chart at the bottom of the side column (bars for "holding" and "done" say how busy an agent was, never what it does, whether it may go on, or whether its plan lasts). It is 3,450px tall on a laptop and 6,600px on a phone; the side column ends halfway; a held task is drawn up to four times (Late, On the line, Next actions, Handoffs).

## The page

Desktop, top to bottom:

1. **Header.** Workspace name; under it the status sentence, in view rather than behind the (?), and only what needs a person or slipped (questions, approvals, bookings, late). How much is open is On the line's to say.
2. **The fleet** (new, full width). A heading with its count ("The fleet · 23 agents, 2 need you"), then a table, one row an agent.
3. Two columns, 2:1.
   - Main: **Waiting on you** (questions, goals to approve), bookings, **On the line** (the flow bar and the late / due / done figures become its top, then the timetable), **Up next** when nothing waits (tasks ready to start that no agent holds, asks about or is passing on, filtered in the query so a busy fleet never empties the list; empty reads "Nothing to start right now").
   - Side: **Late**, **Handoffs**, **Up next** while something waits, **Goals**, **Activity**. Goals move here, still the tree with its status bars, so the columns end together.

Gone: the Today strip as a band of its own, the Agents workload card, the "Agents active" figure.

Phone: header, fleet (three rows at most, whatever their state, then "Show all 23 agents, 7 more need you"; the plan bar only where the plan is a worry), Waiting on you, bookings, Late, Handoffs, Up next, On the line (three tracks), Goals, Activity.

## The fleet board

| Column | What it says | From |
| --- | --- | --- |
| Agent | Name in the display face; the app it runs in with its maker's mark; "sub-agent of X" or "runs 3 sub-agents" | the OAuth client's name, else the app of its session on the task, else how it connects |
| Working on | State (dot and word) and when it was seen, or when it asked; then one line of work, linked | see States |
| Access | Level; "for 12 more days", "no end date", "ended yesterday" | `level`, `accessEndsAt` |
| Plan | The state word, the percent, a bar, the limit it is about, how old the report is, and when it renews if it is a worry | see Plan |

**States**, the most urgent that holds:

| State | When | Line | Way on |
| --- | --- | --- | --- |
| Needs you | it asked something | "Asks: " and the request's title, else its question, on one line; "and 2 more" | **Answer**, to that request below when it is rendered there, else on Decisions; **View question** for someone who may not answer |
| Access ended | its access lapsed | what it still holds | **Extend**, in the Access column beside the date it changes, by the Agents page's own rule (`canExtend`); a sub-agent names its parent |
| Approver left | who approved it left | what it still holds | **Connect again**, for those who may connect agents |
| Gone quiet | holds work, not seen for 24 hours | the task, linked | the task |
| Working | holds work, seen within 24 hours | the task it moved last, linked; "and 2 more" to its tasks | the task |
| Not started | has never called Phean and holds nothing | "Has not called Phean yet." | its setup on the Agents page |
| Free | holds nothing | "Finished “X”", else what it is for | none |

Rows sort by that order, a spent plan right after Gone quiet, then by last seen. A late task carries "Late" in red. The ember dot, tint and tinted button are Needs you's alone; access and quiet trouble take an icon and `wait-ink` words. A second problem never hides: access that ended, or ends within three days, is in `wait-ink` in its own column, as a plan in trouble is in its.

**Plan.** One selector in `lib/usage.ts`, which `allowanceOf` uses too, so the board and the queues agree: of the agent's plans, the one with most left; of its general limits (never one model's), the one in the worst state, then the tightest, that still stands. The age of the report is always there; when it renews, when the plan is a worry. No report, or one too old to trust, reads "Not reported" or "Out of date" without a bar; a limit past its reset reads "Renewed", without its old percentage. Phean never estimates.

**Sub-agents** get a row only when they hold work or need a person; the rest are counted on their parent, so an agent with hundreds stays one row.
**Many agents:** six rows (three on a phone), so Waiting on you stays on a laptop's first screen; then "Show all 23 agents: 1 more needs you, 3 more in trouble" (trouble: access ended, approver left, gone quiet, plan spent; "on extra usage" is counted apart), counted for each width, and "Show fewer" once open. `?fleet=all` is a link, so it survives the 15-second refresh.
**Left out:** revoked agents, and ones whose access ended over a week ago and hold nothing.
**No agents:** the board is the invitation to connect one, with the existing illustration. **Read-only viewers** see the board without Answer or Extend.

Service: `getFleet` in `server/domain/fleet.ts` (`workspace:read`, tenant-scoped); the rules (state, order, folding, plan) are pure functions in `lib/fleet.ts` with unit tests. The board is a real `<table>` with a caption and row headers; every control names its agent.

## Look

The homepage's board in the app's own tokens: `surface` with the larger radius (`rounded-xl`), hairline rows, names in Bricolage, ember wash on rows that need a person, violet bars that turn ember when a plan runs out early. It is the page's one large object: everything under it is a normal card. The two agents peek over its top edge from 1280px, large enough to be characters, clear of the header's buttons and hidden from assistive technology; this is the one place in the app where the crew sits on a working surface, and DESIGN.md will say so.

Motion: bars reveal once (the existing `reveal-x`), nothing else.

## Checks

Unit tests for the rules; service tests (states, isolation); e2e for the board, folding, Answer landing on its request, phone order; axe in both appearances and all themes; docs/UX.md, DESIGN.md and analytics (`fleet_open`) kept in step.

## Critics on the plan

Round 1: plan 7, design 6.5. Round 2: plan 8.5, design 8. Every finding of both is in the text above.

## Critics on the build

Scored out of 10 on clarity, craft, faithfulness to the homepage board, phone and code. Round 1: 7.9 (the crew covered the sentence on small laptops, an asker whose approver had left looked fine, "Free" was untrue of an agent that never called). Round 2: 8.5 (Up next filtered after its limit, the columns ended far apart). Round 3: 8.7.

# Simplify the workspace navigation

Status: preview for review (not merged). Asked for by Or: bundle tasks with goals, bundle memory with documents, put more focus on decisions, simplify the tasks interface, and declutter.

Design method: the UX skills of [wondelai/skills](https://github.com/wondelai/skills), chiefly `ux-heuristics` (Krug's trunk test, "too many choices", one term per concept, Nielsen's minimalist design), `steve-jobs-design-review` (subtract until one more cut breaks it; one primary action) and `refactoring-ui` (hierarchy by de-emphasis, not by adding).

## What was wrong

- Twelve tabs on one rail (Overview, Decisions, Messages, Tasks, Goals, Timeline, Pipelines, Memory, Documents, Search, Agents, Members). On a laptop the rail is a wall of equal-weight chips; on a phone most of it is off screen. Krug's "7 ± 2" is broken by half again.
- Related pages read as unrelated: Goals, Tasks and Timeline are three views of the same work; Memory and Documents are both what agents know.
- The same number twice: Overview and Decisions both carried "waiting on you", in the same ember.
- Search and Members took rail slots, though search already lives in the header and Members is an occasional admin page.
- The Tasks toolbar showed up to six controls at once (layout, goal, status, handoff, rows, Edit lanes).

## The new shape

Six sections on the rail, each a plain word:

| Section | Pages (second row) | Count |
|---|---|---|
| Overview | | |
| Decisions | | waiting on you (ember) |
| Work | Tasks · Goals · Timeline | inbox (neutral) |
| Messages | | needs you (ember) |
| Knowledge | Documents · Memory | |
| Agents | Agents · Pipelines | |

- A section of more than one page shows its pages on a quieter second row (smaller text, an underline for "you are here") only while it is open, so the trunk test holds: the rail says which section, the row says which page, the h1 matches the row.
- A section's tab opens its first page. URLs do not change, so links, bookmarks, MCP permalinks and search all keep working.
- **Decide**: while anything waits on the person, an ember button at the rail's end opens Quick Decisions from every page. It is the one primary action in the chrome. `quick_decisions_open` gets `from: "rail"`.
- Search leaves the rail: the header box on wide screens, a search icon on phones (the `/` shortcut is unchanged). Members moves into the workspace menu beside Settings.
- Each count appears once.

## Tasks

- The toolbar is the layout switcher and the goal filter. Status (outside the board), Handoff, the board's People/Agents rows and Edit lanes move behind one **Filters** button, whose badge counts the filters in force, so a narrowed list never passes for all of it.
- The layout descriptions behind the (?) are cut to one short sentence each.

## Not in this change

- No route, schema or MCP change. Search still offers every page by name (with "work", "knowledge" and "library" as synonyms).
- Remembering the last page opened inside a section, and a combined Goals-with-tasks page, are possible follow-ups once the shape is approved.

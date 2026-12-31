# Projects and Timeline inside Tasks, and the new names

Asked by Or, 2026-12-31: Goals become Projects and move into Tasks, with better project editing and filtering there; Queues become Goals, with the target icon; the Timeline becomes a view of Tasks; Openings become Meeting Scheduling. Keep the Tasks screen simple.

## Names

People and agents see the new names. Tables, columns, ids (`g_` a project, `sq_` a goal, `op_` a scheduling page), events, services and code folders keep the old ones: `docs/ARCHITECTURE.md`, "Names". MCP translates at its edge (`src/server/mcp/names.ts`), and calls in the old names keep working with a note.

## The rail

Work holds three pages: **Tasks**, **Goals** (target icon), **Meeting Scheduling**. Projects and Timeline are found inside Tasks, and by name in search.

## The Tasks page

One toolbar row, unchanged in shape: the view switch, the project filter, Filters.

1. **Views**: Board, Table, Projects, Timeline, Calendar, Map. Each has its URL (`?view=`), and the project, agent and handover filters carry between them. Projects lists them all, so it applies no filter (it stays in the URL for the way back), and shows Open, Achieved, Abandoned, All where the filter sits.
2. **Project filter** (`?project=`): a capsule that opens a list of links, not a native select: All projects, No project (so unfiled work can be found), then each open project as a tree with its status mark and open tasks. A search box appears past seven projects or once one is finished, and finds finished ones too. Counts are open tasks, sub-projects included, and add up to the total beside All projects. Arrow keys move, Enter picks.
3. **Project bar**: only while a project is picked. One line over the tasks: status, name, late, progress, Edit, a ⋯ menu of status changes, and ✕ to show every project again. It is how a project is edited without leaving the board.
4. **Projects view**: the same line per project, as a tree, each opening onto its tasks. Approve sits beside Proposed. The last line leads to tasks in no project. New project replaces Add manually here.
5. **Timeline view**: the flow chart with its 14, 30 or 90 day switch, then the timetable. It follows the project, agent and handover filters.

Editing opens a panel in place (title, description, parent). A status change is one click with Undo, never a dialog.

## Left out on purpose

- No new filters, saved views or grouping: the asks are met without them.
- No status filter on the timeline: it draws the statuses themselves.
- No project dates: projects have none.

## Old addresses

`/goals/g_…`, `/timeline`, `/queues…` and `/openings…` redirect (`next.config.ts`), as do `/docs/queues` and `/docs/openings`. `?goal=` is still read as `?project=`. Public booking pages keep `/book/…`.

## Critic rounds

Five rounds, each by a fresh Fable agent given the screenshots, this document and the code, aiming above 8.5. The aim was not reached.

| Round | Score | What changed after it |
| --- | --- | --- |
| 1 | 7.7 | A project's open tasks count its sub-projects everywhere; "4 of 8 done" replaces a percentage and a fraction; names wrap on a phone |
| 2 | 7.8 | ✕ on the project bar; the project is remembered through the Projects view; the row's toggle just says Tasks |
| 3 | 7.8 | The timeline's sentence leads with its window and tells archived tasks apart; the filter's total adds up; finished projects can be found in any workspace |
| 4 | 8.1 | Tasks finished before the window are named; no keyboard over the filter on a phone; a colour's name on hover |
| 5 | 8.0 | A blank title says why in the form's own words; a colour key and descriptions in the Projects view; one fewer way to open a project. Not scored again |

Left as they are: **Achieved** as a project's status (agents set and read the same word), the name in both the filter and the bar (rounds 3 and 4 asked for opposite things), and the native select for a project's parent.

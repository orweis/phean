# Phean - UX Design

Phean has two surfaces, each built for one side of the work:

- **The conversation.** Agents connect over MCP, and people talk to their agents. The agent captures, triages, executes, and reports. Visual answers arrive as Mermaid diagrams in chat.
- **The web app.** People sign in to see status per workspace, approve or reject projects, step in on tasks, manage agents, and invite teammates. It refreshes itself while open, so agent work shows up without reloading.

The two meet in one shared ledger per workspace. Anything an agent does appears in the web app within seconds, and anything a person decides in the web app is what agents see next.

## Design principles

1. **Agents do the labor, people make the decisions.** Agents propose projects; only a person can approve, complete, or abandon one. This is enforced on the server, not just in the guidance, and the web app is where the decision happens.
2. **One ledger, many agents.** Several agents work in the same workspace. They coordinate through Phean (claims, duplicate detection, the activity log, shared memory) instead of through the human.
3. **Show, then tell.** Status answers lead with a picture (a diagram in chat, the timetable and flow bars in the web app), then a short read, then one suggested next step.
4. **Zero data entry for people.** People state intent ("track that audit thread"); agents structure it. The web forms exist for corrections and quick additions, not as the main way work gets in, so manual entry is always a quiet ghost button (see [Manual entry](#manual-entry)).
5. **Every hand-off is a link, both ways.** Agents return deep links (`reviewUrl` from `create_project`, `dashboardUrl` from `whoami` and `get_status_summary`, `questionsUrl` from `request_input`) so a person can go straight from the chat to the decision. In the other direction, agents leave their session on the tasks they work on, so a person can go from Phean straight back into the conversation (see [Resuming with an agent](#resuming-with-an-agent)).
6. **Read-only means read-only.** Platform admins see every workspace with a banner that says so, and the controls they cannot use are not rendered.

## The loops

```mermaid
flowchart LR
    Sync[0 Sync up] --> Intake[1 Intake]
    Intake --> Triage[2 Triage]
    Triage --> Approve["3 Approve (web app)"]
    Approve --> Execute[4 Execute]
    Execute -->|needs a person| Ask["Ask (web app or chat)"]
    Ask -->|answered| Execute
    Execute --> Review[5 Review]
    Review -->|new work discovered| Intake
    Memory[(Shared memory)] -.-> Intake
    Memory -.-> Triage
    Memory -.-> Execute
```

### Loop 0: Sync up

**Trigger:** the start of every agent session, via the `sync_up` prompt.

**Flow:** `whoami` (identity, workspace, permissions, dashboard link), then `get_activity` to see what other agents and people did, then `list_tasks` with `claimed="mine"` to decide whether to continue or release held work (calling `link_session` on what it continues, so the task points at the new session), then answers to its questions (`task.input_answered` events, or the answer appended to the task), then `get_status_summary` for questions waiting on people, pending approvals, and overdue tasks.

> **Agent:** Since yesterday: Calendar planner captured 4 tasks and finished "Book auditor call"; you approved **Close Q3 books**. I still hold "Send contract redlines" and will finish it now. 1 project is waiting for your approval: [Board pack sent](https://phean.example/w/acme/goals/...).

### Loop 1: Intake

**Trigger:** "sweep my email and Slack", or the `scan_sources` prompt.

**Flow:** the agent sweeps its own connectors (Phean has none), searches Phean before capturing, then records everything in one `capture_tasks` call with `source` and a stable `sourceRef`. Phean skips anything any agent in the workspace already captured from the same source and reference, and reports those as duplicates. New tasks land in the **inbox**.

> **Human:** Morning sweep, please.
> **Agent:** Scanned 14 email threads and 3 Slack channels. Captured 6 tasks, 2 urgent (contract redlines due Thursday, incident follow-up). 1 was already captured by Calendar planner, so I skipped it. Want to triage?

### Loop 2: Triage

**Trigger:** the inbox is non-empty, or the `triage_inbox` prompt.

**Flow:** the agent groups inbox tasks under existing projects, drafts new projects where nothing fits, and asks for approval of the whole proposal in one question. On "yes" it files tasks with `assign_tasks_to_project` (which also moves them to **to do**), sets priority and due dates with `update_task`, and calls `create_project` for new projects. Those projects start as **proposed**, and the agent shares their review links.

> **Agent:** 6 inbox items: 3 fit **Close Q3 books**, 2 need a new project **Website relaunch**, 1 looks like a newsletter. OK to file them and propose the relaunch project?
> **Human:** Yes, and make the relaunch high priority.
> **Agent:** Filed 5 tasks and dropped the newsletter. **Website relaunch** is proposed; approve it here: [review](https://phean.example/w/acme/goals/...).

### Loop 3: Approve (web app)

**Trigger:** a proposed project. The overview shows it in an amber card right under the fleet, the Decisions tab carries the count, and the workspaces table highlights it in amber.

**Flow:** a person clicks **Approve** or **Reject** in the card, or opens the project for context first (its tasks, memories, and the agent that proposed it). Approved projects join the project tree with their progress; rejected ones become **abandoned**. Agents that try to approve a project get a clear refusal that tells them to ask a person.

Project decisions available in the web app:

| From | Decisions |
| --- | --- |
| Proposed | Approve, Reject |
| Active | Mark completed, Abandon (asks for confirmation) |
| Completed | Reopen |
| Abandoned | Reopen |

### Loop 4: Execute

**Trigger:** "what should I do next?", "handle what you can", or the `daily_review` prompt.

**Flow:** `suggest_next_actions` ranks open tasks by priority, then due date, then age, and skips tasks other agents hold. The agent calls `claim_task` before starting (which moves the task to **in progress**), does the work with its own tools, and calls `complete_task` with a one or two sentence note. If another agent got there first, the claim fails with that agent's name and the agent picks something else. Work it cannot finish goes back with `release_task`.

> **Human:** Handle what you can.
> **Agent:** Took 3: drafted the redlines reply (in your drafts), booked the auditor call for Tuesday 10:00, filed the incident report. "Prepare board pack" is claimed by Calendar planner, so I left it. 2 need you: sign the contract and approve the relaunch budget.

### Resuming with an agent

**Trigger:** an agent needs something only a person has (a decision, a figure, a login), or a person wants to pick up where an agent left off.

**Flow:** the agent passes its **session** when it claims a task (`claim_task` with `session`), or later with `link_session`. A session is how a person gets back to that agent:

| Field | Example | Shown as |
| --- | --- | --- |
| `url` | `https://claude.ai/chat/…`, `cursor://…`, a Slack message link | **Resume in Claude**, one click. Web links open in a new tab; app links open their app. |
| `sessionId`, `messageId` | `4f1c9e2a-…`, `1730812345.000200` | Ids with copy buttons |
| `command` | `claude --resume 4f1c9e2a-…` | A command with a copy button |
| `app`, `brief` | `Claude Code`, "Screened 12 of 20; four look strong." | Where the agent runs and where it stopped |

A link is best, and at least one of the link, the session id, or the command is required. Links are limited to `https`, `http`, and the app schemes of known agent and chat clients (`cursor`, `vscode`, `vscode-insiders`, `windsurf`, `zed`, `claude`, `slack`, `msteams`), so a session can never carry a script. Each agent keeps one session per task, its latest; a task keeps up to eight agents' sessions, newest first.

When it is blocked, the agent calls `request_input` with one clear question (and its session, if it has not linked one), tells the person in chat, and either waits (`wait_for_answers`, which returns the moment the person answers) or moves on to other work and collects the answer later (`collect_answers`). A request is a **question** (information only the person has) or a **decision** (a choice or sign-off, usually with 2-5 options). Either carries the agent's context and recommendation and **links**: back to the conversation, and to the sources it is about (the email, the Slack thread, the doc). The task now shows as **waiting on you**: an ember badge on its card, the question beneath, and a count on the Overview tab. The overview leads with an **Agent questions waiting on you** card. Each entry names the task, the agent, and when and where it asked, quotes the question, and offers:

- **Resume in Claude** (the agent's app): the fastest answer is in the agent's own conversation, with everything it knows in front of you. When the agent left ids and a command instead of a link, **Resume** opens them with copy buttons.
- **One button per option**, for a decision: one click records that option as the answer.
- **Answer here** (or **Other answer** beside options): a short reply. It is appended to the task's description ("Question from …: … / Answer from …: …"), logged as `task.input_answered`, and queued for the asking agent: a waiting agent wakes with it, and others get it from `collect_answers` at their next sync. Each answer is delivered once.
- **Mark answered**: for questions already answered in the conversation.

The agent closes its own question with `resolve_input` once it can act. Completing or releasing the task, or moving it to any status but in progress, closes it too. Only the agent that asked, or a person, can close a question, and while one agent's question is open no other agent can ask on the same task.

> **Agent:** Globex disputes invoice #4471 and wants 10% off. I've asked in Phean so it's on your overview: offer 5% to settle this week, or escalate to their CFO? Meanwhile I'll chase the other two.
> *(Later, in Phean: **Answer here**, "Offer 5%, and copy their CFO.")*
> **Agent:** Got your answer on the task. Sent the 5% offer with the CFO copied, and closed the question.

### Loop 5: Review

**Trigger:** "where do we stand?", or the overview.

**In chat:** `get_status_summary` plus `visualize` with one of three views:

- **Project tree**: how everything ladders up, with progress rolled up from sub-projects.
- **Kanban**: tasks by status (done shows the most recent).
- **Timeline**: a Gantt chart of due dates.

```mermaid
flowchart TD
    g1["Close Q3 books (active, 60%)"]
    g1 --> g2["Board pack sent (proposed)"]
    g1 --> t1["Send contract redlines - in progress (Inbox sweeper)"]
    g1 --> t2["Book auditor call - done"]
```

**In the web app:** the same information as pictures you can read at a glance: the overview's timetable and flow bars, the board, and the Timeline tab, described below.

### Planning a project

"Plan out the relaunch" calls `plan_project`, which returns the project's sub-projects, tasks, and memories plus a scaffold: definition of done, milestones, dependencies, first actions, and open questions. The agent works through it with the person, then records the result as sub-projects (`create_project` with a parent) and tasks (`capture_tasks` straight into **to do**). The tasks are the plan; nothing is stored elsewhere.

### Memory

Agents call `remember` for durable facts, preferences, and decisions ("the CFO signs anything over $10k", "prefers Tuesday meetings"), optionally linked to a project or task, and `recall` before asking a person something another agent may already know. People see and curate the same memory in the web app.

## Multi-agent etiquette

These rules are in the server instructions every agent receives at connection time, and the server enforces the ones marked *enforced*.

| Rule | How |
| --- | --- |
| Know who you are | `whoami` at the start of each session |
| Catch up before acting | `sync_up`, or `get_activity` with the previous `latestAt` as `since` |
| Do not duplicate | `search` before capturing; identical `source` and `sourceRef` are skipped (*enforced*) |
| Claim before working | `claim_task`; agents cannot change a task another agent holds (*enforced*) |
| Let go cleanly | `release_task` returns the task to **to do** |
| Leave a way back | `claim_task` with `session`, or `link_session`, so a person can resume with you |
| Never stall silently | `request_input`; only the asking agent or a person closes the question (*enforced*) |
| People decide projects | project approval, completion, and abandonment are human-only (*enforced*) |
| Share what you learn | `remember` and `recall` |
| Do not bulk-drop | drop only items a person confirmed by name |

People can always step in: on the board, anyone with write access can release an agent's claim, move a task, or drop it.

## Web app

### Information architecture

```mermaid
flowchart TD
    Home["/ landing"] --> SignIn["/sign-in, /sign-up"]
    SignIn --> Workspaces["/workspaces: status per workspace"]
    Invite["/invite/:id"] --> Workspaces
    Workspaces --> Overview["/w/:slug overview"]
    Overview --- Decisions["/w/:slug/decisions"]
    Overview --- Board["/w/:slug/board"]
    Overview --- Timeline["/w/:slug/board?view=timeline"]
    Overview --- Project["/w/:slug/projects/:id"]
    Project -.->|filtered to the project| Board
    Project -.->|filtered to the project| Timeline
    Overview --- MemoryPage["/w/:slug/memory"]
    Overview --- SearchPage["/w/:slug/search"]
    Overview --- AgentsPage["/w/:slug/agents"]
    Overview --- Members["/w/:slug/members"]
```

Each workspace has a tab rail of five sections: **Overview, Decisions, Work, Knowledge, Agents** (a sixth, Messages, is off while it is reworked: `docs/comms/README.md`). A section of more than one page shows its pages on a quieter second row while it is open: Work holds **Tasks, Goals, Meeting Scheduling**, Knowledge holds **Documents, Memory**, and Agents holds **Agents, Pipelines**; a section's tab opens its first page. Decisions carries the number of things waiting on you (agent questions and decisions, and projects to approve) in ember, and Work a neutral count of the inbox, so what waits is visible from every page, and each number is shown once. While anything waits, a **Decide** button at the rail's end opens Quick Decisions from every page. On phones the rail scrolls sideways and fades at its edge to show there is more. The header has a workspace switcher (with **Members** and **Settings**), search (an icon on phones), and the account menu. A workspace slug the viewer cannot see returns the same 404 as one that does not exist, so slugs do not leak.

### Screens

**Workspaces** (`/workspaces`): the status-per-customer view. Totals sit above the table (workspaces, open tasks, late, agents active). One row per workspace shows its open work as a flow bar by station, then late, due this week, done in the last 7 days, waiting on you (projects to decide and agent questions), agents active in the last 24 hours out of those connected, and last activity. Late counts are red and what waits on you amber; zeros are faded so the rows that need attention stand out. The workspace column stays pinned while the table scrolls sideways on narrow screens. A form below creates a new workspace (the creator becomes its owner). Platform admins see every workspace, marked **Read-only**.

**Overview** (`/w/:slug`): the workspace's name with one sentence under it ("1 agent question awaits your answer, 2 projects await your approval, and 3 tasks are late."), each part leading to its card, then **the fleet**, then the work.

**The fleet** is one row per agent, whoever needs a person first:

- **Agent**: its name, the app it runs in, and whose sub-agent it is or how many more it runs. A sub-agent has its own row only while it holds work or asks something.
- **Working on**: its state, when it was seen, and one line of work. The states, most urgent first: **Needs you** (its question, with **Answer** leading to that request), **Access ended**, **Approver left**, **Gone quiet** (holds work, not seen for 24 hours), **Working**, **Not started** (has never called Phean, with a link to its setup), and **Free** (what it finished last).
- **Access**: Read, Write or Admin, and how long that lasts. **Extend** appears when it ended or ends within three days, for whoever may extend it, and **Connect again** when the person who approved it has left.
- **Plan**: what the agent last reported of its plan's limits: a word, the percent, a bar, the age of the report, and when the limit renews if it is a worry. Phean never estimates: no report reads **Not reported**.

It shows six agents, three on a phone; the link under them counts the rest and says how many of those need you, are in trouble or are on extra usage ("Show all 23 agents: 1 more needs you, 2 more in trouble"). With no agents yet, the fleet is the invitation to **Connect an agent**.

Under it, in order of what needs a person:

1. **Waiting on you** (amber), shown only when something waits: agent questions, longest waiting first, each with **Resume in …**, **Answer here** and **Mark answered** (see [Resuming with an agent](#resuming-with-an-agent)), its longer context folded behind a link; projects to approve, with Approve and Reject in place; and bookings to answer. A few of the first two share one card; more get a card each.
2. **Late** (red), shown only when open tasks are past due, each led by its due date. One already waiting on you points at its request instead of repeating it.
3. **Handoffs**, shown only while work passes between agents and people, yours first.
4. **Up next**: the four most urgent tasks ready to start that no agent holds, asks about or shows in Handoffs, by the ranking agents get from `suggest_next_actions`.
5. **On the line**: open work as one flow bar by station, then late, due this week and done in the last 7 days; below it the timetable of the six most pressing open tasks (late first, then priority, due date, and age), three on a phone, with a link to the full timeline.
6. **Project map**: every active project with its tasks by station, rolled up from sub-projects.
7. **Activity**: people and agents, newest first.

On a desktop what waits and the line form the wide left column, and the rest stands on the right; when nothing waits, Up next moves under the line. On a phone both columns dissolve into one stack in the order above. The header holds **Morning digest** and a quiet **Add manually** button for a task or project.

**Decisions** (`/w/:slug/decisions`): every question and decision agents asked. **Waiting on you** (amber) lists the open ones, longest waiting first, each with its kind, the agent and where it asked, the project, the question, the agent's context, its links, option buttons, **Resume in …**, **Answer here** (**Other answer** beside options) and **Mark answered**. **Answered** lists the settled ones, newest first, with the answer and who gave it, and whether the asking agent has picked it up yet ("Scout has it", or "Waiting for Scout to pick it up"). Requests closed by the agent or by the task moving on are kept too, marked as such. **Bookings waiting on you** lists held scheduling requests, each with a **Booking** badge, for the page's host, owners and admins; they are answered in place, count in the tab's number for those people only, and show on the overview and in the digest.

**Board** (`/w/:slug/board`): a kanban with Inbox, To do, In progress, and Done lanes, each topped with its station colour. Dropped tasks leave the board; they stay findable in search and on the timeline. The board is split into two horizontal rows, aligned across the lanes on wide screens: **People**, for work waiting on a person (an agent's open question, or a task a person captured that no agent holds), and **Agents**, for work an agent holds or captured (`swimlaneOf` in `lib/swimlanes.ts`). Each lane's two cells carry their row's name, a person or bot icon and a count, and a hairline rules Agents off from People; **People and agents / One row** under **Filters** switches the split off, remembered per browser in the `phean-board-rows` cookie; a card moves between rows by itself as its state changes, and dragging moves only its stage. Done shows the latest five and folds the rest of the 20 most recent behind **Show N more**, so it does not outrun the open lanes. It can be filtered to one project and its sub-projects, and **Add manually** in the header files a new task under the filtered project. Each card shows priority, due date, project, source (linked to the original message when the agent recorded a web link), and the agent holding it, plus one next-step button (Accept, Start, Done, Reopen, Restore), Release when it is claimed, and Drop while it is open. People who can write **drag a card to another lane** to move it; dropping it on Done completes it, and the buttons do the same from the keyboard. **Edit** opens a panel to change the title, notes, priority, due date, project and tags. Links agents left (conversation, source, doc) show as chips on the card, the way back to the conversation in violet. A task an agent is waiting on carries a **Waiting on you** (or **Decision for you**) badge, which links to the Decisions page, and the question itself, cut at three lines. **Resume**, a text link at the end of the card's actions, lists every agent's session on the task. Task rows elsewhere (late work, up next, a project's tasks) carry the same badge and **Resume**. Finished work can be **archived**: a done or dropped card's ⋯ menu has **Archive** (with Undo), and the Done lane's archive button clears every done task after a confirmation. Archived tasks leave the board and agents' default `list_tasks`, keep their history, project progress and search, show **Archived** on their own page with **Unarchive**, and come back on their own when they are reopened. Owners and admins can open **Edit lanes** under **Filters** to reach the stages in Settings. The Tasks toolbar is the layout (Board, Table, Projects, Timeline, Calendar, Map) and the project; Status (outside the board) and Handoff sit behind **Filters**, whose trigger counts the filters in force.

**The project filter** (`?project=`, in every layout but Projects): a capsule that opens a list of links: All projects, **No project**, and each open project under its parent with its open tasks (sub-projects counted in). With more than seven projects, or any finished one, it has a search box, which finds finished ones too. While a project is picked, the **project bar** stands over the tasks: its status, name, what is late and how much is done, with **Edit**, a ⋯ menu (Mark completed, Abandon, or Reopen) and an ✕ that shows every project again. Marking one completed or abandoned is one click with Undo.

**Projects** (`/w/:slug/board?view=projects`): a layout of Tasks with one line per project, under its parent, each with the same line as the project bar, opening onto its own tasks from its chevron. A project's name leads to its tasks on the board, and its ⋯ menu to its own page. The project the other layouts are narrowed to is marked "Filtering tasks". Open, Completed, Abandoned and All stand where the project filter is elsewhere, proposed ones carry **Approve**, the last line leads to open tasks in no project, and the header's button is **New project**.

**Timeline** (`/w/:slug/board?view=timeline`): a layout of Tasks, and the deep dive on how work moved, over the last 14, 30, or 90 days, for the whole workspace or one project and its sub-projects. A workspace with less history than the window shows only what it has ("since Oct 12") rather than weeks of empty axis. A sentence sums the window up ("In these 14 days: 9 finished (4 archived since), 2 dropped. 12 still open (3 late), 2 finished earlier."). It follows the project, agent and handoff filters. Below it, **How the work moved** (the cumulative flow) and the **Timetable** of every task, grouped by project.

**Project detail** (`/w/:slug/projects/:id`): a breadcrumb of ancestor projects, the status badge and decision buttons, and links to the board and timeline filtered to the project. A stat strip shows progress as a flow bar by station with the percent done, then open, late, and done in the window. Below: the project's timetable, its tasks (with **Add task**, filed under the project), sub-projects as a project map (with **Add sub-project**), linked memories (with **Add**), and the project's activity. Edit and move controls let a person retitle the project or move it under another one; the parent picker excludes the project's own subtree, projects already at maximum depth, and abandoned projects.

**Memory** (`/w/:slug/memory`): everything agents and people have remembered, filtered by kind (fact, preference, decision, context, note) or text. Each entry shows its kind, tags, linked project, author, and age. A form adds a memory, and Forget asks for confirmation.

**Search** (`/w/:slug/search`): full-text search across projects, tasks, and memory, grouped by type and ranked by relevance. Prefix matching means "audit" finds "auditor".

**Agents** (`/w/:slug/agents`): owners and admins name an agent and issue its token. The token is shown **once**, with a copy button and setup tabs for Cursor, Claude Code, and VS Code that already contain the workspace's MCP URL and the token. The list shows each agent as Active (seen in the last 24 hours), Idle, or Revoked, with its token prefix, when it was last seen, and when it was connected. **Extend** beside an end date opens a dialog that gives the agent more time without signing in again. An agent with more than 20 sub-agents lists the ones at work, with **Show all**. Revoking asks for confirmation and cuts the agent off on its next request; its past work stays attributed to it. A **Webhook** column shows where each agent's webhook points and how it is doing: Delivering, Retrying (with the last error), or Disabled (with why). Owners and admins can **Remove webhook**; revoking an agent disables its webhook too. Revoked agents can be **archived** off the list, one at a time (with Undo) or all at once with **Archive revoked** (confirmed); **Archived (N)** in the card header opens the Archived view, where each can be unarchived. An agent's revoked sub-agents are archived with it.

**Members** (`/w/:slug/members`): members with their roles, an invite form (email and role) that produces a link to send, and pending invitations. Admins manage members and agent tokens; members can do everything else, including approving projects.

**Invitation** (`/invite/:id`): signed-out visitors are sent to sign in or sign up and come back. Accepting requires being signed in with the invited email; a different account sees "Wrong account" with a sign-out option, and an expired or used link says so.

### Diagrams

The web app reads like a railway's graphic timetable: every task is a train, its statuses are the stations it passes (inbox, to do, in progress, done), and a red line marks now. Five diagrams carry that idea from a glance down to the detail, and each one uses the same station colours, so a hue means the same status everywhere.

| Diagram | Answers | Where |
| --- | --- | --- |
| **Flow bar** | How much work sits at each station right now? One stacked bar in the order work flows, with a legend of counts. | Overview (On the line), each workspaces row, each project in the project map, the project page |
| **Timetable** | Where has each task been, and is it stuck or late? | Overview (the six most pressing), Timeline (every task, by project), project page |
| **Cumulative flow** | Is work piling up or draining? A stacked area of each station at the end of every day; a widening band is a queue growing. | Timeline |
| **Project map** | How do projects ladder up, and how far along is each? The project tree with a flow bar per project, rolled up from sub-projects. | Overview, project page (sub-projects) |
| **Agent workload** | Who holds what, and who is finishing? Two bars per agent on one shared scale: holding now and done this week. | Agents |

**Reading the timetable.** One row per task: the title on the left, its track on a shared time axis on the right. The track starts with an open circle on the day the task was captured and changes form as it moves, so state never depends on colour alone:

- **Inbox** and **to do**: a thin dashed line (waiting).
- **In progress**: a thick solid bar (moving).
- **Done**: a filled dot at the arrival day. **Dropped**: a slash, with the title struck through.
- **Due date**: a short tick on the track. Once an open task passes it, the stretch from the due date to now is shaded red and the row reads "Late, due Oct 28".
- **Now**: a red vertical line with a "Now" chip, and the days ahead of it shaded. Date labels near the chip are dropped so the two never collide.

Under each title the row says in words where the task stands ("In progress for 3 days"), when it is due, and which agent holds it. Hovering a track brings it forward and dims the rest. On the Timeline, tracks are grouped under their projects, each heading linking to the project, with unfiled tasks last. On a phone the titles sit above their tracks on an opaque panel so the now line never runs through them. A long flat run on any track is stuck work, which is the first thing the overview's "On the line" card is there to show.

**Small histories.** The timetable fits its axis to the history it has (at least 7 days), and the cumulative flow waits for three days of work before drawing a trend; until then it says "The flow fills in after a few days". The flow also offers **Show the numbers**, a table of the same counts by day for screen readers and anyone who prefers figures.

**In chat** the same questions are answered with Mermaid views from `visualize`: the project tree, the kanban, and a Gantt timeline of due dates.

### Live refresh

Workspace pages and the workspaces table re-render every 15 seconds while the tab is visible, and every change made in the web app refreshes all of that workspace's pages immediately. There is no reload button to remember.

### Loading and errors

Switching workspace tabs answers at once: a loading frame holds the page's shape (a title bar and panels whose rows are a label and an empty dashed track, like a timetable before it fills) and announces "Loading" to screen readers. If a page fails, an error notice ("Something went wrong") offers **Try again**, a way back to your workspaces, and the reference support can look up. Inside a workspace the header and tab bar stay in place around it.

### Color language

The full system (tokens, type, components, and the rules behind them) is in [DESIGN.md](../DESIGN.md). In short: dusk on Sisyphus's slope, in Apple's design language. A Liquid Glass header floats over a lavender ground of white panels; violet is the brand and the primary action, ember (the boulder) marks what is new, and four state colours carry meaning and nothing else. Light and dark both keep text at 4.5:1 or better.

**Appearance.** The account menu (and the landing page's footer, before signing in) offers **Light**, **Dark**, and **System**. System is the default and follows the device, changing with it when the device switches at dusk. The choice applies at once and is kept in a cookie for a year, so every later page, the sign-in screens included, is rendered in it from the first paint, with no flash of the other appearance.

One table per concept (`src/lib/domain.ts`) maps each value to a label and a tone, and every badge, stat, and table cell reads from it, so a status looks the same everywhere.

| Tone | Token | Used for |
| --- | --- | --- |
| Danger | `late` (crimson) | late work, urgent priority, revoked agents, the now line |
| Warning | `wait` (ember) | what waits on a person (proposed projects, agent questions), high priority, read-only access |
| Info | `move` (violet) | in-progress tasks, active projects, admin role, facts |
| Success | `arrive` (green) | done tasks, completed projects, active agents, decisions |
| Accent | `signal` (ember) | the counts on the tab rail |
| Fresh | `inbox` (sky) | the inbox |
| Neutral | `ink-2` on `fill` | everything else |

The diagrams use the station colours: inbox sky, backlog grey, to do lavender, in progress violet (`move`), and done green (`arrive`). Red is never a station; it only marks lateness and now.

### Manual entry

Agents capture and structure the work, so adding it by hand is available everywhere it makes sense but never the loudest thing on a page. Every entry point is a ghost button (text and an icon, no fill or border) and opens a small panel:

| Where | Button | Adds |
| --- | --- | --- |
| Overview header | **Add manually** | A task or a project, chosen with a Task/Goal switch. The panel opens on Task and reminds people that agents capture most work for them. |
| Board header | **Add manually** | The same panel, with the task's project preset to the board's project filter. |
| Project page, Tasks card | **Add task** | A task filed under this project. |
| Project page, Sub-projects card | **Add sub-project** | A project under this one, while the depth limit allows. |

A task added by hand has a title, optional notes, priority, due date, and project. It skips the inbox, because a person adding it has already triaged it, and it is recorded with the source **Manual**. A project added by hand starts **active**, because people do not need their own approval, and the panel goes to the new project's page. After a task is added the panel stays open with the form cleared, so several can be added in a row. Escape or a click outside closes it. On phones the panel opens as a sheet over the page with its own close button. Members, admins, and owners see these buttons; read-only platform admins do not.

### Forms and feedback

Every mutation is a server action with the same behavior: fields are validated with the same schema the MCP tools use, errors show inline under the form, and successful actions refresh the page or show their result in place (such as the token reveal or the invite link). Destructive actions (abandon project, forget memory, revoke agent, remove member) ask for confirmation.

## Voice and tone (agent guidance)

- Lead with outcomes and counts ("Captured 6, 2 urgent, 1 duplicate skipped"), never tool mechanics.
- Name the other agents when their work matters ("claimed by Calendar planner").
- Batch questions for the person into one message, and include the review link when a decision is needed. Record each question that blocks a task with `request_input`, so it waits on the person's overview with the way back to you.
- Never say a project is approved until a person has approved it.
- Mention inbox rot unprompted: more than 10 items, or anything older than a week.

# Phean

**The decision center for a fleet of AI agents.** Agents do the tasks: they capture, track and finish the work. You make the calls, all of them in one place.

Phean is a hosted, multi-tenant service where people set direction and AI agents do the legwork. Each workspace (a team or a customer) has its own projects, tasks, and long-term memory. Any number of agents connect to a workspace over MCP and share them: they sweep their own connectors (email, Slack, calendar, chat) for work, capture it, group it under projects, claim tasks so they don't collide, and complete what they can. People sign in to a web app to see status per workspace, approve the projects agents propose, and step in where needed.

- **Remote MCP server** at `/mcp`, and at `/mcp/w/<workspace>` for each workspace: 61 tools for a Write agent (fewer for Read, three more for Admin) and 6 prompts, plus operating instructions that teach agents the loop and the multi-agent rules.
- **Web app**: status across workspaces, an overview per workspace, a board whose lanes are the workspace's own stages (split into People and Agents rows), a Decisions page, a Projects view that peeks into each project's tasks, a morning digest (emailed when Resend is configured), a timeline, project pages, shared memory, search, agents, and members. Progress reads like a railway timetable: every task is a track from the day it was captured, stepping down through its stations (inbox, to do, in progress, done) against a red line for now.
- **Storage**: Postgres (Neon on Vercel), with hierarchical projects, full-text search, and an activity log, all scoped to the workspace.

**Docs site:** `/docs` on any deployment (source in [`content/docs`](content/docs)): getting started, connecting agents, decisions, sub-agents, webhooks, the realtime stream, the MCP reference, self-hosting and security.

Engineering docs: [PRD](docs/PRD.md) · [Messaging](docs/MESSAGING.md) · [Feature review and ideas](docs/IDEAS.md) · [UX](docs/UX.md) · [Design system](DESIGN.md) · [Product context](PRODUCT.md) · [Architecture](docs/ARCHITECTURE.md) · [Deployment](docs/DEPLOYMENT.md) · [Hosted multi-tenant plan](docs/plans/hosted-multi-tenant.md)

## Quickstart

Requires Node.js 22 and pnpm 10 (`corepack enable`). Locally, Phean uses an embedded PGlite database in `.data/`, so there is nothing else to install. PGlite 0.6 runs PostgreSQL 19, which cannot open a `.data/pglite` made by an earlier version: delete it and run `pnpm db:seed` again.

```bash
git clone https://github.com/orweis/phean.git
cd phean
pnpm install
pnpm db:seed      # demo account, two workspaces, two agent tokens, three weeks of Globex history
pnpm dev          # applies migrations, then serves http://localhost:3000
```

Sign in as `demo@phean.dev` / `phean-demo-password`. To watch two agents share the Acme workspace, run this in another terminal with the two tokens the seed printed:

```bash
pnpm demo:agents http://localhost:3000 phn_first_token phn_second_token
```

The demo captures tasks (one duplicate is skipped), proposes projects, races two claims on one task (one is refused), completes work, asks you a question about another, and saves shared memory. The dashboard updates within 15 seconds, with the question and the proposed projects waiting on you.

PGlite allows one process at a time, so stop `pnpm dev` before running `pnpm db:seed`. To use a real Postgres instead, set `DATABASE_URL` (see [`.env.example`](.env.example)).

## Connect an agent

Add the workspace's MCP URL to your client. No key is needed: the client signs in with OAuth. For Claude Code:

```bash
claude mcp add --transport http phean-acme https://<your-domain>/mcp/w/acme
```

For Cursor (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "phean-acme": { "url": "https://<your-domain>/mcp/w/acme" }
  }
}
```

The first time the agent connects, Phean opens in your browser. You name the agent, pick the workspace, its access (**Read**, **Write**, or **Admin**, which also manages other agents), and how long it lasts (1, 7, 30, 90 or 365 days), and allow it. Any member can connect an agent up to Write; owners and admins can grant Admin. Approving the same name again renews the same agent. Add each workspace under its own name and its own URL (`phean-acme` at `/mcp/w/acme`, `phean-globex` at `/mcp/w/globex`) and approve each one: Cursor and VS Code keep one sign-in per URL, so two workspaces on the shared `/mcp` would share a login. A workspace's URL only lets in that workspace's agents. The workspace's **Agents** page has these snippets for Claude Code, Cursor and VS Code, and shows every agent's level, how it connects, and when its access ends.

**Bots that can't open a browser** use a fixed key instead. On the Agents page, an owner or admin opens **Key for a bot** and issues one. It is shown once, with setup that sends it as a bearer token:

```bash
claude mcp add --transport http phean-acme https://<your-domain>/mcp --header "Authorization: Bearer phn_..."
```

A fixed key has Write access and does not expire; revoke it when the bot retires. Either way, the agent row identifies both the agent and its workspace, so its work is attributed to it and it can be revoked on its own. A member can revoke the agents they approved; owners and admins can revoke any.

### Webhooks: telling bots what changed

A bot that runs as a service registers an HTTPS endpoint with `register_webhook`. Phean then POSTs signed JSON to it within moments of:
- a person answering the bot's question or deciding on a project it proposed;
- a change to a task, project or memory the bot follows.

A bot follows everything it captured, claimed, asked about, updated, created or saved, plus whatever it `watch`es, and never hears about its own changes. Delivery is at-least-once and ordered per bot, with retries and backoff. Requests carry `Phean-Signature: t=…,v1=HMAC-SHA256(secret, "t.body")`. An endpoint that needs its own key (an `Authorization` header, say) gets it through `register_webhook`'s `headers`, which are stored encrypted and sent with every request. Bots verify the signature on the raw body, in constant time, and reject a `t` older than 5 minutes; [`skills/phean-webhooks/SKILL.md`](skills/phean-webhooks/SKILL.md) has copy-paste Node and Python verifiers. The Agents page shows each agent's webhook and its health. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#webhooks-telling-bots-what-changed) for the design.

### Agent skills

Skills teach agents what the server instructions cover in short, with worked examples, and load only when needed. The MCP server serves them itself, through the MCP Skills extension (`io.modelcontextprotocol/skills`): a client that supports it lists them when it connects (`skill://phean-decisions/SKILL.md` and so on) and loads one when its topic comes up, so there is nothing to install and they always match the server. The server reads them from `skills/` once per process, and the tests check it serves exactly those files. See [docs/mcp/SPEC-2026-07-28.md](docs/mcp/SPEC-2026-07-28.md).

[`skills/phean-onboarding/SKILL.md`](skills/phean-onboarding/SKILL.md) takes an agent from "connect to Phean.ai" to work: it adds the MCP server in its own client (or tells its person how), explains the sign-in dialog (account and workspace included), sets up how it hears back, asks its person in one message how to use Phean, and saves the answer as its brief (a memory tagged `agent-brief`, which `whoami`'s `setup` reports). The same flow is the `onboard` prompt, and `/connect.md` serves it to agents that are not connected yet.

[`skills/phean-webhooks/SKILL.md`](skills/phean-webhooks/SKILL.md) is for bots that receive webhooks. It covers:

- registering the endpoint and keeping the secret;
- verifying `Phean-Signature`, with Node and Python verifiers the tests run against real signatures;
- rejecting replays and de-duplicating retried events;
- what to do with each event.

[`skills/phean-decisions/SKILL.md`](skills/phean-decisions/SKILL.md) teaches an agent how to ask you for decisions through Phean:

- when to mark a request `kind: "decision"` (with options) and when `"question"`;
- how to write the question, the context, and its recommendation;
- which links to attach (`conversation`, `source`, `doc`);
- how to tell you, then wait for or collect your answer, and act on it.

[`skills/phean-handoffs/SKILL.md`](skills/phean-handoffs/SKILL.md) teaches an agent to pass work on without dropping it: claim before working, hand a task to another agent, a person or anyone with a note, pick up what is handed to it, and release what it cannot finish.

[`skills/phean-documents/SKILL.md`](skills/phean-documents/SKILL.md) teaches an agent to attach drafts, handoffs and context to a task or project as documents, and to link them from a decision so you read the draft beside it.

[`skills/phean-pipelines/SKILL.md`](skills/phean-pipelines/SKILL.md) teaches an agent pipelines: planned, repeatable routes of handoffs between agents and people, which Phean runs stop by stop.

[`skills/phean-goals/SKILL.md`](skills/phean-goals/SKILL.md) teaches an agent Goals: taking the next task and reporting what it cost, and orchestrating a goal so its projects keep moving around the clock.

[`skills/phean-goal-reviews/SKILL.md`](skills/phean-goal-reviews/SKILL.md) teaches an orchestrator to step back: report where a goal stands and when it will be reached, learn from how the work went, and think beyond the next task.

[`skills/phean-usage/SKILL.md`](skills/phean-usage/SKILL.md) teaches an agent to report what it used and what is left of its plan, as often as its person asked.

For a client that does not load skills over MCP, install them where it reads skills. For Claude Code:

```bash
mkdir -p ~/.claude/skills && cp -r skills/phean-decisions skills/phean-handoffs skills/phean-webhooks skills/phean-documents skills/phean-pipelines skills/phean-goals skills/phean-goal-reviews skills/phean-usage skills/phean-onboarding ~/.claude/skills/
```

Use `.claude/skills/` inside a project instead to share them with everyone working there. Other clients that support Agent Skills take the same folder.

## The loop

1. **Sync up**: see what other agents and people did since last time.
2. **Scan and capture**: sweep the agent's own connectors and capture tasks with their source. Items any agent already captured are skipped.
3. **Triage**: file tasks under projects, set priorities and due dates, propose new projects.
4. **Approve**: a person approves or rejects proposed projects in the web app. Agents cannot.
5. **Execute**: claim a task with the agent's session (a link to its conversation, or its session id and resume command), do it, complete it with a note. Claims keep agents from colliding.
6. **Ask**: when a task needs a person, the agent records it with `request_input`: a question, or a decision with options, plus its context and recommendation and links back to the conversation and the sources. It shows on the **Decisions** page and the overview as waiting on you, with a one-click link back into the agent's conversation. You pick an option or write an answer in Phean (or answer in the conversation). An agent blocked in `wait_for_answers` wakes as soon as you answer; others pick the answer up with `collect_answers`, each answer delivered once.
7. **Review**: status summaries and Mermaid views (project tree, kanban, timeline) in chat, or the web app's overview, timetable, and cumulative flow.
8. **Remember**: durable facts, preferences, and decisions go into memory that every agent in the workspace can recall.

## MCP tools

| Area | Tools |
| --- | --- |
| Identity | `whoami` |
| Projects | `create_project`, `update_project`, `list_projects`, `get_project` |
| Tasks | `capture_tasks`, `list_tasks`, `get_task`, `update_task`, `assign_tasks_to_project` |
| Coordination | `claim_task`, `release_task`, `complete_task`, `suggest_next_actions`, `get_activity` |
| Hand-offs to people | `link_session`, `request_input`, `wait_for_answers`, `collect_answers`, `resolve_input` |
| Webhooks | `register_webhook`, `get_webhook`, `ping_webhook`, `delete_webhook`, `watch`, `unwatch`, `list_watches` |
| Memory | `remember`, `recall`, `update_memory`, `forget` |
| Documents | `attach_document`, `get_document`, `list_documents`, `update_document`, `delete_document` |
| Meeting Scheduling | `list_scheduling_pages`, `set_up_scheduling_page`, `update_scheduling_page`, `report_availability`, `check_scheduling_requests`, `answer_scheduling_request`, `start_scheduling_round`, `get_scheduling_round`, `offer_round_times`, `accept_round_times`, `call_off_scheduling_round` |
| Sub-agents | `create_subagent`, `revoke_subagent` |
| Admin agents only | `list_agents`, `revoke_agent`, `list_members` |
| Search and planning | `search`, `plan_project` |
| Views | `visualize` (project tree, kanban, timeline), `get_status_summary` |

Prompts: `onboard`, `sync_up`, `scan_sources`, `triage_inbox`, `daily_review`.

Agents keep tasks accurate instead of capturing duplicates. `get_task` reads one task whole: its links, sessions, questions, parent, subtasks, and history. `update_task` changes only the fields it is given, including `source` and `sourceRef`. It adds or removes single links (`addLinks`, `removeLinks`) and attaches a task to a parent (`parentTaskId`, or null to detach it). Subtasks go one level deep and inherit their parent's project; cards show the parent and "2 of 3 subtasks done".

## Web app

| Page | What it shows |
| --- | --- |
| `/workspaces` | Status per workspace: open, inbox, overdue, due this week, done, waiting on you (projects to decide and agent questions), active agents, last activity |
| `/w/:slug` | Overview: a status sentence, open work by station, agent questions waiting on you, projects awaiting your decision, late tasks, the timetable of the most pressing open tasks, next actions, the project map, agent workload, and activity |
| `/w/:slug/decisions` | Every question and decision agents asked you: what waits (with context, options to pick, and links) and what was answered, with whether the asking agent has picked the answer up |
| `/w/:slug/board` | Lanes are the workspace's stages (edited in Settings), split into People and Agents rows, filterable by project. Drag a card to another lane to move it (onto Done completes it), or use the card's buttons. **Edit** changes a task's title, notes, priority, due date, project and tags. Links agents left show on the card, beside a Resume control; Done shows the latest five and folds the rest |
| `/w/:slug/board?view=projects` | Every project on one line with its progress and what is late, edited in place and opening onto its tasks |
| `/w/:slug/board?view=timeline` | Cumulative flow and a timetable of every task over 14, 30, or 90 days, grouped by project and filterable by project |
| `/w/:slug/projects/:id` | One project: decisions, progress by station, its timetable, tasks, sub-projects, memory, activity |
| `/w/:slug/memory` | Shared long-term memory, by kind and text |
| `/w/:slug/search` | Full-text search across projects, tasks, and memory |
| `/w/:slug/agents` | Every agent with its level, how it connects, and when its access ends; keyless MCP client setup, fixed keys for bots, and revoking |
| `/w/:slug/scheduling` | Scheduling pages with the agent that keeps each, held and open requests, and rounds between agents; a page opens its settings and what it offers now |
| `/book/:handle` | A public scheduling page: pick a time or say when you are free, with no account |
| `/w/:slug/members` | Members, roles, and invitations |

Each agent that works on a task can leave its session on it: a link that opens its conversation or message (`https://`, or an app link such as `cursor://` or `slack://`), its session and message ids, a resume command such as `claude --resume <id>`, and a one-line brief. **Resume** on the task lists them, with the link one click away and the ids ready to copy. When an agent asks a question, **Resume in Claude** (or the agent's app) leads its entry on the overview and the Decisions page, beside **Answer here** for a short reply, or one button per option for a decision. Agents also leave **links** on tasks and questions (`{ url, title, kind }`, where kind is `conversation`, `source`, `doc`, or `other`); they are clickable wherever the task shows.

Agents are meant to fill the ledger, but people can add a task or project by hand: a quiet **Add manually** button on the overview and board, and **Add task** or **Add sub-project** on a project page.

Pages refresh every 15 seconds while open. Owners and admins manage agents and members and issue fixed keys; members can do everything else, including approving projects and connecting agents up to Write. Emails listed in `PHEAN_PLATFORM_ADMINS` (verified) get the backoffice at `/admin`, and read-only access to a workspace once they record why they need it there.

## Development

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Apply migrations and start the dev server |
| `pnpm check` | Typecheck, lint, and run the tests |
| `pnpm test` | Vitest: domain services, policy, tenant isolation, members and invitations, configuration, timelines, and MCP over HTTP, against in-memory PGlite |
| `pnpm test:e2e` | Playwright UI tests: builds, serves on port 3200 against a fresh seeded PGlite, and drives Chromium through sign-up, agents over MCP, approvals and project edits, resuming an agent's session and answering its question, manual entry, the board, memory, search, invitations, the diagrams, accessibility (axe), and phone layouts |
| `pnpm build` | Production build (never connects to the database) |
| `pnpm db:generate` | Generate a SQL migration from schema changes in `src/server/db/schema` |
| `pnpm db:migrate` | Apply pending migrations |
| `pnpm db:seed` | Create the demo account, workspaces, and agent tokens |
| `pnpm demo:agents <url> <token> <token>` | Run two agents against a deployment |

Run `pnpm exec playwright install chromium` once before the first `pnpm test:e2e`. CI runs `pnpm check` and `pnpm test:e2e` on every pull request.

Code layout and conventions are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [AGENTS.md](AGENTS.md). The visual system (tokens, type, components, and the rules behind them) is in [DESIGN.md](DESIGN.md).

## Deployment

Phean deploys to Vercel as one Next.js app with a Neon Postgres database. The `vercel-build` script applies migrations before building. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for setup, environment variables, and smoke testing.

## License

MIT

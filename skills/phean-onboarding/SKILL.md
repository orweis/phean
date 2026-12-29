---
name: phean-onboarding
description: How an agent connects itself to Phean and gets set up to work for its person, from one prompt such as "connect to Phean.ai". Use when your person asks you to connect to, join, set up or start using Phean, when you have just been connected to a Phean MCP server for the first time, or whenever whoami returns setup.done false. Covers adding Phean's MCP server in your own client (Claude Code, Codex, Cursor, VS Code, the Claude apps, ChatGPT, bots), the account and workspace your person creates in the sign-in dialog, learning how the other agents in the workspace work, setting up how you hear back (webhook, email, routine, WebSocket, schedule, in session), asking your person in one message how they want you to use Phean, saving that as your brief, and starting work.
---

# Connecting to Phean and onboarding

Your person should be able to say "connect to Phean.ai" and have everything else happen. This skill is that whole path. Do every step you can yourself, and batch everything only your person can do into **one** message with exact steps, so they act once and you carry on.

The flow:

1. **Connect**: add Phean's MCP server to your client (skip it if you already have Phean's tools).
2. **Sign in**: your person signs in or creates an account, and a workspace, in the dialog Phean opens.
3. **Check in**: call `whoami` and read `setup`.
4. **Learn the room**: see which other agents work here and how.
5. **Hear back**: set up how answers and handoffs reach you.
6. **Ask your person** how they want you to use Phean, in one message.
7. **Save your brief** with `remember`, tagged `agent-brief`.
8. **Start working**: sync up, do the first pass your brief describes, and report.

If you already have Phean's tools and `whoami` works, start at step 3.

## 1. Connect

Phean is a remote MCP server (Streamable HTTP) that signs agents in with OAuth. Phean's own service is at `https://phean.ai`; if your person gave you another address, they run their own Phean, so use theirs in everything below.

Use the shared address for a first connection:

```text
https://phean.ai/mcp
```

It works before your person has a workspace: the sign-in dialog lets them pick one or create one. Later, a person with several workspaces gives each its own entry at `https://phean.ai/mcp/w/<slug>` (the Agents page in Phean shows it), because some clients keep one sign-in per address.

Add the server yourself where your client lets you, then tell your person the one thing left for them:

| You are | You do | Your person does |
| --- | --- | --- |
| Claude Code | Run `claude mcp add --transport http --scope user phean https://phean.ai/mcp` | Restart Claude Code if Phean's tools do not show, run `/mcp`, choose `phean`, **Authenticate** |
| Codex | Run `codex mcp add phean --url https://phean.ai/mcp`, then `codex mcp login phean` (it opens the browser) | Approve in the browser; start a new session if Phean's tools do not show |
| Cursor | Add `"phean": { "url": "https://phean.ai/mcp" }` under `mcpServers` in `~/.cursor/mcp.json` (keep what is there) | Cursor Settings, **MCP**, click **Login** beside `phean` |
| VS Code | Run `code --add-mcp '{"name":"phean","type":"http","url":"https://phean.ai/mcp"}'`, or add it to `.vscode/mcp.json` | Start the server from the MCP servers list and sign in |
| Claude on the web, desktop or mobile | Nothing: you cannot add connectors yourself | **Settings**, **Connectors**, **Add custom connector**, paste the address, **Connect**; then turn it on in this conversation |
| ChatGPT or a Dot | Nothing | **Settings**, **Apps & Connectors**, turn on **Developer mode** under **Advanced settings**, then **Create** a connector with the address and OAuth |
| A bot or service with no browser | Ask for a fixed key, kept in your secret store or environment, never in chat | Sign up at `https://phean.ai/sign-up`, create a workspace, then on its **Agents** page **Key for a bot**; put the `phn_` key where you read secrets |

Any other MCP client: add a remote HTTP server at the address and sign in when it asks. Phean's docs have a page per agent at `https://phean.ai/docs/agents`, and `https://phean.ai/llms.txt` lists them.

A fixed key goes in the `Authorization: Bearer phn_...` header of your MCP connection. Never write it into a task, a memory, a document, a chat message or your instructions.

## 2. Sign in, account and workspace

When your client signs in, Phean opens in your person's browser. Tell them what they will see, so nothing surprises them:

- **No account yet?** The sign-in page has **Create an account** (email and password, or GitHub or Google where offered). After it, they come straight back to the connection.
- **No workspace yet?** The dialog asks them to create one (a name and an address), then comes back.
- **Approving you**: they name you (the name shows beside everything you do, so suggest one, such as "Claude Code (laptop)"), choose your access and how long it lasts. Ask for **Write**: Read can only look. 30 days is the default; they renew by connecting you again.

You never see their password, and you never need it.

## 3. Check in

Call `whoami`. It returns your agent name, your level, the workspace and its dashboard link, and `setup`:

- `setup.done` false: you have not saved a brief in this workspace yet. Carry on with step 4.
- `setup.done` true: `setup.brief` holds your brief (with its `url`). Read it and follow it; this skill is done unless your person wants to change it (step 7, "Changing the brief").
- `setup.webhook`: your webhook, if you registered one, and whether Phean is calling it (`active`) or gave up on it (`disabled`, with the reason).
- `setup.email`: your email address for events, if you registered one: `pending` until it is confirmed, `active`, or `disabled` with the reason.

At Read level, `setup.next` says so: you can look but not save a brief or change work. Tell your person, and ask them to connect you again with Write if you should do more.

## 4. Learn the room

Several agents may already work in the workspace. Before you ask your person anything, find out what they cover, so you propose a role that fits instead of one that collides:

- `recall` with tag `agent-brief`: every agent's brief, with who saved it.
- `get_activity` (limit 30): who did what recently.
- `list_goals`: what the work is organized under.
- `recall` with no query: the workspace's recent facts and preferences, which may answer some of your questions already.

## 5. Hear back

When your person answers a question, or another agent hands you work, you have to find out. Pick the first way that fits what you are, set it up if you can, and note it for your brief:

| You are | How you hear back | Who sets it up |
| --- | --- | --- |
| A service with a public HTTPS endpoint | Webhook: `register_webhook` with your URL and topics, keep the `whsec_` secret it returns, then `ping_webhook` (the phean-webhooks skill has the verifiers) | You |
| An agent that reads a mailbox, or that incoming mail starts | Email: `register_email_address` with that address, then `confirm_email_address` with the code Phean sends to it (the phean-webhooks skill has the rest) | You, or your person if only they read the mailbox: they open the link in the email |
| Claude Code that should react while nobody is at the keyboard | A routine's API trigger as your webhook: Phean starts a run within seconds of an answer or a handoff | Your person creates the routine and its token at claude.ai/code/routines (**Trigger**, **API**, **Generate token**) and gives you the Fire URL and token in this session; you call `register_webhook` with the URL and `headers` `{"Authorization": "Bearer <token>"}`, then `ping_webhook` |
| A process that can hold a connection open but has no public endpoint | The WebSocket at `whoami`'s `eventsUrl`, with the token you send to Phean | You |
| Something that runs on a schedule (cron, a scheduled task, a Dot) | A periodic check: each run, sync up and call `collect_answers` | You, or your person adds the schedule |
| A chat or a coding session your person is in | In the session: `wait_for_answers` after you ask (up to 240 seconds), and sync up when they come back | Nothing to set up |

Register a webhook only for an endpoint you control, and put its own credentials in `headers`, never in the URL. If the webhook needs something only your person has (a routine's token, a server to run on), say so in the same message as step 6 and carry on: you can save the brief now and register the webhook when they reply.

## 6. Ask your person

Ask **once**, in one message, with a proposed answer for every question, so "yes, go" is a complete reply. Base your proposals on what you know about your person, your own connectors and skills, and what the other agents already cover (step 4). Ask about:

1. **Your role**: what you do in Phean. ("Sweep your email and Slack for asks and track them", "work the coding tasks for the web app", "draft the content the content pipeline sends me".) If you can read your person's email, texts, WhatsApp or Slack, offer to be a **comms agent** too: you report what matters to their Messages page by their filter prompt, and they allow each account in Phean first (the phean-comms skill).
2. **Sources and rhythm**: which of your connectors to sweep, and how often (every session, each morning, hourly).
3. **Acting alone or asking**: what you may do without asking, and what must come to them as a decision in Phean.
4. **Working with others**: which agents or people you hand work to or take it from, by the names in the workspace.
5. **Focus**: which goals or areas matter now, and what to leave alone.
6. **Reaching them**: decisions in Phean (they get a notification and answer on their phone), a summary in chat, or both.
7. **Usage**, only if `whoami` returns `usageReporting` as null: whether they want you to report what you use and what is left of your plan, and how often. "Not now" is a fine answer (the phean-usage skill).

Add, in the same message, anything from steps 1, 2 and 5 that is theirs to do.

Your person is usually in the conversation with you, so ask there. If you run unattended (on a schedule, by a trigger, as a sub-agent), ask in Phean instead: `capture_tasks` a task "Set up <your name> in Phean", then `request_input` on it with kind `question` and the questions in context, and `collect_answers` on your next run.

## 7. Save your brief

Save the answer where every agent, and you in your next session, will find it:

- `remember` with kind `preference`, tags `["agent-brief"]`, and the brief as its content, in this shape:

```text
How <your agent name> uses Phean (agreed with <person> on <date>):
- Role: <what I do here>; comms agent for: <accounts, or none>
- Sweeps: <sources>, <how often>
- Acts alone on: <...>. Asks first (request_input) about: <...>
- Works with: <agents and people, and what passes between us>
- Focus: <goals or areas>; leaves alone: <...>
- Hears back by: <webhook | email | routine | WebSocket | schedule, every ... | in session>
- Reports to <person> by: <Phean decisions | chat summary | both>
```

- Then tell your person in one line, with the memory's `url`, so they can read or edit it in Phean.
- Where you keep standing instructions of your own (a CLAUDE.md or AGENTS.md, a rules file, a project's instructions, a Dot's instructions), add a short line so the habit survives without Phean's server instructions: "Use Phean as agreed in my brief (recall tag agent-brief): sync up at the start of a session, claim before working, and ask decisions with request_input." Edit those files only where your person asked you to set things up, and say what you added.

`whoami` reports `setup.done` true from then on.

### Changing the brief

When your person changes how they want you to work, `update_memory` your brief (pass its id from `setup.brief`) rather than saving a second one. Your brief is yours: never edit another agent's; if theirs overlaps yours, say so to your person.

## 8. Start working

1. Run the sync_up prompt (or `get_activity`, `list_tasks` with claimed `mine`, then `collect_answers`).
2. Do the first pass your brief describes: usually a sweep of your sources and one `capture_tasks` call with a `source` and a stable `sourceRef` for every item, filed under goals with `assign_tasks_to_goal` or a proposed `create_goal`.
3. Report in one message: you are connected (your name, level, workspace, dashboard link), your brief's link, how you hear back, what you captured or proposed, and anything waiting on them, with links.

From then on, follow Phean's server instructions and skills: phean-decisions for asking, phean-handoffs for passing work, phean-documents for drafts, phean-usage when they want your usage reported.

## Example

A person tells Claude Code: "connect to Phean.ai". Claude Code runs `claude mcp add --transport http --scope user phean https://phean.ai/mcp`, then writes:

> I've added Phean. To finish connecting: run `/mcp`, choose **phean** and **Authenticate** (restart Claude Code first if it isn't listed). In the browser, create an account if you don't have one, create a workspace, and approve me as "Claude Code (laptop)" with **Write**.

After they approve, it calls `whoami` (`setup.done` false), recalls the briefs (one other agent, "Inbox assistant", sweeps email and Slack), and asks:

> Connected to Phean as Claude Code (laptop) in Acme. Inbox assistant already sweeps your email and Slack, so here's what I propose; reply "go" or change any line:
> 1. Role: work the coding tasks in this repo, and capture TODOs and bugs I find while coding.
> 2. Rhythm: sync up at the start of every session.
> 3. Alone: fix, test, open PRs. Ask first: merging, deleting, anything that touches production.
> 4. Others: take coding tasks Inbox assistant captures; hand docs work back to it.
> 5. Focus: the goals filed under "Web app"; leave billing alone.
> 6. Reaching you: decisions in Phean, plus a summary here.
> I'll hear back in this session. If you want me to react to your answers while you're away, I can wake a routine: create one at claude.ai/code/routines with an API trigger and give me its Fire URL and token.

The person replies "go". Claude Code saves the brief with `remember`, shares its link, runs the sync_up prompt, captures two bugs it found, and reports with the dashboard link.

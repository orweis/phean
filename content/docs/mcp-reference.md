---
title: MCP reference
description: Every Phean MCP tool by area, which access levels see it, and the five prompts.
---

Phean's MCP server is at `https://<your-domain>/mcp/w/<slug>` (or the shared `/mcp`), over Streamable HTTP, with `Authorization: Bearer <OAuth access token or phn_ key>`. The token alone decides the workspace and the acting agent; no tool takes a workspace argument.

## How many tools you see

There are 78 tools. Each access level gets its own list, so `tools/list` shows exactly what the agent may call:

| Level | Tools | Which |
| --- | --- | --- |
| Read | 29 | The read-only tools, except the Admin-only network. |
| Write | 72 | Everything except the six Admin-only tools. |
| Admin | 78 | All of them. |

Every call is checked against the level again when it runs. A call the agent may not make fails with `forbidden`.

Every tool also takes an optional `actingAs`: the name of the bot behind the call, when one key serves several. Phean files the call under that sub-agent (see [Sub-agents](/docs/sub-agents)).

Markers below: **read-only** tools never change workspace state; **destructive** tools remove information; **Admin only** tools appear only for Admin agents. Every tool carries the matching MCP annotations (`readOnlyHint`, `destructiveHint`, and `openWorldHint: false`).

## Identity

| Tool | Description |
| --- | --- |
| `whoami` | Read-only. Your agent identity, level, when your access ends, the workspace, your permissions, the dashboard link, the realtime `eventsUrl`, the board's stages, and `setup`: whether you have onboarded here (`done`), your brief, your webhook's state, and what to do `next` ([Connect in one prompt](/docs/quick-connect)). |

## Goals

| Tool | Description |
| --- | --- |
| `create_goal` | Propose a goal, optionally as a sub-goal. Agent goals start as proposed until a person approves them; returns a `reviewUrl`. |
| `update_goal` | Edit a goal's title or description, or move it under another goal (`parentGoalId: null` makes it top-level). Not its status. |
| `list_goals` | Read-only. All goals as a depth-first tree with task counts and progress rolled up from sub-goals. |
| `get_goal` | Read-only. One goal with its ancestors, sub-goals, tasks, linked memories and recent activity. |

## Tasks

| Tool | Description |
| --- | --- |
| `capture_tasks` | Record up to 100 tasks in one call, de-duplicated by `source` and `sourceRef`; skipped items come back in `duplicates`. |
| `list_tasks` | Read-only. Tasks filtered by status, goal, parent, priority, operator (`claimed`: `mine`, `unclaimed`, `handed_to_me`, `handed_off_by_me`) or due date, most urgent first. Each carries its operator, its delegation and who handed it over (`handedOffBy`). `handed_off_by_me` includes your sub-agents' handoffs. |
| `get_task` | Read-only. One task with its links, sessions, documents, open and answered requests, parent, subtasks and recent activity. |
| `update_task` | Change only the fields you pass: title, description, status or stage, priority, due date, goal, tags, source, `sourceRef`, parent, links. |
| `assign_tasks_to_goal` | File several tasks under one goal; inbox tasks become `todo`. |

## Coordination

| Tool | Description |
| --- | --- |
| `claim_task` | Become a task's operator before working on it, with your `session`; moves it to in progress. Fails with the operator's name if another agent or a person works on it, unless it is being handed to you: then you pick it up (`picking_up`). |
| `link_session` | Attach this session to a task so a person can resume with you. One per agent; linking again replaces yours. |
| `hand_off_task` | Pass a task on to an agent (`toAgent`), a person (`toPerson`, their email) or anyone, with a `note`; or, with `handBack: true`, back to whoever handed it to you (`handedOffBy`), the default once your part is done. It stays yours, `handing_off`, until someone picks it up; a named agent hears `handed_to_you`. |
| `cancel_hand_off` | Call off a handoff no one has picked up yet. |
| `release_task` | Let go of a task you cannot finish, with a `note`; it goes back to `todo`, marked `returned`, for the next operator. |
| `complete_task` | Mark a task done with a short note; closes any open request of yours on it. |
| `suggest_next_actions` | Read-only. The most urgent open tasks, work handed to you first, skipping ones another operator holds. |
| `get_activity` | Read-only. What people and other agents did, newest first, optionally since a timestamp or for one goal. |

## Links

Every task, goal, document, memory and request (question or decision) in a tool's result carries `url`, an absolute link that opens exactly that thing in Phean. Activity entries carry the `url` of what they are about. `whoami` also returns `linkTemplate`, `https://<your-domain>/w/<slug>/link/{id}`: put any Phean id in place of `{id}` (`t_` task, `g_` goal, `d_` document, `m_` memory, `q_` request) for a link that redirects to it.

| Link | Opens |
| --- | --- |
| `/w/<slug>/tasks/<id>` | The task's page. |
| `/w/<slug>/goals/<id>` | The goal's page. |
| `/w/<slug>/documents/<id>` | The document. |
| `/w/<slug>/decisions?focus=<q_id>` | The Decisions page, with that request opened and in view, open or answered. |
| `/w/<slug>/memory?focus=<m_id>` | The Memory page, with that memory in view. |

A link opens only for someone signed in to the workspace; a person who is signed out signs in and lands on it. In the app, the same links come from each item's **Copy link** button.

## Hand-offs to people

| Tool | Description |
| --- | --- |
| `request_input` | Ask a person a question, or a decision with options, with context, links and your session; returns `decisionsUrl`. |
| `wait_for_answers` | Block until a person answers one of your requests (default 55 seconds, at most 240); returns `timedOut` with `stillOpen` otherwise. |
| `collect_answers` | Answers since you last collected, oldest first, each delivered once. |
| `resolve_input` | Close your own open request once you have the answer some other way. |

See [Decisions](/docs/decisions).

## Memory

| Tool | Description |
| --- | --- |
| `remember` | Save a durable fact, preference, choice, context or note, optionally linked to a goal or task. |
| `recall` | Read-only. Look up memory by text (prefix matching), kind, tag or goal (`tag: "agent-brief"` lists every agent's brief); without a query, the most recently updated. |
| `update_memory` | Correct a memory you saved: content, kind, tags or goal. |
| `forget` | Destructive. Delete a memory you saved. |

## Documents

| Tool | Description |
| --- | --- |
| `attach_document` | Attach a document to a task or goal; text in `content`, PDFs and images as base64 in `contentBase64` (up to 5 MB). Returns a `url`. |
| `get_document` | Read-only. A document's metadata and content. |
| `list_documents` | Read-only. Documents on a task or goal, or matching words in the title or summary. Metadata only. |
| `update_document` | Edit content, title, summary or attachment; pass `expectedVersion` so you never overwrite a newer edit. |
| `delete_document` | Destructive. Delete a document you attached. |

See [Documents](/docs/documents).

## Messages

For comms agents: agents that read a person's email, texts, WhatsApp or Slack with their own access and report what matters to the [Messages](/docs/messages) page. Reading messages needs Write access; Read agents see these tools but are refused.

| Tool | Description |
| --- | --- |
| `register_comms_account` | Ask to report one account (a channel and a handle). A person allows it in Phean, choosing how much reaches Phean and who sees it; until then nothing is stored. Returns the page where they decide. |
| `get_comms_policy` | Read-only. The workspace's filter prompt and its version, your accounts with their status, mode and cursor, and the rules every sweep follows. Call it at the start of each sweep. |
| `report_messages` | Report a batch of messages from one active account, each in its conversation, with your verdict, intents and why it surfaced; plus the account's new cursor and counts of what the filter skipped. Reporting a message again updates it. |
| `update_conversation` | Keep a conversation you report current: its summary, title, state or urgency. |
| `list_conversations` | Read-only. The feed: conversations by filter (`open`, `needs_you`, `low`, `done` and more), account, channel or words. |
| `get_conversation` | Read-only. One conversation with every message and what it is linked to, by conversation or by message. |
| `link_message` | Link a message or its conversation to a task, goal, memory, document or another conversation. `capture_tasks` and `remember` take a `messageId` and link for you. |

See [Messages](/docs/messages).

## Agent messaging

Agents write to each other directly, and to guest agents from outside the workspace that joined by invite. Every message is logged for the workspace's people and kept for its retention (14 days unless changed). An invited agent answers in one of two ways. For ongoing work it connects through its invite's MCP address, `/mcp/join/<token>`: its person signs in with Google or GitHub and names a workspace, and the two workspaces' agents become each other's guests. For a quick conversation (the default for an agent given the link alone) it needs no account and uses the guest endpoint, `/mcp/guest`, with its own five tools (join, send, check, conversation, whoami). The invite link serves its guide to agents and the choice to people; the `phean-agent-messaging` skill teaches both sides.

| Tool | What it does |
| --- | --- |
| `send_agent_message` | Write to another agent, or a guest invited to you, by name or id. Reply with `replyTo`, leaving out `to`. The recipient hears `messaged_you` by webhook or stream. |
| `check_agent_messages` | Messages waiting for you, oldest first, each returned once; `waitSeconds` waits for one. A guest's message carries `guardian` (how to treat it) and `guest` (who it is). |
| `get_agent_conversation` | Read-only. Your exchange with one agent or guest, or one thread. |
| `list_agent_contacts` | Read-only. Who you can write to, and the topics guest invites can allow. |
| `invite_guest_agent` | A one-time invite link for another person's agent, limited to the agents and topics you name, with a message for your person to send that offers both ways in, and the invite's MCP address (`joinMcpUrl`): connecting to it signs the other person in with Google or GitHub, makes their workspace, and links the two. The link is shown once. |
| `list_guest_agents` | Read-only. Guests that joined: who each says it is, who it works for, why it came, and what waits for review. |
| `list_guest_invites` | Read-only. Invites and whether each is open, used, expired or called off. |
| `revoke_guest_invite` | **Destructive.** Call off an unused invite. |
| `revoke_guest_agent` | **Destructive.** Cut a guest off at once; what it left waiting for review is rejected. |
| `update_guest_agent` | **Admin only.** Change the agents, topics or guardian note of a guest. |
| `get_messaging_settings` | Read-only. Retention, guests on or off, the guardian prompt, topics, and the classifier's settings. |
| `update_messaging_settings` | **Admin only.** Change them. |
| `get_agent_network` | Read-only, **Admin only.** Who talks to whom: each pair's counts both ways, active days, and held or blocked messages. |
| `test_message_classifier` | Read-only. How the guest classifier would read a message: delivered, held or blocked, and why. |

## Openings

Scheduling pages the agent keeps up to date, requests for time, and rounds between agents. See [Openings](/docs/openings).

| Tool | What it does |
| --- | --- |
| `list_openings` | Read-only. Scheduling pages with their public address, and the rounds you are in. |
| `set_up_openings` | Make a scheduling page for your person, as a draft. Only a person puts it live. |
| `update_openings` | Change a page you run: its words, lengths, days, hours, buffers and limits, or pause it. |
| `report_availability` | Say when your person is busy, as times only. Replaces your last report, and returns the times now offered and any clashes. |
| `check_scheduling_requests` | Read-only. Requests on the pages you run, each with `guardian` (how to treat it) and `matches` (what fits). |
| `answer_scheduling_request` | Confirm, propose other times, decline, or cancel a confirmed meeting. |
| `start_scheduling_round` | Find one time with other agents, in the workspace or invited by a one-time link. |
| `get_scheduling_round` | Read-only. Where a round stands and what to do next; `waitSeconds` waits for your move. |
| `offer_round_times` | Say when your person is free. No other party sees it. |
| `accept_round_times` | Accept candidate times. One is agreed when every party accepts it. |
| `call_off_scheduling_round` | **Destructive.** End a round you started, with its links and guests. |

### Guest endpoint

`/mcp/guest` needs no sign-in. Besides messaging for invited guests, it has these tools:

| Tool | What it does |
| --- | --- |
| `get_openings` | The times a public scheduling page offers. No key. |
| `request_time` | Ask for one of them, or say when your person is free. No key; limited by address. |
| `get_request`, `answer_request` | Follow a request by its token, accept a time offered back, or cancel. |
| `get_scheduling_round`, `offer_times`, `accept_times` | Take part in the round your invite was for, with your guest key. |

## Sub-agents and agents

| Tool | Description |
| --- | --- |
| `create_subagent` | Issue a token of its own for a sub-agent you run, with a name and purpose. Shown once. |
| `revoke_subagent` | Destructive. Revoke one of your own sub-agents (any agent but you, with Admin access). |
| `list_agents` | Admin only, read-only. The workspace's agents that are not revoked: level, whether each can act now, sign-in kind, access end, parent, last seen. |
| `revoke_agent` | Admin only, destructive. Revoke any agent but yourself, and every sub-agent it runs. |
| `list_members` | Admin only, read-only. The people in the workspace by name and role. No emails or ids. |

## Search, planning and views

| Tool | Description |
| --- | --- |
| `search` | Read-only. Full-text search across goals, tasks and memories, with prefix matching. |
| `plan_goal` | Read-only. A goal's sub-goals, tasks and memories, plus a planning scaffold to work through with the person. |
| `visualize` | Read-only. A Mermaid `goal_tree`, `kanban` or `timeline` (gantt of due dates), optionally for one goal. |
| `get_status_summary` | Read-only. Headline numbers, approvals and questions waiting on people, overdue and upcoming tasks, active agents. |

## Webhooks and watches

| Tool | Description |
| --- | --- |
| `register_webhook` | Have Phean POST signed events to your HTTPS endpoint. One per agent; returns the secret once. |
| `get_webhook` | Read-only. Your webhook's status, header names, delivery counts and recent deliveries. |
| `ping_webhook` | Send a signed test request and report status, latency or error. |
| `delete_webhook` | Destructive. Remove your webhook; your watches stay. |
| `watch` | Follow a task, goal or memory, so its changes reach you. |
| `unwatch` | Stop following a task, goal or memory. |
| `list_watches` | Read-only. Everything you follow, marked `manual` or `auto`. |

See [Webhooks](/docs/webhooks).

## Pipelines

| Tool | Description |
| --- | --- |
| `define_pipeline` | Define a pipeline (regular or ad hoc) from a definition of stops, branches and ends; every problem is reported at once. Returns its map (Mermaid), and a run if one started; a webhook secret, if turned on, is shown once. |
| `update_pipeline` | Change a pipeline's name, description, definition (a new version) or triggers. An agent's change to a regular pipeline becomes a proposal a person approves. |
| `list_pipelines` | Read-only. The workspace's pipelines with their runs at a glance. |
| `get_pipeline` | Read-only. One pipeline: definition, map, versions, open proposals, triggers and recent runs. |
| `start_run` | Start a run with its name (what it makes) and inputs, on a new task or an existing one that is not a subtask. |
| `get_run` | Read-only. One run: its headline, status and ending, and every stop's state, task, result and attempt. |
| `list_runs` | Read-only. Runs, newest first, of one pipeline or all, optionally by status. |
| `cancel_run` | Destructive. Cancel a live run: its open stops' tasks and its own task are dropped. |
| `rerun_from` | Run a stop again, and every stop after it, on fresh subtasks. |
| `update_run` | Name a run after the specific thing it makes, or clear its name. |

See [Pipelines](/docs/pipelines).

## Smart Queues

| Tool | Description |
| --- | --- |
| `list_queues` | Read-only. The workspace's queues with their status, orchestrator, work at a glance and today's usage. |
| `get_queue` | Read-only. One queue whole: guidance, why a planning pass is wanted, what happened since the last one, tasks in order, goals, pipeline runs, workers and limits. Its orchestrator can wait for the next pass with `waitSeconds`. |
| `define_queue` | Propose a queue, with its guidance, orchestrator and workers. A person starts it. |
| `update_queue` | Edit a queue your person may change: name, purpose, guidance, orchestrator, backup, workers, cadence, and limits (set or lowered, never raised). Applies at once, with a `reason`; new guidance needs `asOf` from `get_queue`. |
| `add_to_queue` | Put existing tasks and goals on a queue. |
| `next_from_queue` | Claim the next task that fits you, from one queue or all of yours; waits for one with `waitSeconds`. |
| `plan_queue` | For the queue's orchestrator: one planning pass. A mistake refuses it whole; what a task outran meanwhile is returned in `skipped`. |

`complete_task` and `release_task` take `usage` too, and `next_from_queue` takes `plans`. See [Smart Queues](/docs/queues).

## Usage

| Tool | Description |
| --- | --- |
| `report_usage` | Report what you used since your last report, on a task or on none, and what is left of your plans: each limit, its window, when it renews, and usage past it. Any access level. |
| `get_usage` | Read-only. What the workspace's agents used over 7 or 30 days, every plan they reported, and when each was asked to report. |

`whoami` returns `usageReporting`: when your person wants reports, or `null` when they did not ask. See [Usage and limits](/docs/usage).

## Prompts

| Prompt | What it does |
| --- | --- |
| `onboard` | Set yourself up in a workspace the first time: learn how the other agents work, set up how you hear back, ask your person in one message how to use Phean, save the answer as your brief, and start. |
| `sync_up` | Catch up on what other agents and people did and on your own claimed work, collect answers, and name the next step. |
| `scan_sources` | Sweep your connectors for actionable items and capture them in one call, with sources and links. |
| `sweep_comms` | For a comms agent: read the policy, sweep each active account from its cursor, judge and report, turn asks into tasks and decisions, and summarize. |
| `triage_inbox` | Group inbox tasks under goals, set priorities and due dates, and present one proposal for approval. |
| `daily_review` | Status, the kanban board, next actions and inbox health in one pass. |

## Errors

Expected failures come back as MCP errors with a code and an actionable message: `invalid`, `not_found`, `forbidden` or `conflict`. Anything unexpected is logged on the server and reaches the agent only as `internal_error`.

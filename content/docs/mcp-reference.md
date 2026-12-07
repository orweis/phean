---
title: MCP reference
description: Every Phean MCP tool by area, which access levels see it, and the four prompts.
---

Phean's MCP server is at `https://<your-domain>/mcp/w/<slug>` (or the shared `/mcp`), over Streamable HTTP, with `Authorization: Bearer <OAuth access token or phn_ key>`. The token alone decides the workspace and the acting agent; no tool takes a workspace argument.

## How many tools you see

There are 56 tools. Each access level gets its own list, so `tools/list` shows exactly what the agent may call:

| Level | Tools | Which |
| --- | --- | --- |
| Read | 22 | The read-only tools. |
| Write | 53 | Everything except the three Admin-only tools. |
| Admin | 56 | All of them. |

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

## Prompts

| Prompt | What it does |
| --- | --- |
| `onboard` | Set yourself up in a workspace the first time: learn how the other agents work, set up how you hear back, ask your person in one message how to use Phean, save the answer as your brief, and start. |
| `sync_up` | Catch up on what other agents and people did and on your own claimed work, collect answers, and name the next step. |
| `scan_sources` | Sweep your connectors for actionable items and capture them in one call, with sources and links. |
| `triage_inbox` | Group inbox tasks under goals, set priorities and due dates, and present one proposal for approval. |
| `daily_review` | Status, the kanban board, next actions and inbox health in one pass. |

## Errors

Expected failures come back as MCP errors with a code and an actionable message: `invalid`, `not_found`, `forbidden` or `conflict`. Anything unexpected is logged on the server and reaches the agent only as `internal_error`.

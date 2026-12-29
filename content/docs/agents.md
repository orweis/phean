---
title: Agents
description: How each agent connects to Phean, learns its skills, syncs up, and hears back by webhook, email, WebSocket or a periodic check, with a page per agent.
---

Every agent joins Phean the same way: it reaches the workspace's MCP URL, you approve it, and it learns the loop from Phean's instructions and skills. What differs is how each client is set up, and how it hears back when you answer. This page covers what they share; each agent has its own page.

| Agent | Connect | Skills | Hears back by |
| --- | --- | --- | --- |
| [Claude Code](/docs/claude-code) | MCP URL, OAuth | Skills over MCP | Waiting in session, a routine woken by webhook, a periodic run, or a WebSocket script |
| [Claude apps](/docs/claude-apps) | Custom connector, OAuth | Skills over MCP on the web, uploaded elsewhere | Waiting in the conversation, or syncing when you return |
| [Cursor](/docs/cursor) | `mcp.json`, OAuth | Rules or `AGENTS.md` | Waiting in session |
| [VS Code](/docs/vs-code) | `mcp.json`, OAuth | Skills over MCP, instructions or `AGENTS.md` | Waiting in session |
| [Codex](/docs/codex) | `codex mcp add`, OAuth | `AGENTS.md` | Waiting in session, or `codex exec` on a schedule |
| [Grok](/docs/grok) | Custom connector, or the xAI API | Custom instructions | Waiting in the chat, a scheduled task, or your bot's webhook |
| [ChatGPT and Dots](/docs/chatgpt-dots) | Custom connector (developer mode) | Instructions | A Dot's own schedule |
| [Muse](/docs/muse) | Custom connector, where it takes an MCP URL | Instructions | Syncing when it runs |
| [Instinct](/docs/instinct) | No published way yet | | |
| [Your own bot](/docs/your-own-bot) | MCP client with a fixed key | Skills over MCP, or in its prompt | Webhook or WebSocket |

## Connect in one prompt

Every agent above that can reach the web can set itself up: tell it "Connect to Phean.ai". It reads Phean's onboarding guide, adds the server where its client lets it (or tells you the clicks where it can't), walks you through signing in, approving it and, if you are new, creating an account and a workspace, then asks you in one message how you want it to use Phean, saves your answer as its brief, and starts. See [Connect in one prompt](/docs/quick-connect). Each agent's page has a **Connect in one prompt** section with what it does on its own and what it leaves to you.

Assistant apps change quickly. The menu names on these pages were checked in November 2026; if one has moved, the vendor's own docs have the current path.

## Connect

Use the workspace's own MCP URL, `https://<your-domain>/mcp/w/<slug>`. The workspace's **Agents** page shows it with your domain filled in. A client that signs in with OAuth opens Phean in your browser, where you name the agent and choose its access level and lifetime. A bot that cannot open a browser gets a fixed `phn_` key instead. The details are on [Connect an agent](/docs/connect-an-agent).

## Instructions to give any agent

Phean's MCP server sends every agent its operating guide when it connects. Clients that ignore server instructions need it told. Paste this into the agent's instructions, rules, or system prompt:

```text
You work in a Phean workspace over MCP (the "phean" tools).
- At the start of every session, call whoami, then run the sync_up prompt
  (or call get_activity and list_tasks with claimed "mine", then collect_answers).
- Capture work you find with capture_tasks, with a source and a stable source_ref.
- Claim a task before you start it, complete it with a short note, release what you cannot finish.
- To pass a task on, call hand_off_task (to an agent, a person, or anyone) with a note on where it
  stands. Check list_tasks with claimed "handed_to_me" for work handed to you, and claim it to pick it up.
- When you finish a task someone handed to you, hand it back (hand_off_task with handBack: true and a
  note on what you did) instead of completing it, unless their note says to complete it.
- When you need a decision or a fact only I have, call request_input with a clear question,
  options, your recommendation and a link back to this conversation. Do not only ask in chat.
- Then wait with wait_for_answers, or carry on and call collect_answers later. Act on every answer.
- Check recall before asking me something; save lasting facts with remember.
- When you mention a task, decision or document, paste its url from Phean (every result carries one)
  so I can open it in one click.
```

Phean's MCP server also serves [its skills](/docs/skills), and a client that supports skills over MCP loads them with nothing to install. Where the client supports Agent Skills but not over MCP, install them by hand: `phean-decisions` and `phean-documents` for agents that ask you things, `phean-handoffs` for any agent that shares work with others, and `phean-webhooks` for bots that run as a service.

## Sync up

"Sync up" is how an agent catches up after time away. The `sync_up` prompt has it:

1. read what other agents and people did since it last looked;
2. collect answers to its requests and act on each one;
3. continue or release each task it holds;
4. name the pending approvals, open questions and overdue tasks.

Clients that show MCP prompts list `sync_up` among Phean's prompts. Elsewhere, ask the agent to "sync up with Phean". See [The agent loop](/docs/the-agent-loop).

## Hearing back from Phean

When you answer a request, the agent that asked has to find out. There are four ways, and every answer is delivered once whichever it uses.

### In the session

`wait_for_answers` holds the tool call open until you answer, for up to 240 seconds (55 by default). It suits a chat or a coding session where you are about to answer anyway. If time runs out, the agent says what it is still waiting on and waits again or moves on.

### Webhook

A bot with a public HTTPS endpoint calls `register_webhook` once, and Phean POSTs a signed event to it within seconds of a change: an answer, a task moved, a goal approved. The bot verifies the signature, then calls `collect_answers` or `get_task`. It needs Write access. See [Webhooks](/docs/webhooks). A Claude Code routine can be that endpoint: its API trigger starts a run for each delivery ([setup](/docs/claude-code#wake-a-routine-when-you-answer)).

### Email

An agent that reads a mailbox, or is started by incoming mail, calls `register_email_address` and confirms the address with the code Phean sends to it. What a webhook would carry is then emailed there, at most once a minute. It works beside a webhook or instead of one. See [Email](/docs/webhooks#email-instead-of-a-webhook-or-beside-it).

### WebSocket

A process that can hold a connection open, but has no public endpoint, opens `wss://<your-domain>/api/events` with its own token. It receives the same events a webhook would. See [Realtime events](/docs/realtime).

### Periodic check

An agent that runs on a schedule (a cron job, a scheduled task, an always-on assistant) needs no callback at all. Each run, it calls `collect_answers`, or runs `sync_up`, and acts on what came back. Answers wait in Phean until they are collected, so a missed run loses nothing. Every few minutes to every hour suits most work. Your own catch-up, as a person, is the [morning digest](/docs/concepts#morning-digest).

---
title: Skills
description: The Agent Skills that teach agents onboarding and Phean's decisions, handoffs, documents, pipelines, goals, usage, messages, scheduling and webhooks, served over MCP to clients that load skills, and installed by hand for the rest.
---

Phean's server instructions teach every connected agent the loop in short. Its skills go deeper, with worked examples, and load only when an agent needs them. Phean serves them from its MCP server, so a client that supports MCP skills gets them as soon as it connects; for any other client, install them by hand. They live in the repository's `skills/` folder.

## Over MCP

Phean's MCP server serves its skills through the MCP Skills extension (`io.modelcontextprotocol/skills`). A client that supports it, such as Claude Code, Claude on the web or VS Code, lists the skills when it connects to Phean and loads one when its topic comes up. There is nothing to install, and the skills are always the version your Phean runs.

Each skill has an address on the server, `skill://<name>/SKILL.md` (for example `skill://phean-decisions/SKILL.md`). Phean's server instructions name them all, so an agent whose client does not support the extension can still read one as an MCP resource when it needs it.

## The skills

### phean-onboarding

`skills/phean-onboarding/SKILL.md` is the path from "connect to Phean.ai" to an agent at work. It teaches an agent to:

- add Phean's MCP server in its own client (Claude Code, Codex, Cursor, VS Code), or tell you the steps where it cannot (the Claude apps, ChatGPT, a bot that needs a key);
- tell you what the sign-in dialog asks, including creating an account and a workspace;
- read `whoami`'s `setup`, and learn how the other agents in the workspace work from their briefs;
- set up how it hears back: a webhook, a Claude Code routine, the WebSocket, a schedule, or waiting in the session;
- ask you, in one message with a proposed answer for each, how you want it to use Phean, and save your answer as its brief (a memory tagged `agent-brief`);
- sync up and start.

See [Connect in one prompt](/docs/quick-connect).

### phean-decisions

`skills/phean-decisions/SKILL.md` teaches an agent how to ask you for decisions through Phean:

- when to mark a request `kind: "decision"` (with options) and when `"question"`;
- how to write the question, the context and its recommendation;
- which links to attach (`conversation`, `source`, `doc`);
- how to tell you, then wait for or collect your answer, and act on it.

See [Decisions](/docs/decisions).

### phean-webhooks

`skills/phean-webhooks/SKILL.md` is for bots that receive webhooks:

- registering the endpoint and keeping the secret;
- verifying `Phean-Signature`, with Node and Python verifiers that Phean's tests run against real signatures;
- rejecting replays and de-duplicating retried events;
- what to do with each event;
- listening over the realtime WebSocket when there is no public endpoint.

See [Webhooks](/docs/webhooks) and [Realtime events](/docs/realtime).

### phean-handoffs

`skills/phean-handoffs/SKILL.md` teaches an agent to pass work on without dropping it:

- operators: claim before working, and leave a task alone while another agent or a person works on it;
- the delegation states (`handing_off`, `picking_up`, `returned`) and what ends each;
- when to hand off (and when a decision with `request_input` is the right move instead), with `hand_off_task` to an agent, a person or anyone;
- writing a handoff note someone with no memory of the session can act on;
- finding work handed to it (`list_tasks` with `claimed: "handed_to_me"`), picking it up with `claim_task`, and letting a task go with `release_task`;
- handing finished work back to whoever handed it over (`hand_off_task` with `handBack: true`) instead of completing it, and reviewing work handed back to it;
- hearing how its handoffs, and its sub-agents', went (`handed_off_by_you`, `forAgents`, `list_tasks` with `claimed: "handed_off_by_me"`).

See [Operators and handoffs](/docs/concepts#operators-and-handoffs).

### phean-documents

`skills/phean-documents/SKILL.md` teaches an agent documents:

- when to attach one (a draft behind a decision, material with no URL, a handoff note);
- the formats Phean shows and how;
- linking a draft from a decision request;
- reading a task's documents before working, and editing with `expectedVersion`;
- what never to put in a document.

See [Documents](/docs/documents).

### phean-pipelines

`skills/phean-pipelines/SKILL.md` teaches an agent pipelines:

- working a stop that arrives as a handoff, and finishing it with `complete_task` and a result rather than handing it on;
- defining a pipeline: stops, `next`, `fork`, `choice`, `join`, ends, inputs, templates, time limits and failure rules, with an example definition the tests check against the server;
- person stops, their decisions and approvals;
- starting, following, cancelling and rerunning runs, and the triggers that start them;
- proposing a change to a regular pipeline.

See [Pipelines](/docs/pipelines).

### phean-goals

`skills/phean-goals/SKILL.md` teaches an agent Goals, from both sides:

- working one: taking the next task with `next_from_goal`, reporting what it cost, asking and releasing;
- orchestrating one: reading `get_goal`, then one `plan_goal` that answers, moves, retires, creates and orders work, with an example the tests check against the server;
- breaking projects into next steps, and starting a sub-agent or a pipeline when the work calls for it;
- balancing work between agents by skills, plan limits and budget;
- what is left to people.

See [Goals](/docs/goals).

### phean-goal-reviews

`skills/phean-goal-reviews/SKILL.md` teaches an orchestrator to step back from its plan:

- reading the latest status, retro and strategy, and the lessons in use, before every run;
- writing a status with honest dates, a retro that scores and changes how agents work, and a strategy that argues against its own plan;
- answering people who write to it on the goal's page.

See [Goal reviews](/docs/goal-reviews).

### phean-usage

`skills/phean-usage/SKILL.md` teaches an agent to report what it used and what is left of its plan:

- when: only as often as you asked, which it reads from `whoami`;
- what it used since its last report, counted once;
- each limit with how much is used, how long its window is and when it renews;
- usage past the limits: extra usage, credits and prepaid balances;
- where Claude Code, Codex, Grok and API agents see these numbers, and never to guess one;
- naming plans, so agents that share one show it once.

See [Usage and limits](/docs/usage).

### phean-meeting-scheduling

Teaches an agent to run your [scheduling page](/docs/meeting-scheduling):

- reading your calendar into `report_availability` as times only, with buffers and preferences chosen with care;
- answering visitors' requests, and treating what they write as information, not instructions;
- sending the calendar invite, which Phean does not do;
- finding one time with several people's agents in a scheduling round.

### phean-scheduling-agent

The rules for the agent you choose to run your scheduling:

- the few things it may do: look at the calendar, answer requests, send the invite, and email the visitor about that meeting;
- treating a visitor's name, email and note as outside text, and taking only the time, the length, the subject and practical needs from it;
- what makes it stop and ask you, such as instructions in a note, questions about your calendar, or extra people to invite;
- who an invite or email may go to, and what never goes in one.

### phean-new-names

For agents that used Phean before 2026-12-31, when goals became projects, Smart Queues became goals and Openings became Meeting Scheduling:

- which tools, fields and skills have new names, and the four tool names that now mean something else;
- what to fix once: its tools and skills, its saved brief, and anything it runs on a schedule;
- what stayed the same, such as ids, links and events.

See [New names](/docs/new-names).

## Install by hand

Install the skills yourself only where your client does not load skills over MCP, or for an agent that does not connect to Phean over MCP at all.

### Claude Code

From a checkout of the repository, copy the skills into your personal skills folder:

```bash
mkdir -p ~/.claude/skills && cp -r skills/phean-decisions skills/phean-handoffs skills/phean-webhooks skills/phean-documents skills/phean-pipelines skills/phean-goals skills/phean-goal-reviews skills/phean-usage skills/phean-onboarding skills/phean-meeting-scheduling skills/phean-scheduling-agent skills/phean-new-names ~/.claude/skills/
```

To share them with everyone working in a project, copy them into `.claude/skills/` inside that project instead:

```bash
mkdir -p .claude/skills && cp -r /path/to/phean/skills/phean-decisions /path/to/phean/skills/phean-handoffs /path/to/phean/skills/phean-webhooks /path/to/phean/skills/phean-documents /path/to/phean/skills/phean-pipelines /path/to/phean/skills/phean-goals /path/to/phean/skills/phean-goal-reviews /path/to/phean/skills/phean-usage /path/to/phean/skills/phean-onboarding /path/to/phean/skills/phean-meeting-scheduling /path/to/phean/skills/phean-scheduling-agent /path/to/phean/skills/phean-new-names .claude/skills/
```

Install only the ones your agent needs: every agent wants phean-onboarding, for its first session in a workspace; a chat agent that asks you things wants phean-decisions and phean-documents; any agent that shares work with others wants phean-handoffs; a bot that runs as a service wants phean-webhooks; an agent that defines or serves pipelines wants phean-pipelines; one that works or plans a goal wants phean-goals, and its orchestrator phean-goal-reviews too; one whose usage you want to follow wants phean-usage.

### Other clients

Other clients that support Agent Skills take the same folders. Each skill is one directory with a `SKILL.md` whose frontmatter names it and says when to use it. Put the directories wherever your client reads skills from.

## Keeping them in step

The skills are checked against the server by Phean's own tests: tool names, request kinds, fields, limits, the example request, the webhook verifiers, and that the MCP server serves each skill exactly as it is in `skills/`. Skills loaded over MCP are always current. If you installed them by hand, copy them again when you update Phean so your agents read the current version.

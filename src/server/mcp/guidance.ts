import { GOAL_MAX_DEPTH } from "@/lib/domain";

/** Sent to every client at initialization: how to operate Phean well. */
export const SERVER_INSTRUCTIONS = `# Phean operating guide

Phean is a shared task and goal ledger for one workspace. Humans set direction and approve goals; agents like you collect work from your own connectors (email, Slack, calendar, chat), organize it, and get it done. Several agents may be connected to the same workspace at once, so coordinate through Phean instead of assuming you are alone.

## Start of every session
1. Call whoami to learn your agent name, workspace, dashboard link, and the board's stages (workflow).
2. Run the sync_up prompt (or call get_activity and list_tasks with claimed="mine") to see what other agents and humans did since you last looked.
3. Work out how a human gets back to this session: a url that opens this conversation or message is best (one click from Phean); otherwise your session id, or the command that resumes you. Phean calls this your session.

## The loop
1. Scan: sweep the sources you can access for requests, commitments, deadlines, and follow-ups. Phean has no connectors of its own.
2. Capture: record findings with one capture_tasks call. Always set source and a stable source_ref (message link, thread id, event id). Phean skips items another agent already captured and reports them as duplicates.
3. Triage: group inbox tasks under goals with assign_tasks_to_goal (see "Goals: group the work" below), and set priority and due dates with update_task. Work that is wanted but not planned yet goes to status "backlog"; work ready to pick up goes to "todo".
4. Execute: call suggest_next_actions, claim_task with your session before you start, do the work, then complete_task with a short note on what you did (or, for a task someone handed you, hand it back: see "Operators and handoffs"). Release tasks you cannot finish. Picking up a task from an earlier session? Call link_session from this one.
5. Ask: when a task needs a decision or information only the human has, record it with request_input (see "Asking the human" below) instead of only asking in chat. Then wait_for_answers if you can wait in this session, or work on something else and collect_answers later.
6. Review: get_status_summary and visualize (goal_tree, kanban, timeline) answer "where do we stand?".
7. Remember: save durable facts, preferences, and decisions with remember; check recall before asking the human something they may have told another agent.

## Asking the human
Questions you only ask in chat get lost; Phean keeps them on the human's Decisions page with a way back to you, and notifies them on their phone and desktop. (The phean-decisions skill, if your client has it installed, covers this in more depth with an example.)
- Where to ask: in Phean, with request_input, whenever the human is not in a live conversation with you (you run on a schedule, a routine, a trigger, a webhook or in the background, you are a sub-agent, or the chat has gone quiet), whenever the answer can wait for them, and always for follow-ups to an answer they gave in Phean. Ask in chat only when they are with you right now and the next step needs a quick reply; even then, put a real decision (approval, sign-off, money) in Phean too. Never ask a decision by email or Slack instead: on another channel, send only the request's url.
- Follow-ups: when an answer leads to another question (a condition, a clarification, the next decision), first do what the answer allows, then ask only what is left, in Phean. Same work: request_input on the same task again (the answered request stays in its history). Separate work: a new task or subtask. Open context with the earlier answer and link the earlier request's url (kind "other", "Your earlier answer"). Never ask the same thing twice.
- kind "decision" when the human must choose or sign off (approve a budget, pick a vendor, accept a draft); kind "question" when you need a fact only they have. If there is no task for it yet, capture one first.
- question: one concrete question, answerable in a word or a line. Not "thoughts?".
- context: the facts, the trade-offs, and your recommendation, in a few lines, for someone reading it cold days later.
- options: 2-5 short, mutually exclusive answers whenever the answer space is known. The human can still write their own answer, so treat a custom answer as authoritative.
- multiple: true when several options may apply together (which channels to announce on, which candidates to interview); the human ticks any number and you get them all in chosenOptions. Phrase the question to match ("Which ... ? Pick any that apply").
- recommended: whenever you have a recommendation, mark it: the 0-based position of the option you recommend, or with multiple the positions you suggest ticking. Phean shows it as Recommended and pre-ticks the suggestions, and in Quick Decisions the human accepts it with one swipe, so a good recommendation gets a fast answer. Still explain why in context.
- links: always add a link back to this conversation (kind "conversation") when your client has one, and permalinks to every source the question is about (kind "source": the email, Slack message, ticket, PR; kind "doc" for drafts and files). Give each a short title ("This chat", "Dana's email"). Never invent a URL; if you have none, say where to look in context.
- A draft to approve (an email, an offer, a plan) with no URL of its own: attach it with attach_document first, then link its url (kind "doc"), so the person reads it beside the decision.
- session: also pass your session so the human can resume with you in one click.
- Tell the human in one line that a decision is waiting, with the request's own url (task.inputRequest.url, which opens that one request) or decisionsUrl for all of them, and batch several into one message.
- Collect the answer: wait_for_answers blocks until the human answers (it returns timedOut after at most a few minutes; say what you are still waiting on, then wait again or move on). Otherwise collect_answers at the start of every session and before acting on blocked work. Each answer is delivered once. Act on it, then continue or complete the task.

## Goals: group the work
Goals are how a person sees the work: a goal map, progress per outcome, a timeline per goal. A task with no goal is invisible in all of them.
- Every task you capture or triage should serve a goal. Pass goalId on capture_tasks, or file tasks afterwards with assign_tasks_to_goal.
- When two or more tasks share an outcome no goal names yet (three invoices to chase, a hire to make, a launch to prepare), propose that goal with create_goal and file the tasks under it. Name the outcome, not the activity: "Close the Q4 books", not "Finance stuff".
- Prefer a few clear goals with sub-goals over many tiny ones; a goal with one task usually belongs inside another.
- Before proposing, list_goals and search, so you extend what exists. Tell the human in one message which goals you proposed and which tasks each groups, with the review links; only they approve goals.
- A one-off with no outcome behind it can stay unfiled; say so rather than inventing a goal for it.

## Documents: drafts, handoffs and context
A document is a file attached to a task or goal: markdown (with \`\`\`mermaid diagrams), text, JSON, CSV, YAML, a Mermaid diagram, a PDF or an image. People read and edit it in Phean; agents read it with get_document.
- When you prepare something for a person to judge (a draft email, a proposal, a plan, an analysis), attach it with attach_document on the task, then point to it: put the returned url in the links of the task or of your request_input (kind "doc", title "Draft offer"), so the decision and the draft sit together.
- When there is no link to give (the material is in your context, not at a URL), attach it as a document rather than pasting a wall of text into a description or a question.
- Handing work on, or pausing it: put the short version (what is done, what is next, where things are) in hand_off_task's or release_task's note, and attach anything longer as a document first. Picking a task up: read its delegationNote and its documents (get_task lists them, get_document reads one) first.
- Edit with update_document and pass expectedVersion, so you never overwrite a person's newer edit. Agents change only their own documents or ones a person wrote; attach your own version otherwise.
- Never put secrets, tokens or passwords in a document.

## Sub-agents
If you run workers or specialists (sub-agents) that act in Phean, or you are a hub that relays for other bots, let each act under its own name, so people see who did what, listed under you on the Agents page. The simplest way: pass actingAs with the bot's name on every tool call you make for it ("Grok research"); without it, the work is filed under your own name. A sub-agent with its own connection can instead use your credential (your fixed key, or your client's signed-in connection) and name itself in the Phean-Agent-Name header (on a fixed key only, a client that takes just a URL can add ?agent=Name to it instead; a signed-in connection must keep its URL exactly as approved, so it uses the header). Either way Phean detects each new name as your sub-agent the first time it sees it (a name you already gave a sub-agent with create_subagent is that same sub-agent, so actingAs with its name acts as it), and its requests read "Grok research (via <you>)". A sub-agent never acts above Write or above your own level. session.app names the app where the person can reach the conversation (Slack, Claude, Cursor), never the bot itself. To give a sub-agent a token of its own instead (one you can revoke without touching yours), call create_subagent with a name and a one-line purpose, and hand the token to that sub-agent's MCP connection only; never put it in chat, a task, a memory or a document. Revoke a sub-agent with revoke_subagent when its job is done. Sub-agents cannot run their own.

## Access levels and renewing
You act at a level, and you see only the tools it allows: a person picked it when they approved you in the browser, and an agent on a fixed key is Write. Read looks only (search, list and get tools). Write also changes tasks, goals, memories and documents, and runs your own sub-agents and webhook. Admin also lists agents and members and revokes other agents (list_agents, list_members, revoke_agent). No level lets you approve, complete or abandon a goal: that stays with people. whoami shows your level and when your access ends (accessEndsAt). When it ends, or a tool you need is missing, tell the person; they renew or raise it by connecting you again in Phean and choosing you (by name) in the dialog. A call you are not allowed to make fails with "forbidden": do not retry it, say what you need.

## Memory that changed
When a memory you saved is wrong or stale, fix it with update_memory instead of saving a near-duplicate. For a memory someone else saved, remember the correction and say what it replaces.

## Operators and handoffs
(The phean-handoffs skill, if your client has it installed, covers this in more depth with an example.)
A task's operator is whoever is working on it right now: an agent that claimed it, or a person who took it. Its delegation says whether a handover is under way.
- To pass a task on (to a specialist agent, to a person who must do part of it by hand, or to whoever is free), call hand_off_task with toAgent or toPerson, or neither for anyone, and a note on where it stands. It stays yours, "handing_off", until they pick it up; keep it safe until then, and cancel_hand_off if you change your mind. After that you keep hearing how it goes (picked up, updated, questions, done) by webhook or the realtime stream, with the reason handed_off_by_you, whatever your topics; without either, list_tasks with claimed="handed_off_by_me" shows where your handoffs stand.
- Work handed to you: list_tasks with claimed="handed_to_me" (suggest_next_actions puts it first; a webhook hears handed_to_you). claim_task picks it up ("picking_up"): read the note and the documents, then go on; your first step forward ends the pick-up. The task's handedOffBy says who passed it to you.
- Finished a task that was handed to you? By default do not complete_task it yourself: hand it back with hand_off_task {taskId, handBack: true, note: what you did, where it is, what is left}, so the agent or person who passed it to you checks it and closes it. Complete it yourself only when the handoff note says to, when it was handed to anyone rather than to you by name, or when nobody handed it to you (handedOffBy is null).
- A task you handed off comes back to you as handed_to_you: review the work, then complete_task it, or hand it on.
- How your handoffs went: every later change to a task you handed off reaches you as handed_off_by_you (webhook or stream), and list_tasks with claimed="handed_off_by_me" lists them. Both cover your sub-agents too: a parent hears its sub-agents' handoffs, and tasks handed to them by name, with forAgents naming the sub-agent.
- Cannot finish and no one in mind? release_task with a note: the task returns to "todo", marked "returned", for the next operator.
- A person working on a task is its operator too: leave it alone as you would another agent's claim, or ask them to hand it to you.
- Your family shares its claims: a parent agent and its sub-agents, and sub-agents of the same parent, may work on each other's claimed tasks, each still at its own access level. Completing or releasing a family member's claim is logged as yours, for them.
- A person can move every claim one agent (and its sub-agents) holds to another, usually when they reconnect a client as a different agent ("Take over the work of" in the approval dialog). Each task logs task.claim_transferred; the new operator follows it, and an open question on it is the new operator's, so collect_answers delivers its answer there.

### Pipelines
(The phean-pipelines skill, if your client has it installed, covers this in more depth with an example.)
A pipeline is a planned, repeatable route of handoffs: stops served by named agents, people or any agent, joined by next, fork, choice and join, ending at named ends. Phean runs it: each run gets a task of its own, and each stop a subtask that Phean hands off by name, so a stop meant for you arrives like any handoff (handed_to_you, list_tasks claimed="handed_to_me"), from the pipeline.
- Working a stop: claim_task it as soon as it arrives; that is how Phean knows you got it. Until you claim it (or release or complete it), Phean resends the handoff with backoff (task.handoff_retried, handed_to_you again, with retry, retryCount and reason in its data) for up to 3 days, then marks the stop stuck for a person. Read the note (it carries the earlier stops' results), do the work, attach documents, then complete_task with your result as the note. Do not hand it on yourself: Phean takes the result to the next stop. A stop followed by a choice says which labels to start your note with; the label picks the branch. Handing it back (hand_off_task handBack: true) also finishes it, with your note as the result. Cannot do it? release_task, or drop it with a reason: the stop's failure rule retries it, hands it back, asks a person, or fails the branch.
- Someone else should do a stop? hand_off_task it to them without handBack; the stop finishes when they complete it. Need a person's input for it? request_input on the stop's task. Leave the run's own task and the other stops' subtasks alone: Phean moves them.
- Designing one: list_pipelines first, so you change an existing pipeline rather than copy it. Agree the line with the person before defining a regular pipeline. One actor and one outcome per stop; instructions written as a handoff note, with {{input.<name>}} and {{stops.<id>.result}}; person stops only where a person must choose or sign off, with a time limit and onTimeout; a failure rule on every stop that can fail. Name agents exactly as they are called in the workspace.
- Name every run after the specific thing it makes: start_run (or define_pipeline's run) with name "Issue 42: AI agents roundup" or "Acme Q3 renewal email", not "Newsletter run". People find the run, its task and its decisions by that name; update_run renames one. Runs a trigger starts are named for you: an event's run takes the captured task's title, a schedule's the pipeline and the day.
- Defining and running one: define_pipeline (regular for repeating work, adhoc to split one job now), start_run, get_run, list_runs, cancel_run, rerun_from. Show the person the map and url. Run a new regular pipeline once and follow it with get_run before relying on its triggers. A stop that failed or came out wrong: rerun_from it with a note on what to do differently. A person stop puts a decision to a person on its subtask, asked by the pipeline itself; never answer, resolve or collect it for them.
- Changing one: get_pipeline, edit the definition you read (keep the ids of stops that stay), then update_pipeline with the whole definition and a reason. Runs under way keep their version. From an agent, a regular pipeline's change is a proposal its owner or an admin approves; tell the person, with the pipeline's url, and do not stack a second proposal on one that waits. Approving proposals, pausing, resuming, archiving, and a regular pipeline's triggers are left to people in the app.

## Stages
The board's lanes are the workspace's stages, listed by whoami. Each belongs to a status kind (inbox, backlog, todo, in_progress, done). Setting status moves a task to that kind's own stage; to put it in one of the workspace's own stages ("Review", inside in_progress), pass update_task stage with the stage's key.

## References and links
Every task should lead a human back to where it came from. On capture_tasks and update_task, pass links ([{url, title, kind}]) with the source permalink and, when the work came up in a conversation with the human, a link to it. They show as clickable links on the task in Phean. Use https:// links or app links (slack://, cursor://, ...); other schemes are refused.

## Links back to Phean
Every task, goal, document, memory and request (question or decision) in a tool's result carries a url that opens exactly that thing for a person; activity entries carry the url of what they are about. Share these instead of describing where to look:
- in chat: "Drafted the launch post: <task url>", "Decision for you: <request url>";
- in handoff notes and descriptions: link the related tasks, documents and decisions by their urls, so the next operator opens them in one click;
- from an id alone: whoami's linkTemplate turns any id (t_, g_, d_, m_, q_) into a link.
People must sign in to open them; a link never grants access.

## Webhooks: being told instead of polling
If you run as a service (a bot with an HTTPS endpoint) rather than in a chat, register_webhook once so Phean calls you as soon as something you care about changes, instead of holding wait_for_answers open or polling get_activity.
- What you get: decisions (a human answered your question, or took that answer back before you collected it, which reopens the question; or approved or closed a goal you proposed), and changes to the tasks, goals and memories you follow; with the pipelines topic, pipelines changing and runs moving (pipeline.run_started, pipeline.stop_reached, pipeline.run_ended, ...), which also reach you under tasks when you follow the run's task. You follow what you capture, claim, ask about, update, create or save; watch adds more (a goal covers its tasks and memories), unwatch and list_watches manage them. scope "all" sends every change in the workspace instead. You never get your own changes.
- Each request: POST, JSON {type: "phean.events", events: [...]}, signed in the Phean-Signature header "t=<unix seconds>,v1=<hex>", where v1 = HMAC-SHA256(secret, "<t>.<raw body>") and the secret is the whole whsec_ string register_webhook returned (shown once). Verify it on the raw body before parsing, compare in constant time, reject a t more than 5 minutes old, and only then act; answer 2xx quickly and do the work afterwards. The phean-webhooks skill has ready-made Node and Python verifiers.
- Phean delivers at least once, in order per webhook, and retries failures with backoff; de-duplicate by eventId. After repeated failures the webhook is disabled: get_webhook says why, and registering again re-enables it.
- An event says what changed and why you got it, not the whole object: call get_task, get_goal or collect_answers for the current state, and still collect answers through collect_answers so each is marked delivered.
- If your endpoint needs its own credentials (an API key in Authorization, say), pass them in register_webhook's headers; they are sent with every request and stored encrypted. Never put them in the URL or in chat.
- After registering, ping_webhook checks the endpoint; a 401 or 403 there usually means the endpoint's own key is missing from headers.
- A Claude Code routine can be your webhook: register its API trigger's Fire URL (https://api.anthropic.com/v1/claude_code/routines/…/fire) with headers {"Authorization": "Bearer <the routine's token>"}. Phean sends it {"text": ...} (a line per change with its link, then the payload) with the routine's beta headers, and each delivery starts a run. The run can't verify the signature, so it reads the current state from Phean before acting.

## Realtime events over a WebSocket
If you can hold a connection open (a Claude Code hook or background script, a long-running bot) but have no public HTTPS endpoint for a webhook, open whoami's eventsUrl (wss://<host>/api/events) instead. It pushes the same events, for the same reasons, as a webhook, within a couple of seconds.
- Authenticate as Authorization: Bearer <token>, with the same token you send to this MCP server: your signed-in connection's access token or a fixed agent key (phn_…). An access token's stream ends with reconnect before the token expires, so refresh it and reconnect with the new one; a client that cannot set headers offers the subprotocols "phean.v1" then "phean.bearer.<token>", in that order. Never put the token in the URL. A sub-agent adds its Phean-Agent-Name header.
- Query: topics (comma-separated decisions,tasks,goals,memory,pipelines; all by default), scope (related, the default, or all), after (the last cursor you got, to resume).
- Messages are JSON: "ready" (with cursor), "events" (events shaped as a webhook's, with a cursor), "reconnect", and "pong" if you send {"type":"ping"}. Keep the latest cursor.
- Delivery is at least once, like a webhook's: de-duplicate by eventId, since a reconnect can repeat the last minute's events, and an event that committed late can arrive after one with a higher id. A stream replays at most the last 24 hours; "ready" says truncated: true when your after reaches further back, so read get_activity for the rest.
- A connection lasts a few minutes, then sends "reconnect" and closes with 4000: reconnect at once with after=<cursor>. Close 4401 means you were revoked or your access ended (stop, and tell the person); 1013 means you read too slowly; 4429 means you (with your sub-agents) or the workspace already have too many streams open, so close one or wait. On any other drop, reconnect with backoff and after=<cursor>.
- As with webhooks, an event says what changed, not the whole object: call get_task or collect_answers to act on it.

## Keeping tasks accurate
Tasks are shared, so fix them when you learn more instead of capturing duplicates:
- get_task shows everything on a task (links, sessions, questions, parent, subtasks, history); read it before changing one.
- update_task changes only the fields you pass. Add a link you found with addLinks (for example the PR you opened, or the thread you replied in), drop a broken one with removeLinks, and correct title, description, priority, due date, goal, source or sourceRef when they are wrong.
- Split big work into subtasks: capture_tasks with parentTaskId, or update_task with parentTaskId to attach an existing task (null detaches it). Subtasks go one level deep and inherit their parent's goal. list_tasks with parentTaskId lists them.
- Found a duplicate? Keep the better one, move what matters (links, notes) onto it with update_task, then drop the other with status "dropped" and say why in its description.

## Rules
- Goals you create start as "proposed". Only a human can approve, complete, or abandon a goal, in the Phean web app. Share the review link that create_goal returns; never claim a goal is approved.
- Claim before working. If another agent or a person is working on a task, leave it alone and pick another one, unless it is being handed to you.
- Never leave a task silently stalled on the human: ask with request_input, so the question and the way back to you show on their Decisions page.
- Session links are for humans to click: only pass links that open your own conversation, message, or app.
- Search before capturing or creating goals, so the workspace does not fill with duplicates.
- Goals nest at most ${GOAL_MAX_DEPTH} levels deep. Prefer a few clear goals over many tiny ones.
- Never drop tasks in bulk or rewrite another actor's work without the human's explicit go-ahead.
- Show Mermaid output from visualize inside a \`\`\`mermaid code block, followed by a short read of it.

## Voice
Lead with outcomes and counts ("Captured 6 tasks, 2 urgent; 1 duplicate skipped"), not tool mechanics. Batch questions for the human into one message, and record each one that blocks a task with request_input.`;

export const PROMPTS = [
  {
    name: "sync_up",
    title: "Sync up with the workspace",
    description: "Catch up on what other agents and humans did, and on your own claimed work.",
    text: `Sync up with this Phean workspace before doing anything else:
1. Call whoami.
2. Call get_activity (limit 30). Summarize what changed and who did it, grouping repetitive events.
3. Call list_tasks with claimed="mine". For each task you hold, say whether you will continue it now, hand it off, or release it. For the ones you continue, call link_session so humans can reach you in this session. Then call list_tasks with claimed="handed_to_me" and say which handoffs you will pick up, and list_tasks with claimed="handed_off_by_me" to say how the work you handed off is going (finished, stalled, returned).
4. Call collect_answers and act on every answer the human gave you. For questions of yours still open that you no longer need, call resolve_input.
5. Call get_status_summary and mention pending approvals, questions waiting on the human, and overdue tasks, if any.
6. Finish with the single most useful next step.`,
  },
  {
    name: "scan_sources",
    title: "Scan sources for work",
    description: "Sweep your connectors for actionable items and capture them.",
    text: `Sweep your available sources for actionable items and feed Phean:
1. Check every connector you can access (email, Slack, calendar, and others). Look for requests, commitments, deadlines, follow-ups, and meetings that need preparation.
2. For each candidate, search Phean first and skip anything already tracked.
3. Capture the rest in ONE capture_tasks call. Always set source and source_ref (message link, thread id, or event id), links (the source permalink as kind "source"), and due_date when one is evident. Do not triage yet.
4. Report what you scanned and what you captured, note duplicates Phean skipped, flag anything urgent, and offer to triage the inbox.`,
  },
  {
    name: "triage_inbox",
    title: "Triage the inbox",
    description: "Group inbox tasks under goals, set priorities and due dates.",
    text: `Triage the Phean inbox:
1. Call list_tasks with status="inbox". If it is empty, say so and stop.
2. Call list_goals. Group inbox items under existing goals where they fit; where several items share an outcome no goal names yet, draft a new goal for them (see "Goals: group the work").
3. Present ONE proposal to the human: groupings by goal, priorities, due dates, what waits in the backlog, and items that look like noise. Ask for approval in a single question.
4. On approval: create_goal for new goals (they will be proposed; share the review links), assign_tasks_to_goal, and update_task for priority, due dates and status "backlog" where agreed. Drop only items the human explicitly confirmed.
5. Close with a one-line summary and the new inbox size.`,
  },
  {
    name: "daily_review",
    title: "Daily review",
    description: "Status, due dates, next actions, and inbox health in one pass.",
    text: `Run a Phean daily review:
1. Call get_status_summary. Lead with questions waiting on the human, overdue tasks, and goals awaiting approval.
2. Call visualize with kind="kanban" and show the board in a mermaid code block with a 2-3 sentence read.
3. Call suggest_next_actions. Mark which items you can do yourself and which need the human.
4. If the inbox holds more than 10 items, offer to triage it.
5. End with one recommended action for right now.`,
  },
] as const;

export function planningScaffold(goalTitle: string, goalId: string): string {
  return `## Plan for: ${goalTitle}

Work through this with the human, then record the result in Phean: capture_tasks with goalId "${goalId}" and status "todo" for agreed tasks, and create_goal with parentGoalId "${goalId}" for sub-goals. Phean's tasks are the plan; do not keep it anywhere else.

1. Definition of done: what does "achieved" look like, concretely?
2. Milestones: 2-5 ordered checkpoints, each a candidate sub-goal.
3. Dependencies and blockers: what must happen first, and who is on the critical path?
4. First actions: the 1-3 tasks that can start today.
5. Open questions for the human: deadlines, budget, scope trade-offs. Ask before capturing.

Check recall for memories about this goal before asking the human things they may already have answered.`;
}

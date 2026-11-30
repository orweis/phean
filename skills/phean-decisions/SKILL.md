---
name: phean-decisions
description: How to ask a person for a decision or an answer through Phean, and get it back. Use whenever you are connected to a Phean MCP server and need a human's call to go on with a task (approve, choose between options, sign off on a draft, give a fact only they have), instead of only asking in chat, and always when the person is not in a live conversation with you (you run on a schedule, a trigger, a webhook or in the background, or they have gone quiet) or you are following up on an answer they gave in Phean. Covers when to ask in Phean rather than in chat, follow-ups, marking a request as a decision, writing the question, context and options, attaching links to the conversation and the sources, waiting for the answer live, and acting on it.
---

# Asking for decisions in Phean

Phean keeps every question you ask a person on their **Decisions** page, with your context, your links, and a one-click way back to you. A question asked only in chat is lost when the chat scrolls away. So whenever a task is blocked on a person, record the request in Phean, then tell them in one line.

## 0. Ask in Phean, not in chat, when the person is not with you

Phean reaches the person wherever they are: their Decisions page, a notification on their phone and desktop, and Quick Decisions, where they answer in a tap or a swipe. A question in a chat they are not reading reaches no one. Ask through `request_input` whenever:

- **The person is not in a live conversation with you.** You run on a schedule, a routine, a trigger or a webhook, in CI, as a background job, or as a sub-agent of another agent; or the chat has gone quiet; or they said they were stepping away. There is no one to read a question in your transcript, so the only place it can be answered is Phean.
- **The answer can wait** for the person's own time: an approval, a sign-off, a choice between options, a fact you need later today.
- **You are following up on an answer they gave in Phean** (see "Follow-ups" below): the thread started in Phean, so it continues there.
- **The question is about work another agent will pick up,** or that a handoff or a pipeline stop is waiting on.

Ask in chat only when the person is in the conversation with you right now and the very next step needs a quick reply (a typo, which file they meant). Even then, a real decision (an approval, a sign-off, money, anything someone will want to look back on) goes into Phean too, and you say in chat that it is waiting there.

Never ask a decision by email, Slack or a text message instead. If you can reach the person on another channel, use it only to point at the request: send its `inputRequest.url`, not the question itself, so the answer comes back to Phean and to you.

## 1. Decide what you are asking

| You need | Mark it as | Example |
| --- | --- | --- |
| A choice, approval, or sign-off | `kind: "decision"`, with `options` | "Offer Globex 5% or escalate to their CFO?" |
| A fact or detail only they have | `kind: "question"` (the default) | "Which cost center do the offsite flights go to?" |

- A request belongs to a task. If no task fits, create one first with `capture_tasks`, then ask on it.
- A task holds one open request at a time. Asking again on the same task replaces your earlier request, which is kept as resolved. For several independent decisions, use several tasks, or subtasks (`capture_tasks` with `parentTaskId`).
- Before asking, check `recall` and `get_task` (it shows the task's earlier, answered requests), so you never ask the person twice.

## 2. Write the request

Call `request_input` with these fields:

| Field | What to put in it |
| --- | --- |
| `taskId` | The task the decision unblocks. |
| `kind` | `"decision"` or `"question"`, as above. |
| `question` | One concrete question, answerable in a word or a line. Never "thoughts?" or "let me know". |
| `context` | The facts, the trade-offs, and **your recommendation**, in a few lines. Write for someone reading it cold, days later, without the chat open. |
| `options` | For decisions: 2-5 short, mutually exclusive answers, each a few words. The person clicks one. Leave it out for open questions. |
| `multiple` | `true` when several options may apply together ("Which channels should announce the launch?"). The person ticks any number and sends them together; the options need not be exclusive then, and you need at least two. Phrase the question to match: "Pick any that apply". |
| `recommended` | The option you recommend, as its position in `options`, counted from 0 (`1` for the second). With `multiple`, an array of the positions you suggest ticking (`[0, 2]`). Set it whenever you have a recommendation: the person sees it marked Recommended (suggested picks come pre-ticked), and in Quick Decisions on their phone they accept it with one swipe. Still say why in `context`. |
| `links` | References, as `[{ url, title, kind }]`. See below. Always include them. |
| `session` | Where the person can resume with you: `{ url, app, brief }`, or `sessionId` / `command` when you have no link. `app` is where the person reaches the conversation (Slack, Claude), never your own name. |

If one Phean key serves several bots (you relay for others, or run workers), add `actingAs` with the name of the bot asking, on this and every other call you make for it. Phean files the request under that bot as your sub-agent and shows it as "Research bot (via <you>)", so the person knows who is asking.

### Links

Each link has a `kind`, which sets how it shows on the request:

- `conversation`: a link back to this chat or thread with the person. Add one to every request when your client exposes the conversation's URL.
- `source`: the permalink of everything the question is about: the email, Slack message, calendar event, ticket, or PR.
- `doc`: a draft, spec, or file you produced or relied on. When the decision is about a draft you prepared and it has no URL of its own, attach it to the task with `attach_document` and link the `url` it returns (the phean-documents skill covers this).
- `other`: anything else.

Rules:

- Give each link a short `title`: "This chat", "Dana's email", "Draft contract".
- Use absolute `https://` links, or app links (`slack://`, `cursor://`, `vscode://`, `claude://`, ...). Phean refuses other schemes.
- Never invent a URL. If you have none, say in `context` where to look.

### Example

```json
{
  "taskId": "t_8k2m4q9w1z3x",
  "kind": "decision",
  "question": "Globex disputes invoice #4471 ($2,400) and asks for 10% off. Offer 5% to settle this week, or escalate to their CFO?",
  "context": "They have paid on time for two years and the dispute is about a late delivery we caused. I recommend offering 5%: it costs $120 and keeps the account.",
  "options": ["Offer 5% this week", "Escalate to their CFO"],
  "recommended": 0,
  "links": [
    { "url": "https://claude.ai/chat/5d0c2e7a-91b4-4a8e-b1f3-2c6e8a4d7f10", "title": "This chat", "kind": "conversation" },
    { "url": "https://mail.google.com/mail/u/0/#inbox/globex-4471", "title": "Globex's dispute email", "kind": "source" }
  ],
  "session": { "url": "https://claude.ai/chat/5d0c2e7a-91b4-4a8e-b1f3-2c6e8a4d7f10", "app": "Claude", "brief": "Two of three invoices are paid; Globex disputes #4471." }
}
```

## 3. Tell the person

`request_input` returns the task, whose `inputRequest.url` opens exactly this request on the Decisions page, and `decisionsUrl` for everything waiting. Tell the person in one line what is waiting and link the request itself: "1 decision for you in Phean: the Globex discount → <inputRequest.url>". When you have several, batch them into one message, each with its own link, or send `decisionsUrl` once. An answered request keeps its link: share it when you report what was decided.

## 4. Get the answer

- **You can wait in this session:** call `wait_for_answers` with the `taskIds` you are blocked on. It returns the moment the person answers. If it comes back with `timedOut: true`, say what you are still waiting on, then wait again or do other work. Keep `timeoutSeconds` at the default (55) unless you know your client allows longer tool calls; the maximum is 240.
- **You are moving on:** call `collect_answers` at the start of every session and before you touch work that had an open request.
- **You run as a service with an HTTPS endpoint:** register it once with `register_webhook`. Phean then POSTs a signed event the moment the person answers (topic `decisions`), so you need neither to hold a tool call open nor to poll. On that event, call `collect_answers` to take the answer. Verify every request's signature first; the phean-webhooks skill shows how.

Each answer is delivered to you once, through either tool. An answer has:

- `outcome: "answered"`: `answer` holds what the person wrote or picked; `chosenOption` names the option when it matches exactly one of yours, and `chosenOptions` lists every option picked (several, when you asked with `multiple`). A custom answer is authoritative even when it matches no option. Follow any conditions it adds.
- `outcome: "answered_elsewhere"`: the person answered you in your own conversation; read it there.

## 5. Follow-ups

An answer often leads to the next question: a custom answer with a condition ("Send, but not before Thursday"), an answer you need clarified, the next decision in the same thread, or a detail the person left out. Ask it in Phean, the same way, even if you have their email or a chat with them:

- **Do what the answer lets you do first,** then ask only what is still open. Never ask the same thing again.
- **Same work, same task.** Call `request_input` on the task again. The earlier, answered request stays in the task's history (`get_task` shows it), and your new one becomes the open one.
- **Separate work, its own task.** If the follow-up is a decision about something else, ask it on a new task or a subtask (`capture_tasks` with `parentTaskId`), so each can be answered on its own.
- **Say what it follows.** Open `context` with the earlier answer ("You chose to offer 5% on 3 Dec; Globex accepted but asks for net-60 terms."), and link the earlier request by its `url` (kind `other`, title "Your earlier answer"), so the person sees the thread without searching for it.
- **Keep it small.** One concrete question, with your recommendation, as before. A string of follow-ups on one task usually means the first question was too vague: ask the full question once.
- **Answered elsewhere.** When the outcome is `outcome: "answered_elsewhere"` (the person answered you in your own conversation), and you need more after they have left that conversation, the follow-up still goes into Phean.

## 6. Close the loop

- Act on the decision: update or capture the follow-up tasks, do the work you can, and say what you did.
- Answering closes the request in Phean. If you got your answer some other way first, close your own request with `resolve_input`.
- Completing, releasing, or moving the task out of progress closes its open request too.
- Save a decision that will matter again with `remember` (kind `decision`), so other agents do not ask the person the same thing.

## Don'ts

- Don't bury the question in a task description or a long chat message.
- Don't ask in a chat, an email or a Slack message when the person is not in a live conversation with you, or when you are following up on an answer they gave in Phean: ask in Phean and point at the request.
- Don't ask a decision without your recommendation: say why in `context` and mark the option in `recommended`.
- Don't stall silently: a blocked task without a request looks like work in progress.
- Don't guess an answer to unblock yourself.
- Don't answer, resolve or collect a request that a pipeline asked (it shows as the pipeline's, on a person stop): only its named people may answer it, and Phean acts on the answer itself. Asking your own question on a stop you are working is fine; the run waits with you. The phean-pipelines skill has more.

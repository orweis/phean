---
name: phean-decisions
description: How to ask a person for a decision or an answer through Phean, and get it back. Use whenever you are connected to a Phean MCP server and need a human's call to go on with a task (approve, choose between options, sign off on a draft, give a fact only they have), instead of only asking in chat, and always when the person is not in a live conversation with you (you run on a schedule, a trigger, a webhook or in the background, or they have gone quiet) or you are following up on an answer they gave in Phean. Covers when to ask in Phean rather than in chat, follow-ups, marking a request as a decision, writing a clear title, question, summary and navigable full context, and options, attaching links to the conversation and the sources, waiting for the answer live, and acting on it.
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

The person sees your request in a list, decides from a card, and reads the full context beside it only when they need to. So write it in four layers, each readable without the next:

1. **`title`**: which call this is, in a list of others.
2. **`question`**: the one thing you need.
3. **`summary`**: enough to answer most of the time.
4. **`context`**: everything else, in sections they can jump between.

Call `request_input` with these fields:

| Field | What to put in it |
| --- | --- |
| `taskId` | The task the decision unblocks. |
| `kind` | `"decision"` or `"question"`, as above. |
| `title` | A headline naming the call: the subject and the choice, under 60 characters (Phean takes up to 80). The person picks the request out of a list by it. See "Titles" below. |
| `question` | One concrete question, answerable in a word or a line. Never "thoughts?" or "let me know". Keep the facts out of it: they go in the summary. |
| `summary` | What happened, what you recommend and why, in one to three sentences (up to 400 characters). It shows in full under the question, so the person can usually answer from it alone. See "Summaries" below. |
| `context` | The full context, in Markdown, for someone reading it cold days later without the chat open. For anything beyond a few lines, use `##` sections; see "Full context" below. |
| `options` | For decisions: 2-5 short, mutually exclusive answers, each a few words. The person clicks one. Leave it out for open questions. |
| `multiple` | `true` when several options may apply together ("Which channels should announce the launch?"). The person ticks any number and sends them together; the options need not be exclusive then, and you need at least two. Phrase the question to match: "Pick any that apply". |
| `recommended` | The option you recommend, as its position in `options`, counted from 0 (`1` for the second). With `multiple`, an array of the positions you suggest ticking (`[0, 2]`). Set it whenever you have a recommendation: the person sees it marked Recommended (suggested picks come pre-ticked), and in Quick Decisions they accept it with one swipe or one key. Say why in `summary`. |
| `links` | References, as `[{ url, title, kind }]`. See below. Always include them. |
| `session` | Where the person can resume with you: `{ url, app, brief }`, or `sessionId` / `command` when you have no link. `app` is where the person reaches the conversation (Slack, Claude), never your own name. `session.brief` is where your work stands, not the request's summary. |

If one Phean key serves several bots (you relay for others, or run workers), add `actingAs` with the name of the bot asking, on this and every other call you make for it. Phean files the request under that bot as your sub-agent and shows it as "Research bot (via <you>)", so the person knows who is asking.

### Titles

A title tells the person which decision this is among ten others, at a glance. Name the subject they know (the customer, the document, the person) and the choice. Leave out filler and anything the page already shows (who asked, that it is a decision, how urgent it is).

| Weak | Strong |
| --- | --- |
| Decision needed | Globex #4471: 5% discount or escalate |
| Invoice question | Courier for the signed Okafor contracts |
| Please review | Launch email: send now or after pricing |
| URGENT: approval for the thing we discussed | Q1 offsite: Lisbon or Porto |
| Follow up | Globex net-60 terms, after the 5% discount |

Without a title, the person's list shows the task's title, which names the work ("Chase Globex invoices"), not this call.

### Summaries

The summary is what a person reads before answering, usually the only thing. Write it so they could decide from it:

- **What happened**, in the terms they know: "Globex disputes invoice #4471 ($2,400) and asks for 10% off; the late delivery was ours."
- **What you recommend and why**: "I recommend offering 5% ($120) to keep a customer who has paid on time for two years."
- Plain sentences, no headings or bullets, nothing they would have to open something else to understand. Not a repeat of the question.

### Full context

`context` is the whole picture, for when the summary is not enough. It is Markdown, shown beside the card on a wide screen with an outline that jumps to each `##` section, so structure it. A one-paragraph context needs no sections. For anything longer, use these, in this order, leaving out any that do not apply:

```markdown
## Situation
What happened and what is at stake, with dates and amounts.

## Options
- **Offer 5% this week**: costs $120; Globex has said they would accept 5% to close it.
- **Escalate to their CFO**: keeps the full $2,400 but likely delays payment by a month.

## Risks
What could go wrong with your recommendation, and what you would do about it.

## Sources
What you read: the email thread, the delivery log. Link them in `links` too.
```

- Lists, tables, bold and links work; raw HTML does not. Keep it under 5,000 characters. A long draft, analysis or log goes in a document (`attach_document`, linked as kind `doc`), not in `context`.
- Never paste a whole email or chat: say what it says, and link it.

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
  "title": "Globex #4471: 5% discount or escalate",
  "question": "Offer Globex 5% to settle invoice #4471 this week, or escalate to their CFO?",
  "summary": "Globex disputes invoice #4471 ($2,400) over a late delivery we caused and asks for 10% off. I recommend offering 5% ($120): they have paid on time for two years and said they would accept it.",
  "context": "## Situation\nThe delivery for #4471 arrived nine days late because our courier lost a pallet. Globex's AP lead asked for 10% off on 2 Dec.\n\n## Options\n- **Offer 5% this week**: costs $120; their AP lead said in the thread they would accept 5% to close it.\n- **Escalate to their CFO**: keeps the full $2,400, but their CFO is out until January, so payment slips a month.\n\n## Risks\nOffering 5% may set a precedent for their other two open invoices, which were on time.",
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

`request_input` returns the task, whose `inputRequest.url` opens exactly this request on the Decisions page, and `decisionsUrl` for everything waiting. Tell the person in one line what is waiting, by its title, and link the request itself: "1 decision for you in Phean: Globex #4471: 5% discount or escalate → <inputRequest.url>". When you have several, batch them into one message, each with its own link, or send `decisionsUrl` once. An answered request keeps its link: when you report what was decided, name it by its title (answers come back with it as `title`) and share the link: "Decided: Globex #4471: offer 5%. I sent the offer → <url>".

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
- **Say what it follows.** Title it as the next step of the same subject ("Globex net-60 terms, after the 5% discount"), and open `summary` with the earlier answer ("You chose to offer 5% on 3 Dec; Globex accepted but asks for net-60 terms."), and link the earlier request by its `url` (kind `other`, title "Your earlier answer"), so the person sees the thread without searching for it.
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
- Don't ask a decision without your recommendation: say why in `summary` and mark the option in `recommended`.
- Don't leave out `title` and `summary`, and don't put the whole story in `question`: the person meets your request in a list, then on a small card.
- Don't stall silently: a blocked task without a request looks like work in progress.
- Don't guess an answer to unblock yourself.
- Don't answer, resolve or collect a request that a pipeline asked (it shows as the pipeline's, on a person stop): only its named people may answer it, and Phean acts on the answer itself. Asking your own question on a stop you are working is fine; the run waits with you. The phean-pipelines skill has more.

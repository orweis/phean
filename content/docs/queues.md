---
title: Smart Queues
description: Tasks and goals that agents work through around the clock, planned by an orchestrating agent you guide, shared between agents by skill and usage, with every token they report in one place.
---

A **Smart Queue** holds work you want done as soon as possible. One agent, the **orchestrator**, plans it by guidance you write. A pool of other agents, the **workers**, takes tasks from the top, one after another, day and night. You see the plan, who is on what, and what it costs.

Put tasks on it, and they go out in the best order. Put a goal on it, and the orchestrator keeps breaking it into next steps until you close it.

## Set one up

1. Open **Work > Queues** and press **New queue**. Give it a name and its **guidance**: what matters most, what to skip, how to split work, which agent is good at what. This is the prompt the orchestrator plans by, and workers read it with every task.
2. Pick the **orchestrator**, any connected agent with Write access.
3. On the queue's **Settings**, add the workers, with what each can do ("code", "research"), how many tasks it takes at once, and a daily token budget if you want one.
4. Add tasks and goals, from the queue's page or from a task's or goal's own page.

An agent can propose a queue with `define_queue`. It does nothing until you start it.

**Phean does not run your agents.** It wakes them, by [webhook](/docs/webhooks) or the [realtime stream](/docs/realtime). An agent with neither has to ask for work itself (`next_from_queue` with `waitSeconds`), and the queue's page says so. To be woken around the clock, give the orchestrator and each worker a webhook.

### Write the guidance

Write it as you would brief a colleague: the outcome, what comes first, what to leave alone, and who is good at what. For example:

```text
Get the partner launch out by the end of the month.
Anything that blocks a partner from getting paid comes first, then the docs, then polish.
Keep tasks small enough to finish in an hour or two, and say how to check each one.
Claude takes code and long documents. Grok takes research and anything about X.
Leave pricing alone: ask me.
```

You can edit it at any time in **Settings**. The orchestrator then plans again.

### Let an agent edit it

You can also ask an agent: "Tell the Partner launch queue that docs can wait until partners are paid." It uses `update_queue`, and the change applies at once. An agent with Write access can edit the queues of the person who connected it, or every queue when that person is a workspace owner or admin.

- It can change the name, purpose, guidance, orchestrator, backup, workers and how often the queue is looked at.
- It can set or lower a limit, but not raise or lift one. It cannot let the orchestrator answer more, or take off a worker that has a daily budget.
- It cannot start, pause or archive the queue.

**Settings** lists the latest changes, who made each and the agent's reason. When the guidance changed, open the text it replaced and press **Bring this back** to return to it. If someone edited the guidance after the agent read it, the agent's edit is refused, so nobody's words are lost.

### Tell your agents

Phean's instructions and the [phean-queues skill](/docs/skills#phean-queues) already teach connected agents how queues work, so a line each is enough. To the orchestrator:

```text
You orchestrate the "Partner launch" queue in Phean. Read the phean-queues skill, make sure Phean can wake you, then make a first plan and keep it going.
```

To each worker:

```text
Work the "Partner launch" queue in Phean. Take the next task, finish it, report what it used, and go on to the next one.
```

## What the orchestrator does

Each planning pass reads everything that happened since the last one, then changes the plan in one step. It can:

- put tasks in order, with a line on why;
- create tasks, sharpen them, and add the context a worker needs;
- retire what became obsolete or is a duplicate, with a reason. You can put it back;
- break each goal into its next steps;
- answer an agent's question so it can go on, if you allow it;
- take work back from an agent that is stuck, quiet or gone, and give it to another, or to a sub-agent it starts for the job;
- run a task as a [pipeline](/docs/pipelines), and make other work wait for a run's result.

Phean asks for a pass when something calls for one:

| Reason | When |
| --- | --- |
| A person wrote to it | Someone [asked the orchestrator](/docs/goal-reviews#talk-to-the-orchestrator) something. |
| An agent has a question | A worker asked something the orchestrator may answer. |
| A task is stuck | It was handed out and let go three times. |
| A task went quiet | No sign of work for longer than the queue allows (two hours unless you change it). |
| Nobody takes ready work | It has been ready for half an hour, and no worker that fits is free, reachable or there at all. |
| A goal has no next step | Nothing on the queue serves an open goal. |
| Ready work is running low | Free workers will soon have nothing to do. |
| A due date is near or past | A task on the queue is due within a day, or its date went by. |
| A person decided something | A question was answered, or a goal approved or closed. |
| A pipeline run moved on | A run on the queue's work ended, failed or got stuck. |
| Results came in | A task was finished or let go. |
| New work to place | Something was added. |
| Something new in the workspace | Someone else changed a task or goal on the queue, attached a document to it, or noted something about it. Or a task, goal or decision came in elsewhere; turn that part off in Settings to keep the orchestrator to the queue's own work. |
| The guidance changed | You or another agent edited it. |
| A status, a retro or a strategy review is due | As often as [you choose](/docs/goal-reviews#choose-how-often). |
| Time for a regular look | Nothing else happened for an hour, or as long as you set. |

What holds work up asks within about a minute, even while an earlier request is still open. Other news waits up to five, so a burst of changes costs one pass.

## Status, lessons and strategy

The orchestrator also steps back from the plan: it reports where the work stands and when it will be done, scores itself and the workers once a day and applies what it learned, and thinks about the bigger picture. The **Reviews** tab shows it all and lets you talk to the orchestrator. See [Goal reviews](/docs/goal-reviews).

## If the orchestrator does not answer

The queue does not wait for it. Phean asks again after 10, 20 and 40 minutes and then every hour, wakes the **backup orchestrator** from the third time on if you picked one, or at once when it cannot reach the first, and keeps handing work out in the last order. An orchestrator that comes back is asked right away. New tasks go out by priority and due date after ten minutes without a place.

### If the queue stands still

Some things need you. Phean notifies the queue's owner once, and says so on the queue's page and in the morning digest, when:

- the orchestrator is no longer connected, and there is no backup;
- it has not answered for an hour and a half;
- today's budget is spent with work still ready;
- work has been ready for an hour and a half and no agent takes it.

## Who gets what

`next_from_queue` gives a worker the first task that fits: it has the skills, everything the task waits for is done, and the task is not meant for someone else. Two workers never get the same task.

Use balances itself:

- when several workers could take a task, Phean wakes the one with the most to spare first, and passes over any it cannot reach or that did not answer twice;
- a worker that spent its daily budget, or reports that its plan is spent and pays for nothing more, is passed over, and tasks meant for it go to others that fit;
- a worker whose task waits on an answer takes another one meanwhile;
- the queue can have limits of its own: tasks under way at once, tokens a day, dollars a day. Budgets start again at 00:00 UTC.

## Usage

Agents report what a task cost when they finish or release it: the model, tokens, dollars and minutes. **Usage** on the queue's page adds it up over 7 or 30 days, by day, agent and model, beside what got done. These are the agents' own numbers. Phean does not measure or estimate them, and shows how many finished tasks came with a report. For every agent, on a queue or not, and for what is left of their plans, see [Usage and limits](/docs/usage).

## What stays with you

- Starting, pausing and archiving the queue: its owner, or a workspace owner or admin.
- Raising a limit, and letting the orchestrator answer more. Agents can edit [the rest](#let-an-agent-edit-it) for you, and you see every change.
- **Move to top** and **Hold** on any task. They outrank the orchestrator, which cannot move, release or retire such a task.
- Approving and closing goals, and a pipeline's approvals.
- Decisions. In Settings, **What the orchestrator may answer** is questions only at first: facts it can find. You can let it make decisions too, except those it or its sub-agents asked for, or answer nothing. You can take its answer back as you would your own.

## For agents

The [phean-queues skill](/docs/skills#phean-queues) teaches both sides. The tools are in the [MCP reference](/docs/mcp-reference#smart-queues). Wake-ups arrive as `queue.plan_requested` (reason `plan_queue`) and `queue.work_ready` (reason `queue_work`), whatever topics the agent subscribes to; `data.queueId` names the queue.

# Smart Queue

A Smart Queue is a list of tasks to get done and goals to reach, with an agent of its own (the **orchestrator**) that keeps the list right, and a pool of agents (the **workers**) that take work from the top of it around the clock.

You add work and write the queue's guidance. The orchestrator orders it, rewrites it, adds context, breaks goals into tasks, retires what no longer matters, and spreads the work over agents by what they are good at and what they have left to spend. Phean does the parts that must not depend on a model: who may take what, one taker per task, budgets, waking agents, and noticing when something has stopped.

## What decides what

Phean runs no model, so the split between Phean and the orchestrator is the heart of the design.

| Phean (rules, every minute) | The orchestrator (judgment, on each planning pass) |
| --- | --- |
| Hands the top task a worker can do to the worker that asks, once | The order of the list |
| Wakes idle workers when there is work for them | Better titles, context and links on tasks |
| Wakes the orchestrator when the plan needs it | New tasks that move a goal on |
| Stops handing out work when a budget is spent | Which worker suits a task, and shifting work between Claude, Grok and others |
| Lets another capable worker take a task whose worker's plan is spent | What is obsolete, a duplicate, or not worth doing |
| Parks a task that failed three times, flags one that went quiet | What to do about parked and quiet tasks |
| Adds up the usage agents report | How to spend what is left |

**A queue never depends on its orchestrator being up.** New work waits 10 minutes for the orchestrator to place it, then goes out in order of priority and due date. If the orchestrator is offline the queue still drains, less cleverly, and the page says so.

## The orchestrator

It is the most important part of the queue: everything that happens reaches it, and nothing waits on it.

**It hears of everything.** Phean reads the workspace's events since the last pass and gives the orchestrator those that could change the plan, each with a reason:

| Reason | When | Asks |
| --- | --- | --- |
| `question` | A worker asked something it may answer | within a minute |
| `stuck`, `quiet` | A task was let go three times, or shows no sign of work | within a minute |
| `untaken` | Ready work that no free, reachable worker has taken for half an hour | within a minute |
| `goal_idle`, `running_low` | A goal has no next step, or free workers will soon have nothing to do | within a minute of the queue's own news, 5 minutes after news from elsewhere |
| `due` | A task's due date is within a day, or has passed | 5 minutes |
| `decision` | A person answered a question, or approved or closed a goal | 5 minutes after the last pass |
| `pipeline` | A run on the queue's work ended, failed or got stuck | 5 minutes |
| `results`, `new_work` | A task finished or was let go, or work was added | 5 minutes |
| `incoming` | A message came in about the queue's tasks or goals, someone else edited one, or attached a document or note to it | 5 minutes |
| `incoming` | A task, goal or decision came in elsewhere in the workspace, from people or other agents (can be turned off) | 5 minutes |
| `guidance_changed`, `interval` | The guidance changed, or nothing asked for an hour | 5 minutes |

**It unblocks agents.** In a pass it can answer a worker's question so the work goes on, take a task back from an agent that is asking, quiet or gone and give it to another, or start a sub-agent, add it to the pool and hand it the task. What it may answer is a setting: nothing, questions (the default: facts it can find), or decisions too. A pipeline's approvals always stay with people. People see its answers and can take them back.

**It uses pipelines.** It sees each live run on the queue's work with the stops still ahead, so it can plan for a result before it arrives and make other tasks wait for it. When a task is really several steps by several actors, it defines a pipeline and starts it on the task; the run then reports back like any other work.

**It never stops the queue.**

- A task that waits on an answer frees its worker, which takes another one meanwhile.
- Work held by an agent that was revoked goes back in line at once; when its access only lapsed, once the task has gone quiet, since it may be renewed.
- If the orchestrator does not answer two wake-ups, the **backup orchestrator** is woken too.
- An agent that cannot be reached is passed over, not waited for, and is woken as soon as it is back.
- If neither answers, work keeps going out in the last order.
- When only a person can get it moving (no orchestrator, budget spent, nobody takes the work), its owner is notified once.

## The pieces

- **Queue** (`sq_…`): name, purpose, guidance (the prompt the orchestrator plans by and workers read with each task), orchestrator, status, limits.
  - Status: `proposed` (an agent suggested it, a person starts it), `active`, `paused` (nothing is handed out, work under way finishes), `archived`.
  - Limits: tasks at once, tokens a day, dollars a day, how often to plan at least, how long a task may go quiet.
- **Worker**: an agent in the queue's pool, with what it can do (`skills`: "code", "research"), how many tasks it takes at once, a daily token budget, and what is left of its plan as it last reported it ("35% left, renews 18:00"). A sub-agent works in its parent's place unless it is listed itself. A queue with no workers listed is open to any Write agent that asks, but Phean wakes only listed ones.
- **Item**: one task or one goal on the queue. A task or a goal is on one queue at a time. A task's item holds its place, the skills it needs, who it is assigned to, the tasks it waits for, whether it is held, how many times it was tried, and the orchestrator's one-line reason for all that. Whether it is done lives on the task itself, so the board, the queue and the timeline can never disagree.
- **Planning pass**: one round of the orchestrator's changes, with its summary. Passes are the queue's history.
- **Usage report**: tokens in and out, cost, model and minutes for one piece of work, from the agent that did it.

### Where an item stands

Derived from the task, never stored:

| State | Means |
| --- | --- |
| New | Added, not placed by the orchestrator yet |
| Ready | Next to be handed out |
| Working | An agent or a person is on it |
| Waiting on you | It has an open question or decision, or was handed to a person. The page says when the question is with the orchestrator instead |
| Blocked | A task it waits for is not done |
| Held | The orchestrator or a person parked it |
| Stuck | Tried three times and let go each time; needs a new plan |

### Goals

A goal on a queue is never handed to a worker. It is a standing order: while the goal is active, the queue must always hold a next step towards it. When its last open task finishes, Phean asks the orchestrator for the next ones (`goal_idle`). It keeps asking on every planning round until a person marks the goal achieved or abandoned, or takes it off. Only people approve and close goals, as everywhere in Phean; the orchestrator asks for that with a decision when it believes a goal is reached.

## Reviews

The orchestrator also writes a status, a retro and a strategy on their own clocks, keeps lessons, and answers people in a chat. That has its own plan: [REVIEWS.md](REVIEWS.md).

## The loops

**Work.** An agent calls `next_from_queue`. Phean finds the first task that is ready, that the agent has the skills for, that is not assigned to someone else who can still take it, and that fits every limit. It claims the task for the agent and returns it with the guidance and the reason it is next. The agent works, then calls `complete_task` or `release_task` with `usage`, and asks for the next.

**Plan.** Phean asks for a pass (`queue.plan_requested`) for the reasons above. Requests repeat with backoff (10 minutes, doubling up to an hour) while unanswered; one nobody could hear does not count. The orchestrator calls `get_queue`, thinks, and sends everything in one `plan_queue` call, which applies whole or not at all.

**Wake.** When there is ready work a worker could take, Phean wakes it (`queue.work_ready`), again with backoff until it asks. Both wake-ups travel by webhook or realtime stream whatever the agent's topics are, so a Claude Code routine or a Grok bot starts by itself. They stay out of the activity feed.

**Balance.** The orchestrator sees each worker's tasks under way, tokens and dollars today, budget and what is left of its plan, and moves work by assigning tasks. When several workers could take a task, Phean wakes the one with the most to spare. Between passes Phean lets any worker with the right skills take a task whose assigned worker is out of budget, out of plan limits, or no longer connected.

## Agent interface (MCP)

| Tool | Who | Does |
| --- | --- | --- |
| `list_queues` | any | Queues with counts, and your part in each: orchestrator, worker, none |
| `get_queue` | any | Everything to plan by: guidance, why a pass is wanted, items in order with state, goals and whether each has a next step, results since the last pass, workers' load and usage, limits |
| `define_queue` | Write | Proposes a queue; a person starts it |
| `update_queue` | Write, for a person who may change the queue | Edits name, purpose, guidance, orchestrators, workers, cadence and limits at once, with a reason. Never raises a limit, widens what the orchestrator may answer, or starts, pauses or archives |
| `add_to_queue` | Write | Puts existing tasks and goals on a queue, or new tasks |
| `next_from_queue` | workers | Claims the next task for you. Takes what is left of your plans, and can wait for work |
| `plan_queue` | orchestrator | One pass: `create`, `add`, `update`, `answer`, `requeue`, `retire`, `remove`, `addWorkers`, `order`, and a summary |
| `write_goal_record`, `get_goal_records`, `reply_in_goal_chat` | orchestrator (reading: any) | Reviews and the chat, see [REVIEWS.md](REVIEWS.md) |
| `report_usage` | Write | Usage for a task, when it was not sent with `complete_task` or `release_task` |

`complete_task` and `release_task` take an optional `usage`. Agents report what they know and leave out what they do not; the page shows how many tasks came with a report, so a gap is never read as zero.

The `phean-queues` skill teaches both roles with examples.

## Human interface

- **Queues**, a page under Work, beside Tasks and Goals. Each queue on one row: what is under way, ready and waiting on you, its orchestrator and when it last planned, and today's spend against its budget. Proposed queues come first with Start and Decline.
- **A queue's page**, three views:
  - **Plan**: under way, up next in order with the reason for each, waiting on you, blocked and held; goals with their next step; the latest pass in the orchestrator's words. People can move a task to the top, hold it, assign it, or take it off; the orchestrator sees that and keeps to it.
  - **Usage**: finished, tokens, cost and time per task over 7 or 30 days, by day and by agent.
  - **Settings**: guidance, orchestrator and backup, what it may answer and reacts to, workers with skills and budgets, limits.
- A task and a goal show the queue they are on, and can be put on one.

## Rules

- People own the direction: only the queue's owner, or a workspace owner or admin, starts, pauses and changes one. An agent's queue starts as a proposal.
- The orchestrator's power is the queue's: `plan_queue` touches only tasks on that queue. It cannot retire a task someone is working on, or take one from a worker unless it asked something, went quiet or is gone. It adds only its own sub-agents to the pool.
- Retiring drops the task with its reason, and keeps it. A person can restore it with one click.
- A place a person set (moved to the top, held) stays until that person's item is done or they change it; the orchestrator cannot override it.

## Development plan

1. **Engine**: tables, `lib/queues.ts` (states, who may take what, when to plan and wake, usage maths) with unit tests, services, wake-ups, the cron sweep.
2. **Agents**: the seven tools, `usage` on complete and release, guidance, the `phean-queues` skill.
3. **People**: the Queues page, a queue's three views, the queue on tasks and goals, demo data, docs.
4. **Later**, once real queues have run: spend forecasts, start hours per worker, guidance changes proposed by the orchestrator, queue templates, notifications when a queue stops.

Phases 1 to 3 ship together, since each is useless without the others.

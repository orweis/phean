# Status, retro and strategy

A Goal (a `queue` in the code) has an orchestrator that plans it many times a day. These three reviews make it step back: say where the goal stands, learn from how the work went, and think beyond the next task. Each is written by the orchestrator, kept as a **record**, shown on the Goal's page, and read by the orchestrator on every later run.

Phean runs no model. It decides *when* a review is due, wakes the orchestrator with the instructions for it, checks the shape of what comes back, and keeps it. The orchestrator does the thinking.

## The three reviews

| | Status | Retro | Strategy |
| --- | --- | --- | --- |
| Asks | Where are we, and when do we get there? | What did we learn, and what do we change? | Are we going the right way at all? |
| Default | After every run, and at least once a day | Once a day | Once a day |
| Holds | Outlook, percent, what was done, what is next, milestones with dates, an estimate (earliest, likely, latest) with its confidence and basis, predictions, a short SWOT | Scores from 1 to 10 for the orchestrator, each worker and the team, each with a reason; what went well and badly; lessons to apply, lessons to drop | The picture of the future once progress is made, the plan ahead by horizon, new directions of attack with a first step, and ipcha mistabra: beliefs turned on their head and judged |
| First due | After the first run | A day after the goal started | After the first run |

Each person who may change the goal sets the frequency of each review on its own: after every run (status only), every 6 or 12 hours, daily, every 3 days, weekly, or off.

## How one happens

1. **Due.** `dueRecords` in `lib/goal-records.ts` reads the frequency, the latest record of each kind and the last run. A due review becomes a reason for a run: `status_due`, `retro_due`, `strategy_due`. A goal with nothing on it is never asked.
2. **Woken.** The engine wakes the orchestrator as for any other reason, with the same backoff and backup. An unwritten review is asked for again at most once an hour, so an agent that ignores it does not burn its budget.
3. **Guided.** `get_goal` gives the orchestrator `owed`: each due review with its prompt, so an agent that never loaded the skill still does it right. The `phean-goal-reviews` skill has the long version with examples.
4. **Written.** The status goes in the `plan_goal` call that ends the run (`status`), so it costs no extra run. The retro and strategy, which take their own thinking, go through `write_goal_record`. Writing what was asked for closes the request when nothing else is open.
5. **Used.** Every `get_goal` carries the latest record of each kind, the active lessons, and the chat. The skill's first step is to read them: follow the strategy's direction, keep to the lessons, correct a status that no longer holds.

## What a retro changes

A retro is only worth its tokens if the next day differs, so its insights are **lessons** that apply at once:

- for the **orchestrator**: read on each of its runs;
- for the **team**: handed to every worker with each task;
- for **one worker**: handed to that worker with each task.

Lessons are kept apart from the guidance. The guidance is the people's word and outranks them; the orchestrator changes it only through `update_goal`, under that tool's rules. A lesson is one line with its evidence. There are at most 12 active for each audience, so the retro has to drop what no longer holds. People see every active lesson beside the retro and can take one off. The orchestrator is told, and does not bring it back.

To keep the scores honest, `get_goal_records` returns `facts` that Phean counted since the last retro: for each worker, tasks finished, let go, taken back, questions asked and tokens reported; for the orchestrator, its runs, what they changed and how often a person overruled it.

## The chat

People talk to the orchestrator on the Goal's page: ask why, ask for a change. A message is a `message` reason, as urgent as a worker's question, so the orchestrator is woken within a minute. It acts with its normal tools and answers with `reply_in_goal_chat`. The page shows when it has read a message.

Anyone who can edit in the workspace may write. Each message says whether its author may change the goal (`mayChange`): from someone who may not, it is a request to weigh, not an instruction. It never widens what the orchestrator may do: limits, decisions and closing stay with people.

## On the page

A new **Reviews** tab between Plan and Usage: the latest of each review, earlier ones by date, the active lessons, and the chat beside them. A status is drawn as a journey: progress at the end of each day, the forecast and the milestones on one axis (`lib/goal-journey.ts`); a retro as score meters with their trend; a strategy as a route. Plan shows the latest status in one line and links there. Settings has the three frequencies.

## Data

| Table | Holds |
| --- | --- |
| `queue_records` | One record: kind, headline, body (JSON, shaped by `lib/goal-records.ts`), author |
| `queue_lessons` | One lesson: audience, text, evidence, the retro it came from, and who ended it and why |
| `queue_messages` | One chat message: author, text, whether the author may change the goal |
| `queues.status_every`, `retro_every`, `strategy_every` | The frequencies |
| `queues.records_asked` | When each review was last asked for |

The defaults apply to goals that exist already, so each running goal is asked for its first reviews soon after this ships.

## Not included

- Notifying a person of a new record or a chat reply.
- Proposing changes to the guidance from a retro as a one-click approval.

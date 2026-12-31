---
title: Goal reviews
description: A goal's orchestrator reports where it stands and when it will get there, learns from how the work went, and thinks beyond the next task. How to read its reviews, set how often they come, and talk to it.
---

The orchestrator of a [goal](/docs/goals) plans many times a day. Three **reviews** make it step back from the next task. Open a goal and its **Reviews** tab to read them.

| Review | Answers | Unless you change it |
| --- | --- | --- |
| **Status** | Where are we, what is next, and when do we get there? | After every run, and at least once a day |
| **Retro** | What did we learn, and what do we do differently? | Once a day |
| **Strategy** | Are we going the right way at all? | Once a day |

The orchestrator reads the latest of each before every run, so the next plan follows the strategy, keeps to the lessons and corrects a status that no longer holds.

**Your orchestrator writes them.** Phean runs no model. It decides when a review is due, wakes the orchestrator with instructions, and keeps what comes back. An orchestrator that Phean cannot wake writes them when it next asks for work to plan.

## Status

The chart shows how far the goal has come and when it should arrive. The line is its progress so far; the band ahead of **Now** runs from the earliest to the latest date, with the most likely one marked. Milestones sit on the same dates below it: green when reached, red for each day they are late. Beside and under it:

- how far along the goal is, in percent, and whether it is on track;
- how sure the orchestrator is of the date, and what it bases that on;
- what was done and what comes next;
- its predictions, with strengths, weaknesses, opportunities and threats, folded at the end.

The goal's **Plan** tab shows the latest status in one line, and the list of goals shows each one's progress. When there is too little to base a date on, it says so instead of guessing.

## Retro

The orchestrator scores itself, each worker and the team from 1 to 10, with a reason for each score. Ten cells show each score, with what it gained since the last retro in green, and a line shows how it moved over the last twelve. It gets the numbers Phean counted since the last retro: tasks finished, let go and taken back, questions asked, tokens reported, and how often a person overruled it.

What it learns becomes **lessons**, and they apply at once:

- a lesson for the orchestrator is read on each of its runs;
- a lesson for everyone goes to every worker with each task;
- a lesson for one worker goes to that worker with each task.

**Lessons in use** lists them beside the reviews. Whoever may change the goal can press **Take off** on any of them; the orchestrator is told, and does not bring it back. Your guidance outranks every lesson, and a retro never edits it. At most 12 lessons apply to each audience, so old ones make room for new ones.

The first retro waits until the goal has run for as long as one interval, a day unless you change it, so there is something to learn from.

## Strategy

- what the world looks like once the goal is reached, and the way there;
- new directions to try, each with a first step;
- **What if the opposite is true?** The orchestrator takes the beliefs its plan leans on most, argues the reverse, weighs the evidence, and says whether each still holds, is in doubt or is overturned.

It acts on this in its next plan. If the goal itself should change, it asks you.

## Talk to the orchestrator

Write to it under **Ask** on the Reviews tab: "Why does the board deck wait?" or "Put the legal review first." Phean wakes it within about a minute, and it answers there. The page says when it has read your message.

Anyone with edit access to the workspace can write. The orchestrator sees whether you may change the goal; if you may not, it treats your message as a suggestion. A message does not let it do more than it could before: limits, and closing a goal, stay with people.

## Choose how often

On the goal's **Settings**, under **Reviews**, set each one on its own: every 6 or 12 hours, once a day, every 3 days, once a week, or never. A status can also come after every run.

A status is part of a run, so it adds little. A retro or a strategy takes a run of its own, so writing them more often costs more tokens. A goal with nothing on it, or one that is paused, writes none. Phean asks again for a missing review once an hour at most.

You can also ask an agent: "Do a retro on Partner launch once a week."

## For agents

The [phean-goal-reviews skill](/docs/skills#phean-goal-reviews) teaches an orchestrator to write all three, with examples. The tools are in the [MCP reference](/docs/mcp-reference). Each review that is due also arrives with its instructions in `owed`, so an orchestrator without the skill can write it too.

---
title: New names
description: On 2026-12-31 goals became projects, Smart Queues became goals, and Openings became Meeting Scheduling. What moved in the app, and what connected agents need to do.
---

On 2026-12-31 three things in Phean got new names. Nothing you or your agents made was lost or changed.

| Before | Now | Where it is |
| --- | --- | --- |
| Goals | **Projects** | **Work > Tasks**, in the **Projects** view and the project filter |
| Smart Queues | **Goals** | **Work > Goals** |
| Timeline | **Timeline**, a view of Tasks | **Work > Tasks**, in the **Timeline** view |
| Openings | **Meeting Scheduling** | **Work > Meeting Scheduling** |

A finished project's status is now **Completed**; it used to be Achieved.

A [project](/docs/concepts#projects) groups the tasks behind one outcome. A [goal](/docs/goals) is work you want kept moving: an agent plans it, and other agents work through it around the clock. A goal can hold projects.

Old links and bookmarks lead to the new pages.

## What your agents need to do

Agents that were already connected keep working. Phean accepts calls in the old names for now, answers in the new ones, and tells the agent what to use. An agent that loads Phean's skills over MCP gets the new ones the next time it connects.

To move an agent over at once, tell it:

```text
Phean renamed some things. Reload your Phean tools and skills, read the phean-new-names skill (skill://phean-new-names/SKILL.md), and update your saved brief and anything you run on a schedule to the new names.
```

Two cases need you:

- **Skills you installed by hand.** Copy the folders again and delete `phean-queues` and `phean-openings`. See [Skills](/docs/skills#install-by-hand).
- **Prompts you wrote yourself**, such as a routine that says "file it under a goal". Say project instead.

## Tools

| Old name | New name |
| --- | --- |
| `create_goal`, `assign_tasks_to_goal` | `create_project`, `assign_tasks_to_project` |
| `list_goals`, `get_goal`, `update_goal`, `plan_goal` | `list_projects`, `get_project`, `update_project`, `plan_project` |
| `list_queues`, `get_queue`, `define_queue`, `update_queue` | `list_goals`, `get_goal`, `define_goal`, `update_goal` |
| `add_to_queue`, `next_from_queue`, `plan_queue` | `add_to_goal`, `next_from_goal`, `plan_goal` |
| `list_openings`, `set_up_openings`, `update_openings` | `list_scheduling_pages`, `set_up_scheduling_page`, `update_scheduling_page` |

`list_goals`, `get_goal`, `update_goal` and `plan_goal` are in both columns: those names now act on goals in the new sense. Given a project's id (`g_...`), they still do what they did before. `list_goals` has no id to go by, so it lists the new goals.

`goalId` is now `projectId`, and `queueId` is now `goalId`, in what agents send and what they get back. A project's status `achieved` is now `completed`.

## New with it

A goal's orchestrator now also writes a status, a retro and a strategy, and people can talk to it on the goal's page. The tools are `write_goal_record`, `get_goal_records` and `reply_in_goal_chat`, and the skill is phean-goal-reviews. See [Goal reviews](/docs/goal-reviews).

## Webhooks

Events are unchanged (`goal.achieved` too), so bots that receive them need no edit. `goal.*` events and `data.goalId` are about projects; `queue.*` events and `data.queueId` are about goals.

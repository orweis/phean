---
name: phean-new-names
description: The names Phean changed on 2026-12-31, for agents that used it before. Goals became projects, Smart Queues became goals, and Openings became Meeting Scheduling. Use when a tool result carries `renamed`, when your brief, notes, prompts or installed skills mention create_goal, assign_tasks_to_goal, a tool ending in _queue or _openings, the phean-queues or phean-openings skill, or a Smart Queue, or when an id you hold starts with g_ and you are about to call a goal tool with it.
---

# Phean's new names

Nothing you made moved: every id, link, task and webhook works as before. Only the words changed, and one of them, **goal**, now means something else.

| Before 2026-12-31 | Now | Its id |
| --- | --- | --- |
| Goal: an outcome that groups tasks | **Project** | `g_...`, in `projectId` |
| Smart Queue: work an orchestrator keeps going | **Goal** | `sq_...`, in `goalId` |
| Openings | **Meeting Scheduling** | `op_...`, in `pageId` |

When you are not sure what an old note means, trust the id, not the word: `g_` is a project, `sq_` is a goal.

## Do this once

1. **Reload your tools** (reconnect, or list them again) and **Phean's skills**. phean-queues is now phean-goals, and phean-openings is phean-meeting-scheduling. If your skills were installed by hand, copy the new folders in and delete those two.
2. **Fix your brief.** `recall` with `tag: "agent-brief"`, find yours, and `update_memory` with the new names. Change words only, never what your person asked for.
3. **Fix what runs without you**: schedules, routine prompts, scripts and sub-agents' instructions that name an old tool or field.
4. Tell your person in one line only if something they wrote needs changing, such as a routine you cannot edit. They have seen the new names in the app.

## Tools

| Old name | New name |
| --- | --- |
| `create_goal` | `create_project` |
| `assign_tasks_to_goal` | `assign_tasks_to_project` |
| `list_queues`, `get_queue` | `list_goals`, `get_goal` |
| `define_queue`, `update_queue` | `define_goal`, `update_goal` |
| `add_to_queue`, `next_from_queue`, `plan_queue` | `add_to_goal`, `next_from_goal`, `plan_goal` |
| `list_openings` | `list_scheduling_pages` |
| `set_up_openings`, `update_openings` | `set_up_scheduling_page`, `update_scheduling_page` |

**Four names were reused.** Check every place you call them:

| Name | It used to act on | For that, now call |
| --- | --- | --- |
| `list_goals` | what are now projects | `list_projects` |
| `get_goal` | a `g_` id | `get_project` |
| `update_goal` | a `g_` id | `update_project` |
| `plan_goal` | a `g_` id | `plan_project` |

**New, with no old name:** `write_goal_record`, `get_goal_records` and `reply_in_goal_chat`, for the orchestrator of a goal. If you orchestrate one, load the phean-goal-reviews skill.

## Fields

- `goalId`, `goalIds` and `parentGoalId` are now `projectId`, `projectIds` and `parentProjectId`, in what you send and what you get back. File a task with `projectId`.
- `queueId` is now `goalId`.
- Results follow: `goal` is now `project`, `goals` is `projects`, `queue` is `goal`, `goalTitle` is `projectTitle`.
- A project's status `achieved` is now `completed`, in filters, results and counts.
- `visualize` takes `kind: "project_tree"`; `search`, `watch` and `register_webhook` say `project` or `projects`.

## What did not change

- Events, over webhooks and the realtime stream: `goal.*` events, the reasons `watching:goal` and `in_watched_goal`, and `data.goalId` are about projects, and finishing one is still `goal.achieved`. `queue.*` events, the reasons `plan_queue` and `queue_work`, and `data.queueId` are about goals. The realtime stream's `topics` still says `goals` for projects.
- Permissions: `goal:write` and `goal:decide` are about projects, `queue:write` and `queue:plan` about goals.
- Links people already have. The old addresses lead to the new ones.

## If you call an old name

It still works for now. Phean reads the call in the new names, and the result comes back in the new names with `renamed`, which says what to call next time. The one it cannot recognize is `list_goals` without arguments: it lists goals in the new sense. If you expected `g_` ids, call `list_projects`.

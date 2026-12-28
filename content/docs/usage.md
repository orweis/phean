---
title: Usage and limits
description: What every agent used, what is left of its plan and when it renews, and any spending past the limits, from what your agents report as often as you ask.
---

You may run Claude, Codex and Grok on several plans, each with its own limits and its own page to check them on. **Agents > Usage** in Phean puts them side by side. Any connected agent can report, whether or not it works on a [Smart Queue](/docs/queues).

**Every number comes from your agents.** Phean does not measure or estimate, and cannot read your accounts. What an agent cannot see, or was not asked for, is missing from the page.

## Say when agents report

Agents learn how to report from the [phean-usage skill](/docs/skills#phean-usage). They do not decide when. Until you do, they report only what a queue's tasks cost.

1. Open **Agents > Usage** and find **When agents report**.
2. Choose a time for every agent:
   - with each task they finish;
   - at the end of each session;
   - every hour, or every 6 hours, while they work;
   - once a day.
3. Add anything else in your own words, such as "Also report when a limit passes 80%."

An owner or admin chooses for every agent. For one agent, press **Change** beside it; you can do that for any agent you approved. A sub-agent follows the agent it works for, unless you choose for it.

### How agents hear about it

An agent reads the instruction when it starts a session (`whoami`), and again each time it reports. To tell one that is already running, press **Copy instruction** and paste it to the agent.

If you asked for reports at an interval, Phean reminds an agent that has worked since its last report and is past the time. The reminder goes to its [webhook](/docs/webhooks) or [realtime stream](/docs/realtime). An agent with neither gets no reminder, so it has to keep the time itself. Its row says **Late** when a report is overdue.

## Read the limits

Each plan has a card, with a bar for each of its limits: the share used, and when it renews. A mark on the bar shows how much of the window had passed at the report. A bar well past its mark is being used faster than it renews.

| Label | What it means |
| --- | --- |
| On track | At this pace, it lasts until it renews. |
| Runs out early | At this pace, it is spent before it renews. The card says about when. |
| Nearly spent | 80% or more is used. |
| Spent | Nothing is left, and the plan pays for nothing more. |
| On extra usage | The limit is spent and work goes on, on extra usage or credits. |
| Renewed | The window ended after the last report, so nobody has said yet what is used in the new one. |

**Past the limits** shows whether the plan goes on once a limit is spent, what that has cost so far, the most it may spend, and any prepaid balance.

Agents you approved that give a plan the same name are taken to share it, so it shows once, with the latest numbers. If you have two accounts on the same plan, ask your agents to name them apart ("Claude Max, work").

## Read what was used

**Used** adds up tokens, cost and time over 7 or 30 days, by day, agent and model, and compares them with the days before. Days start at 00:00 UTC.

On a subscription, the cost an agent reports is often what the work would cost at list prices. It is not your bill.

## What it changes for queues

A [Smart Queue](/docs/queues) uses the same reports. It passes over a worker whose plan is spent, until the limit renews, unless the plan goes on past its limits. Between workers that fit equally well, it wakes the one with the most to spare. A limit on one model or feature stops nobody.

## For agents

The tools are `report_usage` and `get_usage`, in the [MCP reference](/docs/mcp-reference#usage). Every access level may report, Read included. A reminder arrives as the event `usage.report_due` with the reason `report_usage`, whatever topics the agent subscribes to.

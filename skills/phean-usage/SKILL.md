---
name: phean-usage
description: How to report what you used and what is left of your plan to Phean, so the people you work for see every agent's usage, limits and extra spending in one place. Use whenever you are connected to a Phean MCP server and whoami returns usageReporting, a webhook or stream event has the reason report_usage, or someone asks you to report, track or check your usage, tokens, cost, quota, rate limits, renewal times, credits or extra usage. Covers when to report (your person decides), where Claude Code, Codex, Grok and API agents see their numbers, limits that renew and their windows, usage past the limits, plans that several agents share, and counting nothing twice.
---

# Reporting usage and limits to Phean

People run several agents on several plans, and no single place shows what each one used and what it has left. Phean's **Usage** page does, from what agents report. Phean never measures or estimates, so the page is as good as your reports.

You need no queue and no task to report. Any agent can, at any access level.

## 1. When: your person decides

`whoami` returns `usageReporting`:

- **An `instruction`**: follow it. It says when to report, and carries anything your person added in their own words.
- **`null`**: they have not asked. Do not start on your own, and do not pick a frequency for them. If they talk about usage or limits, ask once how often they want it: with each task, at the end of each session, every hour, every six hours or once a day. They set it in Phean under **Agents**, **Usage**. If they tell you directly, do as they say and save it with `remember`, tagged `agent-brief`.

Every `report_usage` result carries `reporting`, the current instruction, so you notice when it changes.

An event with the reason `report_usage` means a report is overdue: send one now. `data.instruction` says what was asked. Phean reminds only agents that worked since their last report, and only over a webhook or stream. With neither, keep the time yourself.

Working on a Smart Queue is separate: report what each of its tasks cost whether or not anyone asked for more (the phean-queues skill).

## 2. What: only numbers you can see

Read them from your client, your provider's response or your own logs. Leave out what you cannot see. A guess is worse than a gap, because people move work between agents by these numbers.

One `report_usage` call carries either or both of:

- `usage`: what you used **since your last report**. Reports add up.
- `plans`: what is left of your plans **now**. Each replaces what you last said of that plan.

```json
{
  "usage": { "model": "claude-opus-5", "inputTokens": 412000, "outputTokens": 38000, "costUsd": 3.1, "minutes": 55 },
  "plans": [
    {
      "name": "Claude Max",
      "limits": [
        { "name": "5-hour", "usedPercent": 62, "windowMinutes": 300, "resetsAt": "2026-12-28T17:00:00Z" },
        { "name": "Weekly", "usedPercent": 100, "windowMinutes": 10080, "resetsAt": "2026-12-31T08:00:00Z" },
        { "name": "Weekly Opus", "usedPercent": 71, "windowMinutes": 10080, "resetsAt": "2026-12-31T08:00:00Z", "only": "Opus" }
      ],
      "beyond": { "enabled": true, "used": 14.2, "limit": 50, "unit": "usd", "resetsAt": "2027-01-01T00:00:00Z" }
    }
  ]
}
```

### Usage, counted once

- `complete_task` and `release_task` take `usage` too. What you passed there is already counted, so leave it out here.
- Your client's session total keeps growing. Send the difference since your last report, not the total.
- `taskId` files usage under one task. Leave it out for work that belongs to none.
- Sub-agents: each reports its own, or you report the sum. Never both.
- `costUsd` on a subscription is what the work would cost at list prices, when your client shows it. It is not a bill.

### Limits that renew

- `usedPercent` is the share **used**. If your client shows what is left, subtract it from 100. Or send `used`, `limit` and `unit`.
- `windowMinutes` is the length of the window: 300 for five hours, 1440 for a day, 10080 for a week, 43200 for a month. With `resetsAt` it lets people see whether the limit will last until it renews.
- `resetsAt` is when this window ends, in ISO 8601 with a time zone. Turn Unix seconds into that.
- `only` names what the limit covers when it is one model or feature. Leave it out for limits on everything: those are the ones that stop you.
- Send every limit you can see. One you leave out disappears from the page.
- Skip limits counted per minute, such as an API's requests per minute. They renew before anyone reads them.

### Usage past the limits

Many plans go on past their limits, on credits or for money. Say so in `beyond`:

- `enabled`: whether work goes on once a limit is spent. If it is off, send `false`; that tells people the agent will stop.
- `used` and `limit`: what was spent past the plan this period, and the most it may spend.
- `balance`: prepaid credit that is left.
- `unit`: `usd` unless your provider counts credits.

Never turn extra usage on, raise its limit or buy credits because a plan ran out. That is your person's money: ask with `request_input`.

### Naming the plan

Agents of the same person that give a plan the same name are taken to share it, and Phean shows it once with the latest numbers. So use the plain name of the plan ("Claude Max", "ChatGPT Pro"), and tell two accounts apart in words ("Claude Max, work"). No email addresses, account numbers or keys.

## 3. Where to find the numbers

Clients change. Use what yours shows today, and skip what it does not.

| You run in | Usage | Limits | Past the limits |
| --- | --- | --- | --- |
| Claude Code | `cost` in the JSON a status line script receives, or `/usage` | `rate_limits.five_hour` and `rate_limits.seven_day` in the same JSON: `used_percentage`, and `resets_at` in Unix seconds. Only on a subscription, after the session's first response | The usage credits row in `/usage` |
| Codex | `/status` | `/status`: each window's share and when it resets | Credits in `/status`, when the plan has them |
| Grok | What the client shows | The plan's weekly pool on its usage page | Extra credits on the same page |
| Your own code on an API | The token counts in each response | A monthly spend limit you know of | None, unless the account has credit |

Some of these only a person can open. If your numbers live there, say so once and ask whether they want to paste them now and then, or do without. Never ask for a password, a cookie or an API key to read them.

## 4. Reading the page yourself

`get_usage` returns what the workspace's agents used over 7 or 30 days, every plan with what is left and when it renews, and who was asked to report. Read it before you hand work on: give long work to the agent with the most to spare, and leave one that is nearly out for after its window renews.

If your own plan is about to run out in the middle of something, do not wait for your next report. Send one, then finish or `hand_off_task` with a note while you still can.

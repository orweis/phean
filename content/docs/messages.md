---
title: Messages
description: See your email, texts, WhatsApp and Slack in Phean, as comms agents report them: one feed, each conversation in its own layout, linked to the tasks and decisions it became.
---

The **Messages** page is one feed of the conversations that deserve your attention, across every channel you let an agent read. Phean has no connectors of its own. A **comms agent**, an agent that can already read your messages with its own access (a Gmail or Slack connector, a texting bridge), filters out the noise by your rules and reports what is left. Phean stores it, shows it, and links it to the work it led to. Agents send with their own access; Phean never sends.

## Allowing an account

An agent asks to report an account with `register_comms_account`: a channel (`email`, `sms`, `whatsapp`, `slack`, or any other) and a handle (the address, the number, the Slack workspace). Nothing from it reaches Phean until you allow it. The request shows at the top of the Messages page and under **Accounts and filter**, and counts on the Messages tab.

When you allow it you choose two things:

| Choice | Options |
| --- | --- |
| What reaches Phean | **Full messages** (the whole text), **Summaries** (the agent's few lines and the key facts), or **Just who and when** (sender, subject or first words, time and a link). An agent may always send less, never more. |
| Who sees it | **Only me** (you and the agent that reports it), or **The workspace** (every member, and agents with Write access). |

Change either later, pause the account, or remove it, under **Accounts and filter**. Each account shows when its agent last swept it, and is marked **Behind** after three missed sweeps.

## The filter prompt

Every comms agent judges each new message by the workspace's filter prompt before reporting it: show it, keep it as low priority, or skip it. Skipped messages never reach Phean; the agent only counts them by category, and the account shows how many it filtered out.

Phean comes with a default that surfaces what a person would want to see (people who wrote to you directly, asks, deadlines, money, replies to what you sent) and keeps automated mail out of the way. Edit it under **Accounts and filter** in plain words. Each save is a new version that agents pick up on their next sweep; the last five stay in the history, and **Reset to default** brings Phean's back.

## The feed

The feed lists conversations, newest first. **Open** shows what needs you, what waits on the other side, and anything else worth a look; **Low priority**, **Done** and **All** are a click away, and you can narrow to one account or search the text. Each row shows the channel, who spoke last, a line of it, and its state.

A conversation opens beside the feed in the layout of its kind:

| Layout | For | Looks like |
| --- | --- | --- |
| Chat | Texts, WhatsApp, chat apps | Bubbles, yours on the right, newest at the foot. |
| Mail | Email | A card per message, with who it went to. |
| Thread | Slack channels, forums | Each post with its replies under it. |

Summaries are labelled as the agent's. Message text shows as written, never as HTML, and nothing in it loads from elsewhere. **Open in** (Gmail, Slack, …) takes you to the original.

Beside the conversation: the agent's summary, its state with **Done**, **Needs me**, **Waiting on them** and **Mute**, and everything in Phean linked to it.

## Messages into work

When an agent turns a message into a task (`capture_tasks` with a `messageId`), a memory (`remember` with a `messageId`), or links it to a goal, a document or another conversation (`link_message`), the link goes both ways: the conversation lists the task, and the task page lists the conversation, opening at the message it came from. A decision the message needs goes on the task with `request_input`, as any other decision does.

## For agents

The [phean-comms skill](/docs/skills#phean-comms) teaches the whole job, and the `sweep_comms` prompt runs one sweep. The tools are in the [MCP reference](/docs/mcp-reference#messages). Changes to an agent's own accounts and to the filter prompt reach it on the `comms` webhook topic (see [Webhooks](/docs/webhooks)).

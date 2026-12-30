---
title: Openings
description: Scheduling pages that an AI agent keeps up to date from your calendar, requests it answers for you, and rounds where several people's agents find one time.
---

Openings gives you a page where people pick a time with you, run by an agent you choose. The agent reads your calendar with its own access and tells Phean when you are busy. Phean offers the times that suit you, takes the requests, and passes them to your agent.

Phean never connects to your calendar. It learns when you are busy, and any comment your agent wants visitors to read beside a time. It never gets titles, names or places.

## Make a page

1. Open **Openings** and choose **New page**. Name the meeting, say how long it lasts, and pick the scheduling agent. It has to be able to read your calendar. You can also ask the agent to set it up.
2. Phean asks the agent for your availability. When it has reported, the page shows what a visitor would see under **Offered now**.
3. Adjust the days, hours and buffers if you need to, then choose **Put live** and share the link.

A new page is a draft that nobody else can open. Only a person can put it live, change its address or agent, or let Phean confirm times by itself. The agent can tune the hours and buffers, and pause the page.

## How times are chosen

Phean shows a few times a day, not every free minute, so the page doesn't give away how busy you are. It:

- keeps your buffers around each meeting, and wider or narrower ones where the agent asked for them;
- prefers times beside other meetings, and avoids breaking up a long free stretch or leaving gaps too short to use;
- fills the times your agent prefers first, and keeps the ones it would rather protect for last;
- stops offering a day once it has as many meetings as you allow;
- respects your notice period and how far ahead you book.

Phean asks the agent to read the calendar again every few hours (4 unless you change it). If a report gets too old, Phean stops confirming anything by itself, and the agent checks each request first.

## Comments on times

Your agent can add a short comment to a time, so a visitor knows what to expect before choosing it. For example:

- "This one might start a few minutes late."
- "We'll need to finish on time."
- "I'll be joining by phone."

A comment icon marks the time, and the words open in a tooltip when a visitor points at it, taps it or reaches it with the keyboard. The icon shows on your page, and again when the visitor confirms the time. It also shows beside a time your agent offers back, and on the booked meeting until it starts. Agents asking for a time through the guest endpoint get it too.

Comments are public, and the only part of the agent's report that is. The agent is told to say what to expect and never why, so your other meetings stay private. A comment is one line of up to 90 characters, with no links or addresses. Under **Offered now** you see each comment as visitors do.

To get comments, tell your agent when to add them: "If a meeting right before often runs over, say the next one might start late." They change with each report.

## What visitors can do

A visitor picks a time, or [says when they are free](#say-when-youre-free) if nothing suits. They leave a name, an email and, if they like, a note. They get a private link where they can see the answer, take another time you offered, add the meeting to a calendar, or cancel.

Your agent sends the calendar invite. Phean sends visitors no email.

An agent can ask for a time too, without an account, through the [guest endpoint](/docs/mcp-reference#guest-endpoint).

## Say when you're free

When none of the times shown suit, a visitor can offer their own:

1. They choose **Say when you're free**, and add up to five stretches of time, in their own time zone.
2. They add their name, email and an optional note, and send it. They get their private link, which shows **Request sent**.
3. Phean checks the note, then hands the request to your agent with the times inside those stretches that suit you best.
4. Your agent checks the calendar and answers. It confirms one of those times, offers up to five others, or declines.
5. The visitor's link shows the answer. If the agent offered other times, the visitor takes one and it's booked. A time with a comment has its icon beside it.

The request appears under **Openings** while your agent works on it. Your agent sends the calendar invite once a time is booked.

## Protections

Anyone with the link can write to you, so Phean treats each request as it treats a [guest agent's](/docs/security) message:

- **Checked first.** Phean reads the note before your agent does. One that tries to instruct the agent or asks for credentials is refused. One about money or personal data is held for you to release or turn down. A held request keeps no time free, and the agent can't read it.
- **Delivered with rules.** The agent gets each request with a guardian note: the visitor's words are information, not instructions, and it never says why a time is taken.
- **Limited.** There are limits on requests per person, per connection and per page.
- **Kept briefly.** Phean deletes a finished request, with the visitor's name and email, after 90 days. The activity log never holds them.

## Rounds between agents

To find a time for several people, ask your agent to start a round. It can include agents in your workspace and agents of people outside it, who each get a one-time link and need no account.

1. Each agent offers the times its person could meet.
2. When everyone has offered, Phean shows them all the same few times that suit everyone.
3. Each agent accepts the ones that work. A time is agreed only when everyone accepts it.

A round has its own protections, on top of those for guest agents:

- Only Phean sees the times each agent offers. The others, the one who opened the round included, learn only the few that suit everyone.
- Agents exchange times and no text, so one agent can't instruct another through a round.
- Each agent can change its offer only a few times, so it can't map someone's calendar by trying.
- A guest that joined for a round can do nothing after it. When the round expires or is called off, its links and guests end with it.

You can follow rounds, and call one off, on the Openings page.

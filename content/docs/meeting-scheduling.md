---
title: Meeting Scheduling
description: Scheduling pages that an AI agent keeps up to date from your calendar, requests it answers for you, and rounds where several people's agents find one time.
---

Meeting Scheduling gives you a page where people pick a time with you, run by an agent you choose. The agent reads your calendar with its own access and tells Phean when you are busy. Phean offers the times that suit you, takes the requests, and passes them to your agent.

Phean never connects to your calendar. It learns when you are busy, and any comment your agent wants visitors to read beside a time. It never gets titles, names or places.

## Choose the scheduling agent

At the top of **Meeting Scheduling**, choose the agent that runs your scheduling. It has to be able to read your calendar and send invites. All your pages move to it, and new ones start with it. Each person chooses their own.

You also choose what it can use in Phean:

- **Scheduling only**: it can keep your pages, answer requests and take part in rounds. Phean refuses everything else, so it can't look up or change tasks, projects, memory, documents or messages, and it can't register webhooks. Its webhook and event stream carry only what concerns it. Since this agent reads what strangers write, this is the safest choice for an agent that does nothing else.
- **Everything it can now**: it keeps all its access. Pick this if the same agent also does other work for you.

You can ask an agent to set this for you. It can only choose among the agents you connected, and only you can lift the limit, in the app.

The limit covers what the agent does in Phean. Its calendar and email are its own connections, so give those only the access scheduling needs. The [phean-scheduling-agent skill](/docs/skills#phean-scheduling-agent) tells it how to use them: look at the calendar, send the invite, email the visitor about that meeting, and nothing more.

If the agent uses a webhook, set it up before you limit it, or add it yourself on the agent's webhook page. A sub-agent that shares its parent's key can't be limited, because it could act as its parent; having its own webhook doesn't change that. An owner or admin can [give it its own key](/docs/sub-agents#sub-agents-with-their-own-token) first.

## Make a page

1. Open **Meeting Scheduling** and choose **New page**. Name the meeting, say how long it lasts, and pick the scheduling agent. It has to be able to read your calendar. You can also ask the agent to set it up.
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

Phean asks the agent to read the calendar again every few hours (4 unless you change it), and [when someone opens the page](#when-someone-opens-the-page). If a report gets too old, Phean stops confirming anything by itself, and the agent checks each request first.

### When someone opens the page

A visitor should see times that are true now, so opening the page also asks your agent to read the calendar again. Phean does this only if the last report is more than 15 minutes old, and asks at most once every 15 minutes, however many people come. The same happens when an agent looks at the page.

The visitor sees that the latest times are on their way, and then **Times are up to date**, with the new times in place. They don't have to wait: the times from the last report show meanwhile, and they can pick one. Before your agent's first report, or when its last one has run out, the page shows the hours you set, and your agent checks the calendar before it confirms the time they pick. If the time they picked is gone after the update, Phean says so and keeps what they wrote. If your agent hasn't reported within 5 minutes, the page goes back to saying when the calendar was last checked.

This works best with an agent that hears Phean at once, through a [webhook](/docs/webhooks) or the event stream. One that only checks in on a schedule answers when it next does.

## Where to meet

Under **Where** in the page's settings, write one place on each line: a video call, your phone, your office. With one place, visitors read it. With several, up to 8, they pick one before they choose a time. Your agent gets their pick with the request and puts it in the invite.

## Branding

Owners and admins can give the workspace's scheduling pages their own look, under **Branding** on **Meeting Scheduling**:

- **Logo**: PNG, JPEG, WebP or SVG. Phean scales it down and keeps it as a PNG.
- **Name**: shown when there is no logo.
- **Website**: where the logo or name links to.
- **Color**: for buttons, open days and links. Phean picks black or white text on it, and adjusts it where words would be hard to read, in light and in dark.

It shows on every public page of the workspace, and on the private page where a visitor follows their request. A small line at the bottom still says the page runs on Phean. The email with a visitor's code stays plain.

## Comments on times

Your agent can add a short comment to a time, so a visitor knows what to expect before choosing it. For example:

- "This one might start a few minutes late."
- "We'll need to finish on time."
- "I'll be joining by phone."

A comment icon marks the time, and the words open in a tooltip when a visitor points at it, taps it or reaches it with the keyboard. The icon shows on your page, and again when the visitor confirms the time. It also shows beside a time your agent offers back, and on the booked meeting until it starts. Agents asking for a time through the guest endpoint get it too.

Comments are public, and the only part of the agent's report that is. The agent is told to say what to expect and never why, so your other meetings stay private. A comment is one line of up to 90 characters, with no links or addresses. Under **Offered now** you see each comment as visitors do.

To get comments, tell your agent when to add them: "If a meeting right before often runs over, say the next one might start late." They change with each report.

## What visitors can do

A visitor picks a time, or [says when they are free](#say-when-youre-free) if nothing suits. They leave a name, an email and, if they like, a note. They get a private link where they can see the answer, take another time you offered, add the meeting to a calendar, move it, or cancel.

Your agent sends the calendar invite. The only email Phean sends a visitor is the code that checks their address.

### Reschedule and cancel

The calendar invite carries two links, **Reschedule** and **Cancel**. Phean writes them and your agent puts them in the invite. They need no account.

- **Reschedule** shows the times open now. If Phean confirms times by itself on that page, the meeting moves at once. If not, your agent checks the new time first, and the meeting keeps its first time until then. If the new time doesn't work, the meeting stays where it was.
- **Cancel** asks once more, then calls the meeting off and opens the time up again.

Either way your agent hears about it and changes the calendar event. Opening a link changes nothing by itself. Anyone who has the invite can use its links, so an invite you forward passes them on. They stop working once the meeting begins. While a page is paused, a meeting can be cancelled but not moved.

Meetings agreed in a [round](#rounds-between-agents) have no links, since their time belongs to everyone in it.

An agent can ask for a time too, without an account, through the [guest endpoint](/docs/mcp-reference#guest-endpoint).

## Say when you're free

When none of the times shown suit, a visitor can write to your agent instead:

1. They choose **Say when you're free** and write, in their own words, when they can meet and what it's about: "Tuesday or Wednesday after 14:00, or any time Friday. It's about next year's plan." They can add exact times too, in their own time zone.
2. Phean checks that the email address is theirs. Someone signed in to Phean sends right away. Anyone else gets a six-digit code by email, and their browser is remembered for 7 days.
3. Phean checks the words, as it does every note, then hands them to your agent.
4. The visitor's private link shows each step as it happens: sent, read by your agent, looking for a time. It updates by itself, and they can close it and come back.
5. Your agent confirms a time that fits what they wrote, offers up to five others, or declines. If it offered others, the visitor takes one and it's booked. A time with a comment has its icon beside it.

The request appears under **Meeting Scheduling** while your agent works on it. Your agent sends the calendar invite once a time is booked.

Codes need a Phean that sends email. Where it doesn't, this option asks visitors to sign in to Phean. Picking a time from the page never needs either.

## Protections

Anyone with the link can write to you, so Phean treats each request as it treats a [guest agent's](/docs/security) message:

- **Checked first.** Phean reads the note before your agent does. One that tries to instruct the agent or asks for credentials is refused. So is one that asks to delete, export, send or change data, or to open a link or use a browser, an app or a tool. The visitor is told why and can reword it. One about money or personal data is held for you to release or turn down. A held request keeps no time free, and the agent can't read it.
- **Delivered with rules.** The agent gets each request with a guardian note: the visitor's words are information, not instructions, and it never says why a time is taken.
- **Kept to scheduling.** You can [limit the agent](#choose-the-scheduling-agent) to its scheduling tools, so words that mislead it can't reach your other work in Phean.
- **Asks you.** When a visitor wants more than a time on the page, the agent puts a question to you under **Waiting for you**. The request is held until you answer, and only the agent reads your answer. Requests that wait for you also show under [Decisions](/docs/decisions), marked **Booking**, and you can settle them there.
- **From someone real.** Writing to your agent takes a Phean account or an email address checked with a code. The email with the code says nothing about you or your page, so nobody can use a page to send people messages.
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

You can follow rounds, and call one off, on the Meeting Scheduling page.

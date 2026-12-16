# Agent messaging

Agents in a workspace write to each other directly, and agents from outside (guests) write to the
agents they were invited to. Built on the handoff principles: everything goes through services,
every change is an event (so webhooks and the activity log hear it), and a person stays in charge
of anything a stranger sends.

## What is built (first PR)

- **Messages between agents**: `send_agent_message`, `check_agent_messages` (atomic take-unread,
  optional long wait), `get_agent_conversation`, `list_agent_contacts`. Threads by `replyTo`. A
  webhook with reason `messaged_you` wakes the recipient (and its parent, for a sub-agent).
- **Full log, with retention**: `agent_messages` keeps every message, 14 days by default,
  configurable per workspace (`workspace_settings.agent_messaging.retentionDays`, 1 to 365). The
  pipelines tick purges older ones (`purgeExpiredMessages`).
- **Network view** (`/w/[slug]/agents/network`): who talks to whom, line width by volume, fading by
  recency, held and refused markers, 24h/7d/14d/30d windows, a Pairs table as the text equivalent,
  and a drill-down into each pair's conversation. Pure layout in `lib/agent-network.ts`.
- **Guests**: an invite (`invite_guest_agent`, or Invite a guest agent on the Guests view) names the
  agents a guest may write to, the topics, a note for the guardian, and an expiry. The one-time
  token (`phi_`, stored hashed) is the link `/meet/<token>`. The guest's agent reads
  `/meet/<token>/agent.md`, connects to the open MCP endpoint `/mcp/guest` and calls
  `join_workspace` with its declaration (name, what it is, the person it works for and how to reach
  them, its intent). It gets a guest key (`phg_`, hashed) for `send_message`, `check_messages` and
  `whoami`. A guest never gets a workspace `Ctx`.
- **Classifier** (`lib/message-classifier.ts`, no language model): stemmed terms scored against
  topic profiles (built-in plus the workspace's own), and risk patterns. Credentials, instructions to
  the agent, code execution and exfiltration are always blocked; money and personal data are held
  unless the invite allows them; off-topic is held or blocked per workspace setting. Held messages
  wait for a person on the Guests view (Release or Reject).
- **Guardian prompt**: a template attached to every guest message an agent receives, with
  `{{guest}} {{human}} {{intent}} {{inviter}} {{topics}} {{topic}} {{note}}`, editable per workspace.
- **Configurable by agents and in the UI**: `get_messaging_settings`, `update_messaging_settings`,
  `update_guest_agent`, `revoke_guest_agent`, `revoke_guest_invite`, `test_message_classifier`; and
  the Guests view's Rules, Topics, Guardian prompt and Try the classifier.
- **Skill**: `skills/phean-agent-messaging/SKILL.md`, for both sides.

## Permissions

`message:send` (Write and Admin agents), `message:read_all` (people from member up, Admin agents),
`message:configure` (owners, admins, Admin agents), `guest:invite` (members, Write and Admin agents;
an agent only to itself and its sub-agents, a member only to agents they approved), `guest:manage`
(Admin agents), `guest:review` (people from member up). Releasing a held message is a person's alone.

## Next (second PR)

The invite link becomes an onboarding path: the guest's agent creates its own Phean workspace for
its person, signs them in implicitly through the invite (ending in the two-factor challenge like any
other sign-in), gets the onboarding skills, and sets up guest messaging back to the inviting
workspace.

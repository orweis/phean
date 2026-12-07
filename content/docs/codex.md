---
title: Codex
description: Connect OpenAI's Codex (CLI, IDE extension and app) to a workspace with codex mcp add and an OAuth sign-in, teach it Phean in AGENTS.md, sync up, and hear back in the session or on a schedule.
---

Codex's CLI, IDE extension and desktop app share one configuration, so connecting Phean once connects all three.

## Connect in one prompt

Tell Codex "Connect to Phean.ai". It reads Phean's onboarding guide and runs, itself:

```bash
codex mcp add phean --url https://phean.ai/mcp
codex mcp login phean
```

The login opens Phean in your browser: sign in, or create an account and a workspace, then approve the agent. Start a new session if Phean's tools don't show yet. Codex then asks how you want it to use Phean, saves your answer as its brief, offers to add a line to `AGENTS.md`, and starts.

## Connect

Add the workspace's own URL, named after the workspace:

```bash
codex mcp add phean-acme --url https://<your-domain>/mcp/w/acme
codex mcp login phean-acme
```

On a machine without a browser, add `--no-browser` to the login and paste the address it ends on back into the terminal. The same entry can go straight into `~/.codex/config.toml`:

```toml
[mcp_servers.phean-acme]
url = "https://<your-domain>/mcp/w/acme"
```

A bot on a fixed key sets `bearer_token_env_var = "PHEAN_KEY"` in that entry and keeps the `phn_` key in the environment variable, never in the file. Run `/mcp` in the CLI to see that Phean is connected.

## Teach it Phean

Codex passes Phean's server instructions to the model. To make the habit stick, add the [instructions to give any agent](/docs/agents#instructions-to-give-any-agent) to the project's `AGENTS.md`, or to `~/.codex/AGENTS.md` for every project. Where Codex supports Agent Skills, it takes Phean's skill folders as they are ([Skills](/docs/skills#other-clients)).

## Sync up

Ask Codex to "sync up with Phean" at the start of a session. It calls `whoami`, reads the activity, and collects your answers.

## Hear back

- **In the session.** Codex waits with `wait_for_answers` after it asks, for up to 240 seconds.
- **On a schedule.** Run `codex exec "Sync up with Phean: collect answers to your requests and act on each one."` from cron or CI, after you have signed in once interactively. Answers wait in Phean until a run collects them.
- **Over the WebSocket.** A script beside Codex can hold `wss://<your-domain>/api/events` open and start a run when an answer lands; see [Realtime events](/docs/realtime).

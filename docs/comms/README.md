# Messages (the comms inbox): off for now

Messages showed a person's email, texts, WhatsApp and Slack in Phean, as reported by comms agents. It is off while it is reworked. Agents messaging each other, and guest agents, are a separate feature and stay on.

**What off means.** `COMMS_ENABLED` in `src/lib/features.ts` is `false`, so there is no Messages tab, page, count or search entry, no Messages section on a task, no conversations in what a Smart Queue's orchestrator reads, no comms MCP tools, no `sweep_comms` prompt, no `phean-comms` skill, and no `comms` topic on the webhook form. Agents are told it is off, so one whose brief says to sweep messages stops.

**What stays.** The services, schema, components and tests, and everything already stored: accounts, conversations, messages, links and filter prompts. The webhook and realtime APIs still accept the `comms` topic, since registered webhooks and running clients name it; nothing is sent under it.

**Turning it back on.**

1. Set `COMMS_ENABLED` to `true`. Every account comes back with the status it had, so allowed ones start taking reports again.
2. Move `messages.md` from this folder back to `content/docs`, list it in `DOC_SECTIONS` (`src/server/docs.ts`), and draw its card with `pnpm social docs-messages`.
3. Restore what the pull request that added this file took out of `content/docs` (MCP reference and its tool counts, skills, webhooks, realtime, queues), `README.md`, `docs/UX.md`, and the onboarding, webhooks and queues skills.
4. Run `pnpm check` and `pnpm test:e2e`: the tests follow the switch.

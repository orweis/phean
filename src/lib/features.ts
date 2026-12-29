/**
 * Messages: comms agents reporting a person's email, texts, WhatsApp and Slack (`domain/comms.ts`).
 * Off while it is reworked. Its code, its tests and every stored account, conversation and link stay;
 * while this is false nothing reaches them: no tab or page, no MCP tools, prompt or skill, and nothing
 * in the guidance agents read. `docs/comms/README.md` says how to turn it back on.
 */
export const COMMS_ENABLED: boolean = false;

/** Skills in `skills/` that are not served, because what they teach is off. */
export const SKILLS_OFF: readonly string[] = COMMS_ENABLED ? [] : ["phean-comms"];

/**
 * A guest agent setting up a Phean workspace of its own for its person (docs/agent-messaging/PLAN.md,
 * "A workspace of their own"). Client-safe: the setup page and the server share these.
 *
 * The agent asks for a setup (`start_workspace` on the guest endpoint) and gets two things to give its
 * person: a link and a short code. The link alone does nothing: the person types the code on the
 * page, so a link that leaks (a forwarded message, a browser history, a link preview) cannot be
 * claimed by whoever finds it. The page then signs the person in implicitly, only ever into a new
 * account or the one they are already signed in to, never into an existing account by its address.
 */

/** The setup link's token: `/meet/setup/<phs_...>`, stored only as a hash. */
export const SETUP_TOKEN_PREFIX = "phs_";

/** The code's letters: no 0/O, 1/I/L, so a person can copy it from a chat by eye. */
export const SETUP_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/** Eight letters from 31: about 40 bits, against at most `attempts` guesses. */
export const SETUP_CODE_LENGTH = 8;

export const SETUP_LIMITS = {
  /** How long a setup waits for its person. */
  openMinutes: 30,
  /** How long the agent has to collect its key once the person finished. */
  collectHours: 24,
  /** Wrong codes before the setup is dead and the agent must start again. */
  attempts: 5,
  /** Setups one guest may start in a day. */
  perGuestPerDay: 3,
  /** Setups one browser may finish in an hour. */
  redeemsPerHour: 5,
} as const;

/**
 * `open`: waiting for the person. `redeemed`: the workspace exists. `collected`: the agent took what
 * was waiting for it. `dead`: too many wrong codes, expired, or called off.
 */
export const SETUP_STATES = ["open", "redeeming", "redeemed", "collected", "dead"] as const;
export type SetupState = (typeof SETUP_STATES)[number];

/** `ABCD-EFGH`, as the agent shows it. */
export function formatSetupCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** What a person typed, as compared: upper case, without the dash or spaces. */
export function normalizeSetupCode(typed: string): string {
  return typed.toUpperCase().replace(/[\s-]/g, "");
}

/** A workspace address from its name, with a random tail so two people's "Home" never collide. */
export function setupSlug(name: string, tail: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30)
    .replace(/-+$/, "");
  return base ? `${base}-${tail}` : `workspace-${tail}`;
}

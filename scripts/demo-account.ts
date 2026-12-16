/** The account `pnpm db:seed` creates; local only, never on a real deployment. */
export const DEMO_USER = { name: "Dana Demo", email: "demo@phean.dev", password: "phean-demo-password" };

export const DEMO_WORKSPACES = [
  { name: "Acme Corp", slug: "acme" },
  { name: "Globex", slug: "globex" },
] as const;

/** Gets backdated sample history so the timeline has something to draw on first run. */
export const SAMPLE_HISTORY_SLUG = "globex";

/**
 * The local backoffice account `pnpm db:seed` creates, its address marked verified. List it in
 * `PHEAN_PLATFORM_ADMINS` to open /admin; the UI tests do.
 */
export const DEMO_ADMIN = { name: "Opal Ops", email: "ops@phean.dev", password: "phean-ops-password" };

/**
 * A workspace setup the seeded guest agent (Max's assistant) started, with a fixed link and code so
 * the setup page can be opened locally and checked by the UI tests. Dev data only: production setups
 * are random and last 30 minutes.
 */
export const SAMPLE_SETUP = { token: "phs_sample-setup-for-local-development-only-0000", code: "PHEA-N2DV" };

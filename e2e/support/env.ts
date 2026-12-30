/** 3200 unless `E2E_PORT` says otherwise, so parallel checkouts can each run the suite. */
export const PORT = Number(process.env.E2E_PORT ?? 3200);
export const BASE_URL = `http://localhost:${PORT}`;

/** Where the setup project saves the demo account's signed-in session. */
export const DEMO_SESSION = ".data/e2e-auth/demo.json";

/** Where the setup project saves the seeded platform admin's session, for the backoffice. */
export const ADMIN_SESSION = ".data/e2e-auth/admin.json";

/** Where the test server's outgoing mail lands (e2e/support/catch-mail.mjs). */
export const MAIL_FILE = ".data/e2e-mail.jsonl";

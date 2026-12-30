/**
 * Loaded into the test server (`NODE_OPTIONS` in playwright.config.ts): mail bound for Resend lands in a
 * file instead, one JSON line each, for specs to read with `mailTo` (e2e/support/mail.ts).
 */
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (String(input?.url ?? input) !== "https://api.resend.com/emails") return real(input, init);
  mkdirSync(path.dirname(process.env.E2E_MAIL_FILE), { recursive: true });
  appendFileSync(process.env.E2E_MAIL_FILE, `${init.body}\n`);
  return Response.json({ id: "caught" });
};

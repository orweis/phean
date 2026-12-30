import { existsSync, readFileSync } from "node:fs";

import { MAIL_FILE } from "./env";

/** The emails Phean sent to an address, oldest first, as caught by catch-mail.mjs. */
export function mailTo(address: string): { subject: string; text: string }[] {
  if (!existsSync(MAIL_FILE)) return [];
  const sent = readFileSync(MAIL_FILE, "utf8").trim().split("\n").filter(Boolean);
  return sent.map((line) => JSON.parse(line) as { to: string[]; subject: string; text: string }).filter((email) => email.to.includes(address));
}

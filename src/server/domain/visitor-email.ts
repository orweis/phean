import { createHmac, timingSafeEqual } from "node:crypto";

import { withinRateLimit } from "@byo/core/domain";

import { HOUR, MINUTE, OPENINGS_LIMITS, VISITOR_PASS_DAYS } from "@/lib/openings";

import type { Db } from "../db/client";
import type { SendEmail } from "../digest/email";
import { forbidden, invalid } from "./errors";
import { hashSecret } from "./invite-tokens";

/**
 * How a stranger shows an email address is theirs before a scheduling agent reads what they wrote:
 * a six-digit code sent to it, then a pass their browser keeps for a few days. Nothing is stored.
 * The code is a keyed hash of the address and the time, so what stops guessing is the limit on
 * tries. The email names no page and no host, whose words are theirs to choose: it can't be made
 * to carry someone's message.
 */

const CODE_WINDOW_MS = 15 * MINUTE;

/** A keyed hash for what a visitor holds: a code, a browser's pass, or a meeting's links (`meeting-links.ts`). */
export function visitorSignature(purpose: "code" | "pass" | "meeting", text: string): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret && process.env.NODE_ENV === "production") throw new Error("Set BETTER_AUTH_SECRET to sign what visitors hold.");
  return createHmac("sha256", secret ?? "phean-development-only-visitor-key").update(`phean visitor ${purpose} v1\n${text}`).digest();
}

const plain = (email: string) => email.trim().toLowerCase();
export const sameEmail = (a: string, b: string) => plain(a) === plain(b);

const codeAt = (email: string, window: number) => String(visitorSignature("code", `${plain(email)}\n${window}`).readUInt32BE(0) % 1_000_000).padStart(6, "0");
const windowOf = (now: number) => Math.floor(now / CODE_WINDOW_MS);

/** Emails a code to the address. Asked again within minutes, it sends the same one. */
export async function sendVisitorCode(db: Db, email: string, address: string, send: SendEmail, now = Date.now()): Promise<void> {
  const within =
    (await withinRateLimit(db, `openings-code-from:${address}`, { window: HOUR / 1000, max: OPENINGS_LIMITS.codesPerCaller })) &&
    (await withinRateLimit(db, `openings-code-to:${hashSecret(plain(email))}`, { window: HOUR / 1000, max: OPENINGS_LIMITS.codesPerEmail }));
  if (!within) throw forbidden("Too many codes sent. Use the last one, or try again in an hour.");
  const code = codeAt(email, windowOf(now));
  const text = `Your code is ${code}. Enter it on the scheduling page to send your request. It works for at least 15 minutes.`;
  const ignore = "If you didn't ask for it, ignore this email.";
  try {
    await send({
      to: email,
      subject: `${code} is your Phean code`,
      text: `${text}\n\n${ignore}`,
      html: `<!doctype html><html><body style="margin:0;padding:24px;font-family:-apple-system,'Segoe UI',Inter,sans-serif;color:#1f1530"><p style="margin:0 0 12px;font-size:15px;line-height:22px">Enter this code on the scheduling page to send your request:</p><p style="margin:0 0 12px;font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p style="margin:0;font-size:13px;line-height:20px;color:#615a74">It works for at least 15 minutes. ${ignore}</p></body></html>`,
    });
  } catch (error) {
    console.error("[openings] could not send a visitor's code", error);
    throw invalid("The code could not be sent. Check the email address and try again in a few minutes.");
  }
}

/** Throws unless the code is the one sent to the address in the last quarter hour or so. */
export async function checkVisitorCode(db: Db, email: string, code: string, now = Date.now()): Promise<void> {
  if (!(await withinRateLimit(db, `openings-code-try:${hashSecret(plain(email))}`, { window: (2 * CODE_WINDOW_MS) / 1000, max: OPENINGS_LIMITS.codeTries }))) throw forbidden("Too many tries. Wait half an hour and ask for a new code.");
  const given = Buffer.from(code);
  const right = [0, 1].some((ago) => {
    const expected = Buffer.from(codeAt(email, windowOf(now) - ago));
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!right) throw invalid("That code isn't right, or it has expired.");
}

/** What a browser keeps once its visitor's address is verified, so the next request needs no code. */
export function visitorPass(email: string, now = Date.now()): string {
  const body = `${Buffer.from(plain(email)).toString("base64url")}.${now + VISITOR_PASS_DAYS * 24 * HOUR}`;
  return `${body}.${visitorSignature("pass", body).toString("base64url")}`;
}

/** The address a pass stands for, or null when it is not one of ours or has run out. */
export function readVisitorPass(pass: string | undefined, now = Date.now()): string | null {
  const [email, until, signature] = pass?.split(".") ?? [];
  if (!email || !until || !signature || !(Number(until) > now)) return null;
  const given = Buffer.from(signature, "base64url");
  const expected = visitorSignature("pass", `${email}.${until}`);
  return given.length === expected.length && timingSafeEqual(given, expected) ? Buffer.from(email, "base64url").toString("utf8") : null;
}

import { createHmac, timingSafeEqual } from "node:crypto";

import type { Db } from "../db/client";
import { readEmailLink, stopAddress, useEmailLink as followEmailLink, type EmailLink } from "../domain/agent-emails";

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** A page of its own rather than the app's: whoever reads an agent's mail may have no account, and it needs no script. */
function linkPage(view: EmailLink | null, status = 200): Response {
  const who = view ? `<strong>${escape(view.agent)}</strong> in the Phean workspace <strong>${escape(view.workspace)}</strong>` : "";
  const button = (action: string, label: string) => `<button name="action" value="${action}">${label}</button>`;
  const [title, body, buttons] = !view
    ? ["This link no longer works", "It may be from an older email, or the address was removed.", ""]
    : view.status === "active"
      ? ["Emails are on", `Events for ${who} are emailed to this address.`, button("stop", "Stop these emails")]
      : view.status === "disabled"
        ? ["Emails are stopped", `Nothing more is sent here for ${who}. To start again, register the address again in Phean.`, ""]
        : view.expired
          ? ["This confirmation has expired", `Register the address again in Phean to have events for ${who} emailed here.`, ""]
          : ["Confirm this address", `The agent ${who} wants its events emailed to this address.`, button("confirm", "Confirm") + button("stop", "No, don't email me")];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} · Phean</title><style>
:root{color-scheme:light dark}body{max-width:32rem;margin:15vh auto;padding:0 1.5rem;font:1rem/1.5 system-ui,sans-serif}h1{font-size:1.5rem}button{font:inherit;min-height:2.75rem;padding:0 1.25rem;margin:0 .5rem .5rem 0;border-radius:999px;border:1px solid;cursor:pointer}</style></head>
<body><main><h1>${title}</h1><p>${body}</p>${buttons ? `<form method="post">${buttons}</form>` : ""}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    },
  });
}

/**
 * The link in an agent's emails. Opening it changes nothing, since mail scanners open every link; a
 * button does, or a mail client's one-click unsubscribe, which posts `List-Unsubscribe=One-Click`.
 */
export async function handleEmailLink(request: Request, db: Db, token: string): Promise<Response> {
  if (request.method !== "POST") {
    const view = await readEmailLink(db, token);
    return linkPage(view, view ? 200 : 404);
  }
  const fields = new URLSearchParams((await request.text()).slice(0, 1000));
  const action = fields.get("List-Unsubscribe") === "One-Click" || fields.get("action") === "stop" ? "stop" : fields.get("action") === "confirm" ? "confirm" : null;
  const view = action ? await followEmailLink(db, token, action) : await readEmailLink(db, token);
  return linkPage(view, view ? 200 : 404);
}

const TOLERANCE_SECONDS = 300;

/** Resend signs its webhooks the Svix way: HMAC-SHA256 of `id.timestamp.body` under the base64 part of the secret. */
export function verifyResendSignature(secret: string, headers: Headers, body: string, now = Date.now()): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  if (!id || !timestamp || !(Math.abs(now / 1000 - Number(timestamp)) <= TOLERANCE_SECONDS)) return false;
  const expected = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${body}`).digest();
  return (headers.get("svix-signature") ?? "").split(" ").some((part) => {
    const [version, signature] = part.split(",", 2);
    const given = Buffer.from(signature ?? "", "base64");
    return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Bounces and spam complaints from Resend: mail to that address stops, before it costs the sending domain its name. */
export async function handleResendEvent(request: Request, db: Db, secret: string | null): Promise<Response> {
  if (!secret) return new Response("Not set up", { status: 404 });
  const body = await request.text();
  if (!verifyResendSignature(secret, request.headers, body)) return new Response("Bad signature", { status: 401 });
  let event: { type?: string; data?: { to?: unknown; bounce?: { type?: string } } };
  try {
    event = JSON.parse(body);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const passing = /^(temporary|transient|undetermined)$/i.test(event.data?.bounce?.type ?? "");
  const reason =
    event.type === "email.complained"
      ? "An email to this address was marked as spam."
      : (event.type === "email.bounced" && !passing) || event.type === "email.suppressed"
        ? "Emails to this address bounce."
        : null;
  let stopped = 0;
  if (reason) for (const address of [event.data?.to ?? []].flat()) if (typeof address === "string") stopped += await stopAddress(db, address, reason);
  return Response.json({ stopped });
}

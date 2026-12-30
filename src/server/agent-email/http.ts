import { createHash, timingSafeEqual } from "node:crypto";

import type { Db } from "../db/client";
import { isDeadMailbox } from "../digest/email";
import { readEmailLink, recordBounce, useEmailLink as followEmailLink, type EmailLink } from "../domain/agent-emails";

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

const MAX_BOUNCE_BYTES = 256 * 1024;

/**
 * A bounce, passed on as it came in (RFC 3464) from the mailbox Phean sends as. Anyone can mail that
 * mailbox a forged one, so it counts only for the address whose own link it quotes, in the returned
 * message's `List-Unsubscribe`. A dead mailbox stops its mail; any other refusal is shown and stops nothing.
 */
export async function handleBounce(request: Request, db: Db, secret: string | null): Promise<Response> {
  if (!secret) return new Response("Not set up", { status: 404 });
  const digest = (text: string) => createHash("sha256").update(text).digest();
  if (!timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) return new Response("Unauthorized", { status: 401 });
  const report = (await request.text()).slice(0, MAX_BOUNCE_BYTES);
  const token = /\/api\/agent-email\/(pae_[A-Za-z0-9_-]{43})/.exec(report)?.[1];
  const status = /^Status:\s*(5\.\d{1,3}\.\d{1,3})/im.exec(report)?.[1];
  // Delays and out-of-office replies land in the same mailbox.
  if (!token || !status || !/^Action:\s*failed/im.test(report)) return Response.json({ matched: false });
  const said = /^Diagnostic-Code:\s*(?:smtp;\s*)?(.+(?:\r?\n[ \t].+)*)/im.exec(report)?.[1]?.replace(/\s+/g, " ");
  return Response.json({ matched: await recordBounce(db, token, isDeadMailbox(status), (said ?? status).slice(0, 300)) });
}

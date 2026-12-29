import { guestInviteGuide, roundInviteGuide } from "@/lib/guest-invite";
import { inviteHostOf, invitePreview } from "@/server/entry";
import { absoluteUrl } from "@/server/web";

const HEADERS = { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };

/**
 * The invite as a guest agent reads it: who invited it, which agents it may write to and about
 * what, the guest endpoint and the join call. Says only that the link is dead once it is used,
 * expired or called off, and the same "not found" for a token that never existed.
 */
export async function GET(_request: Request, { params }: RouteContext<"/meet/[token]/agent.md">) {
  const { token } = await params;
  const invite = await invitePreview(token);
  if (!invite) return new Response("# Not found\n\nNo invite has this link.\n", { status: 404, headers: HEADERS });
  if (invite.state !== "open") {
    return new Response(`# This invite no longer works\n\nIt was ${invite.state === "used" ? "already used" : invite.state === "expired" ? "expired" : "called off"}. Ask ${invite.invitedBy} for a new one.\n`, { status: 410, headers: HEADERS });
  }
  const base = await absoluteUrl("/");
  const host = await inviteHostOf(token);
  return new Response((invite.round ? roundInviteGuide : guestInviteGuide)(invite, { base, token, host }), { headers: HEADERS });
}

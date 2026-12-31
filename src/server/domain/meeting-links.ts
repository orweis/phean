import { timingSafeEqual } from "node:crypto";

import { REQUEST_TOKEN_PREFIX } from "@/lib/openings";
import { routes } from "@/lib/routes";

import { visitorSignature } from "./visitor-email";

/**
 * The links in a meeting's calendar invite, to move it or call it off. Phean keeps only a hash of
 * the token a visitor got when they booked, so the invite carries a second one, worked out from the
 * request's id with the server's secret. Nothing is stored, and meetings booked earlier have one too.
 */

const SIGNATURE_LENGTH = 32;
const signatureOf = (requestId: string) => visitorSignature("meeting", requestId).toString("base64url").slice(0, SIGNATURE_LENGTH);

export const inviteToken = (requestId: string): string => `${REQUEST_TOKEN_PREFIX}${signatureOf(requestId)}${requestId}`;

/** The request an invite's token is for, or null when it is not one (a visitor's own token, say). */
export function requestOfInviteToken(token: string): string | null {
  const body = token.slice(REQUEST_TOKEN_PREFIX.length);
  const requestId = body.slice(SIGNATURE_LENGTH);
  if (!token.startsWith(REQUEST_TOKEN_PREFIX) || !requestId) return null;
  const given = Buffer.from(body.slice(0, SIGNATURE_LENGTH));
  const expected = Buffer.from(signatureOf(requestId));
  return given.length === expected.length && timingSafeEqual(given, expected) ? requestId : null;
}

export interface MeetingLinks {
  /** Paths, relative to the deployment: the adapters make them absolute. */
  reschedule: string;
  cancel: string;
}

/** A round's meeting has none: its times belong to every party, and one could not move it alone. */
export const meetingLinks = (request: { id: string; source: string }, handle: string): MeetingLinks | null =>
  request.source === "round" ? null : { reschedule: routes.changeMeeting(handle, inviteToken(request.id), "reschedule"), cancel: routes.changeMeeting(handle, inviteToken(request.id), "cancel") };

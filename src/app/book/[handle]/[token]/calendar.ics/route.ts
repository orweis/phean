import { getPublicOrigin } from "mcp-handler";

import { calendarFile, inviteText } from "@/lib/openings";
import { openingRequestByToken } from "@/server/entry";

/** The confirmed meeting as a calendar file, for the visitor who holds its link. */
export async function GET(call: Request, { params }: RouteContext<"/book/[handle]/[token]/calendar.ics">) {
  const { handle, token } = await params;
  const request = await openingRequestByToken(token);
  if (!request || request.handle !== handle || request.state !== "confirmed" || !request.start || !request.end) return new Response("Not found", { status: 404 });
  const origin = getPublicOrigin(call);
  const file = calendarFile({
    id: request.id,
    title: `${request.title} with ${request.hostName}`,
    start: new Date(request.start),
    end: new Date(request.end),
    location: request.location,
    description: request.links ? inviteText({ reschedule: `${origin}${request.links.reschedule}`, cancel: `${origin}${request.links.cancel}` }) : "",
    now: new Date(),
  });
  return new Response(file, {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="meeting.ics"', "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

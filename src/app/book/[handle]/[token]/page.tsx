import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { answerOpeningAction } from "@/app/book/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { BrandFrame } from "@/components/openings/brand-frame";
import { RequestProgress } from "@/components/openings/request-progress";
import { SlotTime } from "@/components/openings/slot-time";
import { TimeComment } from "@/components/openings/time-comment";
import { ActionButton } from "@/components/ui/action-button";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { timeAgo } from "@/lib/format";
import type { RequestState } from "@/lib/openings";
import { routes } from "@/lib/routes";
import { openingRequestByToken } from "@/server/entry";

// The token is the whole secret: keep it out of search engines and out of the Referer of any link.
export const metadata: Metadata = { title: "Your meeting", robots: { index: false, follow: false }, referrer: "no-referrer" };

const COPY: Record<RequestState, { title: string; text: (host: string) => string }> = {
  confirmed: { title: "You're booked", text: (host) => `The calendar invite comes by email from ${host}'s side.` },
  pending: { title: "Request sent", text: () => "This page updates by itself. You can also close it and come back to this link." },
  held: { title: "Request sent", text: () => "This page updates by itself. You can also close it and come back to this link." },
  proposed: { title: "Would another time work?", text: () => "Pick one and it's booked." },
  declined: { title: "Not this time", text: (host) => `${host} can't take this meeting.` },
  cancelled: { title: "Cancelled", text: () => "This meeting is off." },
  expired: { title: "This request has expired", text: () => "Nobody answered it in time. You can ask again." },
  blocked: { title: "Not sent", text: () => "This request wasn't delivered." },
};

/** A visitor's own request: where it stands, the times offered back, and calling it off. */
export default async function BookedPage({ params }: PageProps<"/book/[handle]/[token]">) {
  const { handle, token } = await params;
  const request = await openingRequestByToken(token);
  if (!request || request.handle !== handle) notFound();
  const { state, hostName, start, end } = request;
  const over = ["declined", "cancelled", "expired", "blocked"].includes(state);
  return (
    <BrandFrame brand={request.brand}>
    <Card className="mx-auto w-full max-w-lg" data-request-state={state}>
      <CardBody className="space-y-4 py-6">
        <div>
          <h1 className="text-xl font-bold text-ink">{COPY[state].title}</h1>
          <p className="mt-1 text-sm text-ink-2">{COPY[state].text(hostName)}</p>
        </div>
        <div className="space-y-1 rounded-md bg-fill p-4 text-sm">
          <p className="wrap-anywhere text-ink">
            {request.title} with {hostName}, {request.minutes} minutes
          </p>
          {start && end && (
            <div className="flex items-center gap-1">
              <SlotTime start={start} end={end} zone={request.timeZone} />
              {request.comment && <TimeComment>{request.comment}</TimeComment>}
            </div>
          )}
          {request.windows.length > 0 && !start && (state === "pending" || state === "held") && (
            <ul aria-label="When you're free">
              {request.windows.map((free) => (
                <li key={free.start}>
                  <SlotTime start={free.start} end={free.end} zone={request.timeZone} />
                </li>
              ))}
            </ul>
          )}
          {!over && request.location && <p className="wrap-anywhere text-ink-2">{request.location}</p>}
        </div>
        {(state === "pending" || state === "held") && <RequestProgress hostName={hostName} held={state === "held"} seen={request.seen} sent={timeAgo(request.sentAt)} />}
        {request.reply && (
          <blockquote className="text-sm whitespace-pre-wrap wrap-anywhere text-ink-2">
            <span className="font-semibold text-ink">{hostName}&apos;s agent:</span> {request.reply}
          </blockquote>
        )}
        {state === "proposed" && (
          <ul className="space-y-2">
            {request.proposed.map((slot) => (
              <li key={slot.start} className="flex items-center justify-between gap-3 text-sm">
                <div className="flex min-w-0 items-center gap-1">
                  <SlotTime start={slot.start} end={slot.end} zone={request.timeZone} />
                  {slot.comment && <TimeComment>{slot.comment}</TimeComment>}
                </div>
                <ActionButton action={answerOpeningAction} fields={{ token, accept: slot.start }} size="sm" variant="primary" analytics={{ event: "openings_request_answer", params: { result: "accept" } }}>
                  Take it
                </ActionButton>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {state === "confirmed" && (
            <a href={`${routes.bookRequest(handle, token)}/calendar.ics`} download="meeting.ics" className={buttonClasses("secondary", "sm")}>
              Add to calendar
            </a>
          )}
          {over ? (
            <ButtonLink href={routes.book(handle)} size="sm">
              See open times
            </ButtonLink>
          ) : (
            <ActionButton
              action={answerOpeningAction}
              fields={{ token, cancel: "true" }}
              confirm={state === "confirmed" ? "Cancel this meeting?" : "Take back this request?"}
              size="sm"
              variant="ghost"
              analytics={{ event: "openings_request_answer", params: { result: "cancel" } }}
            >
              {state === "confirmed" ? "Cancel meeting" : "Take it back"}
            </ActionButton>
          )}
        </div>
        {(state === "pending" || state === "held") && <AutoRefresh seconds={8} />}
      </CardBody>
    </Card>
    </BrandFrame>
  );
}

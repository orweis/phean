import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { answerOpeningAction } from "@/app/book/actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { BrandFrame } from "@/components/openings/brand-frame";
import { MoveMeeting } from "@/components/openings/move-meeting";
import { RequestProgress } from "@/components/openings/request-progress";
import { SlotTime } from "@/components/openings/slot-time";
import { TimeComment } from "@/components/openings/time-comment";
import { ActionButton } from "@/components/ui/action-button";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { cx } from "@/lib/cx";
import { timeAgo } from "@/lib/format";
import type { RequestState } from "@/lib/openings";
import { routes } from "@/lib/routes";
import { newOpeningTimes, openingRequestByToken } from "@/server/entry";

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

/**
 * A visitor's own request: where it stands, the times offered back, moving the meeting and calling it off.
 * The links in a calendar invite open it with `?change=`. Nothing changes until a button is pressed, since mail
 * and calendar apps open links by themselves.
 */
export default async function BookedPage({ params, searchParams }: PageProps<"/book/[handle]/[token]">) {
  const [{ handle, token }, { change }] = await Promise.all([params, searchParams]);
  const request = await openingRequestByToken(token);
  if (!request) notFound();
  // Invites outlive a page's address: the link follows it to the new one.
  if (request.handle !== handle) redirect(change === "reschedule" || change === "cancel" ? routes.changeMeeting(request.handle, token, change) : routes.bookRequest(request.handle, token));
  const { state, hostName, start, end, stands } = request;
  const meetingUrl = routes.bookRequest(handle, token);
  const cancelling = change === "cancel" && state === "confirmed" && !request.begun;
  const moving = change === "reschedule" && request.movable;
  const times = moving ? await newOpeningTimes(token) : null;
  const { title, text } = cancelling
    ? { title: "Cancel this meeting?", text: `${hostName}'s side hears about it, and the time opens up again.` }
    : moving
      ? { title: "Pick a new time", text: times ? "Your meeting stays where it is until you pick one." : `${hostName}'s page isn't taking bookings now, so the meeting can't be moved here. You can still cancel it.` }
      : stands
        ? { title: state === "proposed" ? COPY.proposed.title : "New time requested", text: "Your meeting stays at its first time until the new one is confirmed." }
        : { title: COPY[state].title, text: COPY[state].text(hostName) };
  const over = ["declined", "cancelled", "expired", "blocked"].includes(state);
  return (
    <BrandFrame brand={request.brand}>
    <Card className={cx("mx-auto w-full", times ? "max-w-2xl" : "max-w-lg")} data-request-state={state}>
      <CardBody className="space-y-4 py-6">
        <div>
          <h1 className="text-xl font-bold text-ink">{title}</h1>
          <p className="mt-1 text-sm text-ink-2">{text}</p>
        </div>
        <div className="space-y-1 rounded-md bg-fill p-4 text-sm">
          <p className="wrap-anywhere text-ink">
            {request.title} with {hostName}, {request.minutes} minutes
          </p>
          {stands && (
            <p>
              Now: <SlotTime start={stands.start} end={stands.end} zone={request.timeZone} />
            </p>
          )}
          {start && end && (
            <div className="flex items-center gap-1">
              <span>
                {stands && "New: "}
                <SlotTime start={start} end={end} zone={request.timeZone} />
              </span>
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
        {request.reply && !cancelling && !moving && (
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
        {times && <MoveMeeting token={token} handle={handle} meetingUrl={meetingUrl} hostName={hostName} zone={request.timeZone} times={times} />}
        <div className="flex flex-wrap items-center gap-2">
          {(cancelling || moving) && (
            <ButtonLink href={meetingUrl} size="sm">
              Keep it as it is
            </ButtonLink>
          )}
          {request.movable && !moving && (
            <ButtonLink href={`${meetingUrl}?change=reschedule`} size="sm">
              {cancelling ? "Pick another time instead" : "Reschedule"}
            </ButtonLink>
          )}
          {stands && (
            <ActionButton action={answerOpeningAction} fields={{ token, keep: "true" }} size="sm" variant="secondary" analytics={{ event: "openings_request_answer", params: { result: "keep" } }}>
              Keep the first time
            </ActionButton>
          )}
          {state === "confirmed" && !cancelling && !moving && (
            <a href={`${meetingUrl}/calendar.ics`} download="meeting.ics" className={buttonClasses("secondary", "sm")}>
              Add to calendar
            </a>
          )}
          {over ? (
            <ButtonLink href={routes.book(handle)} size="sm">
              See open times
            </ButtonLink>
          ) : !request.begun && !times ? (
            <ActionButton
              action={answerOpeningAction}
              fields={{ token, cancel: "true" }}
              confirm={cancelling ? undefined : state === "confirmed" || stands ? "Cancel this meeting?" : "Take back this request?"}
              size="sm"
              variant={cancelling ? "primary" : "ghost"}
              analytics={{ event: "openings_request_answer", params: { result: "cancel" } }}
            >
              {state === "confirmed" || stands ? "Cancel meeting" : "Take it back"}
            </ActionButton>
          ) : null}
        </div>
        {(state === "pending" || state === "held") && <AutoRefresh seconds={8} />}
      </CardBody>
    </Card>
    </BrandFrame>
  );
}

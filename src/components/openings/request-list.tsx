import { CalendarClock, Check, TriangleAlert, X } from "lucide-react";

import { answerSchedulingRequestAction, reviewSchedulingRequestAction } from "@/app/w/[slug]/actions";
import { timeAgo } from "@/lib/format";
import { formatSlot, OPENINGS_LIMITS, REQUEST_STATE_META } from "@/lib/openings";
import type { ShownRequest } from "@/server/domain/openings";

import { ActionButton } from "../ui/action-button";
import { ActionForm } from "../ui/action-form";
import { Badge, MetaBadge } from "../ui/badge";
import { Field, Input } from "../ui/field";
import { SubmitButton } from "../ui/submit-button";

/**
 * Requests on scheduling pages, with what the person can do: release a held one, or answer in the agent's place.
 * Among other decisions (`asDecision`), each says that it is a booking.
 */
export function RequestList({ slug, requests, showPage = false, asDecision = false }: { slug: string; requests: readonly ShownRequest[]; showPage?: boolean; asDecision?: boolean }) {
  return (
    <ul className="divide-y divide-rule">
      {requests.map((request) => {
        const when = (at: string | Date) => formatSlot(at, request.hostTimeZone);
        const confirmAt = request.startsAt?.toISOString() ?? request.matches[0]?.start;
        const answer = (fields: Record<string, string>) => ({ requestId: request.id, ...fields });
        return (
          <li key={request.id} className="space-y-2 px-5 py-4" data-request={request.id}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {asDecision && (
                <Badge tone="info">
                  <CalendarClock aria-hidden />
                  Booking
                </Badge>
              )}
              <span className="font-semibold wrap-anywhere text-ink">{request.visitorName}</span>
              <MetaBadge meta={REQUEST_STATE_META} value={request.state} />
              {request.visitorEmail && <span className="text-xs wrap-anywhere text-muted">{request.visitorEmail}</span>}
            </p>
            <p className="text-sm text-ink-2">
              {request.startsAt
                ? when(request.startsAt)
                : request.state === "proposed"
                  ? `Offered ${request.proposed.map((slot) => when(slot.start)).join("; ")}`
                  : request.windows.length === 0
                    ? "Says when they're free below"
                    : `Free ${request.windows.map((window) => `${when(window.start)} to ${when(window.end).split(", ").at(-1)}`).join("; ")}`}
              , {request.minutes} min
            </p>
            {request.movedFrom && (
              <p className="text-xs text-muted">
                {request.state === "confirmed" ? "Moved by the visitor from" : "Asks to move the meeting from"} {when(request.movedFrom)}
              </p>
            )}
            {request.location && <p className="text-sm wrap-anywhere text-ink-2">{request.location}</p>}
            {request.state === "held" && !request.question && request.classification && (
              <p className="flex items-start gap-1.5 text-sm font-semibold text-wait-ink">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                {request.classification.reason}
              </p>
            )}
            {request.note && <p className="max-h-40 overflow-auto rounded-md bg-fill p-3 text-sm whitespace-pre-wrap wrap-anywhere text-ink-2">{request.note}</p>}
            <p className="text-xs text-muted">
              {showPage && `${request.pageTitle} · `}
              {request.source === "agent" ? "Sent by an agent" : request.source === "round" ? "Agreed in a round" : "From the page"} · <time dateTime={request.createdAt.toISOString()}>{timeAgo(request.createdAt)}</time>
            </p>
            {request.state === "held" && request.question && (
              <ActionForm action={reviewSchedulingRequestAction} workspace={slug} notice="Passed to the scheduling agent" analytics={{ event: "openings_request_review", params: { result: "release" } }} className="space-y-2">
                <input type="hidden" name="requestId" value={request.id} />
                <input type="hidden" name="release" value="true" />
                <p className="text-sm wrap-anywhere text-ink">
                  <span className="font-semibold">Your agent asks:</span> {request.question}
                </p>
                <Field label="Your answer" htmlFor={`answer-${request.id}`} hint="Only your agent reads it.">
                  <Input id={`answer-${request.id}`} name="answer" required maxLength={OPENINGS_LIMITS.question} placeholder="Yes, 45 minutes is fine" />
                </Field>
                <SubmitButton size="sm" variant="primary">
                  Answer
                </SubmitButton>
              </ActionForm>
            )}
            <div className="flex flex-wrap gap-2 empty:hidden">
              {request.state === "held" && (
                <>
                  {/* Held because it looks risky, so neither answer is pushed. */}
                  {!request.question && (                    <ActionButton
                      action={reviewSchedulingRequestAction}
                      workspace={slug}
                      fields={answer({ release: "true" })}
                      notice="Passed to the scheduling agent"
                      analytics={{ event: "openings_request_review", params: { result: "release" } }}
                      size="sm"
                      variant="secondary"
                    >
                      <Check aria-hidden />
                      Pass to agent
                    </ActionButton>
                  )}
                  <ActionButton
                    action={reviewSchedulingRequestAction}
                    workspace={slug}
                    fields={answer({ release: "false" })}
                    notice={`Turned down ${request.visitorName}'s request`}
                    analytics={{ event: "openings_request_review", params: { result: "reject" } }}
                    size="sm"
                    variant="secondary"
                  >
                    <X aria-hidden />
                    {request.movedFrom ? "Keep the first time" : "Turn down"}
                  </ActionButton>
                </>
              )}
              {request.state === "pending" && confirmAt && (
                <ActionButton
                  action={answerSchedulingRequestAction}
                  workspace={slug}
                  fields={answer({ answer: "confirm", start: confirmAt })}
                  notice={`Confirmed ${when(confirmAt)}`}
                  analytics={{ event: "openings_request_answer", params: { result: "confirm" } }}
                  size="sm"
                  variant="tinted"
                >
                  <Check aria-hidden />
                  {request.startsAt ? "Confirm" : `Confirm ${when(confirmAt)}`}
                </ActionButton>
              )}
              {(request.state === "pending" || request.state === "proposed") && (
                <ActionButton
                  action={answerSchedulingRequestAction}
                  workspace={slug}
                  fields={answer({ answer: "decline" })}
                  notice={request.movedFrom ? `Kept the first time with ${request.visitorName}` : `Declined ${request.visitorName}'s request`}
                  analytics={{ event: "openings_request_answer", params: { result: "decline" } }}
                  size="sm"
                  variant="ghost"
                >
                  {request.movedFrom ? "Keep the first time" : "Decline"}
                </ActionButton>
              )}
              {request.state === "confirmed" && request.endsAt && request.endsAt > new Date() && (
                <ActionButton
                  action={answerSchedulingRequestAction}
                  workspace={slug}
                  fields={answer({ answer: "cancel" })}
                  confirm={`Cancel the meeting with ${request.visitorName}? The time opens up again.`}
                  notice={`Cancelled the meeting with ${request.visitorName}`}
                  analytics={{ event: "openings_request_answer", params: { result: "cancel" } }}
                  size="sm"
                  variant="ghost"
                >
                  Cancel meeting
                </ActionButton>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

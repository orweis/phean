"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { answerOpeningAction } from "@/app/book/actions";
import type { Slot } from "@/lib/openings";
import type { NewTimes } from "@/server/domain/openings";

import { ActionForm } from "../ui/action-form";
import { Button } from "../ui/button";
import { SubmitButton } from "../ui/submit-button";
import { Times } from "./booking-picker";
import { LatestTimes, useLatestTimes } from "./latest-times";
import { SlotTime } from "./slot-time";
import { TimeComment } from "./time-comment";
import { useBrowserZone } from "./zone";

interface MoveMeetingProps {
  token: string;
  handle: string;
  /** The meeting's own page, where the visitor lands once it is moved. */
  meetingUrl: string;
  hostName: string;
  zone: string;
  times: NewTimes;
}

/** A new time for a meeting: the same days and times as its scheduling page, then one click. */
export function MoveMeeting({ token, handle, meetingUrl, hostName, zone: fallback, times }: MoveMeetingProps) {
  const router = useRouter();
  const zone = useBrowserZone(fallback);
  const latest = useLatestTimes(handle, times.freshness);
  const [slot, setSlot] = useState<Slot | null>(null);
  const { slots, instant, checked } = times;
  // Fresh times came in and the one they had picked is not among them.
  const gone = slot !== null && !slots.some((other) => other.start === slot.start);

  return (
    <div className="space-y-5">
      {slot && !gone ? (
        <div className="space-y-4">
          <Button variant="ghost" size="sm" onClick={() => setSlot(null)}>
            <ArrowLeft aria-hidden />
            Other times
          </Button>
          <div className="flex items-center gap-1 text-sm">
            <SlotTime start={slot.start} end={slot.end} zone={zone} />
            {slot.comment && <TimeComment>{slot.comment}</TimeComment>}
          </div>
          {!instant && <p className="text-sm text-ink-2">{hostName}&apos;s agent confirms the new time. Until then, the meeting stays where it is.</p>}
          <ActionForm
            action={async (previous, formData) => {
              const result = await answerOpeningAction(previous, formData);
              if (result.status === "success") router.push(meetingUrl);
              return result;
            }}
            analytics={{ event: "openings_request_answer", params: { result: "move" } }}
            quiet
          >
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="move" value={slot.start} />
            <SubmitButton variant="primary">{instant ? "Move the meeting" : "Ask for this time"}</SubmitButton>
          </ActionForm>
        </div>
      ) : (
        <>
          {gone && (
            <p role="alert" className="rounded-md bg-wait-tint p-3 text-sm text-ink">
              The time you picked is no longer open. Pick another.
            </p>
          )}
          {slots.length === 0 ? <p className="text-sm text-ink-2">No other times are open right now. Your meeting stays where it is.</p> : <Times key={zone} slots={slots} zone={zone} onPick={setSlot} />}
        </>
      )}
      <LatestTimes {...latest} hostName={hostName} anyTimes={slots.length > 0} checked={checked} />
    </div>
  );
}

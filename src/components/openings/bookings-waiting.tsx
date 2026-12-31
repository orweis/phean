import Link from "next/link";

import { pluralize } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { ShownRequest } from "@/server/domain/openings";

import { Card, CardHeader } from "../ui/card";
import { RequestList } from "./request-list";

/** Bookings that wait on a person, among their decisions: each marked as a booking, and settled right here. */
export function BookingsWaiting({ slug, requests, className }: { slug: string; requests: readonly ShownRequest[]; className?: string }) {
  if (requests.length === 0) return null;
  return (
    <Card id="bookings" tone="wait" className={className}>
      <CardHeader
        tone="wait"
        title={`${pluralize(requests.length, "booking")} waiting on you`}
        description="Requests for your time that Phean held because the note looks risky, or because your scheduling agent has a question. No time is kept free meanwhile."
        action={
          <Link href={routes.openings(slug)} className="relative text-xs font-semibold text-wait-ink link after:absolute after:-inset-3">
            Meeting Scheduling
          </Link>
        }
      />
      <RequestList slug={slug} requests={requests} showPage asDecision />
    </Card>
  );
}

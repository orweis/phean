import { CalendarOff } from "lucide-react";
import type { Metadata } from "next";

import { BookingPicker } from "@/components/openings/booking-picker";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/stat";
import { openingsPageByHandle } from "@/server/entry";

// Whoever has the link may book; search engines have no business listing someone's calendar.
export const metadata: Metadata = { title: "Pick a time", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** A person's public page of times. Shows what their agent offers, never what is behind it. */
export default async function BookPage({ params }: PageProps<"/book/[handle]">) {
  const { handle } = await params;
  const page = await openingsPageByHandle(handle);
  if (!page) {
    return (
      <Card>
        <h1 className="sr-only">Scheduling page not available</h1>
        <EmptyState icon={<CalendarOff />} title="This page isn't taking bookings">
          The link may be wrong, or its host paused it. Ask them for a time.
        </EmptyState>
      </Card>
    );
  }
  return <BookingPicker page={page} />;
}

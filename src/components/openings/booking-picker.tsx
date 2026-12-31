"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, Clock, Globe, MapPin, MessageSquareText, Sparkles } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { cx } from "@/lib/cx";
import { addDays, dayIn, OPENINGS_LIMITS, WEEKDAYS, weekdayOf, type Slot } from "@/lib/openings";
import type { PublicPage } from "@/server/domain/openings";

import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Field, Select, Textarea } from "../ui/field";
import { segment, SEGMENTED } from "../ui/segmented";
import { LatestTimes, useLatestTimes } from "./latest-times";
import { RequestForm, type Contact, type Visitor } from "./request-form";
import { SayWhenFree } from "./say-when-free";
import { SlotTime } from "./slot-time";
import { TimeComment } from "./time-comment";
import { timeZones, useBrowserZone, zoneLabel } from "./zone";

const monthOf = (day: string) => day.slice(0, 7);
const shiftMonth = (month: string, by: number) => {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
};
const inWords = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(`${day}T00:00:00Z`));
const clock = (at: string, zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));

/** Who the meeting is with and what it is, a month of days, the day's times, then who you are. */
export function BookingPicker({ page, visitor, sayFree = false }: { page: PublicPage; visitor: Visitor; sayFree?: boolean }) {
  const [minutes, setMinutes] = useState(page.durations[0]!);
  const own = useBrowserZone(page.timeZone);
  const [chosenZone, setZone] = useState<string | null>(null);
  const zone = chosenZone ?? own;
  const [mode, setMode] = useState<"pick" | "suggest">(sayFree ? "suggest" : "pick");
  const [contact, setContact] = useState<Contact>({ name: visitor.name, email: visitor.email });
  const [slot, setSlot] = useState<Slot | null>(null);
  const [place, setPlace] = useState(page.locations[0]);
  const location = place && page.locations.includes(place) ? place : page.locations[0];
  // Held here, since a form empties itself after each send, and the picked time may go while they write.
  const [note, setNote] = useState("");
  const latest = useLatestTimes(page.handle, page.freshness);
  const slots = useMemo(() => page.openings[String(minutes)] ?? [], [page.openings, minutes]);
  // Sent only where there was a choice, so a host who changes the one place loses no request.
  const choice = page.locations.length > 1 && location ? location : undefined;
  // Fresh times came in and the one they had picked is not among them.
  const gone = slot !== null && !slots.some((other) => other.start === slot.start);

  return (
    <Card className="grid md:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="space-y-4 border-b border-rule p-5 sm:p-6 md:border-r md:border-b-0">
        <div>
          <p className="text-sm text-ink-2">{page.hostName}</p>
          <h1 className="mt-0.5 text-xl font-bold wrap-anywhere text-ink">{page.title}</h1>
        </div>
        {page.durations.length > 1 ? (
          <div role="group" aria-label="How long" className={cx(SEGMENTED, "w-fit flex-wrap")}>
            {page.durations.map((length) => (
              <button
                key={length}
                type="button"
                aria-pressed={minutes === length}
                className={segment(minutes === length)}
                onClick={() => {
                  setMinutes(length);
                  setSlot(null);
                }}
              >
                {length} min
              </button>
            ))}
          </div>
        ) : (
          <Fact icon={<Clock />}>{minutes} minutes</Fact>
        )}
        {page.locations.length > 1 ? (
          <fieldset>
            <legend className="flex items-center gap-2 text-xs font-semibold text-ink-2">
              <MapPin aria-hidden className="size-4 text-muted" />
              Where
            </legend>
            <div className="mt-1.5 space-y-1.5">
              {page.locations.map((option) => (
                <label key={option} className="flex min-h-9 cursor-pointer items-start gap-2 rounded-md border border-rule px-3 py-2 text-sm text-ink-2 has-checked:border-accent has-checked:bg-accent-tint has-checked:text-ink">
                  <input type="radio" name="book-location" value={option} checked={location === option} onChange={() => setPlace(option)} className="mt-0.5 size-4 shrink-0 accent-accent" />
                  <span className="min-w-0 wrap-anywhere">{option}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          location && <Fact icon={<MapPin />}>{location}</Fact>
        )}
        {page.description && <p className="text-sm whitespace-pre-wrap wrap-anywhere text-ink-2">{page.description}</p>}
        <div className="space-y-1.5">
          <label htmlFor="book-zone" className="flex items-center gap-2 text-xs font-semibold text-ink-2">
            <Globe aria-hidden className="size-4 text-muted" />
            Times shown in
          </label>
          <Select id="book-zone" value={zone} onChange={(event) => setZone(event.target.value)} suppressHydrationWarning>
            {timeZones(zone).map((name) => (
              <option key={name} value={name}>
                {zoneLabel(name)}
              </option>
            ))}
          </Select>
        </div>
        <LatestTimes {...latest} hostName={page.hostName} anyTimes={slots.length > 0} checked={page.checked} />
      </div>

      <div className="min-w-0 p-5 sm:p-6">
        {!page.accepting ? (
          <p className="text-sm text-ink-2">Too many requests are waiting here right now. Try again later.</p>
        ) : slot && !gone ? (
          <div className="space-y-4">
            <Button variant="ghost" size="sm" onClick={() => setSlot(null)}>
              <ArrowLeft aria-hidden />
              Other times
            </Button>
            <div className="flex items-center gap-1 text-sm">
              <SlotTime start={slot.start} end={slot.end} zone={zone} shown={zone} />
              {slot.comment && <TimeComment>{slot.comment}</TimeComment>}
            </div>
            <PickedTime page={page} zone={zone} minutes={minutes} slot={slot} location={choice} visitor={visitor} contact={contact} onContact={setContact} note={note} onNote={setNote} />
          </div>
        ) : (
          <div className="space-y-5">
            {gone && (
              <p role="alert" className="rounded-md bg-wait-tint p-3 text-sm text-ink">
                The time you picked is no longer open. Pick another. What you wrote is kept.
              </p>
            )}
            <div role="group" aria-label="How to choose" className={cx(SEGMENTED, "w-fit")}>
              <button type="button" aria-pressed={mode === "pick"} className={segment(mode === "pick")} onClick={() => setMode("pick")}>
                Pick a time
              </button>
              <button type="button" aria-pressed={mode === "suggest"} className={segment(mode === "suggest")} onClick={() => setMode("suggest")}>
                Say when you&apos;re free
              </button>
            </div>
            {mode === "suggest" ? (
              <SayWhenFree page={page} zone={zone} minutes={minutes} location={choice} visitor={visitor} contact={contact} onContact={setContact} />
            ) : slots.length === 0 ? (
              <p className="text-sm text-ink-2">No open times right now. Say when you&apos;re free instead, and {page.hostName}&apos;s agent looks for a match.</p>
            ) : (
              <Times key={`${zone} ${minutes}`} slots={slots} zone={zone} onPick={setSlot} />
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm wrap-anywhere text-ink-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted">
      {icon}
      {children}
    </p>
  );
}

/** A month of days, and the times of the one picked. */
export function Times({ slots, zone, onPick }: { slots: Slot[]; zone: string; onPick: (slot: Slot) => void }) {
  const byDay = useMemo(() => {
    const days = new Map<string, Slot[]>();
    for (const slot of slots) {
      const day = dayIn(Date.parse(slot.start), zone);
      days.set(day, [...(days.get(day) ?? []), slot]);
    }
    return days;
  }, [slots, zone]);
  const days = [...byDay.keys()].sort();
  const [pickedDay, setDay] = useState(days[0]!);
  const [pickedMonth, setMonth] = useState(monthOf(days[0]!));
  // The agent may report while someone looks, and a day can fill up under them.
  const day = byDay.has(pickedDay) ? pickedDay : (days.find((other) => other > pickedDay) ?? days[0]!);
  const month = byDay.has(pickedDay) || (pickedMonth >= monthOf(days[0]!) && pickedMonth <= monthOf(days.at(-1)!)) ? pickedMonth : monthOf(day);
  const first = `${month}-01`;
  const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const cells = Array.from({ length }, (_, index) => addDays(first, index));

  return (
    <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_10rem]">
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-md font-semibold text-ink" aria-live="polite">
            {inWords(first, { month: "long", year: "numeric" })}
          </h2>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" aria-label="Earlier month" disabled={month <= monthOf(days[0]!)} onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft aria-hidden />
            </Button>
            <Button variant="ghost" size="sm" aria-label="Later month" disabled={month >= monthOf(days.at(-1)!)} onClick={() => setMonth(shiftMonth(month, 1))}>
              <ChevronRight aria-hidden />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((name) => (
            <span key={name} aria-hidden className="pb-1 text-xs text-muted">
              {name.slice(0, 2)}
            </span>
          ))}
          {cells.map((cell, index) => {
            const open = byDay.has(cell);
            const chosen = cell === day;
            return (
              <button
                key={cell}
                type="button"
                disabled={!open}
                aria-pressed={open ? chosen : undefined}
                aria-label={`${inWords(cell, { weekday: "long", month: "long", day: "numeric" })}${open ? `, ${byDay.get(cell)!.length} open` : ", nothing open"}`}
                style={index === 0 ? { gridColumnStart: weekdayOf(cell) + 1 } : undefined}
                onClick={() => setDay(cell)}
                className={cx(
                  "mx-auto flex size-10 items-center justify-center rounded-full text-sm tabular-nums transition-[background-color,color] duration-(--dur-micro)",
                  chosen ? "bg-accent font-semibold text-on-accent" : open ? "bg-accent-tint font-semibold text-accent-ink hover:bg-fill" : "text-muted",
                )}
              >
                {Number(cell.slice(8))}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        <h3 className="mb-3 text-sm font-semibold text-ink" aria-live="polite">
          {inWords(day, { weekday: "short", month: "short", day: "numeric" })}
        </h3>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-1">
          {byDay.get(day)!.map((slot) => (
            <li key={slot.start} className="relative">
              <Button className="w-full max-sm:min-h-11" data-slot={slot.start} aria-describedby={slot.comment && `comment-${slot.start}`} onClick={() => onPick(slot)}>
                {clock(slot.start, zone)}
                {slot.best && (
                  <>
                    <Sparkles aria-hidden className="text-signal-ink" />
                    <span className="sr-only">, suits the host best</span>
                  </>
                )}
              </Button>
              {slot.comment && (
                <span className="absolute inset-y-0 right-2 flex items-center">
                  <TimeComment id={`comment-${slot.start}`}>{slot.comment}</TimeComment>
                </span>
              )}
            </li>
          ))}
        </ul>
        {slots.some((slot) => slot.best) && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
            <Sparkles aria-hidden className="size-3.5 text-signal-ink" />
            Suits the host best
          </p>
        )}
        {byDay.get(day)!.some((slot) => slot.comment) && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
            <MessageSquareText aria-hidden className="size-3.5" />
            Has a note
          </p>
        )}
      </div>
    </div>
  );
}

interface PickedTimeProps {
  page: PublicPage;
  zone: string;
  minutes: number;
  slot: Slot;
  location?: string;
  visitor: Visitor;
  contact: Contact;
  onContact: (contact: Contact) => void;
  note: string;
  onNote: (note: string) => void;
}

/** A picked time's request, with a line on what it is about. */
function PickedTime({ page, zone, minutes, slot, location, visitor, contact, onContact, note, onNote }: PickedTimeProps) {
  return (
    <RequestForm page={page} zone={zone} minutes={minutes} location={location} start={slot.start} visitor={visitor} contact={contact} onContact={onContact} submit={page.instant ? "Book it" : "Ask for this time"}>
      <Field label="What it's about (optional)" htmlFor="book-note" hint={`An AI agent reads this for ${page.hostName}. Leave out anything private.`}>
        <Textarea id="book-note" name="note" value={note} onChange={(event) => onNote(event.target.value)} rows={3} maxLength={OPENINGS_LIMITS.note} />
      </Field>
    </RequestForm>
  );
}

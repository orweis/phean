"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, Clock, Globe, MapPin, Plus, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";

import { requestOpeningAction } from "@/app/book/actions";
import { cx } from "@/lib/cx";
import { addDays, dayIn, instantOf, OPENINGS_LIMITS, WEEKDAYS, weekdayOf, type Slot } from "@/lib/openings";
import type { PublicPage } from "@/server/domain/openings";

import { ActionForm } from "../ui/action-form";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Field, Input, Select, Textarea } from "../ui/field";
import { segment, SEGMENTED } from "../ui/segmented";
import { SubmitButton } from "../ui/submit-button";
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
export function BookingPicker({ page }: { page: PublicPage }) {
  const [minutes, setMinutes] = useState(page.durations[0]!);
  const own = useBrowserZone(page.timeZone);
  const [chosenZone, setZone] = useState<string | null>(null);
  const zone = chosenZone ?? own;
  const [mode, setMode] = useState<"pick" | "suggest">("pick");
  const [slot, setSlot] = useState<Slot | null>(null);
  const slots = useMemo(() => page.openings[String(minutes)] ?? [], [page.openings, minutes]);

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
        {page.location && <Fact icon={<MapPin />}>{page.location}</Fact>}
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
      </div>

      <div className="min-w-0 p-5 sm:p-6">
        {!page.accepting ? (
          <p className="text-sm text-ink-2">Too many requests are waiting here right now. Try again later.</p>
        ) : slot ? (
          <div className="space-y-4">
            <Button variant="ghost" size="sm" onClick={() => setSlot(null)}>
              <ArrowLeft aria-hidden />
              Other times
            </Button>
            <div className="flex items-center gap-1 text-sm">
              <SlotTime start={slot.start} end={slot.end} zone={zone} shown={zone} />
              {slot.comment && <TimeComment>{slot.comment}</TimeComment>}
            </div>
            <Details page={page} zone={zone} minutes={minutes} start={slot.start} submit={page.instant ? "Book it" : "Ask for this time"} />
          </div>
        ) : (
          <div className="space-y-5">
            <div role="group" aria-label="How to choose" className={cx(SEGMENTED, "w-fit")}>
              <button type="button" aria-pressed={mode === "pick"} className={segment(mode === "pick")} onClick={() => setMode("pick")}>
                Pick a time
              </button>
              <button type="button" aria-pressed={mode === "suggest"} className={segment(mode === "suggest")} onClick={() => setMode("suggest")}>
                Say when you&apos;re free
              </button>
            </div>
            {mode === "suggest" ? (
              <Suggest page={page} zone={zone} minutes={minutes} />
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

function Times({ slots, zone, onPick }: { slots: Slot[]; zone: string; onPick: (slot: Slot) => void }) {
  const byDay = useMemo(() => {
    const days = new Map<string, Slot[]>();
    for (const slot of slots) {
      const day = dayIn(Date.parse(slot.start), zone);
      days.set(day, [...(days.get(day) ?? []), slot]);
    }
    return days;
  }, [slots, zone]);
  const days = [...byDay.keys()].sort();
  const [day, setDay] = useState(days[0]!);
  const [month, setMonth] = useState(monthOf(days[0]!));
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
              <Button className="w-full" data-slot={slot.start} aria-describedby={slot.comment && `comment-${slot.start}`} onClick={() => onPick(slot)}>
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
      </div>
    </div>
  );
}

interface Free {
  id: number;
  day: string;
  from: string;
  to: string;
}

function Suggest({ page, zone, minutes }: { page: PublicPage; zone: string; minutes: number }) {
  const [rows, setRows] = useState<Free[]>([{ id: 0, day: "", from: "09:00", to: "12:00" }]);
  const change = (id: number, patch: Partial<Free>) => setRows(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const windows = rows
    .filter((row) => row.day && row.from && row.to)
    .map((row) => ({ start: new Date(instantOf(row.day, row.from, zone)).toISOString(), end: new Date(instantOf(row.day, row.to, zone)).toISOString() }));
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-2">
        {page.hostName}&apos;s agent finds a time inside these, or offers others.
      </p>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2" data-free-row>
            <span className="min-w-36 flex-1">
              <Input type="date" aria-label={`Day ${index + 1}`} value={row.day} onChange={(event) => change(row.id, { day: event.target.value })} />
            </span>
            <span className="w-34">
              <Input type="time" aria-label={`Free from, day ${index + 1}`} value={row.from} onChange={(event) => change(row.id, { from: event.target.value })} />
            </span>
            <span className="text-xs text-muted">to</span>
            <span className="w-34">
              <Input type="time" aria-label={`Free until, day ${index + 1}`} value={row.to} onChange={(event) => change(row.id, { to: event.target.value })} />
            </span>
            {rows.length > 1 && (
              <Button variant="ghost" size="sm" aria-label={`Remove day ${index + 1}`} onClick={() => setRows(rows.filter((other) => other.id !== row.id))}>
                <X aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {rows.length < 5 && (
        <Button variant="ghost" size="sm" onClick={() => setRows([...rows, { id: Math.max(...rows.map((row) => row.id)) + 1, day: "", from: "09:00", to: "12:00" }])}>
          <Plus aria-hidden />
          Add another
        </Button>
      )}
      <Details page={page} zone={zone} minutes={minutes} windows={windows} submit="Send" />
    </div>
  );
}

function Details({ page, zone, minutes, start, windows, submit }: { page: PublicPage; zone: string; minutes: number; start?: string; windows?: { start: string; end: string }[]; submit: string }) {
  const router = useRouter();
  // Held here, since a form empties itself after each send, and a refused one has to be there to change.
  const [visitor, setVisitor] = useState({ name: "", email: "", note: "" });
  const typed = (key: keyof typeof visitor) => ({ name: key, value: visitor[key], onChange: (event: { target: { value: string } }) => setVisitor({ ...visitor, [key]: event.target.value }) });
  return (
    <ActionForm
      action={async (previous, formData) => {
        const result = await requestOpeningAction(previous, formData);
        if (result.status === "success" && typeof result.data?.url === "string") router.push(result.data.url);
        return result;
      }}
      analytics={(result) => ({ event: "openings_request", params: { how: start ? "picked" : "suggested", result: result.data?.state as "confirmed" | "pending" | "held" } })}
      className="space-y-3"
    >
      <input type="hidden" name="page" value={page.handle} />
      <input type="hidden" name="minutes" value={minutes} />
      <input type="hidden" name="timeZone" value={zone} />
      {start && <input type="hidden" name="start" value={start} />}
      {windows && windows.length > 0 && <input type="hidden" name="windows" value={JSON.stringify(windows)} />}
      {/* Nobody sees or tabs to this one; a bot fills it. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Your name" htmlFor="book-name">
          <Input id="book-name" {...typed("name")} required maxLength={OPENINGS_LIMITS.visitorName} autoComplete="name" />
        </Field>
        <Field label="Email" htmlFor="book-email">
          <Input id="book-email" {...typed("email")} type="email" required maxLength={OPENINGS_LIMITS.email} autoComplete="email" />
        </Field>
      </div>
      <Field label="What it's about (optional)" htmlFor="book-note" hint={`An AI agent reads this for ${page.hostName}. Leave out anything private.`}>
        <Textarea id="book-note" {...typed("note")} rows={3} maxLength={OPENINGS_LIMITS.note} />
      </Field>
      <SubmitButton variant="primary" disabled={windows && windows.length === 0}>
        {submit}
      </SubmitButton>
    </ActionForm>
  );
}

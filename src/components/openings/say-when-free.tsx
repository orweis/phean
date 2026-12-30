"use client";

import { Plus, X } from "lucide-react";
import { startTransition, useEffect, useState } from "react";

import { keepDraft, readDraft } from "@/lib/drafts";
import { instantOf, OPENINGS_LIMITS } from "@/lib/openings";
import type { PublicPage } from "@/server/domain/openings";

import { Button } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";
import { RequestForm, type Contact, type Visitor } from "./request-form";

interface Free {
  id: number;
  day: string;
  from: string;
  to: string;
}

/** The visitor tells the host's agent when they are free, in their own words; exact times are an extra. */
export function SayWhenFree({ page, zone, minutes, location, visitor, contact, onContact }: { page: PublicPage; zone: string; minutes: number; location?: string; visitor: Visitor; contact: Contact; onContact: (contact: Contact) => void }) {
  const [words, setWords] = useState("");
  const [rows, setRows] = useState<Free[]>([]);
  const draft = `book-${page.handle}`;

  // Signing in leaves the page; what they wrote is here when they are back.
  useEffect(() => {
    const kept = readDraft(draft)?.words;
    if (typeof kept === "string") startTransition(() => setWords(kept));
  }, [draft]);

  const change = (id: number, patch: Partial<Free>) => setRows(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const add = () => setRows([...rows, { id: Math.max(-1, ...rows.map((row) => row.id)) + 1, day: "", from: "09:00", to: "12:00" }]);
  const windows = rows
    .filter((row) => row.day && row.from && row.to)
    .map((row) => ({ start: new Date(instantOf(row.day, row.from, zone)).toISOString(), end: new Date(instantOf(row.day, row.to, zone)).toISOString() }));

  return (
    <RequestForm page={page} zone={zone} minutes={minutes} location={location} visitor={visitor} contact={contact} onContact={onContact} windows={windows} submit="Send" onSent={() => keepDraft(draft, null)}>
      <Field
        label="When are you free, and what is it about?"
        htmlFor="book-words"
        hint={`${page.hostName}'s AI agent reads this and finds a time. Leave out anything private.`}
      >
        <Textarea
          id="book-words"
          name="note"
          rows={5}
          required
          maxLength={OPENINGS_LIMITS.note}
          value={words}
          aria-describedby="book-words-hints"
          placeholder={"Tuesday or Wednesday after 14:00, or any time Friday. Not before 10:00.\nIt's about next year's plan, and my colleague Sam joins."}
          onChange={(event) => {
            setWords(event.target.value);
            keepDraft(draft, event.target.value ? { words: event.target.value } : null);
          }}
        />
      </Field>
      <ul id="book-words-hints" aria-label="Good to mention" className="flex flex-wrap gap-1.5 text-xs text-ink-2">
        {["Days and hours that work", "Times that don't", "What it's about", "How soon you need it", "Who else joins"].map((hint) => (
          <li key={hint} className="rounded-full bg-fill px-2.5 py-1">
            {hint}
          </li>
        ))}
      </ul>
      {rows.length > 0 && (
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
              <Button variant="ghost" size="sm" aria-label={`Remove day ${index + 1}`} onClick={() => setRows(rows.filter((other) => other.id !== row.id))}>
                <X aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {rows.length < 5 && (
        <Button variant="ghost" size="sm" className="-ml-3" onClick={add}>
          <Plus aria-hidden />
          {rows.length ? "Add another" : "Add exact times"}
        </Button>
      )}
    </RequestForm>
  );
}

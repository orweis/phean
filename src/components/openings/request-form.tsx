"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { requestOpeningAction } from "@/app/book/actions";
import { OPENINGS_LIMITS, type Span } from "@/lib/openings";
import { routes } from "@/lib/routes";
import type { PublicPage } from "@/server/domain/openings";

import { ActionForm } from "../ui/action-form";
import { Button } from "../ui/button";
import { Field, Input } from "../ui/field";
import { SubmitButton } from "../ui/submit-button";

/** Who is on the page, as far as Phean knows. */
export interface Visitor {
  name: string;
  email: string;
  /** Whether the address is known to be theirs. */
  known: boolean;
  /** Whether this Phean can email a code to check one. */
  codes: boolean;
}

export interface Contact {
  name: string;
  email: string;
}

interface RequestFormProps {
  page: PublicPage;
  zone: string;
  minutes: number;
  visitor: Visitor;
  contact: Contact;
  onContact: (contact: Contact) => void;
  submit: string;
  /** The time picked. Without one, the visitor says when they are free, and their address is checked first. */
  start?: string;
  windows?: Span[];
  /** The place picked, on a page that offers a choice. */
  location?: string;
  onSent?: () => void;
  children: ReactNode;
}

/** A request on its way: the caller's fields, who it is from, and the code when their address has to be checked. */
export function RequestForm({ page, zone, minutes, visitor, contact, onContact, submit, start, windows, location, onSent, children }: RequestFormProps) {
  const router = useRouter();
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const checked = Boolean(start) || (visitor.known && contact.email.trim().toLowerCase() === visitor.email.toLowerCase());
  const asking = codeFor !== null && codeFor === contact.email;
  const signIn = routes.signIn(`${routes.book(page.handle)}?free=1`);

  if (!start && !visitor.known && !visitor.codes) {
    return (
      <div className="space-y-3">
        {children}
        <p className="text-sm text-ink-2">Sign in to Phean to send this. What you wrote stays here.</p>
        <Link href={signIn} className="link text-sm font-semibold text-accent-ink">
          Sign in
        </Link>
      </div>
    );
  }
  return (
    <ActionForm
      action={async (previous, formData) => {
        const result = await requestOpeningAction(previous, formData);
        if (result.status !== "success") return result;
        if (result.data?.state === "unverified") {
          setCodeFor(contact.email);
          setCode("");
          return result;
        }
        if (typeof result.data?.url === "string") {
          onSent?.();
          router.push(result.data.url);
        }
        return result;
      }}
      analytics={(result) => {
        const state = result.data?.state;
        return state === "unverified" ? null : { event: "openings_request", params: { how: start ? "picked" : "suggested", result: state as "confirmed" | "pending" | "held" } };
      }}
      className="space-y-3"
    >
      <input type="hidden" name="page" value={page.handle} />
      <input type="hidden" name="minutes" value={minutes} />
      <input type="hidden" name="timeZone" value={zone} />
      {location && <input type="hidden" name="location" value={location} />}
      {start && <input type="hidden" name="start" value={start} />}
      {windows && windows.length > 0 && <input type="hidden" name="windows" value={JSON.stringify(windows)} />}
      {/* Nobody sees or tabs to this one; a bot fills it. */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {children}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Your name" htmlFor="book-name">
          <Input id="book-name" name="name" value={contact.name} onChange={(event) => onContact({ ...contact, name: event.target.value })} required maxLength={OPENINGS_LIMITS.visitorName} autoComplete="name" />
        </Field>
        <Field label="Email" htmlFor="book-email" hint={!start && checked ? "Verified" : undefined}>
          <Input id="book-email" name="email" type="email" value={contact.email} onChange={(event) => onContact({ ...contact, email: event.target.value })} required maxLength={OPENINGS_LIMITS.email} autoComplete="email" />
        </Field>
      </div>
      {!checked && !asking && (
        <p className="text-xs text-ink-2">
          We email you a code to check the address is yours.{" "}
          <Link href={signIn} className="link font-semibold text-accent-ink">
            Sign in to Phean
          </Link>{" "}
          to skip it.
        </p>
      )}
      {!checked && asking && (
        <div className="space-y-2 rounded-md bg-fill p-4 motion-safe:animate-rise-in">
          <Field label="Code from the email" htmlFor="book-code">
            <Input id="book-code" name="code" value={code} onChange={(event) => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={12} required autoFocus className="max-w-40 font-mono tracking-widest" />
          </Field>
          <Button type="button" variant="ghost" size="sm" className="-ml-3" onClick={() => setCodeFor(null)}>
            Send another code
          </Button>
        </div>
      )}
      <SubmitButton variant="primary">{checked ? submit : asking ? "Check and send" : "Email me a code"}</SubmitButton>
    </ActionForm>
  );
}

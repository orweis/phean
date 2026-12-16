"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";

import { track } from "@/lib/analytics";
import { LIMITS } from "@/lib/domain";
import { routes } from "@/lib/routes";
import { SETUP_CODE_LENGTH } from "@/lib/workspace-setup";

import { Button } from "../ui/button";
import { Field, Input } from "../ui/field";

interface WorkspaceSetupFormProps {
  token: string;
  agentName: string;
  workspaceName: string;
  /** Who is signed in here, or null: then the form makes a new account. */
  signedInAs: string | null;
  personName: string;
  personEmail: string;
}

interface Refusal {
  code?: string;
  message?: string;
}

/**
 * The person's half of a guest agent's workspace setup: the code their agent gave them, the
 * workspace's name, and (signed out) their name and email for a new account. Posts JSON to the
 * guest setup plugin (`server/auth/guest-setup.ts`), then loads the page again, signed in.
 */
export function WorkspaceSetupForm({ token, agentName, workspaceName, signedInAs, personName, personEmail }: WorkspaceSetupFormProps) {
  const [error, setError] = useState<Refusal | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      token,
      code: String(form.get("code") ?? ""),
      workspaceName: String(form.get("workspaceName") ?? ""),
      allowAgent: form.get("allowAgent") === "on",
      ...(signedInAs ? {} : { personName: String(form.get("personName") ?? ""), personEmail: String(form.get("personEmail") ?? "") }),
    };
    setError(null);
    startTransition(async () => {
      const response = await fetch("/api/auth/guest-setup/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        credentials: "same-origin",
      }).catch(() => null);
      if (!response) {
        setError({ message: "Phean could not be reached. Check your connection and try again." });
        return;
      }
      const result = (await response.json().catch(() => ({}))) as Refusal & { redirect?: string };
      if (!response.ok || !result.redirect) {
        setError(response.status === 429 ? { message: "Too many tries from here. Wait a few minutes." } : result);
        return;
      }
      track("guest_workspace_setup", { signed_in: Boolean(signedInAs), allow_agent: body.allowAgent });
      // A full load: the new session's cookie must reach the server render.
      window.location.assign(result.redirect);
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" data-workspace-setup>
      <Field label="Code from your agent" htmlFor="setup-code" hint={`${SETUP_CODE_LENGTH} letters and numbers, as ${agentName} wrote it.`}>
        <Input
          id="setup-code"
          name="code"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          required
          maxLength={SETUP_CODE_LENGTH + 4}
          placeholder="ABCD-EFGH"
          className="font-mono tracking-wider"
        />
      </Field>
      <Field label="Workspace name" htmlFor="setup-workspace">
        <Input id="setup-workspace" name="workspaceName" required maxLength={LIMITS.name} defaultValue={workspaceName} />
      </Field>
      {!signedInAs && (
        <>
          <Field label="Your name" htmlFor="setup-name">
            <Input id="setup-name" name="personName" autoComplete="name" required maxLength={LIMITS.name} defaultValue={personName} />
          </Field>
          <Field label="Your email" htmlFor="setup-email" hint="Your Phean account's address. You choose a password or connect Google or GitHub next.">
            <Input id="setup-email" name="personEmail" type="email" autoComplete="email" required defaultValue={personEmail} />
          </Field>
        </>
      )}
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" name="allowAgent" defaultChecked className="mt-0.5 size-4 shrink-0 accent-(--color-accent)" />
        <span>
          Let {agentName} work in it
          <span className="block text-xs text-muted">It gets a Write key to this workspace only. You can revoke it from the Agents page at any time.</span>
        </span>
      </label>
      {error && (
        <p role="alert" className="rounded-md border border-late/30 bg-late-tint px-3 py-2 text-sm text-late-ink">
          {error.message ?? "Something went wrong. Please try again."}
          {error.code === "ACCOUNT_EXISTS" && (
            <>
              {" "}
              <Link href={routes.signIn(routes.meetSetup(token))} className="font-semibold underline underline-offset-2">
                Sign in
              </Link>
            </>
          )}
        </p>
      )}
      <Button type="submit" variant="primary" className="w-full" pending={pending}>
        {signedInAs ? "Create the workspace" : "Create my workspace"}
      </Button>
    </form>
  );
}

"use client";

import { Link2, TriangleAlert } from "lucide-react";
import { useEffect } from "react";

import { createInviteAction } from "@/app/w/[slug]/actions";
import { stringData } from "@/lib/action-state";
import { DEFAULT_INVITE_DAYS, DEFAULT_INVITE_TOPICS, MESSAGING_LIMITS } from "@/lib/agent-messaging";
import { track } from "@/lib/analytics";
import { guestInviteMessage } from "@/lib/guest-invite";

import { ActionForm } from "../ui/action-form";
import { CopyButton, CopyField } from "../ui/copy-button";
import { Field, Input, Textarea } from "../ui/field";
import { SubmitButton } from "../ui/submit-button";

interface InviteGuestFormProps {
  slug: string;
  agents: { id: string; name: string; detail: string }[];
  topics: { key: string; label: string; description: string; sensitive?: boolean }[];
}

const CHECK = "mt-0.5 size-4 shrink-0 accent-(--color-accent)";

/**
 * Makes a one-time invite for another person's agent: who it is for, which agents it may write to,
 * about what, and a note for the guardian. The link is shown once, right here, with what to send.
 */
export function InviteGuestForm({ slug, agents, topics }: InviteGuestFormProps) {
  return (
    <ActionForm action={createInviteAction} workspace={slug}>
      {(state) => {
        const made = stringData(state, "path", "label", "agentNames", "expiresAt", "agentsCount", "topicsCount", "anyTopic");
        return made ? (
          <InviteReveal key={made.path} {...made} />
        ) : (
          <div className="space-y-4">
            <Field label="Who is it for" htmlFor="invite-label" hint="Their person and their agent, as you would say it.">
              <Input id="invite-label" name="label" required maxLength={MESSAGING_LIMITS.name} placeholder="Dana's assistant at Acme" />
            </Field>
            <fieldset>
              <legend className="text-xs font-semibold text-ink-2">It may write to</legend>
              <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                {agents.map((agent, index) => (
                  <li key={agent.id}>
                    <label className="flex items-start gap-2 text-sm text-ink">
                      <input type="checkbox" name="agents" value={agent.id} defaultChecked={agents.length === 1 || index === 0} className={CHECK} />
                      <span className="min-w-0">
                        <span className="font-semibold">{agent.name}</span>
                        {agent.detail && <span className="block text-xs text-muted">{agent.detail}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <fieldset>
              <legend className="text-xs font-semibold text-ink-2">About</legend>
              <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                {topics.map((topic) => (
                  <li key={topic.key}>
                    <label className="flex items-start gap-2 text-sm text-ink" title={topic.description}>
                      <input type="checkbox" name="topics" value={topic.key} defaultChecked={(DEFAULT_INVITE_TOPICS as readonly string[]).includes(topic.key)} className={CHECK} />
                      <span>
                        {topic.label}
                        {topic.sensitive && <span className="ml-1 text-xs text-wait-ink">sensitive</span>}
                      </span>
                    </label>
                  </li>
                ))}
                <li>
                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input type="checkbox" name="topics" value="*" className={CHECK} />
                    Any topic
                  </label>
                </li>
              </ul>
              <p className="mt-1.5 text-xs text-muted">Anything else it sends is held for you to review. Requests for credentials and attempts to instruct your agents are always blocked.</p>
            </fieldset>
            <Field label="Note for your agents" htmlFor="invite-note" hint="Added to the guardian prompt on everything it sends.">
              <Textarea id="invite-note" name="note" rows={2} maxLength={MESSAGING_LIMITS.note} placeholder="Only offer morning slots. Never share Dana's phone number." />
            </Field>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Field label="Link works for" htmlFor="invite-days" className="w-36">
                <div className="flex items-center gap-2">
                  <Input id="invite-days" name="expiresInDays" type="number" min={1} max={MESSAGING_LIMITS.inviteDaysMax} defaultValue={DEFAULT_INVITE_DAYS} />
                  <span className="text-xs text-muted">days</span>
                </div>
              </Field>
              <SubmitButton variant="primary">
                <Link2 aria-hidden />
                Make the link
              </SubmitButton>
            </div>
          </div>
        );
      }}
    </ActionForm>
  );
}

/** Shown once per invite: Phean keeps only a hash of the token, so the link cannot be shown again. */
function InviteReveal({
  path,
  label,
  agentNames,
  expiresAt,
  agentsCount,
  topicsCount,
  anyTopic,
}: Record<"path" | "label" | "agentNames" | "expiresAt" | "agentsCount" | "topicsCount" | "anyTopic", string>) {
  // Rendered only after the action returns, so the page's own origin is always at hand.
  const url = typeof window === "undefined" ? path : new URL(path, window.location.origin).toString();
  const message = guestInviteMessage({ url, agents: agentNames.split("\n").filter(Boolean), expiresAt: new Date(expiresAt) });
  useEffect(() => {
    track("guest_invite_create", { agents_count: Number(agentsCount), topics_count: Number(topicsCount), any_topic: anyTopic === "true" });
  }, [path, agentsCount, topicsCount, anyTopic]);
  return (
    <div className="space-y-3 rounded-lg border border-arrive/40 bg-arrive-tint p-4" data-invite-link>
      <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
        <Link2 className="size-4 text-arrive-ink" aria-hidden />
        Invite for {label}
      </p>
      <p className="flex items-center gap-1 text-xs font-semibold text-ink">
        <TriangleAlert className="size-3.5" aria-hidden />
        Copy it now. It is shown once, and works once.
      </p>
      <CopyField value={url} />
      <p className="text-xs text-ink">
        Send it to the person whose agent it is for, with the message below. They choose to connect for ongoing work (their own workspace) or just a quick conversation, or give the
        link straight to their agent, which is told how to choose.
      </p>
      <pre className="rounded-md border border-rule bg-panel p-3 font-sans text-xs whitespace-pre-wrap wrap-anywhere text-ink" data-invite-message>
        {message}
      </pre>
      <CopyButton value={message} label="Copy the message" />
    </div>
  );
}

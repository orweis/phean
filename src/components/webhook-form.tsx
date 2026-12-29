"use client";

import { KeyRound, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { configureWebhookAction } from "@/app/w/[slug]/actions";
import { stringData, type ActionState } from "@/lib/action-state";
import { LIMITS, WEBHOOK_SECRET_MIN, WEBHOOK_TOPIC_META, WEBHOOK_TOPICS, type WebhookSecretChoice, type WebhookTopic } from "@/lib/domain";
import { COMMS_ENABLED } from "@/lib/features";

import { ActionForm } from "./ui/action-form";
import { Button } from "./ui/button";
import { CopyField } from "./ui/copy-button";
import { Field, Input } from "./ui/field";
import { SubmitButton } from "./ui/submit-button";

/** What the form starts from: the webhook as people see it (header names, never values), or nothing yet. */
export interface WebhookDraft {
  url: string;
  topics: readonly WebhookTopic[];
  scope: "related" | "all";
  headerNames: readonly string[];
  missingHeaderNames: readonly string[];
}

interface HeaderRow {
  key: number;
  name: string;
  value: string;
  /** A value is stored under this name: a blank value keeps it. */
  stored: boolean;
  /** The agent named this header and could not give its value. */
  missing: boolean;
}

let nextKey = 0;

/** Runs `then` once per successful save, after render. */
function OnSaved({ state, then }: { state: ActionState; then: () => void }) {
  const at = state.status === "success" ? state.at : undefined;
  useEffect(() => {
    if (at !== undefined) then();
    // Only a new save runs it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  return null;
}

/**
 * Adds an agent's webhook, or completes and changes one. Header values and the signing secret are
 * write-only: a saved value is never sent back to the page, a blank one keeps it, and a secret Phean
 * makes is shown once, after saving.
 */
export function WebhookForm({ slug, agentId, agentName, webhook }: { slug: string; agentId: string; agentName: string; webhook: WebhookDraft | null }) {
  const [rows, setRows] = useState<HeaderRow[]>(() => [
    ...(webhook?.missingHeaderNames ?? []).map((name) => ({ key: nextKey++, name, value: "", stored: false, missing: true })),
    ...(webhook?.headerNames ?? []).map((name) => ({ key: nextKey++, name, value: "", stored: true, missing: false })),
  ]);
  const [secret, setSecret] = useState<WebhookSecretChoice>(webhook ? "keep" : "generate");
  // The headers as the service takes them: a value, or null to keep the stored one (or leave a missing one waiting).
  const headers = Object.fromEntries(rows.filter((row) => row.name.trim()).map((row) => [row.name.trim(), row.value === "" ? null : row.value]));
  const update = (key: number, change: Partial<HeaderRow>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));

  return (
    <ActionForm
      action={configureWebhookAction}
      workspace={slug}
      analytics={{ event: "webhook_save", params: { is_new: !webhook, header_count: rows.length, signing: secret } }}
      className="space-y-6"
    >
      {(state) => {
        const made = stringData(state, "webhookSecret");
        return (
          <>
            {/* Once saved, typed values leave the page: every named header is stored now, or still waits. */}
            <OnSaved
              state={state}
              then={() => {
                setRows((current) =>
                  current.filter((row) => row.name.trim()).map((row) => ({ ...row, name: row.name.trim(), stored: row.stored || row.value !== "", missing: row.missing && row.value === "", value: "" })),
                );
                setSecret("keep");
              }}
            />
            <input type="hidden" name="agentId" value={agentId} />
            <input type="hidden" name="headers" value={JSON.stringify(headers)} />

            <Field label="Endpoint URL" htmlFor="webhook-url" hint="An HTTPS address on the public internet. Phean POSTs signed JSON to it.">
              <Input id="webhook-url" name="url" type="url" required inputMode="url" maxLength={LIMITS.url} defaultValue={webhook?.url ?? ""} placeholder="https://" />
            </Field>

            <fieldset>
              <legend className="text-xs font-semibold text-ink-2">What it hears about</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {WEBHOOK_TOPICS.filter((topic) => COMMS_ENABLED || topic !== "comms").map((topic) => (
                  <label key={topic} className="flex items-start gap-2 text-sm text-ink-2">
                    <input type="checkbox" name="topics" value={topic} defaultChecked={webhook ? webhook.topics.includes(topic) : true} className="mt-1" />
                    <span>
                      <span className="font-semibold text-ink">{WEBHOOK_TOPIC_META[topic].label}</span>
                      <span className="block text-xs text-muted">{WEBHOOK_TOPIC_META[topic].hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-2">
                <label className="flex items-center gap-2">
                  <input type="radio" name="scope" value="related" defaultChecked={(webhook?.scope ?? "related") === "related"} />
                  Only what {agentName} follows
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="scope" value="all" defaultChecked={webhook?.scope === "all"} />
                  Everything in the workspace
                </label>
              </div>
            </fieldset>

            <fieldset>
              <legend className="text-xs font-semibold text-ink-2">Headers</legend>
              <p className="mt-1 text-xs text-muted">
                What the endpoint needs on every request, such as its own API key. Values are stored encrypted and never shown again; leave a saved one blank to keep it.
              </p>
              <ul className="mt-3 space-y-3">
                {rows.map((row, index) => (
                  <li key={row.key} data-header={row.name || undefined} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-end gap-2">
                    <Field label={row.missing ? `Header ${index + 1} name (needed)` : `Header ${index + 1} name`} htmlFor={`header-name-${row.key}`}>
                      <Input
                        id={`header-name-${row.key}`}
                        value={row.name}
                        readOnly={row.stored || row.missing}
                        maxLength={64}
                        placeholder="Authorization"
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        onChange={(event) => update(row.key, { name: event.target.value })}
                      />
                    </Field>
                    <Field label={`${row.name || `Header ${index + 1}`} value`} htmlFor={`header-value-${row.key}`}>
                      <Input
                        id={`header-value-${row.key}`}
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={LIMITS.headerValue}
                        value={row.value}
                        placeholder={row.stored ? "Saved. Type to replace" : row.missing ? `${agentName} needs this` : "Bearer …"}
                        aria-invalid={(!row.stored && !row.missing && row.name.trim() !== "" && row.value === "") || undefined}
                        onChange={(event) => update(row.key, { value: event.target.value })}
                      />
                    </Field>
                    <Button size="sm" variant="ghost" aria-label={`Remove ${row.name || `header ${index + 1}`}`} onClick={() => setRows(rows.filter((entry) => entry.key !== row.key))}>
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                size="sm"
                variant="ghost"
                className="mt-2"
                disabled={rows.length >= 10}
                onClick={() => setRows([...rows, { key: nextKey++, name: "", value: "", stored: false, missing: false }])}
              >
                <Plus aria-hidden />
                Add a header
              </Button>
            </fieldset>

            <fieldset>
              <legend className="text-xs font-semibold text-ink-2">Signing secret</legend>
              <p className="mt-1 text-xs text-muted">Every request carries a Phean-Signature made with it, so the endpoint can tell the request came from Phean.</p>
              <div className="mt-2 space-y-2 text-sm text-ink-2">
                {webhook && (
                  <label className="flex items-center gap-2">
                    <input type="radio" name="secret" value="keep" checked={secret === "keep"} onChange={() => setSecret("keep")} />
                    Keep the current secret
                  </label>
                )}
                <label className="flex items-center gap-2">
                  <input type="radio" name="secret" value="generate" checked={secret === "generate"} onChange={() => setSecret("generate")} />
                  {webhook ? "Make a new one (the old one stops working)" : "Have Phean make one"}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="secret" value="own" checked={secret === "own"} onChange={() => setSecret("own")} />
                  Use the endpoint&apos;s own secret
                </label>
              </div>
              {secret === "own" && (
                <Field label="The endpoint's signing secret" htmlFor="webhook-signing-secret" hint={`At least ${WEBHOOK_SECRET_MIN} characters. Stored encrypted and never shown again.`} className="mt-3">
                  <Input id="webhook-signing-secret" name="signingSecret" type="password" autoComplete="off" spellCheck={false} required minLength={WEBHOOK_SECRET_MIN} maxLength={LIMITS.webhookSecret} />
                </Field>
              )}
            </fieldset>

            {made && (
              <div role="status" className="space-y-1 rounded-lg bg-wait-tint/40 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-wait-ink">
                  <KeyRound className="size-3.5" aria-hidden />
                  The signing secret, shown once. Give it to the endpoint to verify requests.
                </p>
                <CopyField value={made.webhookSecret} />
              </div>
            )}

            <SubmitButton variant="primary">{webhook ? "Save webhook" : "Add webhook"}</SubmitButton>
          </>
        );
      }}
    </ActionForm>
  );
}

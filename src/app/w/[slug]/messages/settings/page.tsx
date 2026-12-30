import { ChevronLeft, MessagesSquare, RotateCcw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { saveCommsPromptAction } from "@/app/w/[slug]/actions";
import { AccountRequest, AccountRow } from "@/components/messages/accounts";
import { PageHeader } from "@/components/page-header";
import { ActionButton } from "@/components/ui/action-button";
import { ActionForm } from "@/components/ui/action-form";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Textarea } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/stat";
import { SubmitButton } from "@/components/ui/submit-button";
import { COMMS_LIMITS, DEFAULT_COMMS_PROMPT } from "@/lib/comms";
import { timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { listCommsAccounts, loadCommsPolicy } from "@/server/domain/comms";
import { can } from "@/server/domain/policy";

export const metadata: Metadata = { title: "Messages settings" };

/**
 * What comms agents may read and how they judge it: the accounts they asked to report (allow,
 * pause, remove, how much reaches Phean, who sees it), and the workspace's filter prompt.
 */
export default async function MessagesSettingsPage({ params }: PageProps<"/w/[slug]/messages/settings">) {
  const { slug } = await params;
  const { ctx } = await requireWorkspace(slug);
  const [accounts, policy] = await Promise.all([listCommsAccounts(ctx, {}), loadCommsPolicy(ctx)]);
  const waiting = accounts.filter((account) => account.status === "proposed");
  const live = accounts.filter((account) => account.status !== "proposed");
  const isDefault = policy.prompt === DEFAULT_COMMS_PROMPT;
  const canConfigure = can(ctx.actor, "comms:configure");

  return (
    <>
      <Link href={routes.messages(slug)} className="-mt-3 inline-flex items-center gap-1 py-3 pr-4 text-xs font-semibold text-accent-ink link">
        <ChevronLeft className="size-3.5" aria-hidden />
        Messages
      </Link>
      <PageHeader
        title="Accounts and filter"
        description="Comms agents ask to report an account; nothing from it reaches Phean until it is allowed. The filter prompt tells every comms agent what is worth showing, what is low priority, and what to skip."
      />
      <div className="space-y-5">
        {waiting.length > 0 && (
          <Card>
            <CardHeader title="Waiting for you" description="An agent asked to report these. Choose how much reaches Phean and who sees it." />
            <ul className="divide-y divide-rule">
              {waiting.map((account) => (
                <AccountRequest key={account.id} slug={slug} account={account} />
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <CardHeader title="Accounts" description="What each comms agent reports, and whether it keeps up. An account is behind after three missed sweeps." />
          {live.length === 0 ? (
            <EmptyState icon={<MessagesSquare />} title="No accounts yet">
              Ask an agent with access to your email, texts, WhatsApp or Slack to become a comms agent. It follows the phean-comms skill and registers each account with register_comms_account.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-rule">
              {live.map((account) => (
                <AccountRow key={account.id} slug={slug} account={account} />
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Filter prompt"
            description={
              isDefault
                ? "Phean's default. Every comms agent judges each new message by it before reporting."
                : `Version ${policy.version}. Every comms agent judges each new message by it before reporting.`
            }
          />
          <CardBody className="space-y-3">
            {canConfigure ? (
              <ActionForm action={saveCommsPromptAction} workspace={slug} className="space-y-3" analytics={{ event: "comms_prompt_save", params: { restored_default: false } }}>
                <Field label="What is worth your attention" htmlFor="comms-prompt" hint="Plain words. Agents follow it from their next sweep.">
                  <Textarea id="comms-prompt" name="prompt" rows={18} maxLength={COMMS_LIMITS.prompt} defaultValue={policy.prompt} className="font-mono text-xs" />
                </Field>
                <SubmitButton size="sm" variant="primary">
                  Save filter
                </SubmitButton>
              </ActionForm>
            ) : (
              <pre className="max-h-96 overflow-auto rounded-md bg-fill p-3 text-xs whitespace-pre-wrap text-ink-2">{policy.prompt}</pre>
            )}
            {canConfigure && !isDefault && (
              <ActionButton
                action={saveCommsPromptAction}
                workspace={slug}
                fields={{ prompt: "" }}
                confirm="Go back to Phean's default filter? Your version is kept in the history below."
                analytics={{ event: "comms_prompt_save", params: { restored_default: true } }}
                size="sm"
                variant="ghost"
              >
                <RotateCcw aria-hidden />
                Reset to default
              </ActionButton>
            )}
            {policy.history.length > 0 && (
              <details className="text-xs text-ink-2">
                <summary className="cursor-pointer font-semibold">Earlier versions</summary>
                <ul className="mt-2 space-y-3">
                  {policy.history.map((version) => (
                    <li key={version.version}>
                      <p className="text-muted">
                        Version {version.version}, {version.savedByName}, {timeAgo(version.savedAt)}
                      </p>
                      <pre className="mt-1 max-h-48 overflow-auto rounded-md bg-fill p-2 whitespace-pre-wrap">{version.prompt}</pre>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

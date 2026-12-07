import { Pause, Play, Trash2 } from "lucide-react";

import { decideCommsAccountAction, updateCommsAccountAction } from "@/app/w/[slug]/actions";
import { ACCOUNT_STATUS_META, ACCOUNT_VISIBILITIES, channelInfo, FIDELITIES, FIDELITY_META, VISIBILITY_META } from "@/lib/comms";
import { timeAgo } from "@/lib/format";
import type { CommsAccount } from "@/server/domain/comms";

import { ActionButton } from "../ui/action-button";
import { ActionForm } from "../ui/action-form";
import { Badge, MetaBadge } from "../ui/badge";
import { enumOptions, Field, Select } from "../ui/field";
import { SubmitButton } from "../ui/submit-button";
import { ChannelMark } from "./channel-mark";

type Account = CommsAccount & { canDecide: boolean };

function AccountTitle({ account }: { account: Account }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <ChannelMark channel={account.channel} className="mt-0.5" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink wrap-anywhere">{account.label || account.handle}</p>
        <p className="text-xs text-muted wrap-anywhere">
          {channelInfo(account.channel).label}
          {account.label && ` · ${account.handle}`} · {account.agentName}
          {account.syncNote && ` · ${account.syncNote}`}
        </p>
      </div>
    </div>
  );
}

/**
 * An account an agent asked to report, waiting for a person: how much of it may reach Phean and who
 * sees it, then Allow, or Decline. Nothing from the account is stored until it is allowed.
 */
export function AccountRequest({ slug, account }: { slug: string; account: Account }) {
  const id = `account-${account.id}`;
  return (
    <li data-comms-account={account.id} className="space-y-3 px-5 py-4">
      <AccountTitle account={account} />
      <p className="text-xs text-ink-2">
        {account.agentName} asked {timeAgo(account.createdAt)} to report this account to Phean. It reads with its own access; Phean only stores what it reports, and sends nothing.
      </p>
      {account.canDecide ? (
        <div className="flex flex-wrap items-end gap-3">
          <ActionForm
            action={decideCommsAccountAction}
            workspace={slug}
            className="flex flex-wrap items-end gap-3"
            analytics={{ event: "comms_account_decide", params: { decision: "allow" } }}
          >
            <input type="hidden" name="accountId" value={account.id} />
            <input type="hidden" name="decision" value="allow" />
            <Field label="What reaches Phean" htmlFor={`${id}-mode`} className="w-52">
              <Select id={`${id}-mode`} name="ingestMode" defaultValue={account.ingestMode}>
                {enumOptions(FIDELITIES, FIDELITY_META)}
              </Select>
            </Field>
            <Field label="Who sees it" htmlFor={`${id}-visibility`} className="w-44">
              <Select id={`${id}-visibility`} name="visibility" defaultValue="private">
                {enumOptions(ACCOUNT_VISIBILITIES, VISIBILITY_META)}
              </Select>
            </Field>
            <SubmitButton size="sm" variant="primary">
              Allow
            </SubmitButton>
          </ActionForm>
          <ActionButton
            action={decideCommsAccountAction}
            workspace={slug}
            fields={{ accountId: account.id, decision: "decline" }}
            confirm={`Decline ${account.agentName}'s request to report ${account.handle}? It can ask again.`}
            analytics={{ event: "comms_account_decide", params: { decision: "decline" } }}
            size="sm"
            variant="ghost"
          >
            Decline
          </ActionButton>
        </div>
      ) : (
        <p className="text-xs text-muted">Waiting for its owner, or a workspace owner or admin, to allow it.</p>
      )}
    </li>
  );
}

/** An allowed account: whether it keeps up, what reaches Phean and who sees it, and pause, resume or remove. */
export function AccountRow({ slug, account }: { slug: string; account: Account }) {
  const id = `account-${account.id}`;
  const skipped = account.skipped ? Object.values(account.skipped.counts).reduce((sum, n) => sum + n, 0) : 0;
  return (
    <li data-comms-account={account.id} className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <AccountTitle account={account} />
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <MetaBadge meta={ACCOUNT_STATUS_META} value={account.status} />
          {account.stale && account.status === "active" && <Badge tone="warning">Behind</Badge>}
          <span>{account.lastSyncAt ? `Last sweep ${timeAgo(account.lastSyncAt)}` : "No sweep yet"}</span>
          {skipped > 0 && <span>{skipped} filtered out on {account.skipped!.day}</span>}
        </div>
      </div>
      {account.canDecide && (
        <div className="flex flex-wrap items-end gap-3">
          <ActionForm action={updateCommsAccountAction} workspace={slug} className="flex flex-wrap items-end gap-3" analytics={{ event: "comms_account_change", params: { change: "settings" } }}>
            <input type="hidden" name="accountId" value={account.id} />
            <Field label="What reaches Phean" htmlFor={`${id}-mode`} className="w-52">
              <Select id={`${id}-mode`} name="ingestMode" defaultValue={account.ingestMode}>
                {enumOptions(FIDELITIES, FIDELITY_META)}
              </Select>
            </Field>
            <Field label="Who sees it" htmlFor={`${id}-visibility`} className="w-44">
              <Select id={`${id}-visibility`} name="visibility" defaultValue={account.visibility}>
                {enumOptions(ACCOUNT_VISIBILITIES, VISIBILITY_META)}
              </Select>
            </Field>
            <SubmitButton size="sm" variant="secondary">
              Save
            </SubmitButton>
          </ActionForm>
          <div className="flex gap-1.5">
            {account.status === "active" ? (
              <ActionButton
                action={updateCommsAccountAction}
                workspace={slug}
                fields={{ accountId: account.id, status: "paused" }}
                notice={`Paused ${account.handle}`}
                undo={{ action: updateCommsAccountAction, fields: { accountId: account.id, status: "active" } }}
                analytics={{ event: "comms_account_change", params: { change: "pause" } }}
                size="sm"
                variant="ghost"
              >
                <Pause aria-hidden />
                Pause
              </ActionButton>
            ) : (
              <ActionButton
                action={updateCommsAccountAction}
                workspace={slug}
                fields={{ accountId: account.id, status: "active" }}
                notice={`Resumed ${account.handle}`}
                analytics={{ event: "comms_account_change", params: { change: "resume" } }}
                size="sm"
                variant="ghost"
              >
                <Play aria-hidden />
                Resume
              </ActionButton>
            )}
            <ActionButton
              action={updateCommsAccountAction}
              workspace={slug}
              fields={{ accountId: account.id, status: "revoked" }}
              confirm={`Remove ${account.handle}? ${account.agentName} stops reporting it, and its conversations leave the feed.`}
              analytics={{ event: "comms_account_change", params: { change: "remove" } }}
              size="sm"
              variant="ghost"
            >
              <Trash2 aria-hidden />
              Remove
            </ActionButton>
          </div>
        </div>
      )}
    </li>
  );
}

import { Pencil } from "lucide-react";

import { saveUsageReportingAction } from "@/app/w/[slug]/actions";
import { timeAgo } from "@/lib/format";
import { REPORT_STANDING_META, reportingPrompt, USAGE_CADENCE_META, USAGE_CADENCES, USAGE_LIMITS, type UsageReporting } from "@/lib/usage";
import type { Reporter, UsageOverview } from "@/server/domain/agent-usage";

import { ActionForm } from "../ui/action-form";
import { MetaBadge } from "../ui/badge";
import { Card, CardBody, CardHeader } from "../ui/card";
import { CopyButton } from "../ui/copy-button";
import { CountedTextarea } from "../ui/counted-textarea";
import { enumOptions, Field, Select } from "../ui/field";
import { Popover, PopoverCancel } from "../ui/popover";
import { SubmitButton } from "../ui/submit-button";

const asked = (reporting: UsageReporting) => USAGE_CADENCE_META[reporting.every].label;

/** When to report and what else to say, for every agent or for one. */
function AskForm({ slug, agent, reporting, disabled = false }: { slug: string; agent?: Reporter; reporting: UsageReporting; disabled?: boolean }) {
  const id = agent?.agentId ?? "everyone";
  return (
    <ActionForm
      action={saveUsageReportingAction}
      workspace={slug}
      closeOnSuccess={Boolean(agent)}
      notice={agent && `Saved when ${agent.name} reports`}
      analytics={{ event: "usage_reporting_save", params: { who: agent ? "agent" : "everyone" } }}
    >
      {agent && <input type="hidden" name="agentId" value={agent.agentId} />}
      <fieldset disabled={disabled} className="space-y-3">
        <Field label="When to report" htmlFor={`usage-every-${id}`}>
          <Select id={`usage-every-${id}`} name="every" defaultValue={agent && !agent.own ? "" : reporting.every}>
            {agent && <option value="">{agent.parentName ? `As ${agent.parentName}` : "As every agent"}</option>}
            {enumOptions(USAGE_CADENCES, USAGE_CADENCE_META)}
          </Select>
        </Field>
        <Field label="Anything else" htmlFor={`usage-note-${id}`} hint="In your own words, added to the instruction.">
          <CountedTextarea id={`usage-note-${id}`} name="note" rows={2} maxLength={USAGE_LIMITS.note} defaultValue={agent && !agent.own ? "" : reporting.note} placeholder="Also report when a limit passes 80%." />
        </Field>
      </fieldset>
      {!disabled && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <SubmitButton size="sm" variant="primary">
            Save
          </SubmitButton>
          {agent && <PopoverCancel />}
        </div>
      )}
    </ActionForm>
  );
}

/** What agents were asked, and whether they do it. */
export function Reporting({ overview, slug, now }: { overview: UsageOverview; slug: string; now: Date }) {
  const { everyone, reporters, canChangeAll } = overview;
  return (
    <Card id="reporting">
      <CardHeader
        title="When agents report"
        description="Agents know how to report from the phean-usage skill. When, and how often, is up to you. Phean reminds an agent that works past its time, if it has a webhook, a confirmed email address or an open stream."
        action={everyone.every !== "off" && <CopyButton value={reportingPrompt(everyone)} label="Copy instruction" />}
      />
      <CardBody>
        {everyone.every === "off" && <p className="mb-4 max-w-2xl text-sm text-ink-2">Agents report only what a queue&apos;s tasks cost until you say when. Choose a time for every agent here, or for one below.</p>}
        <div className="max-w-xl">
          <AskForm slug={slug} reporting={everyone} disabled={!canChangeAll} />
          {!canChangeAll && <p className="mt-3 text-xs text-muted">Owners and admins choose for every agent. You can choose for the agents you approved.</p>}
        </div>
      </CardBody>
      {reporters.length > 0 && (
        <ul aria-label="Agents, what each was asked and when it last reported" className="divide-y divide-rule border-t border-rule">
          {reporters.map((reporter) => (
            <li key={reporter.agentId} data-reporter={reporter.name} className="flex items-center justify-between gap-3 px-5 py-2.5">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="min-w-0 font-semibold wrap-anywhere text-ink">{reporter.name}</span>
                  <MetaBadge meta={REPORT_STANDING_META} value={reporter.standing} />
                </p>
                <p className="mt-0.5 text-xs wrap-anywhere text-muted">
                  {reporter.parentName && `Works for ${reporter.parentName} · `}
                  {asked(reporter)}
                  {reporter.own && ", its own choice"}
                  {reporter.lastReportedAt && ` · last report ${timeAgo(reporter.lastReportedAt, now)}`}
                </p>
                {reporter.own && reporter.note && <p className="mt-0.5 text-xs wrap-anywhere text-ink-2">{reporter.note}</p>}
              </div>
              {reporter.canChange && (
                <Popover variant="ghost" icon={<Pencil aria-hidden />} label="Change" triggerLabel={`Change when ${reporter.name} reports`} title={reporter.name}>
                  <AskForm slug={slug} agent={reporter} reporting={reporter} />
                </Popover>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

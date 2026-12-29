import { Pencil } from "lucide-react";

import { saveUsageReportingAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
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
import { ScrollX } from "../ui/scroll-x";
import { SubmitButton } from "../ui/submit-button";
import { PINNED_CELL, TH } from "../ui/table";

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
        {!disabled && (
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton size="sm" variant="primary">
              Save
            </SubmitButton>
            {agent && <PopoverCancel />}
          </div>
        )}
      </fieldset>
    </ActionForm>
  );
}

/** What agents were asked, and whether they do it. */
export function Reporting({ overview, slug, now }: { overview: UsageOverview; slug: string; now: Date }) {
  const { everyone, reporters, canChangeAll } = overview;
  const canChangeAny = reporters.some((reporter) => reporter.canChange);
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
        <ScrollX className="border-t border-rule">
          <table className="w-full text-sm">
            <caption className="sr-only">Each agent, what it was asked and when it last reported</caption>
            <thead>
              <tr className="border-b border-rule">
                <th scope="col" className={cx(TH, "pl-5 text-left", PINNED_CELL)}>
                  Agent
                </th>
                <th scope="col" className={cx(TH, "text-left")}>
                  Asked to report
                </th>
                <th scope="col" className={cx(TH, "text-left")}>
                  Last report
                </th>
                <th scope="col" className={cx(TH, "text-left")}>
                  Status
                </th>
                {canChangeAny && (
                  <th scope="col" className={TH}>
                    <span className="sr-only">Change</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {reporters.map((reporter) => (
                <tr key={reporter.agentId} data-reporter={reporter.name} className="border-b border-rule last:border-b-0">
                  <th scope="row" className={cx("min-w-36 py-2.5 pr-3 pl-5 text-left font-semibold text-ink", PINNED_CELL)}>
                    {reporter.name}
                    {reporter.parentName && <span className="block text-xs font-normal text-muted">works for {reporter.parentName}</span>}
                  </th>
                  <td className="px-3 text-xs text-ink-2" title={reporter.note || undefined}>
                    {asked(reporter)}
                    {reporter.own && <span className="text-muted"> · its own</span>}
                  </td>
                  <td className="px-3 text-xs whitespace-nowrap text-ink-2">{reporter.lastReportedAt ? timeAgo(reporter.lastReportedAt, now) : "–"}</td>
                  <td className="px-3">
                    <MetaBadge meta={REPORT_STANDING_META} value={reporter.standing} />
                  </td>
                  {canChangeAny && (
                    <td className="py-1.5 pr-5 pl-3 text-right">
                      {reporter.canChange && (
                        <Popover variant="ghost" icon={<Pencil aria-hidden />} label="Change" triggerLabel={`Change when ${reporter.name} reports`} title={reporter.name}>
                          <AskForm slug={slug} agent={reporter} reporting={reporter} />
                        </Popover>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </Card>
  );
}

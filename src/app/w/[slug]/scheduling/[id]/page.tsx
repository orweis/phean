import { ArrowLeft, CalendarX, LoaderCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { deleteOpeningsPageAction, setOpeningsStatusAction, updateOpeningsPageAction } from "@/app/w/[slug]/actions";
import { RequestList } from "@/components/openings/request-list";
import { TimeComment } from "@/components/openings/time-comment";
import { PageHeader } from "@/components/page-header";
import { queueAgents } from "@/components/queues/agent-choice";
import { ActionButton } from "@/components/ui/action-button";
import { ActionForm } from "@/components/ui/action-form";
import { MetaBadge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CopyField } from "@/components/ui/copy-button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/stat";
import { SubmitButton } from "@/components/ui/submit-button";
import { cx } from "@/lib/cx";
import { timeAgo } from "@/lib/format";
import { CONFIRM_META, CONFIRM_MODES, dayIn, freshnessOf, OPENINGS_LIMITS, PAGE_STATUS_META, WEEKDAYS, type Slot } from "@/lib/openings";
import { routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { listAgents } from "@/server/domain/agents";
import { isDomainError } from "@/server/domain/errors";
import { getOpeningsPage, listSchedulingRequests } from "@/server/domain/openings";
import { absoluteUrl } from "@/server/web";

export const metadata: Metadata = { title: "Scheduling page" };

function byDay(slots: readonly Slot[], zone: string): [string, Slot[]][] {
  const days = new Map<string, Slot[]>();
  for (const slot of slots) {
    const day = dayIn(Date.parse(slot.start), zone);
    days.set(day, [...(days.get(day) ?? []), slot]);
  }
  return [...days];
}

/** One scheduling page, for whoever runs it: is it live and true, what it offers, who asked, and its rules. */
export default async function OpeningsDetailPage({ params }: PageProps<"/w/[slug]/scheduling/[id]">) {
  const { slug, id } = await params;
  const { ctx } = await requireWorkspace(slug);
  const detail = await getOpeningsPage(ctx, { pageId: id }).catch((error: unknown) => {
    if (isDomainError(error)) return null;
    throw error;
  });
  if (!detail) notFound();
  const { page, path, hostName, agentName, fresh, offered, checked } = detail;
  const { rules } = page;
  const [open, upcoming, agents, url] = await Promise.all([
    listSchedulingRequests(ctx, { pageId: id, show: "open" }),
    listSchedulingRequests(ctx, { pageId: id, show: "upcoming" }),
    listAgents(ctx, {}),
    absoluteUrl(path),
  ]);
  const choices = queueAgents(agents);
  // The page's own agent stays on the list even when it is disconnected, so saving does not drop it.
  const offeredAgents = page.agentId && !choices.some((agent) => agent.id === page.agentId) ? [{ id: page.agentId, name: `${agentName ?? "Agent"} (not connected)` }, ...choices] : choices;
  const live = page.status === "live";
  const checking = page.reportedAt && freshnessOf(page).state === "checking";
  const time = (at: string) => new Intl.DateTimeFormat("en-US", { timeZone: rules.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
  const number = (name: keyof typeof rules, label: string, min: number, max: number) => (
    <Field label={label} htmlFor={`op-${name}`}>
      <Input id={`op-${name}`} name={name} type="number" min={min} max={max} required defaultValue={String(rules[name])} />
    </Field>
  );

  return (
    <>
      <Link href={routes.openings(slug)} className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-ink-2 link">
        <ArrowLeft aria-hidden className="size-3.5" />
        Meeting Scheduling
      </Link>
      <PageHeader
        title={page.title}
        actions={
          <>
            <MetaBadge meta={PAGE_STATUS_META} value={page.status} />
            <ActionButton
              action={setOpeningsStatusAction}
              workspace={slug}
              fields={{ pageId: id, status: live ? "paused" : "live" }}
              notice={live ? "Paused. The link shows no times." : "Live. Anyone with the link can book."}
              analytics={{ event: "openings_page_status", params: { status: live ? "paused" : "live" } }}
              size="sm"
              variant={live ? "secondary" : "primary"}
            >
              {live ? "Pause" : "Put live"}
            </ActionButton>
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Link" action={live && <ButtonLink href={path} size="sm" variant="ghost">Open it</ButtonLink>} />
            <CardBody className="space-y-2">
              <CopyField value={url} surface="fill" />
              <p className={fresh || !page.agentId ? "text-xs text-muted" : "text-xs font-semibold text-wait-ink"}>
                {!page.agentId
                  ? "Pick a scheduling agent below. It has to be able to read your calendar."
                  : page.reportedAt
                    ? `${agentName} read the calendar ${timeAgo(page.reportedAt)}.${fresh ? "" : " That is too old to confirm anything by itself, so it checks each request first."}`
                    : `Phean asked ${agentName} to read the calendar. Until it has, visitors see the hours you set, and it checks each time they pick.`}
              </p>
              {checking && (
                <p className="flex items-center gap-1.5 text-xs text-ink-2">
                  <LoaderCircle aria-hidden className="size-3.5 text-accent-ink motion-safe:animate-spin" />
                  Asked for fresh times {timeAgo(page.remindedAt)}. Visitors see the ones below meanwhile.
                </p>
              )}
            </CardBody>
          </Card>
          {open.requests.length > 0 && (
            <Card>
              <CardHeader title="Requests" description="Your agent answers these. You can answer in its place." />
              <RequestList slug={slug} requests={open.requests} />
            </Card>
          )}
          <Card>
            <CardHeader title="Offered now" description={`What a visitor sees for ${page.durations[0]} minutes, in ${rules.timeZone.replaceAll("_", " ")}. Phean picks a few a day: next to other meetings, clear of buffers, and by what your agent prefers. Visitors also read the comments your agent adds to a time.${checked ? "" : " These are only the hours you set: nobody has compared them with the calendar yet."}`} divided={offered.length > 0} />
            {offered.length === 0 ? (
              <EmptyState icon={<CalendarX />} title="No times to offer">
                The calendar is full inside these rules. Widen the days, hours or how far ahead it looks.
              </EmptyState>
            ) : (
              <CardBody>
                <dl className="space-y-2 text-sm">
                  {byDay(offered, rules.timeZone).map(([day, slots]) => (
                    <div key={day} className="flex gap-4">
                      <dt className="w-24 shrink-0 text-ink-2">{new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(new Date(`${day}T00:00:00Z`))}</dt>
                      <dd className="flex min-w-0 flex-wrap gap-x-3 text-ink tabular-nums">
                        {slots.map((slot) => (
                          <span key={slot.start} className={cx("inline-flex items-center", slot.best && "font-semibold text-accent-ink")}>
                            {time(slot.start)}
                            {slot.comment && <TimeComment>{slot.comment}</TimeComment>}
                          </span>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </CardBody>
            )}
          </Card>
          {upcoming.requests.length > 0 && (
            <Card>
              <CardHeader title="Coming up" />
              <RequestList slug={slug} requests={upcoming.requests} />
            </Card>
          )}
        </div>

        <Card className="self-start">
          <CardHeader title="Settings" description="Your agent can tune the hours and buffers too. Only a person puts the page live, changes its address or agent, or lets Phean confirm by itself." />
          <CardBody>
            <ActionForm action={updateOpeningsPageAction} workspace={slug} notice="Saved." analytics={{ event: "openings_page_save", params: {} }} className="space-y-4">
              <input type="hidden" name="pageId" value={id} />
              <Field label="Title" htmlFor="op-title">
                <Input id="op-title" name="title" required maxLength={OPENINGS_LIMITS.title} defaultValue={page.title} />
              </Field>
              <Field label="Address" htmlFor="op-handle" hint={`The end of the link, after ${routes.book("")}. The old one stops working.`}>
                <Input id="op-handle" name="handle" required maxLength={OPENINGS_LIMITS.handle} defaultValue={page.handle} />
              </Field>
              <Field label="About the meeting" htmlFor="op-description" hint="Public.">
                <Textarea id="op-description" name="description" rows={2} maxLength={OPENINGS_LIMITS.description} defaultValue={page.description} />
              </Field>
              <Field label="Where" htmlFor="op-locations" hint={`Public. One place on each line, up to ${OPENINGS_LIMITS.locations}. With several, the visitor picks one.`}>
                <Textarea id="op-locations" name="locations" rows={Math.max(3, page.locations.length + 1)} defaultValue={page.locations.join("\n")} placeholder={"Google Meet, the link comes with the invite\nPhone\nOur office, 5 Main Street"} />
              </Field>
              <Field label="Scheduling agent" htmlFor="op-agent" hint={`Reads ${hostName}'s calendar.`}>
                <Select id="op-agent" name="agent" defaultValue={page.agentId ?? ""}>
                  <option value="">None</option>
                  {offeredAgents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Confirm a picked time" htmlFor="op-confirm" hint={CONFIRM_META[page.confirm].hint}>
                <Select id="op-confirm" name="confirm" defaultValue={page.confirm}>
                  {CONFIRM_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {CONFIRM_META[mode].label}
                    </option>
                  ))}
                </Select>
              </Field>
              <fieldset>
                <legend className="text-xs font-semibold text-ink-2">Days</legend>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-2">
                  {WEEKDAYS.map((name, index) => (
                    <label key={name} className="flex min-h-6 items-center gap-1.5 text-sm text-ink">
                      <input type="checkbox" name="days" value={index} defaultChecked={rules.days.includes(index)} className="size-4 accent-accent" />
                      <span aria-hidden>{name.slice(0, 3)}</span>
                      <span className="sr-only">{name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid grid-cols-2 gap-3">
                <Field label="From" htmlFor="op-from">
                  <Input id="op-from" name="from" type="time" required defaultValue={rules.from} />
                </Field>
                <Field label="Until" htmlFor="op-to">
                  <Input id="op-to" name="to" type="time" required defaultValue={rules.to} />
                </Field>
                <Field label="Time zone" htmlFor="op-zone" className="col-span-2">
                  <Select id="op-zone" name="timeZone" defaultValue={rules.timeZone}>
                    {[...new Set([rules.timeZone, "UTC", ...Intl.supportedValuesOf("timeZone")])].map((zone) => (
                      <option key={zone} value={zone}>
                        {zone.replaceAll("_", " ")}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Minutes" htmlFor="op-durations" className="col-span-2" hint="Several lengths? Separate them with commas.">
                  <Input id="op-durations" name="durations" required defaultValue={page.durations.join(", ")} />
                </Field>
                {number("bufferBefore", "Clear before (min)", 0, 240)}
                {number("bufferAfter", "Clear after (min)", 0, 240)}
                {number("minNoticeHours", "Notice (hours)", 0, 720)}
                {number("horizonDays", "Days ahead", 1, OPENINGS_LIMITS.horizonDays)}
                {number("maxPerDay", "Meetings a day, at most", 1, 30)}
                {number("offerPerDay", "Times shown a day", 1, 24)}
                {number("refreshHours", "Read calendar every (hours)", 1, 48)}
              </div>
              <SubmitButton variant="primary" size="sm">
                Save
              </SubmitButton>
            </ActionForm>
            <div className="mt-5 border-t border-rule pt-4">
              <ActionButton action={deleteOpeningsPageAction} workspace={slug} fields={{ pageId: id }} confirm={`Delete “${page.title}” and its requests? Meetings already in calendars stay there.`} size="sm" variant="danger">
                Delete page
              </ActionButton>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

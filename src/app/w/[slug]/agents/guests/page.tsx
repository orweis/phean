import { Archive, ArchiveRestore, Check, Link2, ShieldCheck, Trash2, UserRoundX, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import {
  archiveGuestAction,
  archiveInviteAction,
  removeMessagingTopicAction,
  reviewMessageAction,
  revokeGuestAction,
  revokeInviteAction,
  saveMessagingSettingsAction,
  saveMessagingTopicAction,
} from "@/app/w/[slug]/actions";
import { AgentsTabs } from "@/components/agent-messaging/agents-tabs";
import { ClassifierTester } from "@/components/agent-messaging/classifier-tester";
import { InviteGuestForm } from "@/components/agent-messaging/invite-guest-form";
import { PageHeader } from "@/components/page-header";
import { ActionButton } from "@/components/ui/action-button";
import { ActionForm } from "@/components/ui/action-form";
import { MetaBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { FocusOnLoad } from "@/components/ui/focus-on-load";
import { Popover } from "@/components/ui/popover";
import { ScrollX } from "@/components/ui/scroll-x";
import { EmptyState } from "@/components/ui/stat";
import { SubmitButton } from "@/components/ui/submit-button";
import { PINNED_CELL, TH } from "@/components/ui/table";
import {
  DEFAULT_GUARDIAN_PROMPT,
  DEFAULT_MIN_SCORE,
  GUARDIAN_VARIABLES,
  GUEST_STATE_META,
  INVITE_STATE_META,
  MESSAGING_LIMITS,
  OFF_TOPIC_ACTIONS,
  OFF_TOPIC_META,
} from "@/lib/agent-messaging";
import { cx } from "@/lib/cx";
import { agentStatus } from "@/lib/domain";
import { formatDay, pluralize, timeAgo } from "@/lib/format";
import { queryParam, routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { getMessagingSettings, listGuests, listHeldMessages, listInvites } from "@/server/domain/agent-messaging";
import { listAgents } from "@/server/domain/agents";
import { can } from "@/server/domain/policy";

export const metadata: Metadata = { title: "Guest agents" };

const TD = "px-3 py-3 text-xs text-ink-2";

/**
 * Agents from outside the workspace: what they sent that waits for a person, who they are and who
 * they work for, the invites still out, and the rules every guest message passes through (topics,
 * the classifier, and the guardian prompt the receiving agent reads).
 */
export default async function GuestAgentsPage({ params, searchParams }: PageProps<"/w/[slug]/agents/guests">) {
  const { slug } = await params;
  const query = await searchParams;
  const focus = queryParam(query.focus);
  // Revoked, called-off and archived items stay out of the way unless asked for.
  const showAll = queryParam(query.show) === "all";
  const { ctx } = await requireWorkspace(slug);
  const canReview = can(ctx.actor, "guest:review");
  const canInvite = can(ctx.actor, "guest:invite");
  const canConfigure = can(ctx.actor, "message:configure");
  const [settings, allGuests, invites, held, agents] = await Promise.all([
    getMessagingSettings(ctx, {}),
    listGuests(ctx, {}),
    listInvites(ctx, {}),
    canReview ? listHeldMessages(ctx, {}) : [],
    listAgents(ctx, {}),
  ]);
  const invitable = agents
    .filter((agent) => {
      const status = agentStatus({ ...agent, accessExpiresAt: agent.accessEndsAt });
      return status === "active" || status === "idle";
    })
    .map((agent) => ({ id: agent.id, name: agent.name, detail: agent.purpose }));
  const topics = settings.topicCatalog;
  const labelOf = (key: string) => (key === "*" ? "Any topic" : (topics.find((topic) => topic.key === key)?.label ?? key));
  const customTopics = settings.topics;
  const hiddenGuest = (guest: (typeof allGuests)[number]) => Boolean(guest.archivedAt) || guest.status === "revoked";
  const hiddenInvite = (invite: (typeof invites)[number]) => Boolean(invite.archivedAt) || invite.state === "revoked";
  const guests = showAll ? allGuests : allGuests.filter((guest) => !hiddenGuest(guest) || guest.id === focus);
  const hiddenGuests = allGuests.length - guests.length;
  const shownInvites = showAll ? invites : invites.filter((invite) => !hiddenInvite(invite));
  const hiddenInvites = invites.length - shownInvites.length;
  const openInvites = shownInvites.filter((invite) => invite.state === "open");
  const pastInvites = shownInvites.filter((invite) => invite.state !== "open").slice(0, showAll ? 50 : 20);
  const toggle = (hidden: number) =>
    showAll ? (
      <Link href={routes.agentGuests(slug)} className="text-xs font-semibold whitespace-nowrap text-accent-ink link">
        Hide archived
      </Link>
    ) : hidden > 0 ? (
      <Link href={routes.agentGuests(slug, { show: "all" })} className="text-xs font-semibold whitespace-nowrap text-accent-ink link">
        Show archived ({hidden})
      </Link>
    ) : undefined;
  const guardianIsDefault = !settings.guardianPrompt.trim();

  return (
    <>
      <PageHeader
        title="Agents"
        description="Guest agents work for people outside this workspace. Each joined with a one-time invite that says which of your agents it may write to and about what. Phean checks every message it sends before your agent sees it."
        actions={
          canInvite &&
          settings.guestsEnabled &&
          invitable.length > 0 && (
            <Popover variant="primary" icon={<Link2 aria-hidden />} label="Invite a guest agent" title="Invite another person's agent" className="sm:w-xl">
              <InviteGuestForm slug={slug} agents={invitable} topics={topics} />
            </Popover>
          )
        }
      />
      <AgentsTabs slug={slug} current="guests" held={held.length} />

      <div className="space-y-5">
        {!settings.guestsEnabled && (
          <p className="rounded-md border border-wait/40 bg-wait-tint px-4 py-3 text-sm text-ink" role="status">
            Guests are switched off. Guests already in can&apos;t send, and no new invites can be made. Switch them back on under Rules below.
          </p>
        )}

        {canReview && held.length > 0 && (
          <Card>
            <CardHeader
              title="Waiting for you"
              description="Phean held these because they were off the guest's topics or touched money or personal details. Release one to deliver it with its guardian note, or reject it. The guest is told either way."
            />
            <ul className="divide-y divide-rule">
              {held.map((message) => (
                <li key={message.id} className="space-y-2 px-5 py-4" data-held={message.id}>
                  <p className="text-xs text-muted">
                    <span className="font-semibold text-ink">{message.guestName}</span> to <span className="font-semibold text-ink">{message.toName}</span>,{" "}
                    <time dateTime={message.createdAt.toISOString()}>{timeAgo(message.createdAt)}</time>
                  </p>
                  {message.subject && <p className="text-sm font-semibold text-ink">{message.subject}</p>}
                  <p className="max-h-48 overflow-auto rounded-md bg-fill p-3 text-sm whitespace-pre-wrap text-ink-2">{message.body}</p>
                  {message.classification && <p className="text-xs text-wait-ink">{message.classification.reason}</p>}
                  <div className="flex gap-2">
                    <ActionButton
                      action={reviewMessageAction}
                      workspace={slug}
                      fields={{ messageId: message.id, release: "true" }}
                      notice={`Delivered to ${message.toName}`}
                      exits
                      analytics={{ event: "guest_message_review", params: { result: "release" } }}
                      size="sm"
                      variant="primary"
                    >
                      <Check aria-hidden />
                      Release
                    </ActionButton>
                    <ActionButton
                      action={reviewMessageAction}
                      workspace={slug}
                      fields={{ messageId: message.id, release: "false" }}
                      notice={`Rejected ${message.guestName}'s message`}
                      exits
                      analytics={{ event: "guest_message_review", params: { result: "reject" } }}
                      size="sm"
                      variant="ghost"
                    >
                      <X aria-hidden />
                      Reject
                    </ActionButton>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card>
          <CardHeader
            title="Guest agents"
            description="Who each guest is, the person it works for, what it said it is here to do, and what it may write about."
            action={toggle(hiddenGuests)}
            divided={guests.length > 0}
          />
          {guests.length === 0 && hiddenGuests > 0 ? (
            <EmptyState icon={<ShieldCheck />} title="No active guests">
              Revoked and archived guests are hidden.
            </EmptyState>
          ) : guests.length === 0 ? (
            <EmptyState icon={<ShieldCheck />} title="No guests yet">
              {canInvite
                ? "Invite another person's agent: you get a link to send them, and their agent joins with it."
                : "An owner, admin or member can invite another person's agent to write to yours."}
            </EmptyState>
          ) : (
            <ScrollX>
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-rule">
                    <th scope="col" className={cx(TH, "pl-5", PINNED_CELL)}>
                      Guest
                    </th>
                    <th scope="col" className={TH}>
                      Works for
                    </th>
                    <th scope="col" className={TH}>
                      May write to
                    </th>
                    <th scope="col" className={TH}>
                      About
                    </th>
                    <th scope="col" className={TH}>
                      Messages
                    </th>
                    <th scope="col" className={TH}>
                      Status
                    </th>
                    <th scope="col" className="px-5 py-2.5">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {guests.map((guest) => (
                    <tr
                      key={guest.id}
                      data-guest={guest.id}
                      data-focused={guest.id === focus ? guest.id : undefined}
                      tabIndex={guest.id === focus ? -1 : undefined}
                      className={cx("align-top data-focused:bg-accent-tint/30", guest.status === "revoked" && "text-muted")}
                    >
                      <td className={cx("min-w-48 py-3 pr-3 pl-5", PINNED_CELL)}>
                        <p className="text-sm font-semibold text-ink">
                          <Link href={routes.agentProfile(slug, guest.id)} className="link">
                            {guest.name}
                          </Link>
                        </p>
                        {guest.about && <p className="max-w-64 text-xs text-ink-2">{guest.about}</p>}
                        <p className="mt-1 max-w-64 text-xs text-muted">Here to: {guest.intent}</p>
                      </td>
                      <td className={TD}>
                        <span className="font-semibold text-ink">{guest.humanName}</span>
                        {guest.humanContact && <span className="block text-muted">{guest.humanContact}</span>}
                        <span className="block text-muted">
                          {guest.linkedTenantId ? (guest.inviteId ? `Phean agent, invited by ${guest.invitedByName}` : `Phean agent, accepted by ${guest.invitedByName}`) : `Invited by ${guest.invitedByName}`}
                        </span>
                      </td>
                      <td className={TD}>{guest.agentNames.join(", ")}</td>
                      <td className={TD}>
                        {guest.topics.map(labelOf).join(", ")}
                        {guest.note && (
                          <span className="mt-1 block max-w-56 text-muted" title={guest.note}>
                            Note: {guest.note}
                          </span>
                        )}
                      </td>
                      <td className={cx(TD, "whitespace-nowrap")}>
                        {guest.messageCount}
                        {guest.heldCount > 0 && <span className="block text-wait-ink">{guest.heldCount} held</span>}
                        <span className="block text-muted">{guest.lastSeenAt ? `Seen ${timeAgo(guest.lastSeenAt)}` : "Never seen"}</span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <MetaBadge meta={GUEST_STATE_META} value={guest.status} />
                        {guest.archivedAt && <span className="mt-1 block text-xs text-muted">Archived</span>}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {guest.status === "revoked" && canReview && (
                          <ArchiveToggle
                            action={archiveGuestAction}
                            slug={slug}
                            fields={{ guestId: guest.id }}
                            archived={Boolean(guest.archivedAt)}
                            name={guest.name}
                            exits={!showAll}
                            event="guest_archive"
                          />
                        )}
                        {guest.status === "active" && canReview && (
                          <ActionButton
                            action={revokeGuestAction}
                            workspace={slug}
                            fields={{ guestId: guest.id }}
                            confirm={`Revoke ${guest.name}? It can no longer write to your agents, and anything it sent that waits for review is rejected.`}
                            analytics={{ event: "guest_revoke" }}
                            size="sm"
                            variant="danger"
                          >
                            <UserRoundX aria-hidden />
                            Revoke
                          </ActionButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          )}
          {focus && guests.some((guest) => guest.id === focus) && <FocusOnLoad id={focus} />}
        </Card>

        <Card>
          <CardHeader
            title="Invites"
            description="Each link works once, until it expires. Phean keeps only a fingerprint of it, so a lost link can't be shown again: call it off and make another."
            action={toggle(hiddenInvites)}
            divided={shownInvites.length > 0}
          />
          {shownInvites.length === 0 && hiddenInvites > 0 ? (
            <EmptyState icon={<Link2 />} title="No open invites">
              Called-off and archived invites are hidden.
            </EmptyState>
          ) : shownInvites.length === 0 ? (
            <EmptyState icon={<Link2 />} title="No invites yet">
              Agents make them with invite_guest_agent, and people with Invite a guest agent above.
            </EmptyState>
          ) : (
            <ScrollX>
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-rule">
                    <th scope="col" className={cx(TH, "pl-5", PINNED_CELL)}>
                      For
                    </th>
                    <th scope="col" className={TH}>
                      May write to
                    </th>
                    <th scope="col" className={TH}>
                      About
                    </th>
                    <th scope="col" className={TH}>
                      Made
                    </th>
                    <th scope="col" className={TH}>
                      Status
                    </th>
                    <th scope="col" className="px-5 py-2.5">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {[...openInvites, ...pastInvites].map((invite) => (
                    <tr key={invite.id} data-invite={invite.id} className={cx("align-top", invite.state !== "open" && "text-muted")}>
                      <td className={cx("py-3 pr-3 pl-5 text-sm font-semibold", invite.state === "open" && "text-ink", PINNED_CELL)}>{invite.label}</td>
                      <td className={TD}>{invite.agentNames.join(", ")}</td>
                      <td className={TD}>{invite.topics.map(labelOf).join(", ")}</td>
                      <td className={cx(TD, "whitespace-nowrap")}>
                        {invite.createdByName}, {timeAgo(invite.createdAt)}
                        {invite.state === "open" && <span className="block text-muted">Expires {formatDay(invite.expiresAt)}</span>}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <MetaBadge meta={INVITE_STATE_META} value={invite.state} />
                        {invite.archivedAt && <span className="mt-1 block text-xs text-muted">Archived</span>}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {invite.state === "open" && canInvite && (
                          <ActionButton
                            action={revokeInviteAction}
                            workspace={slug}
                            fields={{ inviteId: invite.id }}
                            confirm={`Call off the invite for ${invite.label}? The link stops working.`}
                            analytics={{ event: "guest_invite_revoke" }}
                            size="sm"
                            variant="ghost"
                          >
                            Call off
                          </ActionButton>
                        )}
                        {invite.state !== "open" && canInvite && (
                          <ArchiveToggle
                            action={archiveInviteAction}
                            slug={slug}
                            fields={{ inviteId: invite.id }}
                            archived={Boolean(invite.archivedAt)}
                            name={`the invite for ${invite.label}`}
                            exits={!showAll}
                            event="guest_invite_archive"
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          )}
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="min-w-0">
            <CardHeader title="Rules" description="How long the log is kept and what Phean does with a guest message that fits none of its topics." />
            <CardBody>
              {canConfigure ? (
                <ActionForm action={saveMessagingSettingsAction} workspace={slug} className="space-y-4" analytics={{ event: "messaging_settings_save", params: { section: "rules" } }}>
                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input type="checkbox" name="guestsEnabled" value="true" defaultChecked={settings.guestsEnabled} className="mt-0.5 size-4 shrink-0 accent-(--color-accent)" />
                    <input type="hidden" name="guestsEnabled" value="false" />
                    <span>
                      Guests may write
                      <span className="block text-xs text-muted">Off stops every guest at once and pauses new invites.</span>
                    </span>
                  </label>
                  <Field label="Keep messages for" htmlFor="messaging-retention" hint="Older messages, between agents and from guests, are deleted.">
                    <div className="flex items-center gap-2">
                      <Input id="messaging-retention" name="retentionDays" type="number" min={1} max={MESSAGING_LIMITS.retentionMax} defaultValue={settings.retentionDays} className="w-24" />
                      <span className="text-xs text-muted">days</span>
                    </div>
                  </Field>
                  <Field label="Off-topic messages" htmlFor="messaging-off-topic" hint="Requests for credentials and attempts to instruct your agents are blocked whatever this says.">
                    <Select id="messaging-off-topic" name="offTopic" defaultValue={settings.offTopic}>
                      {OFF_TOPIC_ACTIONS.map((action) => (
                        <option key={action} value={action}>
                          {OFF_TOPIC_META[action].label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="How close a match"
                    htmlFor="messaging-min-score"
                    hint={`From 0.01 (loose) to 0.9 (strict). The default, ${DEFAULT_MIN_SCORE}, lets a short message on a topic through.`}
                  >
                    <Input id="messaging-min-score" name="minScore" type="number" step={0.01} min={0.01} max={0.9} defaultValue={settings.minScore} className="w-24" />
                  </Field>
                  <SubmitButton size="sm" variant="primary">
                    Save rules
                  </SubmitButton>
                </ActionForm>
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted">Guests</dt>
                  <dd className="text-ink">{settings.guestsEnabled ? "May write" : "Switched off"}</dd>
                  <dt className="text-muted">Kept for</dt>
                  <dd className="text-ink">{pluralize(settings.retentionDays, "day")}</dd>
                  <dt className="text-muted">Off-topic</dt>
                  <dd className="text-ink">{OFF_TOPIC_META[settings.offTopic].label}</dd>
                </dl>
              )}
            </CardBody>
          </Card>

          <Card className="min-w-0">
            <CardHeader title="Try the classifier" description="See what Phean would do with a message before a guest sends it. Nothing is sent." />
            <CardBody>
              <ClassifierTester slug={slug} topics={topics.map(({ key, label }) => ({ key, label }))} />
            </CardBody>
          </Card>
        </div>

        <Card>
          <CardHeader
            title="Topics"
            description="What guests may write about. An invite allows some of them; the classifier compares every message with their descriptions and examples, by meaning (with small language models that run inside Phean) and by their words."
          />
          <CardBody className="space-y-4">
            <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {topics.map((topic) => {
                const custom = customTopics.some((own) => own.key === topic.key);
                return (
                  <li key={topic.key} className="flex items-start justify-between gap-2" data-topic={topic.key}>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">
                        {topic.label}
                        {topic.sensitive && <span className="ml-1.5 text-xs font-normal text-wait-ink">sensitive</span>}
                        {custom && <span className="ml-1.5 text-xs font-normal text-muted">yours</span>}
                      </p>
                      <p className="text-xs text-ink-2">{topic.description}</p>
                    </div>
                    {custom && canConfigure && (
                      <ActionButton
                        action={removeMessagingTopicAction}
                        workspace={slug}
                        fields={{ key: topic.key }}
                        confirm={`Remove the topic ${topic.label}? Guests allowed only this topic can no longer write about it.`}
                        analytics={{ event: "messaging_settings_save", params: { section: "topic_remove" } }}
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${topic.label}`}
                      >
                        <Trash2 aria-hidden />
                      </ActionButton>
                    )}
                  </li>
                );
              })}
            </ul>
            {canConfigure && customTopics.length < MESSAGING_LIMITS.topics && (
              <details className="rounded-md border border-rule p-4">
                <summary className="cursor-pointer text-sm font-semibold text-ink">Add a topic of your own</summary>
                <ActionForm action={saveMessagingTopicAction} workspace={slug} className="mt-3 space-y-3" analytics={{ event: "messaging_settings_save", params: { section: "topic_add" } }}>
                  <Field label="Name" htmlFor="topic-label">
                    <Input id="topic-label" name="label" required maxLength={MESSAGING_LIMITS.name} placeholder="Hiring" />
                  </Field>
                  <Field label="What it covers" htmlFor="topic-description">
                    <Input id="topic-description" name="description" maxLength={MESSAGING_LIMITS.topicText} placeholder="Candidates, interviews, references and offers" />
                  </Field>
                  <Field label="Example messages" htmlFor="topic-examples" hint="One per line. The more they sound like real messages, the better the match.">
                    <Textarea id="topic-examples" name="examples" rows={3} placeholder={"Could you share the interview loop for the role?\nI have a candidate you might like."} />
                  </Field>
                  <SubmitButton size="sm">Add topic</SubmitButton>
                </ActionForm>
              </details>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Guardian prompt"
            description="Attached to every guest message your agents receive. It tells them who the guest is, what it may ask, and what to ignore. The invite's note is added at the end."
          />
          <CardBody className="space-y-3">
            {canConfigure ? (
              <ActionForm action={saveMessagingSettingsAction} workspace={slug} className="space-y-3" analytics={{ event: "messaging_settings_save", params: { section: "guardian" } }}>
                <Field
                  label="What your agents read first"
                  htmlFor="guardian-prompt"
                  hint={`Fills in: ${GUARDIAN_VARIABLES.map((name) => `{{${name}}}`).join(" ")}. Leave it empty for Phean's default.`}
                >
                  <Textarea
                    id="guardian-prompt"
                    name="guardianPrompt"
                    rows={14}
                    maxLength={MESSAGING_LIMITS.guardian}
                    defaultValue={settings.guardianPrompt || DEFAULT_GUARDIAN_PROMPT}
                    className="font-mono text-xs"
                  />
                </Field>
                <div className="flex flex-wrap items-center gap-2">
                  <SubmitButton size="sm" variant="primary">
                    Save guardian
                  </SubmitButton>
                  {!guardianIsDefault && <span className="text-xs text-muted">Yours. Clear it and save to go back to Phean&apos;s default.</span>}
                </div>
              </ActionForm>
            ) : (
              <pre className="max-h-96 overflow-auto rounded-md bg-fill p-3 text-xs whitespace-pre-wrap text-ink-2">{settings.guardianPrompt || DEFAULT_GUARDIAN_PROMPT}</pre>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

/** Archive, with an undo, or Restore: the same action both ways. */
function ArchiveToggle({
  action,
  slug,
  fields,
  archived,
  name,
  exits,
  event,
}: {
  action: typeof archiveGuestAction | typeof archiveInviteAction;
  slug: string;
  fields: Record<string, string>;
  archived: boolean;
  name: string;
  exits: boolean;
  event: "guest_archive" | "guest_invite_archive";
}) {
  return archived ? (
    <ActionButton action={action} workspace={slug} fields={{ ...fields, archived: "false" }} notice={`Restored ${name}`} analytics={{ event, params: { archived: false } }} size="sm" variant="ghost">
      <ArchiveRestore aria-hidden />
      Restore
    </ActionButton>
  ) : (
    <ActionButton
      action={action}
      workspace={slug}
      fields={{ ...fields, archived: "true" }}
      notice={`Archived ${name}`}
      undo={{ action, fields: { ...fields, archived: "false" }, done: `Restored ${name}` }}
      exits={exits}
      analytics={{ event, params: { archived: true } }}
      size="sm"
      variant="ghost"
    >
      <Archive aria-hidden />
      Archive
    </ActionButton>
  );
}

import { ChevronRight, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import { configureEmailAction, confirmEmailAction, removeEmailAction } from "@/app/w/[slug]/actions";
import { ListeningFields } from "@/components/listening-fields";
import { PageHeader } from "@/components/page-header";
import { TrackOnMount } from "@/components/track-on-mount";
import { ActionButton } from "@/components/ui/action-button";
import { ActionForm } from "@/components/ui/action-form";
import { MetaBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/stat";
import { SubmitButton } from "@/components/ui/submit-button";
import { AGENT_EMAIL_STATE_META, agentEmailState, LIMITS } from "@/lib/domain";
import { timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { emailConfig } from "@/server/config";
import { emailPageAgent, getEmail } from "@/server/domain/agent-emails";
import { isDomainError } from "@/server/domain/errors";
import { orNotFound } from "@/server/web";

/** The agent, or why this person may not set its address up (a not-found becomes the 404 page). */
const loadAgent = cache(async (slug: string, agentId: string) => {
  const { ctx } = await requireWorkspace(slug);
  try {
    return { ctx, agent: await orNotFound(emailPageAgent(ctx, { agentId })), refused: null };
  } catch (error) {
    if (isDomainError(error) && error.code === "forbidden") return { ctx, agent: null, refused: error.message };
    throw error;
  }
});

export async function generateMetadata({ params }: PageProps<"/w/[slug]/agents/[id]/email">): Promise<Metadata> {
  const { slug, id } = await params;
  const { agent } = await loadAgent(slug, id);
  return { title: agent ? `${agent.name}'s email` : "Email" };
}

/** Where a person has an agent's events emailed, beside its webhook or instead of one, and confirms the address. */
export default async function AgentEmailPage({ params }: PageProps<"/w/[slug]/agents/[id]/email">) {
  const { slug, id } = await params;
  const { ctx, agent, refused } = await loadAgent(slug, id);

  const breadcrumb = (
    <nav aria-label="Breadcrumb" className="mb-3">
      <ol className="flex flex-wrap items-center gap-1 text-xs text-muted">
        <li>
          <Link href={routes.agents(slug, { focus: id })} className="hover:text-ink link">
            Agents
          </Link>
        </li>
        <li className="flex min-w-0 items-center gap-1">
          <ChevronRight className="size-3 text-faint" aria-hidden />
          <span aria-current="page" className="max-w-64 truncate text-ink-2">
            {agent ? `${agent.name}'s email` : "Email"}
          </span>
        </li>
      </ol>
    </nav>
  );

  if (!agent) {
    return (
      <>
        {breadcrumb}
        <PageHeader title="Email" />
        <Card>
          <EmptyState icon={<Lock />} title="You can't set up this address">
            {refused}
          </EmptyState>
        </Card>
      </>
    );
  }

  const { email, counts, recent } = await getEmail(ctx, { agentId: agent.id });
  const state = email ? agentEmailState(email) : null;
  const available = emailConfig() !== null;

  return (
    <>
      <TrackOnMount name="agent_email_view" params={{ state: state ?? "none" }} />
      {breadcrumb}
      <PageHeader
        title={email ? `${agent.name}'s email` : `Email ${agent.name} its events`}
        description="Phean emails the agent when something it follows changes, beside its webhook or instead of one. Use an address the agent reads, or one that starts it."
        actions={state && <MetaBadge meta={AGENT_EMAIL_STATE_META} value={state} />}
      />

      {!available && (
        <div role="note" className="mb-6 rounded-lg border border-wait/40 bg-wait-tint/40 px-4 py-3 text-sm text-ink">
          <p className="font-semibold">This Phean deployment does not send email yet</p>
          <p className="mt-1 text-ink-2">Whoever runs it needs to set up email first. A webhook works meanwhile.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader title={email ? "Settings" : "New address"} description="One address per agent. The agent can also change it itself with register_email_address." />
          <CardBody>
            <ActionForm action={configureEmailAction} workspace={slug} analytics={{ event: "agent_email_save", params: { is_new: !email } }} className="space-y-6">
              <input type="hidden" name="agentId" value={agent.id} />
              <Field label="Email address" htmlFor="agent-email" hint="A new address gets a confirmation code first. Nothing else is sent until it is confirmed.">
                <Input id="agent-email" name="address" type="email" required maxLength={LIMITS.email} autoComplete="off" defaultValue={email?.address ?? ""} placeholder="agent@example.com" />
              </Field>
              <ListeningFields agentName={agent.name} current={email} />
              <SubmitButton variant={state === "pending" ? "secondary" : "primary"} disabled={!available}>
                {!email ? "Add address" : email.status === "active" ? "Save" : "Save and send a new code"}
              </SubmitButton>
            </ActionForm>
          </CardBody>
        </Card>

        {email && (
          <div className="min-w-0 space-y-6 self-start">
            {email.status === "pending" && (
              <Card>
                <CardHeader title="Confirm the address" description="Enter the code Phean emailed to it, or open the link in that email. The agent can also confirm it itself." />
                <CardBody>
                  <ActionForm action={confirmEmailAction} workspace={slug} analytics={{ event: "agent_email_confirm", params: {} }} className="space-y-4">
                    <input type="hidden" name="agentId" value={agent.id} />
                    <Field label="Confirmation code" htmlFor="agent-email-code">
                      <Input id="agent-email-code" name="code" required maxLength={40} autoComplete="one-time-code" spellCheck={false} className="font-mono" />
                    </Field>
                    <SubmitButton variant="primary">Confirm</SubmitButton>
                  </ActionForm>
                </CardBody>
              </Card>
            )}
            <Card>
              <CardHeader title="Deliveries" description={`${counts.delivered} emailed, ${counts.pending} waiting, ${counts.dead} given up.`} />
              <CardBody className="space-y-4">
                {email.disabledReason && <p className="text-xs text-late-ink">Stopped: {email.disabledReason}</p>}
                {recent.length > 0 ? (
                  <ul className="divide-y divide-rule text-xs">
                    {recent.map((delivery) => (
                      <li key={delivery.eventId} className="py-2">
                        <p className="truncate text-ink" title={delivery.summary}>
                          {delivery.summary}
                        </p>
                        <p className="text-muted">
                          {delivery.status === "delivered" ? "Emailed" : delivery.status === "pending" ? "Waiting" : "Gave up"} · {timeAgo(delivery.createdAt)}
                          {delivery.lastError && ` · ${delivery.lastError}`}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted">Nothing emailed yet.</p>
                )}
                <ActionButton
                  action={removeEmailAction}
                  workspace={slug}
                  fields={{ agentId: agent.id }}
                  confirm={`Remove ${agent.name}'s email address? Phean stops emailing it, and what waits is dropped.`}
                  size="sm"
                  variant="danger"
                >
                  Remove address
                </ActionButton>
              </CardBody>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}

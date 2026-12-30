import { ChevronRight, Lock, Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import { deleteWebhookAction, testWebhookAction } from "@/app/w/[slug]/actions";
import { PageHeader } from "@/components/page-header";
import { TrackOnMount } from "@/components/track-on-mount";
import { ActionButton } from "@/components/ui/action-button";
import { ActionForm } from "@/components/ui/action-form";
import { MetaBadge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/stat";
import { SubmitButton } from "@/components/ui/submit-button";
import { WebhookForm } from "@/components/webhook-form";
import { WEBHOOK_STATE_META, webhookState, type WebhookTopic } from "@/lib/domain";
import { pluralize, timeAgo } from "@/lib/format";
import { routes } from "@/lib/routes";
import { requireWorkspace } from "@/server/auth/session";
import { isDomainError } from "@/server/domain/errors";
import { can } from "@/server/domain/policy";
import { getWebhook, webhookAgent } from "@/server/domain/webhooks";
import { orNotFound } from "@/server/web";

/** The agent, or why this person may not set its webhook up (a not-found becomes the 404 page). */
const loadAgent = cache(async (slug: string, agentId: string) => {
  const { ctx } = await requireWorkspace(slug);
  try {
    return { ctx, agent: await orNotFound(webhookAgent(ctx, { agentId })), refused: null };
  } catch (error) {
    if (isDomainError(error) && error.code === "forbidden") return { ctx, agent: null, refused: error.message };
    throw error;
  }
});

export async function generateMetadata({ params }: PageProps<"/w/[slug]/agents/[id]/webhook">): Promise<Metadata> {
  const { slug, id } = await params;
  const { agent } = await loadAgent(slug, id);
  return { title: agent ? `${agent.name}'s webhook` : "Webhook" };
}

/**
 * Where a person adds an agent's webhook, or completes one the agent registered without the headers
 * or secret its endpoint needs. Nothing secret is ever sent to this page: only header names.
 */
export default async function AgentWebhookPage({ params }: PageProps<"/w/[slug]/agents/[id]/webhook">) {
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
            {agent ? `${agent.name}'s webhook` : "Webhook"}
          </span>
        </li>
      </ol>
    </nav>
  );

  if (!agent) {
    return (
      <>
        {breadcrumb}
        <PageHeader title="Webhook" />
        <Card>
          <EmptyState icon={<Lock />} title="You can't set up this webhook">
            {refused}
          </EmptyState>
        </Card>
      </>
    );
  }

  const status = await getWebhook(ctx, { agentId: agent.id });
  const hook = status.webhook;
  const missing = hook?.missingHeaderNames ?? [];
  const state = hook ? webhookState(hook) : null;
  const canRemove = Boolean(hook) && can(ctx.actor, "webhook:manage");

  return (
    <>
      <TrackOnMount name="webhook_view" params={{ needs_setup: missing.length > 0 }} />
      {breadcrumb}
      <PageHeader
        title={hook ? `${agent.name}'s webhook` : `Add a webhook for ${agent.name}`}
        description="Phean calls the webhook as soon as something the agent follows changes, so it hears about your decisions without polling. Header values and secrets are write-only: once saved, nobody sees them again, here or over MCP."
        actions={state && <MetaBadge meta={WEBHOOK_STATE_META} value={state} />}
      />

      {missing.length > 0 && (
        <div role="note" className="mb-6 rounded-lg border border-wait/40 bg-wait-tint/40 px-4 py-3 text-sm text-ink">
          <p className="font-semibold">
            {agent.name} needs {missing.length === 1 ? "a header" : "headers"} it doesn&apos;t hold: <span className="font-mono">{missing.join(", ")}</span>
          </p>
          <p className="mt-1 text-ink-2">
            Fill in {missing.length === 1 ? "its value" : "their values"} below.{" "}
            {status.counts.pending > 0 ? `${pluralize(status.counts.pending, "delivery", "deliveries")} wait until you do.` : "Deliveries wait until you do."}
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader title={hook ? "Settings" : "New webhook"} description="One webhook per agent. The agent can also change it itself with register_webhook." />
          <CardBody>
            <WebhookForm
              slug={slug}
              agentId={agent.id}
              agentName={agent.name}
              webhook={hook && { url: hook.url, topics: hook.topics as WebhookTopic[], scope: hook.scope, headerNames: hook.headerNames, missingHeaderNames: hook.missingHeaderNames }}
            />
          </CardBody>
        </Card>

        {hook && (
          <Card className="min-w-0 self-start">
            <CardHeader title="Deliveries" description={`${status.counts.delivered} delivered, ${status.counts.pending} waiting, ${status.counts.dead} given up.`} />
            <CardBody className="space-y-4">
              <ActionForm action={testWebhookAction} workspace={slug} analytics={{ event: "webhook_test", params: {} }}>
                <input type="hidden" name="agentId" value={agent.id} />
                <SubmitButton size="sm" variant="secondary">
                  <Send aria-hidden />
                  Send a test
                </SubmitButton>
              </ActionForm>
              {hook.disabledReason && <p className="text-xs text-late-ink">Disabled: {hook.disabledReason}</p>}
              {status.recent.length > 0 ? (
                <ul className="divide-y divide-rule text-xs">
                  {status.recent.map((delivery) => (
                    <li key={delivery.eventId} className="py-2">
                      <p className="truncate text-ink" title={delivery.summary}>
                        {delivery.summary}
                      </p>
                      <p className="text-muted">
                        {delivery.status === "delivered" ? "Delivered" : delivery.status === "pending" ? "Waiting" : "Gave up"} · {timeAgo(delivery.createdAt)}
                        {delivery.lastError && ` · ${delivery.lastError}`}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">Nothing sent yet.</p>
              )}
              {canRemove && (
                <ActionButton
                  action={deleteWebhookAction}
                  workspace={slug}
                  fields={{ agentId: agent.id }}
                  confirm={`Remove ${agent.name}'s webhook? Phean stops calling it, and what waits is dropped.`}
                  size="sm"
                  variant="danger"
                >
                  Remove webhook
                </ActionButton>
              )}
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}

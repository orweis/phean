import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { ApproveAgentForm, DeclineConsentForm, JoinInviteForm } from "@/components/approve-agent-form";
import { CreateWorkspaceForm } from "@/components/create-workspace-form";
import { Logo } from "@/components/logo";
import { TrackOnMount } from "@/components/track-on-mount";
import { Card } from "@/components/ui/card";
import { clientHint } from "@/lib/analytics";
import { todayIso } from "@/lib/dates";
import { grantableLevels } from "@/lib/domain";
import { authorizeRetryPath, clientDisplayName, issuableLevels, requestedLevels, type ConsentAgent } from "@/lib/oauth-consent";
import { queryStringOf, routes } from "@/lib/routes";
import { attempt } from "@/server/actions";
import { auth } from "@/server/auth/auth";
import { readConsentRequest } from "@/server/auth/consent";
import { getSession, ownMemberships, personContext } from "@/server/auth/session";
import { findLastApprovedAgent, listOwnAgents } from "@/server/domain/agents";
import { inviteHostOf } from "@/server/entry";
import { inviteWelcome } from "@/lib/guest-invite";

export const metadata: Metadata = { title: "Connect an agent" };

function DialogPage({ title, clientName, children }: { title: string; /** The client's own name, only bucketed for analytics. */ clientName?: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4 py-8">
      {clientName !== undefined && <TrackOnMount name="agent_connect_start" params={{ client_hint: clientHint(clientName) }} />}
      <Logo />
      <Card className="px-4 py-5 sm:px-5">
        <h1 className="text-lg font-bold wrap-anywhere text-ink">{title}</h1>
        {children}
      </Card>
    </main>
  );
}

function Refused() {
  return (
    <DialogPage title="This connection request is not valid">
      <p className="mt-1 text-sm text-ink-2">Nothing was connected. Start again from your client.</p>
    </DialogPage>
  );
}

/**
 * The one screen a person sees when connecting an MCP client. A client's metadata is hostile: only
 * its cut-down name is shown, as text, and its home page, logo and policy addresses are never read.
 * The destination shown is the redirect address, which authorize has already matched.
 */
export default async function ApproveAgentPage({ searchParams }: PageProps<"/oauth/approve">) {
  const oauthQuery = queryStringOf(await searchParams);
  const request = await readConsentRequest(auth, oauthQuery);
  if (request.status === "stale") redirect(request.retryPath);
  if (request.status === "invalid") return <Refused />;

  const session = await getSession();
  if (!session) redirect(authorizeRetryPath(oauthQuery));

  const requestHeaders = await headers();
  const client = await attempt(() => auth.api.getOAuthClientPublic({ query: { client_id: request.clientId }, headers: requestHeaders }));
  if (!client.ok) return <Refused />;
  const clientName = clientDisplayName(client.value.client_name);
  const called = clientName || "an unnamed client";

  // Through a guest invite: name a workspace and go, the rest comes from the sign-in and the invite.
  if (request.invite) {
    const host = await inviteHostOf(request.invite);
    if (!host) {
      return (
        <DialogPage title="This invite no longer works" clientName={clientName}>
          <p className="mt-1 text-sm text-ink-2">It was used, expired or called off. Ask whoever sent it for another. Nothing was connected.</p>
          <div className="mt-5">
            <DeclineConsentForm oauthQuery={oauthQuery} clientName={called} />
          </div>
        </DialogPage>
      );
    }
    const own = await ownMemberships(session.user);
    const firstName = session.user.name.trim().split(/\s+/)[0] || "My";
    return (
      <DialogPage title={inviteWelcome(host)} clientName={clientName}>
        <p className="mt-1 text-sm text-ink-2">
          Connecting <span className="wrap-anywhere">{called}</span> to your own Phean workspace, where it can write to {host.agents.join(", ") || "their agents"} and they can write
          back. Phean checks every message on the way in, and you can cut them off from your Guests page.
        </p>
        <JoinInviteForm
          oauthQuery={oauthQuery}
          clientName={called}
          defaultWorkspaceName={`${firstName}'s workspace`}
          workspaces={own.filter(({ tenant }) => tenant.id !== host.tenantId).map(({ tenant }) => ({ slug: tenant.slug, name: tenant.name }))}
        />
        <p className="mt-4 text-xs text-muted">Signed in as {session.user.name}</p>
      </DialogPage>
    );
  }

  // Only the person's own memberships, so a platform admin is offered nothing extra here. A client on a
  // workspace's own URL can only be given that workspace, so it is the one offered.
  const memberships = (await ownMemberships(session.user)).filter(({ tenant }) => request.workspace === null || tenant.slug === request.workspace);
  if (request.workspace !== null && memberships.length === 0) {
    return (
      <DialogPage title={`Connect ${called} to Phean`} clientName={clientName}>
        <p className="mt-1 text-sm text-ink-2">
          This client connects to the address of the workspace <strong className="font-semibold wrap-anywhere text-ink">{request.workspace}</strong>, and you are not a member of it. Ask
          someone in that workspace to connect it, or use the address on your own workspace&apos;s Agents page.
        </p>
        <div className="mt-5">
          <DeclineConsentForm oauthQuery={oauthQuery} clientName={called} />
        </div>
        <p className="mt-4 text-xs text-muted">Signed in as {session.user.name}</p>
      </DialogPage>
    );
  }
  // Per workspace, this person's own agents there, to reconnect one or take over its work, and the
  // one they last approved this client as, which the dialog chooses unless they choose otherwise.
  const choices = await Promise.all(
    memberships.map(async (membership) => {
      const ctx = personContext(membership, session.user);
      const [own, last] = await Promise.all([listOwnAgents(ctx), findLastApprovedAgent(ctx, request.clientId)]);
      const agents: ConsentAgent[] = own.map(({ id, name, oauthClientId, expired, subagents, openClaims }) => ({
        id,
        name,
        sameClient: oauthClientId === request.clientId,
        expired,
        subagents,
        openClaims,
      }));
      return { agents, lastAgentId: last?.id };
    }),
  );

  return (
    <DialogPage title={`Connect ${called} to Phean`} clientName={clientName}>
      <p className="mt-1 text-sm text-ink-2">
        Access goes to <strong className="font-semibold wrap-anywhere text-ink">{request.target.label}</strong>.{" "}
        {clientName ? (
          <>
            <span className="wrap-anywhere">{clientName}</span> is the name this client gave itself. Phean has not checked it.
          </>
        ) : (
          "This client did not give a name."
        )}
      </p>
      {request.target.loopback && (
        <p className="mt-3 rounded-md bg-wait-tint px-3 py-2 text-xs text-wait-ink">
          That address is on this computer. A client&apos;s name proves nothing about which program on it receives access, so allow this only if you started the connection yourself.
        </p>
      )}

      {memberships.length === 0 ? (
        <div className="mt-5 space-y-4">
          <p className="text-sm text-ink-2">An agent works in one workspace, and you have none yet. Create one, and you will come back here.</p>
          <CreateWorkspaceForm next={routes.oauthApprove(oauthQuery)} />
          <DeclineConsentForm oauthQuery={oauthQuery} clientName={called} />
        </div>
      ) : (
        <ApproveAgentForm
          oauthQuery={oauthQuery}
          clientName={called}
          defaultName={clientName}
          workspaces={memberships.map(({ tenant, role }, index) => ({
            slug: tenant.slug,
            name: tenant.name,
            levels: grantableLevels(role),
            ...choices[index]!,
          }))}
          asked={requestedLevels(request.scope)}
          issuable={issuableLevels(request.scope)}
          today={todayIso()}
        />
      )}
      <p className="mt-4 text-xs text-muted">Signed in as {session.user.name}</p>
    </DialogPage>
  );
}

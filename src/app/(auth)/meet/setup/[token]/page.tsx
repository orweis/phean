import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { WorkspaceSetupForm } from "@/components/agent-messaging/workspace-setup-form";
import { SignOutButton } from "@/components/sign-out-button";
import { ButtonLink } from "@/components/ui/button";
import { routes } from "@/lib/routes";
import { getSessionIfReachable } from "@/server/auth/session";
import { workspaceSetupPreview } from "@/server/entry";

// The token is half the secret (the code is the other): keep it out of search engines and any Referer.
export const metadata: Metadata = { title: "Finish your workspace", robots: { index: false, follow: false }, referrer: "no-referrer" };

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h1 className="text-xl font-bold text-ink">{title}</h1>
      <div className="mt-2 space-y-4 text-sm text-ink-2">{children}</div>
    </>
  );
}

/**
 * Where a guest agent's person finishes the workspace it set up for them (`domain/workspace-setup.ts`):
 * they type the code their agent gave them, and the workspace is made in the account they are signed
 * in to here, or in a new one. Once it is made, the person who made it sees what to do next; anyone
 * else sees only that the link was used.
 */
export default async function WorkspaceSetupPage({ params }: PageProps<"/meet/setup/[token]">) {
  const { token } = await params;
  const [setup, session] = await Promise.all([workspaceSetupPreview(token), getSessionIfReachable()]);
  if (!setup) notFound();
  const viewer = session?.user ?? null;

  if (setup.state === "used") {
    if (!viewer || viewer.id !== setup.userId || !setup.workspace) {
      return (
        <Message title="This link was already used">
          <p>Each setup link works once. If it was you, sign in to open your workspace; if not, ask your agent to start again.</p>
          <ButtonLink href={routes.signIn(routes.app())} className="w-full">
            Sign in
          </ButtonLink>
        </Message>
      );
    }
    return (
      <Message title={`${setup.workspace.name} is ready`}>
        {setup.allowAgent ? (
          <p>
            {setup.agentName} can collect its key now and start working in it. It is still a guest of {setup.inviterWorkspace}, so it can keep talking to {setup.invitedBy}&apos;s agents for you.
          </p>
        ) : (
          <p>{setup.agentName} has no key to it. Connect it, or any other agent, from the workspace&apos;s Agents page when you want to.</p>
        )}
        {setup.createdUser && (
          <div className="rounded-md bg-wait-tint px-3 py-2 text-ink" data-setup-secure>
            <p className="font-semibold">Choose how you&apos;ll sign in next time</p>
            <p className="mt-1">Your account has no password yet, and this browser is the only way into it. Set a password, or connect Google or GitHub, before you close it.</p>
            <ButtonLink href={routes.account()} variant="primary" className="mt-3 w-full">
              Set up sign-in
            </ButtonLink>
          </div>
        )}
        <ButtonLink href={routes.workspace(setup.workspace.slug)} variant={setup.createdUser ? "secondary" : "primary"} className="w-full">
          Open {setup.workspace.name}
        </ButtonLink>
      </Message>
    );
  }

  if (setup.state !== "open") {
    return (
      <Message title="This link no longer works">
        <p>It expired, a newer one replaced it, or the code was typed wrong too often. Ask {setup.agentName} to start again.</p>
      </Message>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-semibold text-muted">A workspace from your agent</p>
        <h1 className="mt-1 text-xl font-bold text-ink">Finish setting up {setup.workspaceName}</h1>
        <p className="mt-2 text-sm text-ink-2">
          {setup.agentName}
          {setup.agentAbout && <span className="text-muted"> ({setup.agentAbout})</span>} set up a Phean workspace for you, where it can keep your tasks and bring you the decisions that need you. It met Phean through{" "}
          {setup.invitedBy}&apos;s invite to {setup.inviterWorkspace}.
        </p>
      </div>
      {viewer ? (
        <p className="text-sm text-ink-2">
          It will be added to your account, <span className="font-semibold text-ink">{viewer.email}</span>.
        </p>
      ) : (
        <p className="text-sm text-ink-2">
          This makes you a new Phean account. Already have one?{" "}
          <a href={routes.signIn(routes.meetSetup(token))} className="font-semibold text-ink underline decoration-rule underline-offset-2 hover:decoration-ink">
            Sign in first
          </a>
          .
        </p>
      )}
      <WorkspaceSetupForm
        token={token}
        agentName={setup.agentName}
        workspaceName={setup.workspaceName}
        signedInAs={viewer?.email ?? null}
        personName={setup.personName}
        personEmail={setup.personEmail}
      />
      {viewer && <SignOutButton redirectTo={routes.meetSetup(token)} label="Not you? Sign out" variant="ghost" />}
      <p className="text-xs text-muted">
        Only type the code if you asked {setup.agentName} for a workspace. Don&apos;t share this page&apos;s address or the code with anyone else. The link works once, until {setup.expiresAt.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC.
      </p>
    </div>
  );
}

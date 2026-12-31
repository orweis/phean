import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AuthForm, type SocialProvider } from "@/components/auth-form";
import { authorizeRetryPath } from "@/lib/oauth-consent";
import { queryParam, queryStringOf, routes, safeNextPath } from "@/lib/routes";
import { socialImage, socialMetadata } from "@/lib/social";
import { getSessionIfReachable } from "@/server/auth/session";
import { mcpResourceTarget, oauthProviders } from "@/server/config";
import { inviteHostOf } from "@/server/entry";
import { inviteWelcome } from "@/lib/guest-invite";

interface AuthPageProps {
  mode: "sign-in" | "sign-up";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const COPY = {
  "sign-in": { title: "Welcome back", subtitle: "Sign in to see what your agents have been up to." },
  "sign-up": { title: "Create your account", subtitle: "Then create a workspace and connect your first agent." },
};

/**
 * The link preview of a sign-in or sign-up page. Every app link a person shares (a task, a decision,
 * an invitation) lands a link preview's signed-out fetch here with `next`, so the preview says what
 * the link is, without reading anything behind the sign-in: an invitation, or a page in a workspace.
 */
export async function authMetadata(mode: AuthPageProps["mode"], searchParams: AuthPageProps["searchParams"]): Promise<Metadata> {
  const next = queryParam((await searchParams).next) ?? "";
  const title = mode === "sign-in" ? "Sign in" : "Create account";
  if (next.startsWith(routes.invite(""))) {
    const description = "Sign in or create an account to join the workspace, where agents do the tasks and you make the calls.";
    return { title, ...socialMetadata({ title: "You're invited to a Phean workspace", description, image: socialImage("invite", "An invitation to a Phean workspace.") }) };
  }
  if (next) {
    const description = "Sign in to open this in Phean: the tasks your agents run, and the calls waiting on you, in one place.";
    return { title, ...socialMetadata({ title: "Open it in Phean", description, image: socialImage("app", "A page in a Phean workspace.") }) };
  }
  const path = mode === "sign-in" ? routes.signIn() : routes.signUp();
  const description = mode === "sign-in" ? "Sign in to see what your agents have been up to, and the calls waiting on you." : "Create a Phean account, then a workspace, and connect your first agent.";
  return {
    title,
    alternates: { canonical: path },
    ...socialMetadata({ title: mode === "sign-in" ? "Sign in to Phean" : "Create your Phean account", description, path, image: socialImage("app", "Phean, the decision center for your agents.") }),
  };
}

/** What the `error` a provider sign-in came back with means, for the person; never the raw code alone. */
function socialError(code: string | undefined): string | null {
  if (!code) return null;
  if (code === "access_denied") return "Sign-in was cancelled at the provider. Try again, or use your email.";
  if (code === "account_not_linked") return "That email already has a Phean account. Sign in with your password, then connect this provider from your account page.";
  return "Sign-in with that provider did not complete. Try again, or use your email.";
}

/** The guest invite an agent's connection carries, when it connects through an invite's join address. */
function inviteOf(params: Record<string, string | string[] | undefined>): string | null {
  if (!params.sig) return null;
  const resource = queryParam(params.resource);
  return resource ? (mcpResourceTarget(resource)?.invite ?? null) : null;
}

/** Shared by /sign-in and /sign-up: already signed-in visitors go straight to where they were headed. */
export async function AuthPage({ mode, searchParams }: AuthPageProps) {
  const params = await searchParams;
  // The OAuth provider sends people here with its signed query and no `next`: signing in runs authorize again, which checks it all.
  const next = params.sig ? authorizeRetryPath(queryStringOf(params)) : safeNextPath(queryParam(params.next));
  if (await getSessionIfReachable()) redirect(next);

  const configured = oauthProviders();
  const providers = (Object.keys(configured) as SocialProvider[]).filter((provider) => configured[provider]);

  // An invited agent's person: who invites them, and a provider to say who they are. The workspace is named next.
  const invite = inviteOf(params);
  const host = invite ? await inviteHostOf(invite) : null;
  if (host) {
    return (
      <>
        <h1 className="display text-3xl text-ink">{inviteWelcome(host)}</h1>
        <p className="mt-2 mb-7 text-md text-ink-2">Sign in, name your workspace, and you&apos;re back with your agent.</p>
        <AuthForm mode={mode} next={next} providers={providers} providersOnly initialError={socialError(queryParam(params.error))} />
        <p className="mt-6 text-center text-sm text-muted">
          See how Phean handles your information in our{" "}
          <a href={routes.privacy()} className="link underline">
            privacy policy
          </a>
          .
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="display text-3xl text-ink">{COPY[mode].title}</h1>
      <p className="mt-2 mb-7 text-md text-ink-2">{COPY[mode].subtitle}</p>
      <AuthForm mode={mode} next={next} providers={providers} initialError={socialError(queryParam(params.error))} />
      <p className="mt-6 text-center text-sm text-muted">
        See how Phean handles your information in our{" "}
        <a href={routes.privacy()} className="link underline">
          privacy policy
        </a>
        .
      </p>
    </>
  );
}

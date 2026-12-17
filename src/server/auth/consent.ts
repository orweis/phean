import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";

import { authorizeRetryPath, redirectTarget, type RedirectTarget } from "@/lib/oauth-consent";

import { mcpResourceTarget } from "../config";
import type { Auth } from "./auth";

export type ConsentRequest =
  | {
      status: "ok";
      clientId: string;
      redirectUri: string;
      target: RedirectTarget;
      scope: string | null;
      /** The workspace whose own URL the client connects to, which the agent must work in; null for the shared URL. */
      workspace: string | null;
      /** The invite whose join address the client connects to: approving it makes the agent a guest of the inviting workspace. */
      invite: string | null;
    }
  /** Past its time limit: authorize signs a new one. */
  | { status: "stale"; retryPath: string }
  | { status: "invalid" };

/**
 * The signed query the provider sends to the dialog, checked before anything is shown or done.
 * The library's check says only "no" for an expired or a forged query, so `exp` tells them apart.
 * A forger who backdates `exp` gets only a re-run of authorize, which checks everything itself.
 */
export async function readConsentRequest(provider: Auth, oauthQuery: string): Promise<ConsentRequest> {
  const params = new URLSearchParams(oauthQuery);
  // Number() reads a missing or empty `exp` as 0, which would look long expired rather than unsigned.
  const exp = params.get("exp") ?? "";
  if (!params.has("sig") || !/^\d+$/.test(exp)) return { status: "invalid" };
  const expiresAt = Number(exp);
  if (expiresAt * 1000 < Date.now()) return { status: "stale", retryPath: authorizeRetryPath(oauthQuery) };

  const { secret } = await provider.$context;
  if (!(await verifyOAuthQueryParams(oauthQuery, secret))) return { status: "invalid" };

  // Without one of this deployment's MCP addresses the token could be used nowhere, and the person would approve for nothing.
  const resources = params.getAll("resource");
  const endpoint = resources.length === 1 ? mcpResourceTarget(resources[0]!) : null;
  if (!endpoint) return { status: "invalid" };

  const clientId = params.get("client_id");
  const redirectUri = params.get("redirect_uri");
  const target = redirectUri ? redirectTarget(redirectUri) : null;
  if (!clientId || !redirectUri || !target) return { status: "invalid" };
  return { status: "ok", clientId, redirectUri, target, scope: params.get("scope"), workspace: endpoint.slug, invite: endpoint.invite ?? null };
}

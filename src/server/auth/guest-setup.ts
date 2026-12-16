import { randomBytes } from "node:crypto";

import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";

import { routes } from "@/lib/routes";
import { setupSlug } from "@/lib/workspace-setup";

import { sendServerEvents } from "../analytics";
import type { Db } from "../db/client";
import { isDomainError } from "../domain/errors";
import { RedeemWorkspaceSetupInput } from "../domain/schemas";
import { finishWorkspaceSetup, redeemWorkspaceSetup, releaseWorkspaceSetup } from "../domain/workspace-setup";

/**
 * The person's side of a guest agent's workspace setup (`domain/workspace-setup.ts`): the form on
 * `/meet/setup/<token>` posts here with the code their agent gave them.
 *
 * The rule this plugin keeps: **a setup link never signs anyone in to an account that already
 * exists.** It makes the workspace either
 *
 * - in the account of the session the browser already holds (a full session: every way of signing
 *   in, two-factor included, has finished), and mints nothing; or
 * - in a new account, made here, with no password and no provider, and signs the browser in to that
 *   one. An address that already has an account is refused: its owner signs in the usual way, two-factor
 *   and all, and comes back. The new session's `signedInAt` stays null (an invite link is not proof of
 *   who someone is), so deleting the workspace still asks for a real sign-in.
 *
 * So the only account a link can reach is the one it creates, and the code keeps a leaked link from
 * creating one for whoever finds it.
 */

export const GUEST_SETUP_PATH = "/guest-setup/redeem";
/** Per address: posts in ten minutes, wrong codes included (each setup also dies after five of those). */
export const GUEST_SETUP_LIMIT = { window: 600, max: 10 };

/** The organization plugin's server call, which makes the workspace with its creator as owner. */
export interface OrganizationMaker {
  api: {
    createOrganization(args: { body: { name: string; slug: string; userId: string } }): Promise<{ id: string; slug: string; name: string } | null>;
  };
}

/** Why a request is refused, or null: only Phean's own page, posting JSON from the same origin. */
function browserRefusal(headers: Headers, trusted: readonly string[]): string | null {
  const origin = headers.get("origin");
  if (!origin || !trusted.includes(origin)) return "This must be finished on Phean's own page.";
  const site = headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return "This must be finished on Phean's own page.";
  if (!/^application\/json(;|$)/i.test(headers.get("content-type") ?? "")) return "The form must be sent as JSON.";
  return null;
}

function refuse(status: "BAD_REQUEST" | "FORBIDDEN", code: string, message: string): APIError {
  return new APIError(status, { code, message });
}

/** A domain error's words for the page; anything else is Better Auth's or a bug, and stays as it was. */
function asApiError(error: unknown): unknown {
  if (isDomainError(error)) return refuse(error.code === "invalid" ? "BAD_REQUEST" : "FORBIDDEN", error.code.toUpperCase(), error.message);
  return error;
}

const slugTail = () =>
  Array.from(randomBytes(4), (byte) => "abcdefghjkmnpqrstvwxyz23456789"[byte % 30]).join("");

/**
 * The Better Auth plugin: `POST /api/auth/guest-setup/redeem`. `organizations` is read when a request
 * comes in, since the auth instance it names is the one this plugin is part of.
 */
export function guestWorkspaceSetup(database: Db, organizations: { maker?: OrganizationMaker }) {
  return {
    id: "phean-guest-setup",
    endpoints: {
      guestSetupRedeem: createAuthEndpoint(GUEST_SETUP_PATH, { method: "POST" }, async (ctx) => {
        if (!ctx.request) throw refuse("FORBIDDEN", "BROWSER_ONLY", "This must be finished on Phean's own page.");
        const refusal = browserRefusal(ctx.request.headers, ctx.context.trustedOrigins);
        if (refusal) throw refuse("FORBIDDEN", "BROWSER_ONLY", refusal);
        const parsed = RedeemWorkspaceSetupInput.safeParse(ctx.body);
        if (!parsed.success) throw refuse("BAD_REQUEST", "INVALID", parsed.error.issues[0]?.message ?? "Check the form.");
        const input = parsed.data;
        const maker = organizations.maker;
        if (!maker) throw new Error("The guest setup plugin was built without the organization plugin's API");

        // A full session only: a pending two-factor challenge is not one, so it lands with the signed-out.
        const session = await getSessionFromCtx(ctx);
        if (!session && (!input.personName || !input.personEmail)) throw refuse("BAD_REQUEST", "INVALID", "Fill in your name and email.");

        // The code first, so only someone holding it learns whether an address has an account.
        const ticket = await redeemWorkspaceSetup(database, { token: input.token, code: input.code }).catch((error: unknown) => {
          throw asApiError(error);
        });
        // Never into an account that exists: its owner signs in the usual way, and comes back with the same code.
        if (!session && (await ctx.context.internalAdapter.findUserByEmail(input.personEmail!))) {
          await releaseWorkspaceSetup(database, ticket);
          throw refuse("FORBIDDEN", "ACCOUNT_EXISTS", "A Phean account already uses this email. Sign in to it first, then come back to this page.");
        }
        let createdUserId: string | null = null;
        try {
          const person = session?.user ?? (await ctx.context.internalAdapter.createUser({ name: input.personName!, email: input.personEmail!, emailVerified: false }, { method: "guest-setup" }));
          if (!session) createdUserId = person.id;
          const workspace = await maker.api.createOrganization({ body: { name: input.workspaceName, slug: setupSlug(input.workspaceName, slugTail()), userId: person.id } });
          if (!workspace) throw new Error("Better Auth did not return the new organization");
          await finishWorkspaceSetup(database, ticket, {
            person: { id: person.id, name: person.name },
            workspace: { id: workspace.id, slug: workspace.slug, name: workspace.name },
            createdUser: createdUserId !== null,
            allowAgent: input.allowAgent,
          });
          if (createdUserId) {
            sendServerEvents({ name: "sign_up", params: { method: "guest_setup" }, userId: person.id });
            // Made by this endpoint, so `stampSignIn` leaves `signedInAt` null: this is not a sign-in.
            const created = await ctx.context.internalAdapter.createSession(person.id, false);
            await setSessionCookie(ctx, { session: created, user: person });
            console.info(`[auth] guest setup made user ${person.id} and signed them in`);
          }
          ctx.setHeader("cache-control", "no-store");
          return ctx.json({ redirect: routes.meetSetup(input.token), workspace: { slug: workspace.slug, name: workspace.name } });
        } catch (error) {
          await releaseWorkspaceSetup(database, ticket);
          if (createdUserId) await ctx.context.internalAdapter.deleteUser(createdUserId).catch(() => undefined);
          throw asApiError(error);
        }
      }),
    },
    rateLimit: [{ pathMatcher: (path: string) => path === GUEST_SETUP_PATH, ...GUEST_SETUP_LIMIT }],
  } satisfies BetterAuthPlugin;
}

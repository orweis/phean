/**
 * Better Auth's tables. The framework generates them for the plugins Phean uses, so when a plugin or
 * Better Auth changes, regenerate them there; `pnpm auth:schema` writes what Phean's own setup needs
 * to `.auth-schema.ts`, to compare. `auth.ts` hands this whole module to Better Auth, so it exports
 * nothing but those tables and their relations.
 */
export {
  account,
  accountRelations,
  invitation,
  invitationRelations,
  jwks,
  member,
  memberRelations,
  oauthAccessToken,
  oauthAccessTokenRelations,
  oauthClient,
  oauthClientAssertion,
  oauthClientRelations,
  oauthClientResource,
  oauthClientResourceRelations,
  oauthConsent,
  oauthConsentRelations,
  oauthRefreshToken,
  oauthRefreshTokenRelations,
  oauthResource,
  oauthResourceRelations,
  organization,
  organizationRelations,
  rateLimit,
  session,
  sessionRelations,
  twoFactor,
  user,
  userRelations,
  verification,
} from "@byo/core/schema";

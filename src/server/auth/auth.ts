import { type AuthOptions, createAuth as createFrameworkAuth, lazyAuth } from "@byo/core/auth";

import { sendServerEvents } from "../analytics";
import { appUrl } from "../config";
import { lazyDb, type Db } from "../db/client";
import { forgetAllDevices } from "../domain/notifications";
import { reportSignUp, signalProviderSignIn } from "./analytics";
import { nativeSignIn } from "./native";
import { pushDeviceSessions } from "./push-devices";

export {
  type Auth,
  authRouteHandler,
  authServerMetadataRoute,
  completeConsent,
  joinResourceMetadata,
  type Session,
  tenantResourceMetadata as workspaceResourceMetadata,
} from "@byo/core/auth";

/**
 * Sign-in is the framework's (`@byo/core/auth`): passwords, GitHub and Google, two-factor, and the
 * OAuth server agents connect through. This is what Phean adds to it.
 */
const pheanOptions = (database: Db, baseUrl: () => string): AuthOptions => ({
  plugins: [
    // The desktop app's sign-in through the system browser; see native.ts.
    nativeSignIn(),
    // Notification devices end with their sessions and follow one Better Auth replaces; see push-devices.ts.
    pushDeviceSessions(database),
  ],
  // The framework ends every session; every notification device goes with them.
  onPasswordReset: async (userId) => void (await forgetAllDevices(database, userId)),
  // Only a person's first account is a sign-up.
  onAccountCreated: (created) => reportSignUp(database, created),
  onProviderSignIn: (ctx) => signalProviderSignIn(ctx, baseUrl()),
  onTenantCreated: (created, userId) => sendServerEvents({ name: "workspace_create", userId, tenantId: created.id }),
});

export const createAuth = (database: Db, baseUrl: string) => createFrameworkAuth(database, baseUrl, pheanOptions(database, () => baseUrl));

/** This deployment's sign-in, built on first use: `next build` has no database to open. */
export const auth = lazyAuth(lazyDb, appUrl, pheanOptions(lazyDb, appUrl));

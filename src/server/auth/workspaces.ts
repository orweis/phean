import "server-only";

import { web } from "./session";

/**
 * Workspace membership lives in Better Auth's organization plugin. The framework calls its API with
 * the caller's session, after checking Phean's policy, so the rules and messages match the rest of
 * the app.
 */
export const { acceptInvitation, cancelInvitation, createTenant: createWorkspace, inviteMember, removeMember } = web;

import "server-only";

import { createWebRuntime, type TenantAccess } from "@byo/core/next";
import { notFound, redirect } from "next/navigation";

import { platformContext } from "../backoffice/context";
import { adminPaths } from "../backoffice/paths";
import { platformWorkspaceAccess } from "../backoffice/workspace-access";
import { getDb } from "../db/client";
import { auth } from "./auth";

export type { SessionUser, Viewer } from "@byo/core/next";
export type WorkspaceAccess = TenantAccess;

/**
 * The framework's web runtime over Phean's sign-in: who is asking, and which workspaces they may
 * open. A platform admin reads a workspace they are not in only within a "Show content" grant
 * (`platformWorkspaceAccess`): with two-factor when required, a reason given for it, and a row in the
 * audit trail. Without one they are sent to its backoffice page to give a reason.
 */
export const web = createWebRuntime({
  auth,
  getDb,
  onPlatformAccess: async (viewer, tenant) => {
    const access = await platformWorkspaceAccess(platformContext(getDb(), viewer.user), tenant.id);
    if (access === "not_admin") notFound();
    if (access !== "granted") redirect(adminPaths.workspaceContent(tenant.slug));
  },
});

export const {
  getSession,
  getSessionIfReachable,
  getViewer,
  hasSessionCookie,
  isPlatformAdmin,
  ownMemberships,
  personContext,
  requireTenant: requireWorkspace,
  requireUser,
  visibleTenants: visibleWorkspaces,
} = web;

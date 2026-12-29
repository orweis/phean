import type { Membership } from "@byo/core/domain";

import type { Db } from "../db/client";
import { getWorkspaceStats, type WorkspaceStats } from "./overview";

export {
  countMembers,
  findInvitation,
  findTenantBySlug,
  type InvitationView,
  listAllTenants,
  listMembers,
  listMemberships,
  listPendingInvitations,
  type Member,
  type Membership,
  type PendingInvitation,
  userContext,
} from "@byo/core/domain";

export type WorkspaceOverview = Membership & WorkspaceStats;

/** The "status per customer" view: headline numbers for every workspace the viewer can see. */
export async function getWorkspaceOverviews(db: Db, memberships: readonly Membership[]): Promise<WorkspaceOverview[]> {
  const stats = await getWorkspaceStats(
    db,
    memberships.map((membership) => membership.tenant.id),
  );
  return memberships.map((membership) => ({ ...membership, ...stats.get(membership.tenant.id)! }));
}

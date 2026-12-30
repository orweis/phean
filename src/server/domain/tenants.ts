import type { Membership } from "@byo/core/domain";

import type { Db } from "../db/client";
import { countBookingsWaiting } from "./openings-waiting";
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
export async function getWorkspaceOverviews(db: Db, memberships: readonly Membership[], userId: string): Promise<WorkspaceOverview[]> {
  const [stats, bookings] = await Promise.all([
    getWorkspaceStats(
      db,
      memberships.map((membership) => membership.tenant.id),
    ),
    countBookingsWaiting(db, userId, memberships.map(({ tenant, role }) => ({ tenantId: tenant.id, role }))),
  ]);
  return memberships.map((membership) => {
    const own = stats.get(membership.tenant.id)!;
    return { ...membership, ...own, waitingOnYou: own.waitingOnYou + (bookings.get(membership.tenant.id) ?? 0) };
  });
}

import { and, asc, count, eq, inArray, or } from "drizzle-orm";
import { publicColumns } from "@byo/core/db";

import { roleCan } from "@/lib/permissions";

import type { Db } from "../db/client";
import { openingsPages, openingsRequests } from "../db/schema";
import { inTenant } from "./context";
import type { ShownRequest } from "./openings";
import { can } from "./policy";
import { Empty } from "./schemas";
import { service } from "./service";

/**
 * Bookings that wait on a person: requests held for review, or because their agent has a question.
 * They are the host's to settle, or an owner's or admin's (`mayRun` in `openings.ts`), so unlike an
 * agent's other questions they are listed and counted per person, never per workspace.
 */
export const listBookingsWaiting = service(Empty, async (ctx): Promise<ShownRequest[]> => {
  if (ctx.actor.type !== "user" || !can(ctx.actor, "guest:review")) return [];
  const rows = await ctx.db
    .select({ request: publicColumns(openingsRequests, ["tenantId", "tokenHash"]), pageTitle: openingsPages.title, rules: openingsPages.rules })
    .from(openingsRequests)
    .innerJoin(openingsPages, eq(openingsPages.id, openingsRequests.pageId))
    .where(and(inTenant(ctx, openingsRequests), eq(openingsRequests.state, "held"), can(ctx.actor, "openings:manage") ? undefined : eq(openingsPages.hostUserId, ctx.actor.id)))
    .orderBy(asc(openingsRequests.createdAt));
  return rows.map(({ request, pageTitle, rules }) => ({ ...request, pageTitle, hostTimeZone: rules.timeZone, matches: [] }));
});

/** How many bookings wait on this person in each of their workspaces, in one query; a workspace with none is left out. */
export async function countBookingsWaiting(db: Db, userId: string, seats: readonly { tenantId: string; role: string }[]): Promise<Map<string, number>> {
  const reviews = seats.filter((seat) => roleCan(seat.role, "guest:review"));
  if (reviews.length === 0) return new Map();
  const all = reviews.filter((seat) => roleCan(seat.role, "openings:manage")).map((seat) => seat.tenantId);
  const rows = await db
    .select({ tenantId: openingsRequests.tenantId, n: count() })
    .from(openingsRequests)
    .innerJoin(openingsPages, eq(openingsPages.id, openingsRequests.pageId))
    .where(
      and(
        inArray(openingsRequests.tenantId, reviews.map((seat) => seat.tenantId)),
        eq(openingsRequests.state, "held"),
        or(eq(openingsPages.hostUserId, userId), all.length ? inArray(openingsRequests.tenantId, all) : undefined),
      ),
    )
    .groupBy(openingsRequests.tenantId);
  return new Map(rows.map((row) => [row.tenantId, row.n]));
}

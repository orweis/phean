import { and, eq, isNotNull, sql } from "drizzle-orm";
import { patchOf } from "@byo/core/db";

import { routes } from "@/lib/routes";

import type { Db } from "../db/client";
import { openingsBrands, openingsPages } from "../db/schema";
import { inTenant, inTransaction, type Ctx } from "./context";
import { invalid } from "./errors";
import { recordEvent } from "./events";
import { assertCan } from "./policy";
import { Empty, OpeningsBrandInput } from "./schemas";
import { service } from "./service";

/**
 * How a workspace's public scheduling pages look: a name, a link, a colour and a logo, set by its
 * owners and admins. All of it is public. The logo is kept as a PNG only, never SVG or anything a browser could run.
 */

/** A brand as a visitor's page gets it. `logo` is the image's address. */
export interface Brand {
  name: string;
  url: string;
  color: string;
  logo: string | null;
}

const brandColumns = {
  name: openingsBrands.name,
  url: openingsBrands.url,
  color: openingsBrands.color,
  hasLogo: sql<boolean>`${openingsBrands.logo} is not null`,
  updatedAt: openingsBrands.updatedAt,
};

/** The brand on a page, or null when nothing is set. */
export async function brandOf(db: Db, tenantId: string, handle: string): Promise<Brand | null> {
  const [row] = await db.select(brandColumns).from(openingsBrands).where(eq(openingsBrands.tenantId, tenantId));
  if (!row || !(row.name || row.url || row.color || row.hasLogo)) return null;
  const { name, url, color, hasLogo, updatedAt } = row;
  // The time makes a changed logo a new address, so a browser may keep the old one.
  return { name, url, color, logo: hasLogo ? `${routes.bookLogo(handle)}?v=${updatedAt.getTime()}` : null };
}

/** The logo on a page, whatever the page's status: a visitor's own request outlives a pause. */
export async function logoByHandle(db: Db, handle: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const [row] = await db
    .select({ logo: openingsBrands.logo })
    .from(openingsPages)
    .innerJoin(openingsBrands, eq(openingsBrands.tenantId, openingsPages.tenantId))
    .where(and(eq(openingsPages.handle, handle), isNotNull(openingsBrands.logo)));
  return row?.logo ? new Uint8Array(Buffer.from(row.logo, "base64")) : null;
}

export interface BrandSettings {
  name: string;
  url: string;
  color: string;
  /** The logo as a `data:` address, for the settings form. */
  logo: string | null;
}

export const getOpeningsBrand = service(Empty, async (ctx): Promise<BrandSettings> => {
  assertCan(ctx, "openings:manage");
  const [row] = await ctx.db.select().from(openingsBrands).where(inTenant(ctx, openingsBrands));
  return { name: row?.name ?? "", url: row?.url ?? "", color: row?.color ?? "", logo: row?.logo ? `data:image/png;base64,${row.logo}` : null };
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Reads the base64 of a PNG, with or without its `data:` prefix, and writes it back plainly. */
function pngOf(text: string): string {
  const bytes = Buffer.from(text.replace(/^data:image\/png;base64,/, ""), "base64");
  if (!bytes.subarray(0, PNG.length).equals(PNG)) throw invalid("That logo is not a PNG image.");
  return bytes.toString("base64");
}

export const setOpeningsBrand = service(OpeningsBrandInput, async (ctx: Ctx, { logo, ...words }): Promise<{ changed: string[] }> => {
  assertCan(ctx, "openings:manage");
  const next = patchOf({ ...words, logo: logo && pngOf(logo) });
  return inTransaction(ctx, async (tx) => {
    const [before] = await tx.db.select().from(openingsBrands).where(inTenant(tx, openingsBrands)).for("update");
    const was = before ?? { name: "", url: "", color: "", logo: null };
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter((key) => next[key] !== was[key]);
    if (changed.length === 0) throw invalid("Nothing to change.");
    const set = { ...next, updatedAt: new Date() };
    await tx.db.insert(openingsBrands).values({ tenantId: tx.tenant.id, ...set }).onConflictDoUpdate({ target: openingsBrands.tenantId, set });
    await recordEvent(tx, { action: "openings.branded", entityType: "workspace", entityId: tx.tenant.id, summary: "Changed the look of the scheduling pages", data: { changed } });
    return { changed };
  });
});

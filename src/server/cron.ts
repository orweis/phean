import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Whether a request may run a cron route (`/api/pipelines/tick`, `/api/webhooks/dispatch`,
 * `/api/digest`, `/api/admin/rollup`). Vercel Cron sends `Authorization: Bearer $CRON_SECRET`, which
 * is compared in constant time (both sides hashed first, so their lengths never differ). Without
 * `CRON_SECRET` the routes are refused on every Vercel deployment, previews included, and open only
 * where `VERCEL_ENV` is unset (local development, the UI tests). Read when used.
 */
export function cronAuthorized(request: Request): boolean {
  return cronAuthorizedWith(request.headers.get("authorization"), process.env.CRON_SECRET, process.env.VERCEL_ENV);
}

export function cronAuthorizedWith(header: string | null, secret: string | undefined, vercelEnv: string | undefined): boolean {
  if (!secret) return !vercelEnv;
  if (!header) return false;
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** The answer a cron route gives a caller `cronAuthorized` refuses. */
export function cronUnauthorized(): Response {
  return new Response("Unauthorized", { status: 401 });
}

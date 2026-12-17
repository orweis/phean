import { emailConfig } from "@/server/config";
import { cronAuthorized, cronUnauthorized } from "@/server/cron";
import { sendDigestsNow } from "@/server/entry";

/**
 * Vercel Cron calls this every hour to email the morning digests whose hour it is in their
 * person's time zone. Authorized by `cronAuthorized` (`Authorization: Bearer $CRON_SECRET`). Without email set up it sends nothing.
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request)) return cronUnauthorized();
  if (!emailConfig()) return Response.json({ skipped: "Email is not set up: set RESEND_API_KEY and PHEAN_EMAIL_FROM." });
  return Response.json(await sendDigestsNow());
}

import { cronAuthorized, cronUnauthorized } from "@/server/cron";
import { dispatchAgentEmailsNow, dispatchPushesNow, dispatchWebhooksNow } from "@/server/entry";

/**
 * The safety net behind the after-commit kick: Vercel Cron calls this every minute to send
 * retries whose backoff has passed and anything a kick missed, and to prune old deliveries. Agent emails
 * and Decision notifications ride the same sweep.
 * Vercel sends `Authorization: Bearer $CRON_SECRET`, checked by `cronAuthorized`.
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request)) return cronUnauthorized();

  const report = await dispatchWebhooksNow();
  const email = await dispatchAgentEmailsNow();
  const push = await dispatchPushesNow();
  return Response.json({ ...report, email, push });
}

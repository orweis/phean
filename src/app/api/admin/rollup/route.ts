import { cronAuthorized, cronUnauthorized } from "@/server/cron";
import { rollUpUsageNow } from "@/server/entry";

/**
 * Runs the backoffice's usage rollup on demand (the pipelines tick runs it hourly): it rolls the event log up into `usage_daily`, the per-day counts
 * the backoffice reads, from the last day it finished through yesterday (today is read live).
 * Authorized by `cronAuthorized`, like the other cron routes.
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request)) return cronUnauthorized();
  return Response.json(await rollUpUsageNow());
}

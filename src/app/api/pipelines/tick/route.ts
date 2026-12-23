import { cronAuthorized, cronUnauthorized } from "@/server/cron";
import { clearDeletedWorkspaceFilesNow, purgeExpiredMessagesNow, rollUpUsageIfDue, sweepPipelinesNow, sweepQueuesNow } from "@/server/entry";

/**
 * Vercel Cron calls this every minute: it applies pipelines' time limits (a person stop's reminder
 * half way, its default at the limit; an agent stop that ran out of time fails) and starts the runs
 * schedules call for. It looks at every running Smart Queue too, to ask its orchestrator for a plan
 * and wake its workers. Once an hour it also rolls usage up for the backoffice (`rollUpUsageIfDue`). It also retries deleting deleted workspaces' files from the blob store, and deletes agent messages past their workspace's retention. Authorized by `cronAuthorized` (`Authorization: Bearer $CRON_SECRET`).
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request)) return cronUnauthorized();
  const sweep = await sweepPipelinesNow();
  const queues = await sweepQueuesNow();
  const rollup = await rollUpUsageIfDue();
  const deletedWorkspaceFiles = await clearDeletedWorkspaceFilesNow();
  const expiredMessages = await purgeExpiredMessagesNow();
  return Response.json({ ...sweep, queues, rollup, deletedWorkspaceFiles, expiredMessages });
}

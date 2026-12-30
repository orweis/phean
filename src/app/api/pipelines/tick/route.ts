import { cronAuthorized, cronUnauthorized } from "@/server/cron";
import { clearDeletedWorkspaceFilesNow, purgeExpiredMessagesNow, rollUpUsageIfDue, sweepOpeningsNow, sweepPipelinesNow, sweepQueuesNow, sweepUsageReportsNow } from "@/server/entry";

/**
 * Vercel Cron calls this every minute: it applies pipelines' time limits (a person stop's reminder
 * half way, its default at the limit; an agent stop that ran out of time fails) and starts the runs
 * schedules call for. It looks at every running Smart Queue too, to ask its orchestrator for a plan
 * and wake its workers, and reminds agents whose usage report is overdue. For Openings it asks for availability that is due, and closes requests and rounds past their time. Once an hour it also rolls usage up for the backoffice (`rollUpUsageIfDue`). It also retries deleting deleted workspaces' files from the blob store, and deletes agent messages past their workspace's retention. Authorized by `cronAuthorized` (`Authorization: Bearer $CRON_SECRET`).
 */
export const maxDuration = 60;

/** Runs one part of the tick; a failure is logged and never stops the others. */
async function part<T>(name: string, run: () => Promise<T>, failed: string[]): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.error(`The tick's ${name} failed`, error);
    failed.push(name);
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  if (!cronAuthorized(request)) return cronUnauthorized();
  const failed: string[] = [];
  const sweep = await part("pipelines", sweepPipelinesNow, failed);
  const queues = await part("queues", sweepQueuesNow, failed);
  const usageReports = await part("usage reports", sweepUsageReportsNow, failed);
  const openings = await part("openings", sweepOpeningsNow, failed);
  const rollup = await part("rollup", rollUpUsageIfDue, failed);
  const deletedWorkspaceFiles = await part("workspace files", clearDeletedWorkspaceFilesNow, failed);
  const expiredMessages = await part("messages", purgeExpiredMessagesNow, failed);
  return Response.json({ ...sweep, queues, usageReports, openings, rollup, deletedWorkspaceFiles, expiredMessages, ...(failed.length && { failed }) }, { status: failed.length ? 500 : 200 });
}

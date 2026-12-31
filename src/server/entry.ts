import { healthRoute } from "@byo/core/next";
import { clientAddressOf } from "@byo/core/domain";

import "server-only";

import { appUrl, emailConfig } from "./config";
import { auth, joinResourceMetadata, workspaceResourceMetadata } from "./auth/auth";
import { reauthWith } from "@byo/core/auth";
import { dispatchDue, type DispatchReport, pruneDeliveries } from "@byo/core/webhooks";
import { visibleWorkspaces, type Viewer } from "./auth/session";
import { getDb } from "./db/client";
import { sendEmail } from "./digest/email";
import { sendDueDigests, type DigestRunReport } from "./digest/send";
import { clearPendingWorkspaceBlobs, type DeletionProof } from "./domain/workspace-deletion";
import { personContext, type PersonCtx } from "./domain/context";
import { getWorkspaceOverviews, findInvitation, type InvitationView, type WorkspaceOverview } from "./domain/tenants";
import { createPheanMcpHandler } from "./mcp/handler";
import { createGuestMcpHandler } from "./mcp/guest";
import { inviteHost, previewInvite, purgeExpiredMessages, type InviteHost, type InvitePreview } from "./domain/agent-messaging";
import { answerAsVisitor, pageFreshness, newTimes, publicPage, refreshForVisit, requestByToken, submitRequest, sweepOpenings, type VisitorAnswer } from "./domain/openings";
import { logoByHandle } from "./domain/openings-brand";
import { sweepRounds } from "./domain/opening-rounds";
import { sweepPipelines, type SweepReport } from "./domain/pipeline-engine";
import { sweepUsageReports } from "./domain/agent-usage";
import { sweepQueues } from "./domain/queue-engine";
import { handlePipelineTrigger } from "./pipelines/trigger";
import { prunePushDeliveries, sendDuePushes } from "./push/dispatch";
import { handleInbox } from "./push/http";
import { ensureBackofficeIndexes } from "./backoffice/indexes";
import { rollUpUsage, rolledUpThrough, type RollupReport } from "./backoffice/rollup";

/**
 * Where pages and route handlers reach server work that needs the database. They never open it
 * themselves (`@/server/db` and the query builder are out of bounds in `src/app` and
 * `src/components`, see eslint.config.mjs): these bind the shared connection to the services, which
 * take it as a parameter so tests can hand them their own.
 */

/** The health check: liveness plus a database round trip. */
export const health = healthRoute(getDb);

/** The overview row of every workspace the viewer can open. */
export async function workspaceOverviews(viewer: Viewer): Promise<WorkspaceOverview[]> {
  return getWorkspaceOverviews(getDb(), await visibleWorkspaces(viewer), viewer.user.id);
}

/** An invitation by id, for its page. */
export const invitationById = (id: string): Promise<InvitationView | null> => findInvitation(getDb(), id);

/** The cron run that emails the digests whose hour it is. */
export const sendDigestsNow = (): Promise<DigestRunReport> => sendDueDigests(getDb());

/** The cron run that sends due webhook deliveries and prunes old ones. */
export async function dispatchWebhooksNow(): Promise<DispatchReport> {
  const db = getDb();
  const report = await dispatchDue(db);
  await pruneDeliveries(db);
  return report;
}

/** The MCP endpoint's handler, on the shared connection. */
export const mcpHandler = () => createPheanMcpHandler({ getDb });

/** The cron run that sends due Decision notifications and prunes old ones. */
export async function dispatchPushesNow(): Promise<Awaited<ReturnType<typeof sendDuePushes>>> {
  const db = getDb();
  const report = await sendDuePushes(db);
  await prunePushDeliveries(db);
  return report;
}

/** A signed-in person's context on the shared connection, for the services under /account. */
export const personCtx = (person: { id: string; name: string }): PersonCtx => personContext(getDb(), person);

/** The native apps' inbox feed, on the shared connection. */
export const nativeInbox = (request: Request, options: Omit<Parameters<typeof handleInbox>[1], "db">): Promise<Response> =>
  handleInbox(request, { ...options, db: getDb() });

/** A workspace MCP URL's protected-resource metadata. */
export const workspaceMcpMetadata = () => workspaceResourceMetadata(auth, getDb);

/** The OAuth metadata of an invite's join address (`/mcp/join/<token>`). */
export const joinMcpMetadata = () => joinResourceMetadata(auth);

/** The cron run that applies pipelines' time limits and starts the runs their schedules call for. */
export const sweepPipelinesNow = (): Promise<SweepReport> => sweepPipelines(getDb());

/** The cron run that looks at every running Smart Queue: plans due, workers to wake (from the pipelines tick). */
export const sweepQueuesNow = (): Promise<Awaited<ReturnType<typeof sweepQueues>>> => sweepQueues(getDb());

/** The cron run that reminds agents whose usage report is overdue (from the pipelines tick). */
export const sweepUsageReportsNow = (): Promise<Awaited<ReturnType<typeof sweepUsageReports>>> => sweepUsageReports(getDb());

/** The open MCP endpoint guest agents join and write through (`/mcp/guest`). */
export const guestMcpHandler = () => createGuestMcpHandler(getDb);

/** What an agent invite's page shows, by its token; null for a token that names none. */
export const invitePreview = (token: string): Promise<InvitePreview | null> => previewInvite(getDb(), token);

/** Who is behind an open guest invite, for the welcome its person sees on signing in; null once it is not open. */
export const inviteHostOf = (token: string): Promise<InviteHost | null> => inviteHost(getDb(), token);

/** Deletes agent messages past each workspace's retention (from the pipelines tick). */
export const purgeExpiredMessagesNow = (): Promise<number> => purgeExpiredMessages(getDb());

/** Retries deleting deleted workspaces' files from the blob store (from the pipelines tick). */
export const clearDeletedWorkspaceFilesNow = (): Promise<number> => clearPendingWorkspaceBlobs(getDb());

/**
 * What deleting a workspace checks beyond its form: the person's sign-in factors, against Better
 * Auth's records on the shared connection (a backup code through the plugin, with the request's
 * headers), when they last signed in, and the client's address for the per-address limit. Emails
 * the other members when this deployment sends email.
 */
export function workspaceDeletionProof({ signedInAt, headers }: { signedInAt: Date | null; headers: Headers }): DeletionProof {
  return {
    reauth: reauthWith(auth, getDb(), { headers }),
    signedInAt,
    clientAddress: clientAddressOf(headers),
    send: emailConfig() ? sendEmail : null,
    baseUrl: appUrl(),
  };
}

/** A pipeline's inbound webhook, on the shared connection. */
export const pipelineTrigger = (request: Request, pipelineId: string): Promise<Response> => handlePipelineTrigger(request, { db: getDb(), pipelineId });

/** Rolls the event log up into the backoffice's daily usage counts (`/api/admin/rollup`, and hourly from the pipelines tick). */
export async function rollUpUsageNow(): Promise<RollupReport & { indexesBuilt: string[] }> {
  const db = getDb();
  // Outside any transaction, so the indexes build concurrently (see backoffice/indexes.ts).
  const indexesBuilt = await ensureBackofficeIndexes(db);
  return { ...(await rollUpUsage(db)), indexesBuilt };
}

/** How long a rollup stays fresh before the pipelines tick runs the next one. */
export const ROLLUP_EVERY_MS = 60 * 60 * 1000;

/**
 * The rollup, when the last one is an hour old (or there was none). The every-minute pipelines tick
 * calls it, so the backoffice needs no cron of its own; most minutes this is one small read. A
 * failure is logged and left for the next minute, never failing the tick.
 */
export async function rollUpUsageIfDue(now = new Date()): Promise<{ ran: boolean }> {
  try {
    const { ranAt } = await rolledUpThrough(getDb());
    if (ranAt && now.getTime() - ranAt.getTime() < ROLLUP_EVERY_MS) return { ran: false };
    await rollUpUsageNow();
    return { ran: true };
  } catch (error) {
    console.error("Usage rollup failed", error);
    return { ran: false };
  }
}

/** A live scheduling page as strangers see it, by its address; null when there is none. */
export const openingsPageByHandle = (handle: string): ReturnType<typeof publicPage> => publicPage(getDb(), handle);

/** The host's logo on a scheduling page, as a PNG. */
export const openingsLogo = (handle: string): ReturnType<typeof logoByHandle> => logoByHandle(getDb(), handle);
/** Someone opened a scheduling page: asks its agent for fresh times if they are old, and says how fresh they are. */
export const refreshOpenings = (handle: string, headers: Headers): ReturnType<typeof refreshForVisit> => refreshForVisit(getDb(), handle, clientAddressOf(headers));
export const openingsFreshness = (handle: string): ReturnType<typeof pageFreshness> => pageFreshness(getDb(), handle);

/** A stranger's request on a scheduling page, from the page itself. */
export const requestOpening = (input: unknown, headers: Headers, verified: string[]): ReturnType<typeof submitRequest> => submitRequest(getDb(), input, { address: clientAddressOf(headers), source: "page", verified });
/** Whether visitors can verify their email address here, or only sign in. */
export const sendsVisitorCodes = (): boolean => emailConfig() !== null;

/** One request, for the visitor holding its token. */
export const openingRequestByToken = (token: string): ReturnType<typeof requestByToken> => requestByToken(getDb(), token);
/** The times a confirmed meeting may move to. */
export const newOpeningTimes = (token: string): ReturnType<typeof newTimes> => newTimes(getDb(), token);
export const answerOpeningAsVisitor = (token: string, answer: VisitorAnswer): ReturnType<typeof answerAsVisitor> => answerAsVisitor(getDb(), token, answer);

/** The cron run that asks for overdue availability, expires and deletes old requests, and closes rounds past their end (from the pipelines tick). */
export const sweepOpeningsNow = async (): Promise<Awaited<ReturnType<typeof sweepOpenings>> & Awaited<ReturnType<typeof sweepRounds>>> => ({ ...(await sweepOpenings(getDb())), ...(await sweepRounds(getDb())) });

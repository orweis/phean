import { createTenantDeletion, DeleteTenantInput, type DeletionProof as FrameworkProof, type TenantDeletionOptions, type TenantTable } from "@byo/core/domain";
import { and, count, eq, ne, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { z } from "zod";

import type { DeletionCounts } from "@/lib/workspace-deletion";

import {
  openingsAgents,
  openingsBrands,
  openingsPages,
  openingsRequests,
  openingsRoundParties,
  openingsRounds,
  agentGuests,
  agentInvites,
  agentMessages,
  agents,
  backofficeAudit,
  commsAccounts,
  commsLinks,
  conversations,
  digestSubscriptions,
  documents,
  goals,
  member,
  memories,
  messages,
  pipelineRunStops,
  pipelineRuns,
  pipelines,
  pipelineTriggers,
  pipelineVersions,
  pushDeliveries,
  pushMutes,
  queueItems,
  queueLessons,
  queueMessages,
  queueRecords,
  queueEdits,
  queuePasses,
  queues,
  queueWorkers,
  tasks,
  toolCallsDaily,
  usageDaily,
  usagePlans,
  usageReporters,
  usageReports,
  webhooks,
  workspaceDeletions,
  workspaceSettings,
} from "../db/schema";
import type { SendEmail } from "../digest/email";
import { renderWorkspaceDeletedEmail } from "../digest/workspace-deleted";
import { inTenant, type Ctx } from "./context";
import { assertCan } from "./policy";
import { Empty } from "./schemas";
import { service } from "./service";

export {
  type BlobStoreFor,
  clearPendingTenantBlobs as clearPendingWorkspaceBlobs,
  clearTenantBlobs as clearWorkspaceBlobs,
  DELETE_ATTEMPTS_PER_ADDRESS,
  type Reauth,
} from "@byo/core/domain";

/**
 * Phean's own tables that hold a workspace's rows, by the column that names the workspace, in the
 * order the deletion empties them: what refers to a row goes before the row. The framework adds its
 * own (agents, events, webhooks, members and so on) around these. A new tenant table must be added
 * here; `tests/workspace-deletion.test.ts` reads the schema and fails for one that is in neither
 * list nor in `KEPT_AFTER_DELETION`.
 */
export const WORKSPACE_TABLES: readonly TenantTable[] = [
  { table: pushDeliveries, column: pushDeliveries.tenantId },
  { table: usageReports, column: usageReports.tenantId },
  { table: usagePlans, column: usagePlans.tenantId },
  { table: usageReporters, column: usageReporters.tenantId },
  { table: queueEdits, column: queueEdits.tenantId },
  { table: queueLessons, column: queueLessons.tenantId },
  { table: queueRecords, column: queueRecords.tenantId },
  { table: queueMessages, column: queueMessages.tenantId },
  { table: queuePasses, column: queuePasses.tenantId },
  { table: queueItems, column: queueItems.tenantId },
  { table: queueWorkers, column: queueWorkers.tenantId },
  { table: queues, column: queues.tenantId },
  { table: pipelineRunStops, column: pipelineRunStops.tenantId },
  { table: pipelineRuns, column: pipelineRuns.tenantId },
  { table: pipelineTriggers, column: pipelineTriggers.tenantId },
  { table: pipelineVersions, column: pipelineVersions.tenantId },
  { table: pipelines, column: pipelines.tenantId },
  { table: openingsAgents, column: openingsAgents.tenantId },
  { table: openingsBrands, column: openingsBrands.tenantId },
  { table: openingsRequests, column: openingsRequests.tenantId },
  { table: openingsPages, column: openingsPages.tenantId },
  { table: openingsRoundParties, column: openingsRoundParties.tenantId },
  { table: openingsRounds, column: openingsRounds.tenantId },
  { table: agentMessages, column: agentMessages.tenantId },
  { table: agentGuests, column: agentGuests.tenantId },
  { table: agentInvites, column: agentInvites.tenantId },
  { table: commsLinks, column: commsLinks.tenantId },
  { table: messages, column: messages.tenantId },
  { table: conversations, column: conversations.tenantId },
  { table: commsAccounts, column: commsAccounts.tenantId },
  { table: memories, column: memories.tenantId },
  { table: documents, column: documents.tenantId },
  { table: tasks, column: tasks.tenantId },
  { table: goals, column: goals.tenantId },
  { table: pushMutes, column: pushMutes.tenantId },
  { table: digestSubscriptions, column: digestSubscriptions.tenantId },
  { table: workspaceSettings, column: workspaceSettings.tenantId },
  { table: usageDaily, column: usageDaily.tenantId },
  { table: toolCallsDaily, column: toolCallsDaily.tenantId },
];

/**
 * Phean's own records about a workspace, which outlive it on purpose and hold no customer content:
 * the backoffice's audit trail and the deletion record itself.
 */
export const KEPT_AFTER_DELETION: readonly PgTable[] = [backofficeAudit, workspaceDeletions];

/** How many of each thing the workspace holds: the Danger zone's list, and the deletion record's. */
async function countWorkspace(ctx: Ctx): Promise<DeletionCounts> {
  const tally = async (table: PgTable & { tenantId: PgColumn }, where?: ReturnType<typeof eq>) => {
    const [row] = await ctx.db
      .select({ n: count() })
      .from(table)
      .where(and(inTenant(ctx, table), where));
    return row?.n ?? 0;
  };
  const [decisionRow] = await ctx.db
    .select({ n: sql<number>`coalesce(sum(jsonb_array_length(${tasks.inputAnswers}) + (${tasks.inputRequest} is not null)::int), 0)`.mapWith(Number) })
    .from(tasks)
    .where(inTenant(ctx, tasks));
  const [memberRow] = await ctx.db.select({ n: count() }).from(member).where(eq(member.organizationId, ctx.tenant.id));
  const [taskCount, goalCount, documentCount, memoryCount, agentCount, pipelineCount, webhookCount] = await Promise.all([
    tally(tasks),
    tally(goals),
    tally(documents),
    tally(memories),
    // The pipelines agent is Phean's own and never listed, so it is not counted either.
    tally(agents, ne(agents.authKind, "system")),
    tally(pipelines),
    tally(webhooks),
  ]);
  return {
    tasks: taskCount,
    goals: goalCount,
    decisions: decisionRow?.n ?? 0,
    documents: documentCount,
    memories: memoryCount,
    agents: agentCount,
    pipelines: pipelineCount,
    webhooks: webhookCount,
    members: memberRow?.n ?? 0,
  };
}

/** What only the adapter knows, never the form: the person's proof, and how to email the others. */
export interface DeletionProof extends FrameworkProof {
  /** Emails the other members, when this deployment sends email. */
  send?: SendEmail | null;
  baseUrl?: string;
}

const deletion = (onDeleted?: TenantDeletionOptions["onDeleted"]) =>
  // The matrix keeps `workspace:delete` for the owner; the framework refuses every agent besides.
  createTenantDeletion({ action: "workspace:delete", tables: WORKSPACE_TABLES, counts: async (ctx) => ({ ...(await countWorkspace(ctx)) }), onDeleted });

/** What deleting the workspace would delete, for its owner's Danger zone. */
export const workspaceInventory = service(Empty, async (ctx): Promise<DeletionCounts> => {
  assertCan(ctx, "workspace:delete");
  return countWorkspace(ctx);
});

/**
 * Deletes a workspace and everything in it, for good: the framework's deletion (only its owner, with
 * the name typed and their sign-in proven again, in one transaction, recorded in
 * `workspace_deletions`), over Phean's tables. After commit, the other members are emailed.
 */
export const deleteWorkspace = Object.assign(
  (ctx: Ctx, input: z.input<typeof DeleteTenantInput>, { send, baseUrl = "", ...proof }: DeletionProof) =>
    deletion(async (deleted, others) => {
      if (!send) return;
      for (const other of others) {
        const email = renderWorkspaceDeletedEmail({ to: other.email, workspace: deleted.name, deletedBy: ctx.actor.name, baseUrl });
        // Best effort: the workspace is gone whether or not the mail goes out.
        await send(email).catch((error: unknown) => console.error("Could not email a member about a deleted workspace", error));
      }
    }).deleteTenant(ctx, input, proof),
  { schema: DeleteTenantInput },
);

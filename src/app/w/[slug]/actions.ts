"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import type { ActionState } from "@/lib/action-state";
import { DEFAULT_COMMS_PROMPT } from "@/lib/comms";
import { GOAL_STATUS_META, QUEUE_STATUS_META } from "@/lib/domain";
import { formatLongDay } from "@/lib/format";
import { LAST_WORKSPACE_COOKIE } from "@/lib/last-workspace";
import { engineLabel } from "@/lib/message-classifier";
import { routes } from "@/lib/routes";
import { DELETED_NOTICE_COOKIE, DELETED_NOTICE_MAX_AGE } from "@/lib/workspace-deletion";
import { attempt, tenantAction } from "@/server/actions";
import { queueAnalyticsSignal } from "@/server/auth/analytics";
import { saveUsageReporting } from "@/server/domain/agent-usage";
import { getSession, requireWorkspace } from "@/server/auth/session";
import { appUrl } from "@/server/config";
import { workspaceDeletionProof } from "@/server/entry";
import { deleteWorkspace } from "@/server/domain/workspace-deletion";
import { formToInput } from "@/server/forms";
import { cancelInvitation, inviteMember, removeMember } from "@/server/auth/workspaces";
import { archiveAgent, archiveRevokedAgents, createAgent, extendAgent, issueOwnKey, revokeAgent, unarchiveAgent } from "@/server/domain/agents";
import { decideCommsAccount, saveCommsPrompt, updateCommsAccount, updateConversation } from "@/server/domain/comms";
import {
  archiveGuest,
  archiveInvite,
  createInvite,
  removeMessagingTopic,
  reviewMessage,
  revokeGuest,
  revokeInvite,
  saveMessagingSettings,
  saveMessagingTopic,
  testClassifier,
} from "@/server/domain/agent-messaging";
import { callOffRound } from "@/server/domain/opening-rounds";
import { answerSchedulingRequest, createOpeningsPage, deleteOpeningsPage, reviewSchedulingRequest, updateOpeningsPage } from "@/server/domain/openings";
import { setOpeningsBrand } from "@/server/domain/openings-brand";
import { setSchedulingAgent } from "@/server/domain/scheduling-agent";
import { saveDigestSubscription, stopDigestSubscription } from "@/server/domain/digest";
import { attachDocument, deleteDocument, updateDocument } from "@/server/domain/documents";
import { createGoal, setGoalStatus, updateGoal } from "@/server/domain/goals";
import { forget, remember, updateMemory } from "@/server/domain/memory";
import { muteWorkspace, unmuteWorkspace } from "@/server/domain/notifications";
import {
  approvePipelineVersion,
  archivePipeline,
  cancelRun,
  definePipeline,
  pausePipeline,
  rejectPipelineVersion,
  rerunFrom,
  resendHandoff,
  resumePipeline,
  startRun,
  updatePipeline,
  updateRun,
} from "@/server/domain/pipelines";
import { messageOrchestrator, setLesson } from "@/server/domain/queue-records";
import {
  addQueueTask,
  addToQueue,
  changeQueueItem,
  defineQueue,
  removeFromQueue,
  removeQueueWorker,
  requestPlan,
  restoreQueueItem,
  saveQueueWorker,
  setQueueStatus,
  updateQueue,
} from "@/server/domain/queues";
import { configureWebhook, deleteWebhook, testWebhook } from "@/server/domain/webhooks";
import { saveWorkflow } from "@/server/domain/workflow";
import {
  addTask,
  answerInputFromPage,
  archiveDoneTasks,
  archiveTask,
  cancelHandOff,
  completeTask,
  handOffTaskByChoice,
  releaseTask,
  retractAnswer,
  snoozeRequest,
  takeTask,
  unarchiveTask,
  updateTask,
} from "@/server/domain/tasks";

// Messages
export const decideCommsAccountAction = tenantAction(decideCommsAccount, {
  success: (account) => (account.status === "active" ? `Allowed. ${account.agentName} can report ${account.handle} now.` : "Declined."),
});
export const updateCommsAccountAction = tenantAction(updateCommsAccount, {
  success: (account) => (account.status === "revoked" ? "Removed. The agent stops reporting it." : account.status === "paused" ? "Paused." : "Saved."),
});
export const saveCommsPromptAction = tenantAction(saveCommsPrompt, {
  success: (policy) => (policy.prompt === DEFAULT_COMMS_PROMPT ? `Back to the default filter (version ${policy.version}).` : `Saved as version ${policy.version}. Comms agents follow it from their next sweep.`),
});
export const updateConversationAction = tenantAction(updateConversation, { success: "Saved." });

// Goals
export const createGoalAction = tenantAction(createGoal, {
  redirectTo: (goal, ctx) => routes.goal(ctx.tenant.slug, goal.id),
});
export const updateGoalAction = tenantAction(updateGoal, { success: "Saved." });
export const setGoalStatusAction = tenantAction(setGoalStatus, {
  success: (goal) => `Goal is now ${GOAL_STATUS_META[goal.status].label.toLowerCase()}.`,
});

// Tasks
export const addTaskAction = tenantAction(addTask, {
  success: ({ created }) => (created.length ? "Task added." : "Already tracked from that source."),
});
export const updateTaskAction = tenantAction(updateTask, { success: "Saved." });
export const completeTaskAction = tenantAction(completeTask, { success: "Done." });
export const releaseTaskAction = tenantAction(releaseTask, { success: "Released." });
export const takeTaskAction = tenantAction(takeTask, { success: "It's yours." });
export const handOffTaskAction = tenantAction(handOffTaskByChoice, {
  success: "Handing off.",
  // Who it went to, for the form's `task_hand_off`: the kind of recipient, never who.
  data: (task) => ({ analytics: { to: task.delegateToAgentId ? "agent" : task.delegateToUserId ? "person" : "anyone" } }),
});
export const cancelHandOffAction = tenantAction(cancelHandOff, { success: "Handoff called off." });
export const archiveTaskAction = tenantAction(archiveTask, { success: "Archived." });
export const unarchiveTaskAction = tenantAction(unarchiveTask, { success: "Back on the board." });
export const archiveDoneTasksAction = tenantAction(archiveDoneTasks, {
  success: ({ archived }) => (archived ? `Archived ${archived === 1 ? "1 done task" : `${archived} done tasks`}.` : "Nothing done to archive."),
});
// `data.analytics` adds the server's params to the form's `decision_answer` (ActionForm).
export const answerInputAction = tenantAction(answerInputFromPage, { success: "Answered.", data: ({ firstAnswer }) => ({ analytics: { first_answer: firstAnswer } }) });
export const retractAnswerAction = tenantAction(retractAnswer, { success: "Answer taken back." });
export const snoozeRequestAction = tenantAction(snoozeRequest, { success: "Snoozed." });

// Pipelines
export const definePipelineAction = tenantAction(definePipeline, {
  redirectTo: ({ pipeline, run }, ctx) => (run ? routes.pipelineRun(ctx.tenant.slug, run.id) : routes.pipeline(ctx.tenant.slug, pipeline.id, { tab: "definition" })),
});
export const updatePipelineAction = tenantAction(updatePipeline, {
  success: ({ proposal, pipeline }) => (proposal ? `Proposed version ${proposal.number}.` : `Saved. New runs ride version ${pipeline.currentVersion}.`),
  data: ({ webhookSecret }) => (webhookSecret ? { webhookSecret } : {}),
});
export const approvePipelineVersionAction = tenantAction(approvePipelineVersion, { success: ({ pipeline }) => `Approved. New runs ride version ${pipeline.currentVersion}.` });
export const rejectPipelineVersionAction = tenantAction(rejectPipelineVersion, { success: (version) => `Rejected version ${version.number}.` });
export const pausePipelineAction = tenantAction(pausePipeline, { success: "Paused." });
export const resumePipelineAction = tenantAction(resumePipeline, { success: "Resumed." });
export const archivePipelineAction = tenantAction(archivePipeline, { success: "Archived." });
export const startRunAction = tenantAction(startRun, { redirectTo: ({ run }, ctx) => routes.pipelineRun(ctx.tenant.slug, run.id) });
export const cancelRunAction = tenantAction(cancelRun, { success: ({ run }) => `Cancelled run ${run.number}.` });
export const rerunFromAction = tenantAction(rerunFrom, { success: ({ run }) => `Run ${run.number} runs again.` });
export const updateRunAction = tenantAction(updateRun, { success: ({ run }) => (run.name ? `Renamed the run “${run.name}”.` : `Cleared run ${run.number}'s name.`) });
export const resendHandoffAction = tenantAction(resendHandoff, { success: ({ agentName }) => `Resent the handoff to ${agentName}.` });

// Usage
export const saveUsageReportingAction = tenantAction(saveUsageReporting, { success: ({ agent }) => (agent ? `Saved. ${agent} is told the next time it connects.` : "Saved. Agents are told the next time they connect.") });

// Queues
export const defineQueueAction = tenantAction(defineQueue, { redirectTo: (queue, ctx) => routes.queue(ctx.tenant.slug, queue.id, { view: "settings" }) });
export const updateQueueAction = tenantAction(updateQueue, { success: "Saved. The orchestrator plans by it from its next pass." });
export const setQueueStatusAction = tenantAction(setQueueStatus, { success: (queue) => `“${queue.name}” is now ${QUEUE_STATUS_META[queue.status].label.toLowerCase()}.` });
export const setLessonAction = tenantAction(setLesson, { success: "Saved." });
export const messageOrchestratorAction = tenantAction(messageOrchestrator, { success: "Sent." });

// Openings
export const setSchedulingAgentAction = tenantAction(setSchedulingAgent, { success: "Saved." });
export const createOpeningsPageAction = tenantAction(createOpeningsPage, { redirectTo: (page, ctx) => routes.openingsPage(ctx.tenant.slug, page.id) });
export const updateOpeningsPageAction = tenantAction(updateOpeningsPage, { success: "Saved." });
export const setOpeningsBrandAction = tenantAction(setOpeningsBrand, { success: "Saved." });
export const setOpeningsStatusAction = tenantAction(updateOpeningsPage, { success: (page) => (page.status === "live" ? "Live." : "Paused.") });
export const deleteOpeningsPageAction = tenantAction(deleteOpeningsPage, { redirectTo: (_page, ctx) => routes.openings(ctx.tenant.slug) });
export const answerSchedulingRequestAction = tenantAction(answerSchedulingRequest, { success: "Answered." });
export const reviewSchedulingRequestAction = tenantAction(reviewSchedulingRequest, { success: ({ state }) => (state === "declined" ? "Turned down." : "Passed to the scheduling agent.") });
export const callOffRoundAction = tenantAction(callOffRound, { success: "Called off." });

export const saveQueueWorkerAction = tenantAction(saveQueueWorker, { success: "Saved." });
export const removeQueueWorkerAction = tenantAction(removeQueueWorker, { success: "Taken off the queue." });
export const addQueueTaskAction = tenantAction(addQueueTask, { success: "On the queue." });
export const addToQueueAction = tenantAction(addToQueue, { success: ({ added }) => (added ? "On the queue." : "Already on the queue.") });
export const changeQueueItemAction = tenantAction(changeQueueItem, { success: "Saved." });
export const removeFromQueueAction = tenantAction(removeFromQueue, { success: "Taken off the queue." });
export const restoreQueueItemAction = tenantAction(restoreQueueItem, { success: "Back on the queue." });
export const requestPlanAction = tenantAction(requestPlan, { success: "Asked the orchestrator for a fresh plan." });

// Memory
export const rememberAction = tenantAction(remember, { success: "Saved to memory." });
export const forgetAction = tenantAction(forget, { success: "Forgotten." });
export const updateMemoryAction = tenantAction(updateMemory, { success: "Saved." });

// Documents
export const createDocumentAction = tenantAction(attachDocument, {
  redirectTo: (document, ctx) => routes.document(ctx.tenant.slug, document.id, "edit"),
});
export const updateDocumentAction = tenantAction(updateDocument, {
  redirectTo: (document, ctx) => routes.document(ctx.tenant.slug, document.id),
  replace: true,
});
export const deleteDocumentAction = tenantAction(deleteDocument, { redirectTo: (_result, ctx) => routes.documents(ctx.tenant.slug) });

// Agents
export const createAgentAction = tenantAction(createAgent, {
  data: ({ agent, token }) => ({ token, agentName: agent.name }),
});
export const issueOwnKeyAction = tenantAction(issueOwnKey, {
  data: ({ agent, token }) => ({ token, agentName: agent.name }),
});
export const extendAgentAction = tenantAction(extendAgent, {
  success: (agent) => `Extended ${agent.name}. Its access ends ${formatLongDay(agent.accessExpiresAt!)}.`,
});
export const revokeAgentAction = tenantAction(revokeAgent, {
  success: (agent) => `Revoked ${agent.name}.`,
});
export const archiveAgentAction = tenantAction(archiveAgent, { success: "Archived." });
export const unarchiveAgentAction = tenantAction(unarchiveAgent, { success: "Back on the list." });
export const archiveRevokedAgentsAction = tenantAction(archiveRevokedAgents, {
  success: ({ archived }) => (archived ? `Archived ${archived === 1 ? "1 revoked agent" : `${archived} revoked agents`}.` : "No revoked agents to archive."),
});
export const deleteWebhookAction = tenantAction(deleteWebhook, { success: "Webhook removed." });
export const configureWebhookAction = tenantAction(configureWebhook, {
  success: ({ created, webhook }) =>
    webhook.missingHeaderNames.length
      ? `Saved. Deliveries still wait for ${webhook.missingHeaderNames.join(", ")}.`
      : created
        ? "Webhook added."
        : "Webhook saved. Anything that waited is on its way.",
  // A secret Phean made is shown exactly once; the analytics params say only what kind of save it was.
  data: ({ secret, created, webhook }) => ({ ...(secret && { webhookSecret: secret }), analytics: { is_new: created, header_count: webhook.headerNames.length } }),
});
export const testWebhookAction = tenantAction(testWebhook, {
  success: (result) => (result.ok ? `It answered ${result.status} in ${result.latencyMs} ms.` : `It failed: ${result.error ?? `HTTP ${result.status}`}.`),
});

// Settings
export const saveWorkflowAction = tenantAction(saveWorkflow, { success: "Saved the board's stages." });

// Members
export const inviteMemberAction = tenantAction(inviteMember, {
  data: ({ id, email, role }) => ({ invitationId: id, email, role }),
});
export const cancelInvitationAction = tenantAction(cancelInvitation, { success: "Invitation cancelled." });
export const removeMemberAction = tenantAction(removeMember, { success: "Member removed." });

export const saveDigestAction = tenantAction(saveDigestSubscription);

// Decision notifications
export const muteWorkspaceAction = tenantAction(muteWorkspace);
export const unmuteWorkspaceAction = tenantAction(unmuteWorkspace);
export const stopDigestAction = tenantAction(stopDigestSubscription);

// Agent messaging: invites, guests, held messages, the rules
export const createInviteAction = tenantAction(createInvite, {
  // The token is shown once, as the invite's link; the page makes it absolute on the origin in use.
  data: ({ path, invite, agentNames }) => ({
    path,
    label: invite.label,
    agentNames: agentNames.join("\n"),
    expiresAt: invite.expiresAt.toISOString(),
    agentsCount: String(invite.agentIds.length),
    topicsCount: String(invite.topics.length),
    anyTopic: String(invite.topics.includes("*")),
  }),
});
export const archiveInviteAction = tenantAction(archiveInvite);
export const archiveGuestAction = tenantAction(archiveGuest);
export const revokeInviteAction = tenantAction(revokeInvite, { success: (invite) => `Called off the invite for ${invite.label}.` });
export const revokeGuestAction = tenantAction(revokeGuest, { success: (guest) => `Revoked ${guest.name}.` });
export const reviewMessageAction = tenantAction(reviewMessage, {
  success: (message) => (message.state === "sent" ? `Released the message to ${message.toName}.` : `Rejected the message from ${message.fromName}.`),
});
export const saveMessagingSettingsAction = tenantAction(saveMessagingSettings, { success: "Saved." });
export const saveMessagingTopicAction = tenantAction(saveMessagingTopic, { success: "Topic saved." });
export const removeMessagingTopicAction = tenantAction(removeMessagingTopic, { success: "Topic removed." });
export const testClassifierAction = tenantAction(testClassifier, {
  data: (reading) => ({ verdict: reading.verdict, topic: reading.topic ?? "", reason: reading.reason, risks: reading.risks.map((risk) => risk.category).join(","), score: String(reading.score), engine: engineLabel(reading) }),
});

// The workspace itself
/**
 * Deletes the workspace, for good. Not a `tenantAction`: the service also needs what only the
 * request knows (when this session signed in, and Better Auth's records to check the password and
 * code against). Afterwards the person lands on their workspaces with a notice, and the browser
 * forgets this workspace as the one to reopen.
 */
export async function deleteWorkspaceAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const slug = String(formData.get("workspace") ?? "");
  const { ctx } = await requireWorkspace(slug);
  const signedIn = await getSession();
  if (!signedIn) redirect(routes.signIn());
  const signedInAt = signedIn.session.signedInAt ? new Date(signedIn.session.signedInAt) : null;
  const proof = workspaceDeletionProof({ signedInAt, headers: await headers() });
  const result = await attempt(() => deleteWorkspace(ctx, formToInput(formData, deleteWorkspace.schema) as Parameters<typeof deleteWorkspace>[1], proof));
  if (!result.ok) return result.state;

  const jar = await cookies();
  if (jar.get(LAST_WORKSPACE_COOKIE)?.value === slug) jar.delete(LAST_WORKSPACE_COOKIE);
  jar.set(DELETED_NOTICE_COOKIE, result.value.name, {
    path: routes.workspaces(),
    maxAge: DELETED_NOTICE_MAX_AGE,
    sameSite: "lax",
    httpOnly: false,
    secure: appUrl().startsWith("https:"),
  });
  await queueAnalyticsSignal({ event: "workspace_delete" });
  revalidatePath("/", "layout");
  redirect(routes.workspaces());
}

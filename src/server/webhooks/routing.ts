import type { RoutedEvent } from "@byo/core/webhooks";

import type { WebhookTopic } from "@/lib/domain";

/*
 * Which of Phean's events reach which agents, and why. The rules themselves (watches, topics, scope,
 * sub-agents, the outbox, signing and sending) are the framework's, in `@byo/core/webhooks`; this is
 * what `src/byo.ts` tells it about Phean's events.
 */

/**
 * Human decisions an agent waits on: an answer to its question (or the answer taken back, which
 * reopens the question), and a goal approved or closed.
 */
const DECISION_ACTIONS = new Set(["task.input_answered", "task.input_retracted", "goal.approved", "goal.reactivated", "goal.achieved", "goal.abandoned"]);

/** Events about an agent's own question, delivered to it whatever it watches. */
const ANSWER_ACTIONS = new Set(["task.input_answered", "task.input_retracted"]);

/**
 * A task being handed to an agent by name, delivered to it whatever it watches: the handoff, and a
 * pipeline's resend of one no one picked up (`task.handoff_retried`, with `retry`, `retryCount` and
 * `reason` in its data).
 */
const HANDOFF_ACTIONS = new Set(["task.handed_off", "task.handoff_retried"]);

/**
 * What a person decided about a comms agent's own accounts, and changes to the filter prompt it
 * judges by: delivered to that agent (`your_comms_account`) whatever it subscribes to. Event data
 * names the account's agent (`agentId`), or every comms agent for a prompt change (`agentIds`).
 */
const COMMS_AGENT_ACTIONS = new Set(["comms.account_approved", "comms.account_declined", "comms.account_updated", "comms.account_removed", "comms.policy_updated"]);

/**
 * A message to an agent, from another agent or a guest (or a guest's message a person released):
 * delivered to its recipient (`messaged_you`) whatever it subscribes to, like a handoff. The data
 * names the recipient (`toAgentId`) and never carries the text, which the agent reads from its inbox.
 */
const MESSAGE_ACTIONS = new Set(["agent_message.sent"]);

/**
 * A Smart Queue waking one of its agents: its orchestrator when the plan needs it (`plan_queue`), a
 * worker when there is work for it (`queue_work`). And an agent whose usage report is overdue
 * (`report_usage`). And Openings: a page whose availability is due (`refresh_openings`), a meeting
 * request to answer (`scheduling_request`), a round that needs its party (`scheduling_round`). Delivered to `toAgentId` whatever it subscribes to.
 */
const WAKES = new Map([
  ["queue.plan_requested", "plan_queue"],
  ["queue.work_ready", "queue_work"],
  ["usage.report_due", "report_usage"],
  ["openings.refresh_due", "refresh_openings"],
  ["openings.requested", "scheduling_request"],
  ["openings.request_changed", "scheduling_request"],
  ["openings.request_held", "scheduling_request"],
  ["openings.round_started", "scheduling_round"],
  ["openings.round_moved", "scheduling_round"],
  ["openings.round_ended", "scheduling_round"],
]);

/** Which topics an event belongs to; an agent gets it if its webhook subscribes to any of them. */
export function topicsOf(action: string): WebhookTopic[] {
  const topics: WebhookTopic[] = [];
  if (DECISION_ACTIONS.has(action)) topics.push("decisions");
  if (action.startsWith("task.")) topics.push("tasks");
  if (action.startsWith("goal.")) topics.push("goals");
  if (action.startsWith("memory.")) topics.push("memory");
  // Documents hang off tasks and goals, so they travel with those topics.
  if (action.startsWith("document.")) topics.push("tasks", "goals");
  if (action.startsWith("pipeline.")) topics.push("pipelines");
  // A run and its stops are about the run's task (`taskId`), so its watchers hear them under tasks too.
  if (action.startsWith("pipeline.run_") || action.startsWith("pipeline.stop_")) topics.push("tasks");
  // Accounts and the filter prompt only: reported messages travel to no one, since an account may be private.
  if (COMMS_AGENT_ACTIONS.has(action)) topics.push("comms");
  return topics;
}

const idIn = (data: Record<string, unknown>, key: string) => (typeof data[key] === "string" ? (data[key] as string) : null);

/**
 * What an event concerns beyond its own entity, each with the reason a watcher of it hears the event:
 * the goal it is filed under (or its parent goal, for a sub-goal), and the task a memory is about.
 */
export function related(event: RoutedEvent): { type: "goal" | "task"; id: string; reason: string }[] {
  const keys: { type: "goal" | "task"; id: string; reason: string }[] = [];
  const goalId = idIn(event.data, "goalId") ?? idIn(event.data, "parentGoalId");
  if (goalId && !(event.entityType === "goal" && event.entityId === goalId)) keys.push({ type: "goal", id: goalId, reason: "in_watched_goal" });
  const taskId = idIn(event.data, "taskId");
  if (taskId && event.entityType !== "task") keys.push({ type: "task", id: taskId, reason: "about_watched_task" });
  return keys;
}

/** Why an agent hears an event that names it, whatever it watches: an answer to its question, or a decision about its comms account. */
export function direct(event: RoutedEvent, agentId: string, inTopics: boolean): string[] {
  if (inTopics && ANSWER_ACTIONS.has(event.action) && event.data.agentId === agentId) return ["asked_by_you"];
  const named = event.data.agentId === agentId || (Array.isArray(event.data.agentIds) && event.data.agentIds.includes(agentId));
  return named && COMMS_AGENT_ACTIONS.has(event.action) ? ["your_comms_account"] : [];
}

const withReason = (actions: Iterable<string>, reason: string) => Object.fromEntries([...actions].map((action) => [action, reason]));

/** Events sent to one agent by name (`toAgentId`), whatever it subscribes to, with the reason it hears each. */
export const ADDRESSED: Readonly<Record<string, string>> = {
  ...withReason(HANDOFF_ACTIONS, "handed_to_you"),
  ...withReason(MESSAGE_ACTIONS, "messaged_you"),
  ...Object.fromEntries(WAKES),
};

/** What a Claude Code routine is told about an event beyond its summary. A resent handoff says why, and how to stop it. */
export function routineNote({ data, reasons }: { data: Record<string, unknown>; reasons: readonly string[] }): { mark?: string; advice: string } {
  const read = "Read it with collect_answers and get_task.";
  if (data.retry !== true) return { advice: read };
  return {
    mark: `RETRY ${typeof data.retryCount === "number" ? data.retryCount : "?"}${typeof data.reason === "string" && data.reason ? ` (${data.reason})` : ""}: `,
    // For the agent the handoff waits on, not for those who only follow the task.
    advice: reasons.includes("handed_to_you") ? "This resends a handoff you have not picked up yet: claim_task it to pick it up, and Phean stops resending." : read,
  };
}

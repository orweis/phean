import { pluralize } from "./format";

/** Every action written to the activity log, with the phrase used when several are grouped. */
const ACTION_BATCH_PHRASES = {
  "goal.proposed": ["proposed", "project"],
  "goal.created": ["created", "project"],
  "goal.updated": ["updated", "project"],
  "goal.approved": ["approved", "project"],
  "goal.reactivated": ["reactivated", "project"],
  "goal.achieved": ["completed", "project"],
  "goal.abandoned": ["abandoned", "project"],
  "task.captured": ["captured", "task"],
  "task.updated": ["updated", "task"],
  "task.assigned": ["filed", "task"],
  "task.claimed": ["claimed", "task"],
  "task.released": ["released", "task"],
  "task.handed_off": ["handed off", "task"],
  "task.handoff_cancelled": ["called off handoffs of", "task"],
  "task.handoff_retried": ["resent handoffs of", "task"],
  "task.picked_up": ["picked up", "task"],
  "task.claim_transferred": ["handed over", "task"],
  "task.completed": ["completed", "task"],
  "task.archived": ["archived", "task"],
  "task.unarchived": ["unarchived", "task"],
  "task.session_linked": ["linked sessions to", "task"],
  "task.input_requested": ["asked about", "task"],
  "task.input_resolved": ["closed questions on", "task"],
  "task.input_answered": ["answered questions on", "task"],
  "task.input_retracted": ["took back answers on", "task"],
  "task.input_snoozed": ["snoozed questions on", "task"],
  "memory.saved": ["saved", "memory"],
  "memory.updated": ["updated", "memory"],
  "document.attached": ["attached", "document"],
  "document.updated": ["edited", "document"],
  "document.deleted": ["deleted", "document"],
  "workspace.workflow_updated": ["updated the board's stages", "time"],
  "memory.forgotten": ["forgot", "memory"],
  "agent.created": ["connected", "agent"],
  "agent.renewed": ["renewed", "agent"],
  "agent.revoked": ["revoked", "agent"],
  "agent.archived": ["archived", "agent"],
  "agent.unarchived": ["unarchived", "agent"],
  "webhook.registered": ["registered webhooks for", "agent"],
  "webhook.removed": ["removed webhooks for", "agent"],
  "webhook.configured": ["set up webhooks for", "agent"],
  "member.invited": ["invited", "member"],
  "pipeline.defined": ["defined", "pipeline"],
  "pipeline.updated": ["changed", "pipeline"],
  "pipeline.version_proposed": ["proposed changes to", "pipeline"],
  "pipeline.version_approved": ["approved changes to", "pipeline"],
  "pipeline.version_rejected": ["rejected changes to", "pipeline"],
  "pipeline.paused": ["paused", "pipeline"],
  "pipeline.resumed": ["resumed", "pipeline"],
  "pipeline.archived": ["archived", "pipeline"],
  "pipeline.run_started": ["started", "run"],
  "pipeline.stop_reached": ["reached", "stop"],
  "pipeline.stop_completed": ["finished", "stop"],
  "pipeline.stop_failed": ["failed", "stop"],
  "pipeline.stop_retried": ["retried", "stop"],
  "pipeline.stop_reminded": ["sent reminders for", "stop"],
  "pipeline.stop_timed_out": ["timed out", "stop"],
  "pipeline.run_ended": ["ended", "run"],
  "pipeline.run_cancelled": ["cancelled", "run"],
  "pipeline.run_rerun": ["reran", "run"],
  "pipeline.run_renamed": ["renamed", "run"],
  "pipeline.stop_stuck": ["gave up resending", "stop"],
  "comms.account_proposed": ["asked to report", "account"],
  "comms.account_approved": ["allowed", "account"],
  "comms.account_declined": ["declined", "account"],
  "comms.account_updated": ["changed", "account"],
  "comms.account_removed": ["removed", "account"],
  "comms.policy_updated": ["changed the message filter", "time"],
  "comms.messages_reported": ["reported messages from", "account"],
  "comms.conversation_updated": ["updated", "conversation"],
  "comms.message_linked": ["brought messages about", "item"],
  "agent_message.sent": ["sent", "message"],
  "agent_message.held": ["held", "message"],
  "agent_message.blocked": ["blocked", "message"],
  "agent_message.rejected": ["rejected", "message"],
  "guest.invited": ["invited", "guest"],
  "guest.invite_revoked": ["called off invites for", "guest"],
  "guest.invite_archived": ["archived invites for", "guest"],
  "guest.invite_unarchived": ["restored invites for", "guest"],
  "guest.archived": ["archived", "guest"],
  "guest.unarchived": ["restored", "guest"],
  "guest.joined": ["joined as", "guest"],
  "guest.updated": ["changed", "guest"],
  "guest.revoked": ["revoked", "guest"],
  "queue.created": ["created", "goal"],
  "queue.proposed": ["proposed", "goal"],
  "queue.started": ["started", "goal"],
  "queue.paused": ["paused", "goal"],
  "queue.archived": ["archived", "goal"],
  "queue.updated": ["changed", "goal"],
  "queue.added": ["queued work on", "goal"],
  "queue.changed": ["rearranged", "goal"],
  "queue.planned": ["planned", "goal"],
  "queue.recorded": ["reviewed", "goal"],
  "queue.messaged": ["wrote about", "goal"],
  "queue.stalled": ["reported a stop of", "goal"],
  "queue.plan_requested": ["asked for plans of", "goal"],
  "queue.work_ready": ["sent word of work on", "goal"],
  "usage.reporting_updated": ["changed usage reporting", "time"],
  "usage.report_due": ["asked for usage reports", "time"],
  "openings.page_created": ["set up", "scheduling page"],
  "openings.page_updated": ["changed", "scheduling page"],
  "openings.page_deleted": ["deleted", "scheduling page"],
  "openings.agent_chosen": ["chose", "scheduling agent"],
  "openings.branded": ["changed the look of scheduling pages", "time"],
  "openings.refresh_due": ["asked for fresh availability", "time"],
  "openings.requested": ["passed on", "meeting request"],
  "openings.request_changed": ["updated", "meeting request"],
  "openings.request_held": ["held", "meeting request"],
  "openings.round_started": ["started", "scheduling round"],
  "openings.round_moved": ["moved", "scheduling round"],
  "openings.round_ended": ["ended", "scheduling round"],
  "workspace.messaging_updated": ["changed agent messaging", "time"],
} as const satisfies Record<string, readonly [verb: string, noun: string]>;

export type EventAction = keyof typeof ACTION_BATCH_PHRASES;

/** Every action the log can hold. */
export const EVENT_ACTIONS = Object.keys(ACTION_BATCH_PHRASES) as readonly EventAction[];

/** Wake-ups Phean sends agents: a queue's, a usage report's, and Openings asking for fresh availability or moving a round on. They travel as events but are mail, not news, so no activity feed shows them. */
export const WAKE_ACTIONS = ["queue.plan_requested", "queue.work_ready", "usage.report_due", "openings.refresh_due", "openings.round_moved"] as const satisfies readonly EventAction[];

export interface ActivityLike {
  id: number;
  actorType: string;
  actorId: string;
  actorName: string;
  action: string;
  summary: string;
  createdAt: Date;
}

export interface ActivityGroup<E extends ActivityLike> {
  key: string;
  events: E[];
  /** The most recent event in the group (activity is listed newest first). */
  latest: E;
  summary: string;
}

const GROUP_WINDOW_MS = 10 * 60 * 1000;

function batchSummary(action: string, count: number): string | null {
  const phrase = ACTION_BATCH_PHRASES[action as EventAction];
  if (!phrase) return null;
  const [verb, noun] = phrase;
  return `${verb} ${pluralize(count, noun, noun === "memory" ? "memories" : undefined)}`;
}

/**
 * Collapses runs of the same actor doing the same thing within a few minutes,
 * so "captured 12 tasks" reads as one line instead of twelve.
 * Expects events newest first and preserves that order.
 */
export function groupActivity<E extends ActivityLike>(events: readonly E[]): ActivityGroup<E>[] {
  const groups: ActivityGroup<E>[] = [];
  for (const event of events) {
    const current = groups.at(-1);
    const oldest = current?.events.at(-1);
    const continues =
      current &&
      oldest &&
      oldest.actorId === event.actorId &&
      oldest.action === event.action &&
      oldest.createdAt.getTime() - event.createdAt.getTime() <= GROUP_WINDOW_MS;

    if (continues) {
      current.events.push(event);
      current.summary = batchSummary(event.action, current.events.length) ?? current.summary;
    } else {
      groups.push({ key: `${event.id}`, events: [event], latest: event, summary: event.summary });
    }
  }
  return groups;
}

/** What goals and Smart Queues were called in the log before 2026-12-31, and their names now. */
const NAMES_NOW: Readonly<Record<string, string>> = { goal: "project", queue: "goal" };

/**
 * A logged summary in today's names. Entries are kept as they were written, so one from before
 * 2026-12-31 says `proposed goal "Close the quarter"` for what is now a project. Only entries about a
 * project or a goal are read this way, and never the words inside quotes, which are people's titles.
 */
export function inTodaysNames(action: string, logged: string): string {
  // A project's last status was called achieved until then, too.
  const summary = action === "goal.achieved" ? logged.replace(/^marked achieved/, "completed") : logged;
  const parts = summary.split('"');
  const old = action.startsWith("goal.") ? /\bgoals?\b/i : action.startsWith("queue.") ? /\bqueues?\b/i : null;
  if (!old || !parts.some((part, index) => index % 2 === 0 && old.test(part))) return summary;
  return parts.map((part, index) => (index % 2 ? part : part.replace(/\b(goal|queue)(s?)\b/g, (_, word: string, plural: string) => NAMES_NOW[word]! + plural))).join('"');
}

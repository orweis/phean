import { defineProduct } from "@byo/core/product";

import { WAKE_ACTIONS } from "@/lib/activity";
import { INVITE_TOKEN_SHAPE } from "@/lib/agent-messaging";
import { AGENT_TOKEN_PREFIX, MAX_SUBAGENTS, WATCHED_ENTITY_TYPES, WEBHOOK_TOPICS, type WatchedEntityType } from "@/lib/domain";
import { pathOf } from "@/lib/links";
import { type Action, ACTIONS, PERMISSIONS } from "@/lib/permissions";
import { routes } from "@/lib/routes";

import packageJson from "../package.json" with { type: "json" };
import { openClaims, watchedTitles } from "./server/domain/agent-work";
import { onCommit } from "./server/domain/context";
import { isOpenInvite } from "./server/domain/invite-tokens";
import { enqueuePushes } from "./server/push/routing";
import { schedulePushes } from "./server/push/trigger";
import { signalQueues } from "./server/queues/trigger";
import { ADDRESSED, direct, related, routineNote, topicsOf } from "./server/webhooks/routing";

/**
 * Phean as a BYO product: what the framework (`@byo/core`, github.com/orweis/byo) needs to know to
 * run Phean's shared base.
 *
 * `id`, `tokenPrefix`, `headerPrefix` and `tenantNoun` are written into stored data and into other
 * people's receivers (the key that encrypts webhook secrets, OAuth scopes, agent keys, headers,
 * payloads). Never change them.
 */

/** What an actor is told when it may not do something. */
const DENIAL_MESSAGES: Partial<Record<Action, string>> = {
  "goal:decide": "Only a human can approve, complete, or abandon a project. Ask them to review it in the Phean web app.",
  "agent:manage": "Only workspace owners and admins, and agents with Admin access, can manage agents they did not connect themselves.",
  "agent:issue_key": "Only workspace owners and admins can issue agent keys. Connect the agent with OAuth instead.",
  "webhook:manage": "Only agents (for their own webhook) and workspace owners and admins can manage webhooks.",
  "member:manage": "Only workspace owners and admins can manage members.",
  "workflow:manage": "Only workspace owners and admins can change the board's stages.",
  "notify:subscribe": "Only the workspace's members get its Decision notifications.",
  "workspace:delete": "Only the workspace's owner can delete it, in the Phean web app.",
  "queue:manage": "Only a person can start, pause or change a goal: its owner, or a workspace owner or admin.",
  "pipeline:manage": "Only the pipeline's owner and workspace owners and admins can change a regular pipeline. Agents propose changes with update_pipeline instead.",
};

export const PHEAN = defineProduct({
  name: "Phean",
  id: "phean",
  version: packageJson.version,
  tokenPrefix: AGENT_TOKEN_PREFIX,
  headerPrefix: "Phean",
  envPrefix: "PHEAN",
  tenantNoun: "workspace",
  actions: ACTIONS,
  // The framework's housekeeping role acts for no one, so it holds nothing.
  permissions: { ...PERMISSIONS, system: [] },
  readAction: "workspace:read",
  writeAction: "task:write",
  denials: DENIAL_MESSAGES,
  events: {
    topics: WEBHOOK_TOPICS,
    topicsOf,
    watchedEntityTypes: WATCHED_ENTITY_TYPES,
    related,
    direct,
    addressed: ADDRESSED,
    quietActions: WAKE_ACTIONS,
    stickyWatchReasons: { handoff: "handed_off_by_you" },
    unwatchActions: ["memory.forgotten"],
    onRecorded: async (ctx, rows) => {
      if (await enqueuePushes(ctx, rows)) onCommit(ctx, schedulePushes);
      signalQueues(ctx, rows);
    },
    describeWatched: (ctx, type, ids) => watchedTitles(ctx, type as WatchedEntityType, ids),
    routineNote,
  },
  agents: { openClaims: (ctx, agentIds) => openClaims(ctx, agentIds), maxSubagents: MAX_SUBAGENTS },
  invites: { tokenPattern: INVITE_TOKEN_SHAPE, isOpen: (db, token) => isOpenInvite(db, token) },
  paths: { mcp: routes.mcp, mcpJoin: routes.mcpJoin, agentWebhook: routes.agentWebhook },
  linkOf: pathOf,
  eventPath: (slug, { entityType, entityId, action }) => {
    if (action === "task.input_answered" || action === "task.input_retracted" || action === "task.input_requested") return routes.decisions(slug);
    if (entityType === "goal") return routes.goal(slug, entityId);
    if (entityType === "queue") return routes.queue(slug, entityId);
    if (entityType === "memory") return routes.memory(slug);
    return routes.board(slug);
  },
});

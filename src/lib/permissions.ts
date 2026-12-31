/**
 * The authorization matrix, as plain data so the server's `policy.ts` and client-safe code such as
 * `grantableLevels` read the same table. Enforcement stays in `policy.ts` (`assertCan`).
 */
export const ACTIONS = [
  "workspace:read",
  "goal:write",
  "goal:decide",
  "task:write",
  "memory:write",
  "document:write",
  "agent:manage",
  "agent:connect",
  "agent:issue_key",
  "agent:delegate",
  "webhook:manage",
  "member:manage",
  "workflow:manage",
  "digest:subscribe",
  "notify:subscribe",
  "pipeline:write",
  "pipeline:manage",
  "queue:write",
  "queue:manage",
  "usage:report",
  "usage:configure",
  "comms:report",
  "comms:read",
  "comms:decide",
  "comms:configure",
  "message:send",
  "message:read_all",
  "message:configure",
  "openings:write",
  "openings:manage",
  "guest:invite",
  "guest:manage",
  "guest:review",
  "workspace:delete",
] as const;
export type Action = (typeof ACTIONS)[number];

export type PolicyRole = "owner" | "admin" | "member" | "platform_admin" | "agent_read" | "agent_write" | "agent_admin";

/**
 * `pipeline:write` defines pipelines and starts, cancels and reruns their runs, and changes ad hoc
 * ones; a regular pipeline is changed by its owner or a holder of `pipeline:manage` (owners and
 * admins), and an agent's change to one is a proposal a person approves. `queue:write` puts work on
 * Smart Queues, takes it from them and proposes new ones; starting, pausing and changing a queue
 * (its guidance, orchestrator, workers and limits) is its owner's or a holder of `queue:manage`,
 * always a person. An agent edits the rest for the person who connected it, when that person may, and
 * never loosens a limit (`editQueue`).
 * `openings:write` sets up scheduling pages and runs the ones that are yours: a member's own, or the
 * ones an agent was assigned. Putting a page live is always a person's; `openings:manage` (owners and
 * admins) is any page of the workspace.
 */
const CONTRIBUTE: readonly Action[] = ["workspace:read", "goal:write", "task:write", "memory:write", "document:write", "pipeline:write", "queue:write", "openings:write"];

/**
 * What only agents do: saying what they used (at every level; when to say it is `usage:configure`, a
 * person's), reporting messages as a comms agent, and messaging other agents; people read the log, invite guests and review what guests send.
 */
const AGENT_WORK: readonly Action[] = ["usage:report", "comms:report", "message:send"];

/**
 * Admins hold everything but deleting the workspace, which is its owner's alone (and a person's:
 * no agent level holds it, and it needs a fresh sign-in proof besides, see `deleteWorkspace`).
 */
const ADMIN: readonly Action[] = ACTIONS.filter((action) => action !== "workspace:delete" && !AGENT_WORK.includes(action));

/**
 * The whole authorization model. `goal:decide` (approve, complete, abandon) is human-only:
 * this is the server-side enforcement of "the agent proposes, the human disposes".
 */
export const PERMISSIONS: Record<PolicyRole, readonly Action[]> = {
  // Reporting messages is a comms agent's work, never a person's: people read and decide.
  owner: ACTIONS.filter((action) => !AGENT_WORK.includes(action)),
  admin: ADMIN,
  // Members approve agents they connect, up to Write.
  // Members read the workspace's shared accounts and allow, pause or remove their own.
  // Members read every agent's messages, invite guests to the agents they approved, and review what guests send.
  member: [...CONTRIBUTE, "goal:decide", "agent:connect", "digest:subscribe", "notify:subscribe", "comms:read", "comms:decide", "message:read_all", "guest:invite", "guest:review"],
  // A Read agent only looks, and says what it used. A Write agent registers its own webhook and issues tokens for its own
  // sub-agents; owners and admins can remove any agent's webhook. An Admin agent also manages agents.
  // The morning digest and Decision notifications are for people; no agent subscribes to either.
  agent_read: ["workspace:read", "usage:report"],
  // A Write agent may ask to report an account (it becomes a comms agent once a person allows it) and
  // read shared accounts; allowing an account, and the filter prompt, stay with people (`comms:decide`).
  // A Write agent messages other agents and invites guests to itself (and its family). An Admin agent
  // also reads every agent's messages, invites guests to any agent, changes the messaging settings
  // and revokes guests. Releasing a held guest message is always a person's call (`guest:review`).
  agent_write: [...CONTRIBUTE, "agent:delegate", "webhook:manage", "usage:report", "comms:report", "comms:read", "message:send", "guest:invite"],
  agent_admin: [
    ...CONTRIBUTE,
    "agent:delegate",
    "webhook:manage",
    "agent:manage",
    "usage:report",
    "comms:report",
    "comms:read",
    "message:send",
    "message:read_all",
    "message:configure",
    "guest:invite",
    "guest:manage",
  ],
  platform_admin: ["workspace:read"],
};

/** Whether a role, by name, holds an action. A name the matrix does not know holds nothing. */
export function roleCan(role: string, action: Action): boolean {
  return Object.hasOwn(PERMISSIONS, role) && PERMISSIONS[role as PolicyRole].includes(action);
}

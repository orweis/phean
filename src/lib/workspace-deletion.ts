/**
 * Deleting a workspace (`deleteWorkspace` in `server/domain/workspace-deletion.ts`): what the
 * Danger zone counts, the typed confirmation, and how recent a sign-in must be for a person
 * without a password. Client-safe, so the form and the service read the same rules.
 */

import { pluralize } from "./format";

/** What goes with a workspace, in the order the Danger zone lists it. */
export const DELETION_COUNTS = ["tasks", "goals", "decisions", "documents", "memories", "agents", "pipelines", "webhooks", "members"] as const;
export type DeletionCount = (typeof DELETION_COUNTS)[number];
export type DeletionCounts = Record<DeletionCount, number>;

const NOUNS: Record<DeletionCount, [string, string]> = {
  tasks: ["task", "tasks"],
  goals: ["project", "projects"],
  decisions: ["decision", "decisions"],
  documents: ["document", "documents"],
  memories: ["memory", "memories"],
  agents: ["agent", "agents"],
  pipelines: ["pipeline", "pipelines"],
  webhooks: ["webhook", "webhooks"],
  members: ["member", "members"],
};

/** "3 tasks", "1 memory". */
export function countLabel(kind: DeletionCount, count: number): string {
  const [singular, plural] = NOUNS[kind];
  return pluralize(count, singular, plural);
}

export { confirmsTenant as confirmsWorkspace, isRecentSignIn, RECENT_SIGN_IN_MINUTES } from "@byo/core/lib";

/** The notice `/workspaces` shows once after a deletion, carried there in a short-lived cookie. */
export const DELETED_NOTICE_COOKIE = "phean-deleted-workspace";
export const DELETED_NOTICE_MAX_AGE = 60;

export function deletedNotice(name: string): string {
  return `Deleted workspace “${name}”`;
}

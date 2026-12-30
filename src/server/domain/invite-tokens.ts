import { createHash } from "node:crypto";

import { and, eq, gt, isNull } from "drizzle-orm";

import type { Db } from "../db/client";
import { agentInvites } from "../db/schema";

/**
 * Invite tokens, looked up by their hash. Kept apart from `agent-messaging.ts` so the sign-in
 * provider (`auth/auth.ts`) can ask whether an invite is open without bundling the classifier.
 */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

/** Whether a token names an invite an agent may connect a workspace with: not used, called off or expired, and not for a scheduling round, which takes guests only. */
export async function isOpenInvite(db: Db, token: string): Promise<boolean> {
  const [row] = await db
    .select({ id: agentInvites.id })
    .from(agentInvites)
    .where(and(eq(agentInvites.tokenHash, hashSecret(token)), isNull(agentInvites.usedAt), isNull(agentInvites.revokedAt), isNull(agentInvites.roundId), gt(agentInvites.expiresAt, new Date())));
  return Boolean(row);
}

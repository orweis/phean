import { createMcpEndpoint } from "@byo/core/mcp";
import { waitUntil } from "@vercel/functions";

import { type OAuthTokenVerifier, verifyOAuthToken as verifyDeploymentToken } from "../auth/oauth";
import type { Db } from "../db/client";
import { trackMilestone } from "../domain/agents";
import { scheduleToolCount } from "../domain/usage";
import { PROMPTS, SERVER_INSTRUCTIONS } from "./guidance";
import { inNewNames, modernized } from "./names";
import { deploymentSkills, type LoadedSkill } from "./skills";
import { heldToScheduling } from "./scheduling-only";
import { TOOLS } from "./tools";

export { SKILLS_RETRY_MS } from "@byo/core/mcp";

export interface PheanMcpDeps {
  getDb: () => Db;
  /** Defaults to this deployment's provider. */
  verifyOAuthToken?: OAuthTokenVerifier;
  /** The skills to serve; defaults to the repository's `skills/`, read once per process. */
  skills?: () => Promise<LoadedSkill[]>;
}

/**
 * Phean's MCP endpoint: the framework's (every request authenticated, resolved to its agent and
 * scoped to its workspace anew, in both protocol eras; docs/mcp/SPEC-2026-07-28.md) with Phean's
 * tools, prompts, instructions and skills. Each call, and each skill a client loads, is counted for
 * the backoffice after the answer, by name and never by content; an agent's first call, and its first
 * of the day, go to analytics. Calls in the names used before 2026-12-31 still work (`names.ts`).
 */
export function createPheanMcpHandler({ getDb, verifyOAuthToken = verifyDeploymentToken, skills = deploymentSkills }: PheanMcpDeps): (request: Request) => Promise<Response> {
  const tools = TOOLS.map(heldToScheduling).map(inNewNames);
  const endpoint = createMcpEndpoint({
    getDb,
    verifyOAuthToken,
    tools,
    prompts: PROMPTS,
    instructions: SERVER_INSTRUCTIONS,
    skills,
    onToolCall: (ctx, { tool, isError, milestone }) => {
      scheduleToolCount(ctx, tool, isError);
      if (milestone) waitUntil(trackMilestone(ctx, milestone));
    },
  });
  return (request) => modernized(request, tools, endpoint);
}

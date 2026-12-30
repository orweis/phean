import type { ListedAgent } from "@/server/domain/agents";

/** An agent as a queue's forms offer it. */
export interface AgentChoice {
  id: string;
  name: string;
  /** The agent whose key it connects with, for a sub-agent that has none of its own: no limit on it would hold. */
  sharesWith?: string;
}

/** The agents that can plan or work a queue: connected, and at Write access or above. */
export function queueAgents(agents: readonly ListedAgent[]): AgentChoice[] {
  const names = new Map(agents.map((agent) => [agent.id, agent.name]));
  return agents
    .filter((agent) => agent.live && agent.level !== "read")
    .map(({ id, name, sharesParentKey, parentAgentId }) => ({ id, name, ...(sharesParentKey && parentAgentId && { sharesWith: names.get(parentAgentId) ?? "its parent agent" }) }));
}

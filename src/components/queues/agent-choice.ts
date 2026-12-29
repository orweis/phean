import type { ListedAgent } from "@/server/domain/agents";

/** An agent as a queue's forms offer it. */
export interface AgentChoice {
  id: string;
  name: string;
}

/** The agents that can plan or work a queue: connected, and at Write access or above. */
export function queueAgents(agents: readonly ListedAgent[]): AgentChoice[] {
  return agents.filter((agent) => agent.live && agent.level !== "read").map(({ id, name }) => ({ id, name }));
}

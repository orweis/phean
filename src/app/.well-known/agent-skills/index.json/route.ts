import { discoveryJson, skillsIndex } from "@/server/agent-discovery";

/** The Agent Skills discovery index: the skills Phean's MCP server serves, for agents to install before they connect. */
export async function GET() {
  return discoveryJson(await skillsIndex());
}

import { PHEAN_SKILLS } from "@/server/mcp/guidance";
import { discoveryHeaders, isSkillName, readSkill } from "@/server/agent-discovery";

export const dynamicParams = false;

export function generateStaticParams() {
  return PHEAN_SKILLS.map(({ name }) => ({ name }));
}

/** One skill's `SKILL.md`, byte for byte what the index's digest covers and what MCP serves as `skill://<name>/SKILL.md`. */
export async function GET(_request: Request, { params }: RouteContext<"/.well-known/agent-skills/[name]/SKILL.md">) {
  const { name } = await params;
  if (!isSkillName(name)) return new Response("Not found", { status: 404 });
  return new Response(await readSkill(name), { headers: discoveryHeaders("text/markdown; charset=utf-8") });
}

import { readFile } from "node:fs/promises";
import path from "node:path";

import { onboardingGuide } from "@/lib/connect-guide";
import { appUrl } from "@/server/config";

/**
 * The page an agent reads when its person says "connect to Phean": the phean-onboarding skill, served
 * before the agent has Phean's MCP server and so before it can load the skill from there. One source
 * for both. Public, like the docs, and never reads the database.
 */
export async function GET() {
  const skill = await readFile(path.join(process.cwd(), "skills", "phean-onboarding", "SKILL.md"), "utf8");
  return new Response(onboardingGuide(skill, appUrl()), { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300" } });
}

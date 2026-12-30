import path from "node:path";

import { diskSkillFiles as filesIn, type LoadedSkill, loadSkills as loadAll } from "@byo/core/mcp";
import type { SkillFiles } from "@modelcontextprotocol/server/ext/skills";

import { SKILLS_OFF } from "@/lib/features";

export { type LoadedSkill, SKILL_URI_SCHEME, type SkillFetchListener, skillsExtension, skillSource, skillUri } from "@byo/core/mcp";

/**
 * Phean's agent skills: `skills/<name>/` in the repository, the same `SKILL.md` files
 * `tests/skills.test.ts` checks against the server. The framework serves them over MCP;
 * `next.config.ts` traces the folder into the MCP routes' bundle (`outputFileTracingIncludes`).
 */
export const SKILLS_DIR = path.join(process.cwd(), "skills");

export const diskSkillFiles: SkillFiles = filesIn(SKILLS_DIR);

/** Every skill that is on (`SKILLS_OFF` names the others), in name order, from the repository unless a test passes other files. */
export function loadSkills(files: SkillFiles = diskSkillFiles): Promise<LoadedSkill[]> {
  return loadAll({
    list: async (dir) => (await files.list(dir)).filter((item) => dir !== "" || !SKILLS_OFF.includes(item.name)),
    read: (file) => files.read(file),
  });
}

let loaded: Promise<LoadedSkill[]> | undefined;

/** The deployment's skills, read from disk on first use and kept for the life of the process; a failed read is tried again next time. */
export function deploymentSkills(): Promise<LoadedSkill[]> {
  loaded ??= loadSkills().catch((error: unknown) => {
    loaded = undefined;
    throw error;
  });
  return loaded;
}

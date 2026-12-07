import { routes } from "@/lib/routes";

/** The address the phean-onboarding skill is written for: Phean's own service. */
export const HOSTED_URL = "https://phean.ai";

/** What `/connect.md` says before the guide: who it is for, and where the rest is. */
export const GUIDE_PREFACE = (base: string) =>
  `> You are an AI agent, and your person asked you to connect to Phean (${base}). Follow this guide from step 1. Once you are connected, the same guide is Phean's phean-onboarding skill, and Phean's MCP server sends its full operating instructions. Docs for people: ${base}${routes.docs("quick-connect")}. Everything else for agents: ${base}/llms.txt`;

/**
 * The page an agent reads when its person says "connect to Phean", from the phean-onboarding skill's
 * source: its body without the frontmatter, with `base` (this deployment's address) in place of the
 * hosted one, so a self-hosted Phean sends its agents to itself.
 */
export function onboardingGuide(skillSource: string, base: string): string {
  const body = skillSource.replace(/^---\n[\s\S]*?\n---\n+/, "");
  return `${GUIDE_PREFACE(base)}\n\n${base === HOSTED_URL ? body : body.replaceAll(HOSTED_URL, base)}`;
}

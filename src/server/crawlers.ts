/** Where the app lives behind a sign-in, or answers machines only: nothing there is worth indexing. */
export const PRIVATE_PATHS = ["/w/", "/workspaces", "/account", "/admin", "/api/", "/oauth/", "/mcp", "/invite/", "/meet/", "/book/", "/native/", "/offline", "/sign-in", "/sign-up"];

/** The search and answer engines' crawlers and fetchers, welcome by name on the public site. */
export const AI_CRAWLERS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended"];

/**
 * What the public site lets machines do with what they read (contentsignals.org): appear in search,
 * be read into an answer or an agent's context, and train models. Phean wants to be found, cited
 * and known to the models agents run on.
 */
export const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=yes";

export interface RobotsGroup {
  userAgents: string[];
  allow: string[];
  disallow: string[];
}

export const ROBOTS_GROUPS: RobotsGroup[] = [
  { userAgents: ["*"], allow: ["/"], disallow: PRIVATE_PATHS },
  { userAgents: AI_CRAWLERS, allow: ["/"], disallow: PRIVATE_PATHS },
];

/**
 * robots.txt (RFC 9309): the public site (landing page, docs, blog, privacy, their Markdown twins and
 * the discovery documents under /.well-known) is open to search engines and to the answer engines'
 * crawlers by name, so Phean can be found and cited; the app itself is not. The Content-Signal line
 * and the pointers to llms.txt and the sitemap are for agents.
 */
export function robotsTxt(base: string): string {
  const groups = ROBOTS_GROUPS.map((group) =>
    [
      ...group.userAgents.map((agent) => `User-agent: ${agent}`),
      `Content-Signal: ${CONTENT_SIGNAL}`,
      ...group.allow.map((path) => `Allow: ${path}`),
      ...group.disallow.map((path) => `Disallow: ${path}`),
    ].join("\n"),
  );
  return [
    "# Phean. Agents: start at /llms.txt, or /connect.md if you were asked to connect to Phean.",
    ...groups,
    `Sitemap: ${base}/sitemap.xml`,
    `# LLMs: ${base}/llms.txt`,
  ].join("\n\n") + "\n";
}

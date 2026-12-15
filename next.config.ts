import type { NextConfig } from "next";

/**
 * The baseline Content Security Policy for app pages (docs/apps/PLAN.md §4, "Web app"): no plugins,
 * no `<base>` from elsewhere, never framed, and workers only from this origin. It has no
 * `form-action` on purpose: Chrome applies that to the redirects after a form post, which would break
 * the OAuth dialog's redirect to `cursor://`, `vscode://` and loopback clients. A nonce-based
 * `script-src` is a follow-up. The marketing site, the docs and the blog keep the browser defaults.
 */
const APP_CSP = ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "worker-src 'self'"].join("; ");

/**
 * Workspace pages show a PDF document in an `<object>` from this origin's file route, which sends
 * its own sandboxing policy; so there `object-src` allows this origin only.
 */
const WORKSPACE_CSP = APP_CSP.replace("object-src 'none'", "object-src 'self'");

const APP_PAGES = ["/workspaces/:path*", "/account/:path*", "/admin/:path*", "/invite/:path*", "/sign-in/:path*", "/sign-up/:path*", "/offline"];

/** Every workspace page, but not a document's bytes (`/w/[slug]/documents/[id]/file`), which set a stricter policy of their own. */
const WORKSPACE_PAGES = ["/w/:slug", "/w/:slug/:rest((?!documents/[^/]+/file$).*)"];

const csp = (value: string) => ({ key: "Content-Security-Policy", value });

/*
 * The public site for agents (src/server/markdown-pages.ts): every page also answers as Markdown at its
 * address plus `.md`, and at its own address when the request asks for `text/markdown` first or
 * alongside HTML (agents do; browsers never do). Both are rewrites to `/md/...`, so the URL an agent
 * was given keeps working.
 */
const MARKDOWN_TWINS = [
  { source: "/index.md", destination: "/md" },
  { source: "/docs.md", destination: "/md/docs" },
  { source: "/docs/:slug.md", destination: "/md/docs/:slug" },
  { source: "/blog.md", destination: "/md/blog" },
  { source: "/blog/:slug.md", destination: "/md/blog/:slug" },
  { source: "/privacy.md", destination: "/md/privacy" },
];

/** Pages that answer `Accept: text/markdown` with Markdown, and the twin each answers with. The app's sign-in pages tell an agent to use MCP. */
const NEGOTIATED = [
  { source: "/", destination: "/md", twin: "/index.md" },
  { source: "/docs", destination: "/md/docs", twin: "/docs.md" },
  { source: "/docs/:slug", destination: "/md/docs/:slug", twin: "/docs/:slug.md" },
  { source: "/blog", destination: "/md/blog", twin: "/blog.md" },
  { source: "/blog/:slug", destination: "/md/blog/:slug", twin: "/blog/:slug.md" },
  { source: "/privacy", destination: "/md/privacy", twin: "/privacy.md" },
  { source: "/sign-in", destination: "/md/app", twin: "/connect.md" },
  { source: "/sign-up", destination: "/md/app", twin: "/connect.md" },
];

const WANTS_MARKDOWN = { type: "header" as const, key: "accept", value: "(.*)text/markdown(.*)" };

/** RFC 8288 links every public page carries, so an agent that fetched any of them finds the rest. */
const agentLinks = (twin: string) =>
  [
    `<${twin}>; rel="alternate"; type="text/markdown"`,
    `</llms.txt>; rel="describedby"; type="text/markdown"`,
    `</.well-known/api-catalog>; rel="api-catalog"`,
    `</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/mcp-server-card+json"`,
  ].join(", ");

const nextConfig: NextConfig = {
  // PGlite ships WebAssembly and data files that must be loaded from node_modules at runtime.
  // ws (the WebSocket server @vercel/functions upgrades with) breaks when bundled; load it from node_modules.
  serverExternalPackages: ["@electric-sql/pglite", "ws"],
  // The docs site reads its Markdown from content/docs at request time, and the MCP endpoints read
  // the agent skills they serve from skills/ once per process (src/server/mcp/skills.ts).
  outputFileTracingIncludes: {
    "/docs": ["./content/docs/**"],
    "/docs/[slug]": ["./content/docs/**"],
    "/llms.txt": ["./content/docs/**"],
    "/llms-full.txt": ["./content/docs/**"],
    "/connect.md": ["./skills/phean-onboarding/**"],
    "/md/[[...path]]": ["./content/**"],
    "/.well-known/agent-skills/index.json": ["./skills/**"],
    "/.well-known/agent-skills/[name]/SKILL.md": ["./skills/**"],
    "/privacy": ["./content/legal/**"],
    "/mcp": ["./skills/**"],
    "/mcp/w/[slug]": ["./skills/**"],
  },
  rewrites: async () => ({
    beforeFiles: [...MARKDOWN_TWINS, ...NEGOTIATED.map(({ source, destination }) => ({ source, destination, has: [WANTS_MARKDOWN] }))],
  }),
  headers: async () => [
    // The same address serves HTML or Markdown by Accept, so caches must keep them apart.
    ...NEGOTIATED.map(({ source, twin }) => ({ source, headers: [{ key: "Vary", value: "Accept" }, { key: "Link", value: agentLinks(twin) }] })),
    ...APP_PAGES.map((source) => ({ source, headers: [csp(APP_CSP)] })),
    ...WORKSPACE_PAGES.map((source) => ({ source, headers: [csp(WORKSPACE_CSP)] })),
    // A framed dialog could trick someone into clicking Allow (or the desktop app's sign-in). Both headers, for browsers that read only one.
    ...["/oauth/:path*", "/native/:path*"].map((source) => ({
      source,
      headers: [{ key: "X-Frame-Options", value: "DENY" }, csp(APP_CSP)],
    })),
    // The service worker is checked for an update on every navigation, and may control the whole origin.
    {
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-cache" },
        { key: "Service-Worker-Allowed", value: "/" },
        csp("default-src 'self'"),
      ],
    },
  ],
};

export default nextConfig;

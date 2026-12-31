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

/**
 * A guest invite's link answers anything that is not a browser with the agent's guide: an agent given
 * the link directly (curl, a fetch tool) asks for Markdown or for any type, never for HTML,
 * while a browser's page load always names `text/html`. The app's own client requests carry `RSC`.
 */
const INVITE_FOR_AGENTS = [
  { source: "/meet/:token", destination: "/meet/:token/agent.md", has: [WANTS_MARKDOWN] },
  {
    source: "/meet/:token",
    destination: "/meet/:token/agent.md",
    missing: [
      { type: "header" as const, key: "accept", value: "(.*)text/html(.*)" },
      { type: "header" as const, key: "rsc" },
      { type: "header" as const, key: "next-router-prefetch" },
    ],
  },
];

/** RFC 8288 links every public page carries, so an agent that fetched any of them finds the rest. */
const agentLinks = (twin: string) =>
  [
    `<${twin}>; rel="alternate"; type="text/markdown"`,
    `</llms.txt>; rel="describedby"; type="text/markdown"`,
    `</.well-known/api-catalog>; rel="api-catalog"`,
    `</.well-known/mcp/server-card.json>; rel="service-desc"; type="application/mcp-server-card+json"`,
  ].join(", ");

/**
 * What classifying a guest message reads from disk: the models, and ONNX Runtime's native binding,
 * which Transformers.js requires by a name the file tracer cannot follow.
 */
const MODEL_FILES = [
  "./models/**",
  "./node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-common/**",
  "./node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/{package.json,dist/*.js}",
  // Only the Linux x64 CPU build runs on Vercel.
  "./node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/linux/x64/{libonnxruntime.so.1,onnxruntime_binding.node}",
];

/**
 * Addresses from before 2026-12-31, when Goals became Projects, Queues became Goals and Openings became
 * Meeting Scheduling: links people and agents saved keep working. Next carries the query along, so
 * `/timeline?goal=g_1&days=30` arrives whole (the Tasks page still reads `goal`). A project's id says
 * which kind of goal an old `/goals/…` link meant. Temporary for the app's own pages, so nothing is
 * cached in browsers; permanent for the docs, which search engines index.
 */
const RENAMED_PAGES = [
  { source: "/w/:slug/goals/:id(g_[^/]+)", destination: "/w/:slug/projects/:id", permanent: false },
  {
    source: "/w/:slug/goals",
    has: [{ type: "query" as const, key: "show", value: "(?:achieved|abandoned|all)" }],
    destination: "/w/:slug/board?view=projects",
    permanent: false,
  },
  { source: "/w/:slug/projects", destination: "/w/:slug/board?view=projects", permanent: false },
  { source: "/w/:slug/timeline", destination: "/w/:slug/board?view=timeline", permanent: false },
  { source: "/w/:slug/queues/:path*", destination: "/w/:slug/goals/:path*", permanent: false },
  { source: "/w/:slug/openings/:path*", destination: "/w/:slug/scheduling/:path*", permanent: false },
  { source: "/docs/queues.md", destination: "/docs/goals.md", permanent: true },
  { source: "/docs/openings.md", destination: "/docs/meeting-scheduling.md", permanent: true },
  { source: "/docs/queues", destination: "/docs/goals", permanent: true },
  { source: "/docs/openings", destination: "/docs/meeting-scheduling", permanent: true },
];

const nextConfig: NextConfig = {
  // The framework ships TypeScript source (src/byo.ts); Next compiles it with the app.
  transpilePackages: ["@byo/core"],
  // PGlite ships WebAssembly and data files that must be loaded from node_modules at runtime.
  // ws (the WebSocket server @vercel/functions upgrades with) breaks when bundled; load it from node_modules.
  // The guest classifier's model runtime loads native ONNX Runtime binaries; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite", "ws", "@huggingface/transformers", "onnxruntime-node"],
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
    // And where guest messages are classified, the classifier's models (fetched at build time by `pnpm models`).
    "/mcp": ["./skills/**", ...MODEL_FILES],
    "/mcp/w/[slug]": ["./skills/**", ...MODEL_FILES],
    "/mcp/join/[token]": ["./skills/**", ...MODEL_FILES],
    "/mcp/guest": MODEL_FILES,
    "/w/*/agents/guests": MODEL_FILES,
  },
  // Only the Linux x64 CPU build of ONNX Runtime runs on Vercel: leave the other platforms' binaries,
  // and the browser build (Transformers.js bundles what it uses of it), out of every function.
  outputFileTracingExcludes: {
    "*": [
      "**/node_modules/onnxruntime-web/**",
      "**/onnxruntime-node/bin/napi-v*/darwin/**",
      "**/onnxruntime-node/bin/napi-v*/win32/**",
      "**/onnxruntime-node/bin/napi-v*/linux/arm64/**",
      "**/onnxruntime-node/bin/napi-v*/linux/x64/libonnxruntime_providers_{cuda,tensorrt}.so",
      "**/@img/sharp-libvips-linuxmusl-*/**",
      "**/@img/sharp-linuxmusl-*/**",
    ],
  },
  redirects: async () => RENAMED_PAGES,
  rewrites: async () => ({
    beforeFiles: [...MARKDOWN_TWINS, ...NEGOTIATED.map(({ source, destination }) => ({ source, destination, has: [WANTS_MARKDOWN] })), ...INVITE_FOR_AGENTS],
  }),
  headers: async () => [
    // The same address serves HTML or Markdown by Accept, so caches must keep them apart.
    ...NEGOTIATED.map(({ source, twin }) => ({ source, headers: [{ key: "Vary", value: "Accept" }, { key: "Link", value: agentLinks(twin) }] })),
    { source: "/meet/:token", headers: [{ key: "Vary", value: "Accept" }, { key: "Link", value: `</meet/:token/agent.md>; rel="alternate"; type="text/markdown"` }] },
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

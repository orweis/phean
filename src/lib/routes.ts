import type { TaskQuery } from "./task-views";

type Query = Record<string, string | undefined>;

/** Appends the defined, non-empty query values to a path. */
function withQuery(path: string, query: Query = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

/** The square sizes the app icon is drawn in (`routes.appIcon`), for the web app manifest and notifications. */
export const APP_ICON_SIZES = [192, 512] as const;

/** Every in-app path, built in one place so pages, redirects, and MCP links agree. */
export const routes = {
  home: () => "/",
  /** The public docs site, or one page of it. */
  docs: (slug?: string) => (slug ? `/docs/${slug}` : "/docs"),
  /** The blog's front page (a later page of its stories with `page`), or one post. */
  blog: (slug?: string, page?: number) => (slug ? `/blog/${slug}` : withQuery("/blog", { page: page && page > 1 ? String(page) : undefined })),
  /** The posts carrying one tag. */
  blogTag: (tag: string) => `/blog/tag/${tag}`,
  /** One writer's page: their bio and their posts. */
  blogAuthor: (slug: string) => `/blog/author/${slug}`,
  /** The blog as an RSS feed. */
  blogFeed: () => "/blog/rss.xml",
  privacy: () => "/privacy",
  /** The onboarding guide for an agent told to "connect to Phean", as Markdown (the phean-onboarding skill). */
  connect: () => "/connect.md",
  signIn: (next?: string) => withQuery("/sign-in", { next }),
  signUp: (next?: string) => withQuery("/sign-up", { next }),
  /** The second step of a sign-in, for people with two-factor on: their authenticator code or a backup code. */
  twoFactor: (next?: string) => withQuery("/sign-in/two-factor", { next }),
  /** The signed-in person's own account: how they sign in, and two-factor. */
  account: () => "/account",
  workspaces: () => "/workspaces",
  /** The way into the app: the workspace the person last opened, or their list of workspaces. */
  app: () => "/w",
  workspace: (slug: string) => `/w/${slug}`,
  /** The overview's list of agent questions waiting on a person. */
  questions: (slug: string) => `/w/${slug}#questions`,
  /** Every question and decision agents asked people: what waits, and what was answered. */
  decisions: (slug: string) => `/w/${slug}/decisions`,
  /** One request on the Decisions page, which scrolls to it and rings it. */
  decision: (slug: string, taskId: string) => `/w/${slug}/decisions#task-${taskId}`,
  /** One request, open or answered, on the Decisions page, which opens it and brings it into view. */
  request: (slug: string, requestId: string) => withQuery(`/w/${slug}/decisions`, { focus: requestId }),
  /**
   * Quick Decisions: the open requests one card at a time. `request` picks the card on screen, `view`
   * shows its full context (and `tab`) or one of its files (`file`); `from` says where it was opened from.
   */
  quickDecisions: (slug: string, query?: { request?: string; view?: "context" | "file"; tab?: string; file?: string; from?: string }) =>
    withQuery(`/w/${slug}/decisions/quick`, query),
  /** The projects waiting on a person's approval, on the Decisions page. */
  approvals: (slug: string) => `/w/${slug}/decisions#approvals`,
  /** The bookings waiting on a person, on the Decisions page. */
  bookings: (slug: string) => `/w/${slug}/decisions#bookings`,
  /** The Tasks page: the board by default, or another layout (`view`) with the same filters. */
  board: (slug: string, filters?: string | TaskQuery) =>
    withQuery(`/w/${slug}/board`, typeof filters === "string" ? { project: filters } : filters),
  /** The tasks of one status as a table, within a project when given: where the status bars' segments lead. */
  tasksByStatus: (slug: string, status: string, project?: string) => routes.board(slug, { view: "table", status, project }),
  /** The Tasks page's Timeline: where each task stood on each day of a window. */
  timeline: (slug: string, filters?: { project?: string; days?: string }) => routes.board(slug, { view: "timeline", ...filters }),
  /*
   * The app's words and the code's differ here (docs/ARCHITECTURE.md, "Names"): people see Projects
   * where the code says goals (`g_`), Goals where it says queues (`sq_`), and Meeting Scheduling
   * where it says openings (`op_`).
   */
  /** The Tasks page's Projects: each with its progress and a peek into its tasks; `show` picks which (open by default). */
  goals: (slug: string, show?: string) => routes.board(slug, { view: "projects", show }),
  /** One project's own page. */
  goal: (slug: string, goalId: string) => `/w/${slug}/projects/${goalId}`,
  /** A task: a peek over the page it was opened from, or its own page on a refresh or a shared link. */
  task: (slug: string, taskId: string) => `/w/${slug}/tasks/${taskId}`,
  memory: (slug: string, filters?: { kind?: string; q?: string }) => withQuery(`/w/${slug}/memory`, filters),
  /** One memory, brought into view on the Memory page. */
  memoryItem: (slug: string, memoryId: string) => withQuery(`/w/${slug}/memory`, { focus: memoryId }),
  /** Every pipeline in the workspace (the page comes with the Pipelines tab). */
  pipelines: (slug: string, query?: { kind?: string; status?: string; runs?: string }) => withQuery(`/w/${slug}/pipelines`, query),
  /** One pipeline: its map, runs and definition. */
  pipeline: (slug: string, pipelineId: string, query?: { tab?: string; version?: string; runs?: string }) => withQuery(`/w/${slug}/pipelines/${pipelineId}`, query),
  /** One run of a pipeline (a trip down the line), in one of its views. */
  pipelineRun: (slug: string, runId: string, query?: { view?: string; stop?: string }) => withQuery(`/w/${slug}/pipelines/runs/${runId}`, query),
  /** Every goal in the workspace: ongoing work an orchestrator keeps moving. */
  queues: (slug: string, query?: { show?: "archived" }) => withQuery(`/w/${slug}/goals`, query),
  /** One goal, in one of its views: the plan by default, `reviews` (of a `kind`, or one `record`), `usage`, or `settings`. */
  queue: (slug: string, queueId: string, query?: { view?: string; days?: string; kind?: string; record?: string }) => withQuery(`/w/${slug}/goals/${queueId}`, query),
  /** A pipeline's inbound webhook: POST here with its secret to start a run. */
  pipelineTrigger: (pipelineId: string) => `/api/pipelines/${pipelineId}/trigger`,
  /** A permalink for anything with a Phean id (`t_`, `g_`, `d_`, `m_`, `q_`, `p_`, `r_`): it redirects to where that thing is shown. */
  link: (slug: string, id: string) => `/w/${slug}/link/${id}`,
  /** The Messages page: the feed of conversations comms agents reported, filtered (`show`, `account`, `q`). */
  messages: (slug: string, query?: { show?: string; account?: string; q?: string }) => withQuery(`/w/${slug}/messages`, query),
  /** The Messages page's settings: the accounts comms agents read, and the filter prompt they follow. */
  messagesSettings: (slug: string) => `/w/${slug}/messages/settings`,
  /** One conversation on the Messages page, by its id, or by one of its messages (`ms_`), which it brings into view. */
  conversation: (slug: string, id: string, query?: { show?: string; account?: string; q?: string }) => withQuery(`/w/${slug}/messages/${id}`, query),
  documents: (slug: string, query?: string) => withQuery(`/w/${slug}/documents`, { q: query }),
  document: (slug: string, documentId: string, mode?: "edit") => withQuery(`/w/${slug}/documents/${documentId}`, { mode }),
  /** A document's bytes, served by Phean after it checks access; blobs are never addressed directly. */
  documentFile: (slug: string, documentId: string, download?: boolean) => withQuery(`/w/${slug}/documents/${documentId}/file`, { download: download ? "1" : undefined }),
  /** Search's suggestions as a person types, as JSON. */
  suggest: (slug: string, query: string) => withQuery(`/w/${slug}/suggest`, { q: query }),
  search: (slug: string, query?: string) => withQuery(`/w/${slug}/search`, { q: query }),
  /** A person's morning digest for the workspace, and where they choose when it is emailed. */
  digest: (slug: string) => `/w/${slug}/digest`,
  /** The Agents page, or one agent's row on it, brought into view (`focus`). */
  agents: (slug: string, query?: { focus?: string; archived?: "1"; family?: string }) => withQuery(`/w/${slug}/agents`, query),
  /** Where a person adds an agent's webhook, or completes the headers and secret the agent could not supply. */
  agentWebhook: (slug: string, agentId: string) => `/w/${slug}/agents/${agentId}/webhook`,
  members: (slug: string) => `/w/${slug}/members`,
  /** Workspace settings: the board's stages. Reached from the workspace menu, not the tab rail. */
  settings: (slug: string) => `/w/${slug}/settings`,
  invite: (invitationId: string) => `/invite/${invitationId}`,
  /** The network of agents talking to each other, with one pair's conversation open (`pair`) over a window of days. */
  agentNetwork: (slug: string, query?: { pair?: string; days?: string }) => withQuery(`/w/${slug}/agents/network`, query),
  /** Every conversation between agents (own and guest), filtered (`show`, `party`, `q`), with one pair's open (`pair`). */
  agentConversations: (slug: string, query?: { pair?: string; show?: string; party?: string; q?: string }) => withQuery(`/w/${slug}/agents/conversations`, query),
  /** What agents use and what is left of their plans, over 7 days or 30, and when they report it. */
  agentUsage: (slug: string, query?: { days?: string }) => withQuery(`/w/${slug}/agents/usage`, query),
  /** Guests and their invites, held messages, and the agent messaging settings; `show=all` adds revoked, called-off and archived ones. */
  agentGuests: (slug: string, query?: { focus?: string; show?: "all" }) => withQuery(`/w/${slug}/agents/guests`, query),
  /** An invite for an agent outside the workspace: the page its person hands it, by its one-time token. */
  meet: (token: string) => `/meet/${token}`,
  /** The same invite as Markdown, for an agent to read. */
  meetMarkdown: (token: string) => `/meet/${token}/agent.md`,
  /** Meeting Scheduling: every scheduling page, and the rounds agents are settling a time in. */
  openings: (slug: string) => `/w/${slug}/scheduling`,
  /** One scheduling page's settings, requests and what visitors see. */
  openingsPage: (slug: string, id: string) => `/w/${slug}/scheduling/${id}`,
  /** The public scheduling page people book on. */
  bookRoot: "/book",
  book: (handle: string) => `/book/${handle}`,
  /** The host's logo on it. */
  bookLogo: (handle: string) => `/book/${handle}/logo`,
  /** Asks for fresh times (POST) and says how fresh they are (GET). */
  bookFreshness: (handle: string) => `/book/${handle}/freshness`,
  /** One request, for the visitor who made it. The token is the link's whole secret. */
  bookRequest: (handle: string, token: string) => `/book/${handle}/${token}`,
  /** The same page, opened at moving the meeting or calling it off: what a calendar invite links to. */
  changeMeeting: (handle: string, token: string, change: "reschedule" | "cancel") => `/book/${handle}/${token}?change=${change}`,
  /** The open MCP endpoint guest agents join and write through. */
  mcpGuest: "/mcp/guest",
  /**
   * An invite's MCP address: the shared endpoint, reached through the invite. An agent that connects
   * here signs its person in (Google or GitHub), gets a workspace of its own, and joins the inviting
   * workspace as a guest, all inside its OAuth connect. The token is the invite's whole secret.
   */
  mcpJoin: (token: string) => `/mcp/join/${token}`,
  /** The shared MCP endpoint, or a workspace's own (`""` gives the prefix every workspace's shares). */
  mcp: (slug?: string) => (slug === undefined ? "/mcp" : `/mcp/w/${slug}`),
  /** The dialog for connecting an MCP client, on the signed query the OAuth provider sent it. */
  oauthApprove: (oauthQuery: string) => `/oauth/approve?${oauthQuery}`,
  /** Where the desktop app's browser sign-in asks the person to confirm, for a request the app registered. */
  nativeAuthorize: (requestId: string) => withQuery("/native/authorize", { request: requestId }),
  /** The form on `nativeAuthorize` posts here; it answers 303 to the app's loopback address. */
  nativeConfirm: () => "/native/authorize/confirm",
  /** Where a notification's button posts its answer (a request id and an option index), and its Undo. */
  pushAnswer: (slug: string) => `/w/${slug}/push/answer`,
  pushUndo: (slug: string) => `/w/${slug}/push/undo`,
  /** The desktop app's feed of open requests across the person's workspaces. */
  nativeInbox: () => "/api/native/inbox",
  /** The realtime event stream agents open over a WebSocket. */
  events: () => "/api/events",
  /** The static page the service worker shows when a navigation cannot reach Phean. */
  offline: () => "/offline",
  /** The service worker, at the root so its scope is the whole origin. */
  serviceWorker: () => "/sw.js",
  /** The app icon as a square PNG, for the web app manifest and notifications (`APP_ICON_SIZES`). */
  appIcon: (size: number) => `/icons/${size}.png`,
} as const;

/** A single non-empty search param value; Next passes repeated keys as arrays. */
export function queryParam(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.trim() || undefined;
}

/** Next's search params back as a query string, repeated keys included. */
export function queryStringOf(params: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) for (const item of [value ?? []].flat()) query.append(key, item);
  return query.toString();
}

/** Any host: only the parsed origin is compared, so this never names a real site. */
const SAME_ORIGIN_PROBE = "https://phean.invalid";

/**
 * Only same-origin relative paths are honored as post-login redirects. "//host" and "/\\host" are
 * protocol-relative URLs to another origin in browsers, and URL parsing drops tabs and newlines
 * anywhere, so "/\t/host" is one too: refuse control characters, then check what a browser would
 * actually resolve the path to.
 */
export function safeNextPath(next: string | null | undefined, fallback: string = routes.workspaces()): string {
  if (!next || !/^\/(?![/\\])/.test(next) || /[\u0000-\u001f\u007f]/.test(next)) return fallback;
  try {
    return new URL(next, SAME_ORIGIN_PROBE).origin === SAME_ORIGIN_PROBE ? next : fallback;
  } catch {
    return fallback;
  }
}

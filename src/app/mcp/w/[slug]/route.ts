import { mcpHandler } from "@/server/entry";

/**
 * A workspace's own MCP URL, for clients that keep one login per URL. The handler reads the slug from
 * the path and refuses any credential whose agent works elsewhere.
 */
const handler = mcpHandler();

/** Long enough for wait_for_answers (at most MAX_WAIT_SECONDS) to hold a request open. */
export const maxDuration = 300;

// Every request is a POST and stands alone: no stream or session is held open. GET and DELETE, which
// 2025 clients sent for those, reach the handler only to be answered 405 with `Allow: POST`.
export { handler as DELETE, handler as GET, handler as POST };

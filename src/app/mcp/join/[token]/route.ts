import { mcpHandler } from "@/server/entry";

/**
 * An invite's MCP address. It serves exactly what the shared endpoint does, to any agent with a
 * credential; what it adds is the OAuth connect behind it, where the agent's person signs in, gets a
 * workspace and joins the inviting workspace as a guest (`oauth/approve`).
 */
const handler = mcpHandler();

/** Long enough for wait_for_answers (at most MAX_WAIT_SECONDS) to hold a request open. */
export const maxDuration = 300;

export { handler as DELETE, handler as GET, handler as POST };

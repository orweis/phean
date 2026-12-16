import { guestMcpHandler } from "@/server/entry";

const handler = guestMcpHandler();

/** Long enough for check_messages to wait for a reply (at most 240 seconds). */
export const maxDuration = 300;

// The guest endpoint: open, no sign-in. Each tool checks its invite token or guest key itself.
export { handler as DELETE, handler as GET, handler as POST };

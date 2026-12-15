import { SERVER_CARD_TYPE, discoveryJson, serverCard } from "@/server/agent-discovery";
import { appUrl } from "@/server/config";

// Read per request, so the addresses are the deployment's own rather than the build machine's.
export const dynamic = "force-dynamic";

/** Phean's MCP Server Card (SEP-2127): where to connect, which protocol revisions, how to sign in. */
export const GET = () => discoveryJson(serverCard(appUrl()), SERVER_CARD_TYPE);

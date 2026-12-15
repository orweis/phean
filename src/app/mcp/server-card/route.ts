import { SERVER_CARD_TYPE, discoveryJson, serverCard } from "@/server/agent-discovery";
import { appUrl } from "@/server/config";

export const dynamic = "force-dynamic";

/** The same Server Card at the location SEP-2127 reserves beside the Streamable HTTP endpoint. Public: it needs no token. */
export const GET = () => discoveryJson(serverCard(appUrl()), SERVER_CARD_TYPE);

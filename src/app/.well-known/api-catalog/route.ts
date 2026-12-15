import { apiCatalog, discoveryJson } from "@/server/agent-discovery";
import { appUrl } from "@/server/config";

export const dynamic = "force-dynamic";

/** The API catalog (RFC 9727): Phean's MCP endpoint and webhooks, with their descriptions and docs. */
export const GET = () => discoveryJson(apiCatalog(appUrl()), 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"');

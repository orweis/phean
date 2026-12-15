import { AI_CATALOG_TYPE, aiCatalog, discoveryJson } from "@/server/agent-discovery";
import { appUrl } from "@/server/config";

export const dynamic = "force-dynamic";

/** The domain's AI Catalog: the one place a client looks for this domain's MCP servers. */
export const GET = () => discoveryJson(aiCatalog(appUrl()), AI_CATALOG_TYPE);

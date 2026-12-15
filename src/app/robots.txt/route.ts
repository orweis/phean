import { appUrl } from "@/server/config";
import { robotsTxt } from "@/server/crawlers";

// Read per request, so the addresses are the deployment's own rather than the build machine's.
export const dynamic = "force-dynamic";

export const GET = () => new Response(robotsTxt(appUrl()), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });

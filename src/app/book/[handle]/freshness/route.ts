import type { Freshness } from "@/lib/openings";
import { openingsFreshness, refreshOpenings } from "@/server/entry";

const answer = (freshness: Freshness | null) => Response.json(freshness, { status: freshness ? 200 : 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } });

/** How fresh a page's times are, for a visitor's page that waits for the agent. */
export async function GET(_request: Request, { params }: RouteContext<"/book/[handle]/freshness">) {
  return answer(await openingsFreshness((await params).handle));
}

/** Someone opened the page: asks its agent for fresh times, when they are old enough. A link preview runs no script, so it never gets here. */
export async function POST(request: Request, { params }: RouteContext<"/book/[handle]/freshness">) {
  return answer(await refreshOpenings((await params).handle, request.headers));
}

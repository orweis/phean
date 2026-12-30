import { health } from "@/server/entry";

export const dynamic = "force-dynamic";

/** Liveness plus a database round trip, for uptime checks and post-deploy smoke tests. */
export const GET = health;

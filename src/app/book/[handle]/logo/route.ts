import { openingsLogo } from "@/server/entry";

/** The host's logo on their scheduling pages. Its address changes with it, so a browser may keep it. */
export async function GET(_request: Request, { params }: RouteContext<"/book/[handle]/logo">) {
  const logo = await openingsLogo((await params).handle);
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(logo, {
    headers: {
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
      "cache-control": "public, max-age=86400, immutable",
      "x-robots-tag": "noindex",
    },
  });
}

import { appUrl } from "@/server/config";
import { appMarkdown, blogIndexMarkdown, docMarkdown, docsIndexMarkdown, homeMarkdown, postMarkdown, privacyMarkdown } from "@/server/markdown-pages";

// Read per request, so the addresses are the deployment's own rather than the build machine's.
export const dynamic = "force-dynamic";

/** The Markdown for a site path's segments, or undefined where there is none. */
async function markdownFor(segments: string[], base: string): Promise<{ body: string; canonical: string } | undefined> {
  const [first, second, ...rest] = segments;
  if (rest.length) return undefined;
  const at = (path: string, body: string | undefined) => (body === undefined ? undefined : { body, canonical: `${base}${path}` });
  if (!first) return at("/", await homeMarkdown(base));
  if (first === "docs") return second ? at(`/docs/${second}`, await docMarkdown(second, base)) : at("/docs", await docsIndexMarkdown(base));
  if (first === "blog") return second ? at(`/blog/${second}`, await postMarkdown(second, base)) : at("/blog", await blogIndexMarkdown(base));
  if (first === "privacy" && !second) return at("/privacy", await privacyMarkdown(base));
  if (first === "app" && !second) return at("/sign-in", appMarkdown(base));
  return undefined;
}

/**
 * The public site's pages as Markdown. Reached through `next.config.ts`'s rewrites: `<page>.md`, or the
 * page's own address with `Accept: text/markdown`. Never reads the database.
 */
export async function GET(_request: Request, { params }: RouteContext<"/md/[[...path]]">) {
  const { path = [] } = await params;
  const page = await markdownFor(path, appUrl());
  if (!page) return new Response("Not found\n", { status: 404, headers: { "content-type": "text/markdown; charset=utf-8" } });
  return new Response(page.body, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      vary: "Accept",
      link: `<${page.canonical}>; rel="canonical"`,
      // A rough count (four characters a token), as Markdown for Agents sends, so an agent can budget before it reads.
      "x-markdown-tokens": String(Math.ceil(page.body.length / 4)),
      "cache-control": "public, max-age=300",
    },
  });
}

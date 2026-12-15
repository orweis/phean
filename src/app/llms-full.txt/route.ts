import { routes } from "@/lib/routes";
import { appUrl } from "@/server/config";
import { loadDocIndex } from "@/server/docs";
import { absoluteLinks } from "@/server/markdown-pages";

// Read per request, so the addresses are the deployment's own rather than the build machine's.
export const dynamic = "force-dynamic";

/** Every docs page in reading order, as one Markdown file for agents that read docs whole, with each page's address and links that work outside the site. */
export async function GET() {
  const pages = await loadDocIndex();
  const base = appUrl();
  const body = pages
    .map((page) => `# ${page.title}\n\n> ${page.description}\n\nSource: ${base}${page.slug === "index" ? routes.docs() : routes.docs(page.slug)}\n\n${absoluteLinks(page.body, base).trim()}`)
    .join("\n\n---\n\n");
  return new Response(`${body}\n`, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300" } });
}

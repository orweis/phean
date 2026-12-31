import type { Metadata } from "next";

import { LeadStory, Pager, PostGrid, SectionLabel, TagList } from "@/components/blog/blog-parts";
import { JsonLd } from "@/components/site/json-ld";
import { NightBar } from "@/components/site/night-bar";
import { SiteFooter } from "@/components/site/site-footer";
import { routes } from "@/lib/routes";
import { socialImage, socialMetadata } from "@/lib/social";
import { appUrl } from "@/server/config";
import { BLOG_PAGE_SIZE, leadPost, loadPosts, tagsOf } from "@/server/blog";
import { breadcrumbSchema } from "@/server/site-schema";

const TITLE = "The Phean blog";
const LEDE = "Notes on running fleets of agents, and the calls that stay with people.";
const DESCRIPTION = "Notes on running AI agents and personal assistants: task management flipped, agent fleets, and the calls that stay with people.";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { absolute: `${TITLE}: agents, assistants and the calls that stay yours` },
  description: DESCRIPTION,
  alternates: { canonical: routes.blog(), types: { "application/rss+xml": routes.blogFeed(), "text/markdown": `${routes.blog()}.md` } },
  ...socialMetadata({ title: TITLE, description: DESCRIPTION, path: routes.blog(), image: socialImage("blog", "The Phean blog: agents, assistants and the calls that stay yours.") }),
};

/** The blog's front page: the lead story, then every other story newest first, a page at a time, then the tags. */
export default async function BlogHome({ searchParams }: PageProps<"/blog">) {
  const { page: pageParam } = await searchParams;
  const posts = await loadPosts();
  const lead = leadPost(posts);
  const rest = posts.filter((post) => post !== lead);
  const pages = Math.max(1, Math.ceil(rest.length / BLOG_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.parseInt(typeof pageParam === "string" ? pageParam : "1", 10) || 1));
  const shown = rest.slice((page - 1) * BLOG_PAGE_SIZE, page * BLOG_PAGE_SIZE);
  const tags = tagsOf(posts);

  const front = page === 1 ? lead : undefined;

  return (
    <>
      <main className="flex-1">
        <JsonLd
          data={[
            {
              "@context": "https://schema.org",
              "@type": "Blog",
              name: TITLE,
              description: DESCRIPTION,
              url: `${appUrl()}${routes.blog()}`,
              publisher: { "@id": `${appUrl()}/#organization` },
              blogPost: posts.map((post) => ({
                "@type": "BlogPosting",
                headline: post.title,
                url: `${appUrl()}${routes.blog(post.slug)}`,
                datePublished: post.date,
                author: { "@type": "Person", name: post.author.name },
              })),
            },
            breadcrumbSchema([{ name: "Blog", path: routes.blog() }]),
          ]}
        />
        <NightBar />
        {front ? (
          <LeadStory post={front} title={TITLE} lede={LEDE} />
        ) : (
          <header className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 lg:pt-16">
            <h1 className="display text-[clamp(2.75rem,5.4vw,5rem)] text-ink">{TITLE}</h1>
          </header>
        )}
        <div className="mx-auto max-w-7xl px-4 pb-24 sm:px-6">
          {shown.length > 0 && (
            <section aria-labelledby="all-stories" className="mt-16 scroll-mt-20 lg:mt-24">
              <SectionLabel id="all-stories">{front ? "More stories" : "All stories"}</SectionLabel>
              <PostGrid posts={shown} />
              <Pager page={page} pages={pages} />
            </section>
          )}

          {tags.length > 0 && (
            <section aria-labelledby="tags-heading" className="mt-20">
              <SectionLabel id="tags-heading">Browse by tag</SectionLabel>
              <TagList tags={tags} />
            </section>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

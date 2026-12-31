import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BlogCrumbs, PostGrid, SectionLabel, TagList } from "@/components/blog/blog-parts";
import { SiteFooter } from "@/components/site/site-footer";
import { routes } from "@/lib/routes";
import { socialImage, socialMetadata } from "@/lib/social";
import { loadPosts, tagsOf } from "@/server/blog";

export const dynamicParams = false;

export async function generateStaticParams() {
  return tagsOf(await loadPosts()).map((tag) => ({ tag: tag.slug }));
}

async function findTag(slug: string) {
  const posts = await loadPosts();
  const tags = tagsOf(posts);
  const tag = tags.find((candidate) => candidate.slug === slug);
  return tag && { tag, tags, posts: posts.filter((post) => post.tags.some((each) => each.slug === slug)) };
}

export async function generateMetadata({ params }: PageProps<"/blog/tag/[tag]">): Promise<Metadata> {
  const found = await findTag((await params).tag);
  if (!found) return {};
  const description = `Stories on the Phean blog tagged ${found.tag.name}.`;
  return {
    title: `${found.tag.name} · Blog`,
    description,
    alternates: { canonical: routes.blogTag(found.tag.slug) },
    ...socialMetadata({ title: `${found.tag.name} · The Phean blog`, description, path: routes.blogTag(found.tag.slug), image: socialImage("blog", "The Phean blog.") }),
  };
}

/** The stories that carry one tag, newest first, with every tag to move between them. */
export default async function BlogTagPage({ params }: PageProps<"/blog/tag/[tag]">) {
  const found = await findTag((await params).tag);
  if (!found) notFound();
  const { tag, tags, posts } = found;
  return (
    <>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-10 pb-24 sm:px-6 lg:pt-16">
        <header className="max-w-3xl">
          <BlogCrumbs />
          <h1 className="display mt-3 text-[clamp(2.75rem,5.4vw,5rem)] text-ink">{tag.name}</h1>
          <p className="mt-3 text-lg text-ink-2">
            {posts.length} {posts.length === 1 ? "story" : "stories"}
          </p>
        </header>
        <section aria-labelledby="tag-stories" className="mt-10">
          <h2 id="tag-stories" className="sr-only">{`Stories tagged ${tag.name}`}</h2>
          <PostGrid posts={posts} />
        </section>
        <section aria-labelledby="all-tags" className="mt-20">
          <SectionLabel id="all-tags">Browse by tag</SectionLabel>
          <TagList tags={tags} current={tag.slug} label="All tags" />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AnalyticsPage } from "@/components/analytics";
import { AuthorCard, BlogCrumbs, PostCard, PostCover, PostMeta, SectionLabel, TagList } from "@/components/blog/blog-parts";
import { ShareLinks } from "@/components/blog/share-links";
import { MarkdownView } from "@/components/documents/markdown-view";
import { artEntry } from "@/components/marketing/art";
import { NightBar } from "@/components/site/night-bar";
import { OutlineFold, OutlineList } from "@/components/site/outline";
import { SiteClose } from "@/components/site/site-close";
import { SiteFooter } from "@/components/site/site-footer";
import { routes } from "@/lib/routes";
import { appUrl } from "@/server/config";
import { loadPost, loadPosts, relatedPosts } from "@/server/blog";

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await loadPosts()).map((post) => ({ slug: post.slug }));
}

/** The image link previews get: the cover's 1200x630 JPEG, or its largest WebP. */
function coverImage(cover: Parameters<typeof artEntry>[0]) {
  const { files, alt } = artEntry(cover);
  const image = files.find((file) => file.format === "jpeg") ?? files.filter((file) => file.format === "webp").at(-1) ?? files.at(-1)!;
  return { url: image.path, width: image.width, height: image.height, alt };
}

export async function generateMetadata({ params }: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const post = await loadPost((await params).slug);
  if (!post) return {};
  const image = coverImage(post.cover);
  return {
    metadataBase: new URL(appUrl()),
    title: `${post.title} · Blog`,
    description: post.description,
    authors: [{ name: post.author.name, url: routes.blogAuthor(post.author.slug) }],
    keywords: post.tags.map((tag) => tag.name),
    alternates: { canonical: routes.blog(post.slug), types: { "application/rss+xml": routes.blogFeed(), "text/markdown": `${routes.blog(post.slug)}.md` } },
    openGraph: {
      type: "article",
      siteName: "Phean",
      title: post.title,
      description: post.description,
      url: routes.blog(post.slug),
      publishedTime: post.date,
      authors: [post.author.name],
      tags: post.tags.map((tag) => tag.name),
      images: [image],
    },
    twitter: { card: "summary_large_image", title: post.title, description: post.description, images: [image] },
  };
}

/** The post as structured data, for search engines: the article and where it sits on the site. */
function StructuredData({ post, url }: { post: NonNullable<Awaited<ReturnType<typeof loadPost>>>; url: string }) {
  const base = appUrl();
  const graph = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
      headline: post.title,
      description: post.description,
      image: [`${base}${coverImage(post.cover).url}`],
      datePublished: post.date,
      author: { "@type": "Person", name: post.author.name, url: `${base}${routes.blogAuthor(post.author.slug)}` },
      publisher: { "@type": "Organization", name: "Phean", logo: { "@type": "ImageObject", url: `${base}/icon.svg` } },
      keywords: post.tags.map((tag) => tag.name).join(", "),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Phean", item: `${base}/` },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${base}${routes.blog()}` },
        { "@type": "ListItem", position: 3, name: post.title, item: url },
      ],
    },
  ];
  // JSON in a script tag: escape "<" so a title can never close the tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, "\\u003c") }} />;
}

/**
 * One post, breadcrumbs, the title and summary, the cover, the byline
 * with share links; then the story in a reading column with its outline and tags beside it, the writer,
 * stories to read next, and a closing call to action.
 */
export default async function BlogPostPage({ params }: PageProps<"/blog/[slug]">) {
  const { slug } = await params;
  const [post, posts] = await Promise.all([loadPost(slug), loadPosts()]);
  if (!post) notFound();
  const url = `${appUrl()}${routes.blog(post.slug)}`;
  const next = relatedPosts(post, posts);

  return (
    <>
      <main className="flex-1">
        <NightBar />
        <StructuredData post={post} url={url} />
        <AnalyticsPage post_slug={post.slug} />
        <article>
          <header className="mx-auto max-w-5xl px-4 pt-8 sm:px-6 lg:pt-12">
            <BlogCrumbs />
            <h1 className="display mt-4 max-w-4xl text-[clamp(2.5rem,5vw,4.5rem)] text-ink">{post.title}</h1>
            <p className="mt-5 max-w-3xl text-lg leading-relaxed text-ink-2">{post.description}</p>
            <PostCover post={post} sizes="(min-width: 1024px) 64rem, 100vw" className="mt-8" priority />
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-6">
              <PostMeta post={post} />
              <ShareLinks url={url} title={post.title} />
            </div>
          </header>

          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_14rem] lg:gap-12">
            <div className="min-w-0 py-8">
              <OutlineFold title="In this story" items={post.outline} />
              <div className="docs-body long-read max-w-[72ch]">
                <MarkdownView source={post.body} headings="anchored" />
              </div>

              <section aria-labelledby="written-by" className="mt-14 border-t border-rule pt-8">
                <h2 id="written-by" className="mb-5 font-display text-2xl font-bold tracking-title text-ink">
                  Written by
                </h2>
                <AuthorCard author={post.author} />
              </section>
            </div>

            <aside className="hidden lg:block">
              <div className="sticky top-20 space-y-8 py-8">
                <OutlineList title="In this story" items={post.outline} />
                {post.tags.length > 0 && (
                  <div>
                    <h2 className="mb-2 text-xs font-semibold text-muted">Tags</h2>
                    <TagList tags={post.tags} label="This story's tags" />
                  </div>
                )}
              </div>
            </aside>
          </div>
        </article>

        {next.length > 0 && (
          <section aria-labelledby="read-next" className="mx-auto max-w-5xl px-4 pt-10 pb-24 sm:px-6">
            <SectionLabel id="read-next">Read next</SectionLabel>
            <ul className="grid gap-x-8 gap-y-12 md:grid-cols-3">
              {next.map((other) => (
                <li key={other.slug}>
                  <PostCard post={other} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <SiteClose id="blog-cta" start={{ href: routes.signUp(), label: "Create a workspace", cta: "section_post_create_workspace" }} docsCta="section_post_read_docs" location="section:post" />
      </main>
      <SiteFooter night />
    </>
  );
}

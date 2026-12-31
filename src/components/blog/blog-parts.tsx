import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { Art } from "@/components/marketing/art";
import { ButtonLink } from "@/components/ui/button";
import { cx } from "@/lib/cx";
import { dayOf } from "@/lib/dates";
import { formatLongDay } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { BlogAuthor, BlogPost, BlogTag } from "@/server/blog";

/*
 * The blog's building blocks: the lead story in its own night, a grid of story cards, tag capsules, and
 * the writer under a post. Covers are the site's own illustrations, in the landing page's art window.
 */

/** A writer's photo, or their initial on a disc when there is none. Decorative: the name is always beside it. */
export function AuthorPhoto({ author, size = "sm" }: { author: BlogAuthor; size?: "sm" | "lg" }) {
  const box = size === "lg" ? "size-16 text-xl" : "size-8 text-sm";
  return author.image ? (
    // A 200px square served as is; next/image would only resize it.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={author.image} alt="" width={200} height={200} className={cx("shrink-0 rounded-full object-cover ring-1 ring-rule", box)} />
  ) : (
    <span aria-hidden className={cx("flex shrink-0 items-center justify-center rounded-full bg-accent-tint font-bold text-accent-ink", box)}>
      {author.name.slice(0, 1)}
    </span>
  );
}

/** "Or Weis · 20 November 2026 · 6 min read". The author links to their page unless `plain`. */
export function PostMeta({ post, plain = false, onNight = false, className }: { post: BlogPost; plain?: boolean; onNight?: boolean; className?: string }) {
  return (
    <p className={cx("flex flex-wrap items-center gap-x-2 gap-y-1 text-sm", onNight ? "text-dusk-muted" : "text-muted", className)}>
      {plain ? (
        <span className={cx("font-semibold", onNight ? "text-dusk-ink" : "text-ink-2")}>{post.author.name}</span>
      ) : (
        <Link href={routes.blogAuthor(post.author.slug)} className="flex items-center gap-2 font-semibold text-ink-2 hover:text-ink">
          <AuthorPhoto author={post.author} />
          {post.author.name}
        </Link>
      )}
      <span aria-hidden>·</span>
      <time dateTime={post.date}>{formatLongDay(dayOf(post.date))}</time>
      <span aria-hidden>·</span>
      <span>{post.readingMinutes} min read</span>
    </p>
  );
}

/** A post's cover: its illustration cropped to 16:9 in a rounded frame. */
export function PostCover({ post, sizes, className, priority = false }: { post: BlogPost; sizes: string; className?: string; priority?: boolean }) {
  return (
    <div className={cx("relative aspect-video overflow-hidden art-window bg-fill", className)}>
      <Art
        id={post.cover}
        decorative
        priority={priority}
        eager={priority}
        sizes={sizes}
        className="absolute inset-0 size-full object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.03]"
      />
    </div>
  );
}

/** The way back from a story, a tag or a writer; the page's own title follows it, so the trail stops here. */
export function BlogCrumbs() {
  const link = "inline-flex min-h-11 items-center hover:text-ink";
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex items-center gap-1.5 text-sm text-muted">
        <li>
          <Link href={routes.home()} className={link}>
            Home
          </Link>
        </li>
        <li aria-hidden>
          <ChevronRight className="size-3.5" />
        </li>
        <li>
          <Link href={routes.blog()} className={link}>
            Blog
          </Link>
        </li>
      </ol>
    </nav>
  );
}

/** Tag capsules, each leading to its posts. */
export function TagList({ tags, current, label = "Tags" }: { tags: (BlogTag & { count?: number })[]; current?: string; label?: string }) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {tags.map((tag) => {
        const selected = tag.slug === current;
        return (
          <li key={tag.slug}>
            <Link
              href={routes.blogTag(tag.slug)}
              aria-current={selected ? "page" : undefined}
              data-selected={selected || undefined}
              className={cx(
                "inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ring-1 ring-inset lg:h-9",
                selected ? "bg-accent-tint text-accent-ink ring-accent/30" : "bg-panel text-ink-2 ring-rule hover:text-ink hover:ring-edge",
              )}
            >
              {tag.name}
              {tag.count !== undefined && <span className="font-normal text-muted">{tag.count}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The front page opens on its lead story: the words in the evening, and the story's picture rising out of the
 * same dark, with no frame. On a phone the picture comes first and the summary stays in the story.
 */
export function LeadStory({ post, title, lede }: { post: BlogPost; title: string; lede: string }) {
  return (
    <section aria-labelledby="blog-heading" data-dusk data-night className="dusk relative isolate flex flex-col overflow-hidden lg:block">
      <div className="mx-auto w-full max-w-7xl px-4 max-lg:contents sm:px-6 lg:flex lg:min-h-[min(46rem,58vw)] lg:flex-col lg:justify-between lg:pt-12 lg:pb-14">
        <header className="max-w-md max-lg:px-4 max-lg:pt-8 sm:max-lg:px-6">
          <h1 id="blog-heading" className="font-display text-2xl font-bold tracking-title text-dusk-ink">
            {title}
          </h1>
          <p className="mt-1.5 text-md leading-relaxed text-dusk-muted">{lede}</p>
        </header>
        <article className="max-w-xl max-lg:order-last max-lg:px-4 max-lg:pt-3 max-lg:pb-12 sm:max-lg:px-6 lg:mt-10">
          <h2 className="display text-[clamp(2.25rem,4.1vw,4rem)] text-dusk-ink">{post.title}</h2>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-dusk-ink max-lg:hidden">{post.description}</p>
          <PostMeta post={post} plain onNight className="mt-5" />
          <ButtonLink href={routes.blog(post.slug)} variant="signal" size="lg" className="mt-7">
            Read the story<span className="sr-only">: {post.title}</span>
          </ButtonLink>
        </article>
      </div>
      <div className="lead-art relative -z-10 -mt-4 aspect-[4/3] lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:aspect-auto lg:w-[62%] 2xl:w-[54%]">
        <Art id={post.cover} decorative priority eager sizes="(min-width: 64rem) 62vw, 100vw" className="size-full object-cover object-[25%_50%]" />
      </div>
    </section>
  );
}

/** One story in a grid. The whole card is the link; its title names it. */
export function PostCard({ post, headingLevel = 3 }: { post: BlogPost; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <article className="group relative flex h-full flex-col">
      <PostCover post={post} sizes="(min-width: 1280px) 24rem, (min-width: 768px) 45vw, 100vw" />
      <Heading className="mt-5 font-display text-2xl leading-tight font-bold tracking-title text-balance text-ink">
        <Link href={routes.blog(post.slug)} className="after:absolute after:inset-0 group-hover:underline group-hover:underline-offset-4">
          {post.title}
        </Link>
      </Heading>
      <p className="mt-2 line-clamp-3 text-md leading-relaxed text-ink-2">{post.description}</p>
      <PostMeta post={post} plain className="mt-auto pt-4" />
    </article>
  );
}

/** A grid of story cards. */
export function PostGrid({ posts, headingLevel }: { posts: BlogPost[]; headingLevel?: 2 | 3 }) {
  return (
    <ul className="grid gap-x-8 gap-y-12 md:grid-cols-2 xl:grid-cols-3">
      {posts.map((post) => (
        <li key={post.slug}>
          <PostCard post={post} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}

/** What a group of stories is, in the display face. */
export function SectionLabel({ id, children }: { id?: string; children: string }) {
  return (
    <h2 id={id} className="mb-8 display text-[clamp(1.75rem,3vw,2.5rem)] text-ink">
      {children}
    </h2>
  );
}

/** The writer under a post, or at the top of their page. */
export function AuthorCard({ author, linkToPage = true }: { author: BlogAuthor; linkToPage?: boolean }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
      <AuthorPhoto author={author} size="lg" />
      <div className="min-w-0">
        <p className="font-semibold text-ink">{author.name}</p>
        <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-2">{author.bio}</p>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {linkToPage && (
            <Link href={routes.blogAuthor(author.slug)} className="font-semibold link">
              More from {author.name.split(" ")[0]}
            </Link>
          )}
          {author.linkedin && (
            <a href={author.linkedin} target="_blank" rel="noopener noreferrer" className="text-ink-2 link hover:text-ink">
              LinkedIn<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          {author.x && (
            <a href={author.x} target="_blank" rel="noopener noreferrer" className="text-ink-2 link hover:text-ink">
              X<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </p>
      </div>
    </div>
  );
}

/** Previous and next links over a list of stories that runs past one page. */
export function Pager({ page, pages }: { page: number; pages: number }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="More stories" className="mt-12 flex items-center justify-center gap-4 text-sm">
      {page > 1 && (
        <Link href={`${routes.blog(undefined, page - 1)}#all-stories`} className="font-semibold link">
          Newer stories
        </Link>
      )}
      <span className="text-muted">
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Link href={`${routes.blog(undefined, page + 1)}#all-stories`} className="font-semibold link">
          Older stories
        </Link>
      )}
    </nav>
  );
}

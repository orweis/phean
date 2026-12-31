import { ArrowUpRight } from "lucide-react";
import Link from "next/link";

import { ConsentLink } from "@/components/analytics";
import { AppearancePicker } from "@/components/appearance-picker";
import { LogoMark } from "@/components/logo";
import { MotionToggle } from "@/components/marketing/motion-toggle";
import { ThemePicker } from "@/components/theme-picker";
import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";
import { loadPosts } from "@/server/blog";
import { getAppearance, getTheme } from "@/server/web";

import { FoldGroup } from "./fold-group";
import { AGENT_LINKS, DEVELOPER_LINKS, GITHUB_URL, PRODUCT, RESOURCE_LINKS, USE_CASE_LINKS, type SiteGroup } from "./site-links";

/** One group of the site map. On a phone it folds under its title; from 640px it is an open column. */
function FooterColumn({ group }: { group: SiteGroup }) {
  return (
    <FoldGroup title={group.title}>
      <ul className="text-sm max-sm:pb-4 sm:mt-3 lg:space-y-2.5">
        {group.links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className="inline-flex items-center gap-1 text-ink-2 max-lg:min-h-11 max-lg:py-2 hover:text-ink hover:underline"
            >
              {link.label}
              {link.external && (
                <>
                  <ArrowUpRight aria-hidden className="size-3.5 text-muted" />
                  <span className="sr-only">(opens in a new tab)</span>
                </>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </FoldGroup>
  );
}

/**
 * The marketing site's footer: the whole site map in columns (product, use cases, agents, developers,
 * resources with the newest stories), then the brand line, the theme and appearance pickers, and the
 * licence. Under 640px each column folds under its title. `night` goes on from a night band above it, with no edge.
 */
export async function SiteFooter({ roomy = false, night = false }: { roomy?: boolean; night?: boolean }) {
  const [posts, theme, appearance] = await Promise.all([loadPosts(), getTheme(), getAppearance()]);
  const latest: SiteGroup = { title: "From the blog", links: posts.slice(0, 3).map((post) => ({ href: routes.blog(post.slug), label: post.title })) };

  return (
    <footer data-night={night || undefined} className={night ? "night-surface bg-paper" : "border-t border-rule bg-fill/40"}>
      <div className={cx("mx-auto max-w-7xl px-4 py-14 sm:px-6", roomy && "lg:px-12")}>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
          {/* On a phone the brand line, the links and then the pickers; from lg the pickers stand under the brand line. */}
          <div className="max-lg:contents">
            <div>
              <Link href={routes.home()} className="inline-flex items-center gap-2 font-display text-lg font-bold text-ink">
                <LogoMark className="size-6" />
                Phean
              </Link>
              <p className="mt-3 max-w-xs text-sm leading-relaxed text-ink-2">
                The decision center for your fleet of AI agents and personal assistants. Agents do the tasks; you decide what matters.
              </p>
              <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <Link href={routes.signUp()} className="font-semibold link" data-cta="footer_create_workspace" data-cta-location="footer">
                  Create a workspace
                </Link>
                <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="text-ink-2 link hover:text-ink">
                  Star on GitHub<span className="sr-only"> (opens in a new tab)</span>
                </a>
              </p>
            </div>
            <div className="grid gap-4 max-lg:order-last max-lg:max-w-80 lg:mt-8">
              <ThemePicker initial={theme} compact />
              <AppearancePicker initial={appearance} />
              {/* The homepage's agents never stand quite still. */}
              {night && (
                <div className="-ml-3">
                  <MotionToggle />
                </div>
              )}
            </div>
          </div>
          <div className="grid gap-x-6 sm:grid-cols-3 sm:gap-y-10 xl:grid-cols-5">
            <FooterColumn group={PRODUCT} />
            <FooterColumn group={USE_CASE_LINKS} />
            <FooterColumn group={AGENT_LINKS} />
            <FooterColumn group={DEVELOPER_LINKS} />
            <div className="grid gap-x-6 sm:gap-y-10">
              <FooterColumn group={RESOURCE_LINKS} />
              {latest.links.length > 0 && <FooterColumn group={latest} />}
            </div>
          </div>
        </div>

        <div className="mt-12 border-t border-rule pt-8">
          <p className="text-sm text-muted">
            Phean is open source under the MIT license. Names and marks of agents are their makers&apos; trademarks.{" "}
            <ConsentLink className="link text-ink-2 hover:text-ink" />
          </p>
        </div>
      </div>
    </footer>
  );
}

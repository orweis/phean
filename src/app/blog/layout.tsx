import { SiteHeader } from "@/components/site/site-header";

/** The blog: the site's bar with Blog marked, then the page, which brings its own footer (a story's goes on from its closing night). */
export default function BlogLayout({ children }: LayoutProps<"/blog">) {
  return (
    <div className="fleet-page flex min-h-dvh flex-col">
      <SiteHeader current="blog" />
      {children}
    </div>
  );
}

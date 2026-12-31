import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";

/** The docs site under the website's sky: the front page, and the reading pages with their rail (`(pages)`). */
export default function DocsLayout({ children }: LayoutProps<"/docs">) {
  return (
    <div data-docs className="min-h-dvh">
      <SiteHeader current="docs" />
      {children}
      <SiteFooter />
    </div>
  );
}

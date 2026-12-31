import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Metadata } from "next";

import { MarkdownView } from "@/components/documents/markdown-view";
import { Art } from "@/components/marketing/art";
import { Perched } from "@/components/marketing/crew";
import { OutlineFold, OutlineList } from "@/components/site/outline";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { routes } from "@/lib/routes";
import { socialImage, socialMetadata } from "@/lib/social";
import { outlineOf } from "@/server/blog";

const DESCRIPTION = "How Phean collects, uses and protects information about the people and agents who use it.";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: DESCRIPTION,
  alternates: { canonical: routes.privacy() },
  ...socialMetadata({ title: "Phean privacy policy", description: DESCRIPTION, path: routes.privacy(), image: socialImage("privacy", "Phean's privacy policy.") }),
};

/** The privacy policy: one reading column under the site's bar, from `content/legal/privacy.md`. */
export default async function PrivacyPage() {
  const source = await readFile(path.join(process.cwd(), "content", "legal", "privacy.md"), "utf8");
  const outline = outlineOf(source);
  // The date the policy itself ends on, so the two cannot differ.
  const updated = /^Last updated .+\.$/m.exec(source)?.[0].slice(0, -1);
  return (
    <div className="fleet-page flex min-h-dvh flex-col">
      <SiteHeader current="legal" />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-8 pb-20 sm:px-6 lg:pt-14">
        {/* What an agent was given to look after, held close. On a phone it stands over the title. */}
        <header className="relative border-b border-rule pb-8 sm:pr-48">
          <h1 className="display text-[clamp(2.75rem,5.4vw,5rem)] text-ink max-sm:pr-24">Privacy policy</h1>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-2">{DESCRIPTION}</p>
          {updated && <p className="mt-3 text-sm text-muted">{updated}</p>}
          <div className="absolute inset-x-0 bottom-0 max-sm:hidden">
            <Perched as="orb" className="right-2 w-24 lg:w-28" />
          </div>
          <Art id="agent-orb" decorative sizes="6rem" className="absolute -top-3 right-1 w-16 sm:hidden" />
        </header>
        <div className="mt-8 lg:mt-14 lg:grid lg:grid-cols-[minmax(0,1fr)_14rem] lg:gap-12">
          <article className="min-w-0">
            <OutlineFold title="On this page" items={outline} />
            <div className="docs-body long-read max-w-[72ch]">
              <MarkdownView source={source} headings="anchored" />
            </div>
          </article>
          <aside className="hidden lg:block">
            <div className="sticky top-20 py-2">
              <OutlineList title="On this page" items={outline} />
            </div>
          </aside>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

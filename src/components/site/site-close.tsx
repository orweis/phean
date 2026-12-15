import { Art } from "@/components/marketing/art";
import { ButtonLink } from "@/components/ui/button";
import { routes } from "@/lib/routes";

/** The site's last word, on the landing page and under every blog post: the finished pot, and the way in. */
export function SiteClose({
  id,
  lede,
  start,
  docsCta,
  location,
  "data-section": section,
}: {
  id: string;
  lede?: string;
  start: { href: string; label: string; cta: string };
  docsCta: string;
  /** Where on the site the clicks come from, for analytics (`section:close`). */
  location: string;
  "data-section"?: string;
}) {
  return (
    <section data-section={section} aria-labelledby={id} data-dusk className="dusk overflow-hidden">
      <div className="mx-auto grid max-w-7xl items-center gap-x-10 px-4 pt-20 sm:px-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:pt-0">
        <div className="lg:py-28">
          <h2 id={id} className="display text-[clamp(2.5rem,5.4vw,4.75rem)] text-dusk-ink">
            Your agents are already doing the work. Give them one place to ask.
          </h2>
          {lede && <p className="mt-6 max-w-xl text-lg leading-relaxed text-dusk-muted">{lede}</p>}
          <div className="mt-9 flex flex-wrap gap-3">
            <ButtonLink href={start.href} variant="signal" size="lg" data-cta={start.cta} data-cta-location={location}>
              {start.label}
            </ButtonLink>
            <ButtonLink href={routes.docs()} variant="dusk" size="lg" className="ring-1 ring-dusk-muted/40 ring-inset" data-cta={docsCta} data-cta-location={location}>
              Read the docs
            </ButtonLink>
          </div>
        </div>
        <Art id="amphora" decorative sizes="(min-width: 80rem) 34rem, (min-width: 64rem) 44vw, 100vw" className="mx-auto h-auto w-full max-w-md lg:max-w-none" />
      </div>
    </section>
  );
}

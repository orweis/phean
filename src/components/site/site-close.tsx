import { Art } from "@/components/marketing/art";
import { ButtonLink } from "@/components/ui/button";
import { routes } from "@/lib/routes";

/** The site's last word, on the landing page and under every blog post: the crew resting by the boulder, and the way in. */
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
    <section data-section={section} aria-labelledby={id} data-dusk data-night className="dusk crest night-close relative isolate overflow-hidden">
      <div className="mx-auto w-full max-w-7xl px-4 pt-24 sm:px-6 lg:py-40">
        <div className="max-w-[36rem]">
          <h2 id={id} className="display text-[clamp(2.25rem,4.6vw,4rem)] text-dusk-ink">
            Your agents are already doing the work. Give them one place to ask.
          </h2>
          {lede && <p className="mt-5 max-w-md text-lg leading-relaxed text-dusk-muted">{lede}</p>}
          <div className="mt-9 flex flex-wrap gap-3">
            <ButtonLink href={start.href} variant="signal" size="lg" data-cta={start.cta} data-cta-location={location}>
              {start.label}
            </ButtonLink>
            <ButtonLink href={routes.docs()} variant="dusk" size="lg" className="ring-1 ring-dusk-muted/40 ring-inset" data-cta={docsCta} data-cta-location={location}>
              Read the docs
            </ButtonLink>
          </div>
        </div>
      </div>
      <div className="relative -z-10 h-72 sm:h-96 lg:absolute lg:inset-0 lg:h-auto">
        <Art id="cta-band" decorative sizes="(min-width: 64rem) 100vw, 220vw" className="night-edge size-full object-cover object-[86%_100%]" />
      </div>
      <span aria-hidden className="into-footer" />
    </section>
  );
}

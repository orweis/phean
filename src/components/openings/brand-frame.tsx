import type { CSSProperties, ReactNode } from "react";

import { brandVariables } from "@/lib/brand";
import type { Brand } from "@/server/domain/openings-brand";

/** A public scheduling page in its host's own look: their logo or name on top, and their colour on what a visitor acts on. */
export function BrandFrame({ brand, children }: { brand: Brand | null; children: ReactNode }) {
  if (!brand) return children;
  return (
    <div data-brand style={brand.color ? (brandVariables(brand.color) as CSSProperties) : undefined}>
      <BrandMark {...brand} />
      {children}
    </div>
  );
}

/** The host's logo, or their name without one, linked to their site. */
export function BrandMark({ name, url, logo }: Omit<Brand, "color">) {
  if (!logo && !name) return null;
  const mark = logo ? (
    // A small image from Phean's own address, already sized: nothing for the image optimiser to do.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} alt={name || "The host's logo"} className="logo-plate box-content max-h-12 w-auto max-w-60 object-contain" />
  ) : (
    <span className="text-lg font-bold wrap-anywhere text-ink">{name}</span>
  );
  return (
    <div className="mb-5 flex min-h-12 items-center justify-center text-center">
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="link rounded-md">
          {mark}
        </a>
      ) : (
        mark
      )}
    </div>
  );
}

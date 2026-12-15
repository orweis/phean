import manifest from "../../../public/marketing/manifest.json";

import { cx } from "@/lib/cx";

/*
 * The site's illustrations (public/marketing, listed with their alt text in manifest.json), each
 * pre-encoded as AVIF and WebP at a few widths. A <picture> serves them as they are, with the width
 * and height of the largest file so the page never shifts as one arrives. Below the fold they load
 * lazily; the hero asks for high priority instead. They are vase paintings on the site's exact
 * pigments (app/site.css): `ground` says which one a picture was painted on, so hang it on that band.
 */

export type ArtId =
  | "crew-a"
  | "crew-b"
  | "boulder"
  | "frieze-push"
  | "frieze-call"
  | "frieze-again"
  | "decisions"
  | "flip"
  | "assistants"
  | "memory"
  | "hearback"
  | "amphora"
  | "auth"
  | "spot-boulder"
  | "spot-signal"
  | "og-card"
  | BlogCoverId;

/** The blog's covers, one per post, drawn for it (public/blog/covers). */
export type BlogCoverId = "blog-launch" | "blog-flip" | "blog-assistants" | "blog-fleets";

interface ArtFile {
  path: string;
  width: number;
  height: number;
  format: string;
}

interface ArtEntry {
  id: string;
  files: ArtFile[];
  alt: string;
  /** The ground it was painted on: clay, glaze, slip, or any for a cut-out. */
  ground: string;
}

const ART = new Map<string, ArtEntry>((manifest as ArtEntry[]).map((entry) => [entry.id, entry]));

/** One illustration's manifest entry; throws at render if the id is missing, so a renamed file fails the build. */
export function artEntry(id: ArtId): ArtEntry {
  const entry = ART.get(id);
  if (!entry) throw new Error(`No illustration "${id}" in public/marketing/manifest.json`);
  return entry;
}

const srcSet = (files: ArtFile[]) => files.map(({ path, width }) => `${path} ${width}w`).join(", ");

export interface ArtProps {
  id: ArtId;
  /** The `sizes` the browser picks a width by. */
  sizes: string;
  className?: string;
  /** Decorative where the words beside it already say it; the manifest's alt otherwise. */
  decorative?: boolean;
  /** The hero's art: fetched first. */
  priority?: boolean;
  /** Fetched with the page rather than as it nears the screen, at low priority. */
  eager?: boolean;
  /** Which of a walk's drawings this is (RollingCrew). */
  frame?: "a" | "b";
}

export function Art({ id, sizes, className, decorative = false, priority = false, eager = false, frame }: ArtProps) {
  const { files, alt, ground } = artEntry(id);
  const avif = files.filter((file) => file.format === "avif");
  const webp = files.filter((file) => file.format === "webp");
  const largest = webp.at(-1) ?? files.at(-1)!;
  return (
    // The picture has no box, so the image is laid out by its parent; nor may its sources be, or a grid gives each a cell.
    <picture className="contents *:[source]:hidden">
      <source type="image/avif" srcSet={srcSet(avif)} sizes={sizes} />
      <source type="image/webp" srcSet={srcSet(webp)} sizes={sizes} />
      <img
        src={largest.path}
        width={largest.width}
        height={largest.height}
        alt={decorative ? "" : alt}
        loading={priority || eager ? "eager" : "lazy"}
        decoding="async"
        fetchPriority={priority ? "high" : eager ? "low" : undefined}
        data-art={id}
        data-ground={ground}
        data-frame={frame}
        className={cx("art", className)}
      />
    </picture>
  );
}

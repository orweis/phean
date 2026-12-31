import type { Metadata } from "next";

/*
 * Link previews: the image and words a page shows when its link is pasted into X, LinkedIn, Slack,
 * WhatsApp, iMessage or Facebook. Every card is a 1200x630 JPEG in public/social, drawn by
 * `pnpm social` (scripts/social-cards.ts) in the site's look: the dusk hill, a title, and one of
 * the crew. `tests/social.test.ts` checks every card listed here exists, at that size, small enough
 * for WhatsApp to show it.
 */

export const SOCIAL_IMAGE_SIZE = { width: 1200, height: 630 } as const;

/** The cards that are not a docs page: the signed-in app, an invitation, the blog's lists, and the legal pages. */
export const SOCIAL_CARDS = ["app", "invite", "blog", "privacy"] as const;

export type SocialCard = (typeof SOCIAL_CARDS)[number] | `docs-${string}`;

/** A docs page's card, by its slug. */
export const docsCard = (slug: string): SocialCard => `docs-${slug}`;

/** Where a card is served. */
export const socialCardPath = (card: SocialCard) => `/social/${card}.jpg`;

export interface SocialImage {
  url: string;
  width: number;
  height: number;
  alt: string;
  type: "image/jpeg";
}

/** A card as an Open Graph image. */
export function socialImage(card: SocialCard, alt: string): SocialImage {
  return { url: socialCardPath(card), ...SOCIAL_IMAGE_SIZE, alt, type: "image/jpeg" };
}

/** The site's own card: the homepage's hero by night, under its headline (`pnpm social home`). */
export const BRAND_IMAGE: SocialImage = {
  url: "/marketing/og-home-1200x630.jpg",
  ...SOCIAL_IMAGE_SIZE,
  alt: "Phean: Run a fleet of agents from one desk. Lavender agents work along a conveyor belt up a violet hill, to one person at a desk with a glowing stone.",
  type: "image/jpeg",
};

export interface SocialPage {
  title: string;
  description: string;
  /** The page's canonical path; omitted for pages that stand for many (the sign-in a shared app link lands on). */
  path?: string;
  image: SocialImage;
  type?: "website" | "article";
}

/**
 * The Open Graph and X card tags for one page. A page's `openGraph` replaces its parent's whole, so
 * every page that sets one sets all of it through here: title, description, URL, site name and a
 * 1200x630 image (relative paths resolve against the root layout's `metadataBase`).
 */
export function socialMetadata({ title, description, path, image, type = "website" }: SocialPage): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    openGraph: { type, siteName: "Phean", locale: "en_US", title, description, ...(path === undefined ? {} : { url: path }), images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export const SITE_DESCRIPTION = "Agents do the tasks. You make the calls. Phean is the decision center for a fleet of AI agents.";

/** The root layout's fallback: a page that sets no link preview of its own (the app's, `/offline`) still shares as Phean, with the site's card. */
export const SITE_SOCIAL = socialMetadata({ title: "Phean", description: SITE_DESCRIPTION, image: BRAND_IMAGE });

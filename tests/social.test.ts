import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import type { Metadata } from "next";
import { describe, expect, it } from "vitest";

import { authMetadata } from "@/app/(auth)/auth-page";
import { generateMetadata as blogPostMetadata } from "@/app/blog/[slug]/page";
import { metadata as blogMetadata } from "@/app/blog/page";
import { generateMetadata as docMetadata } from "@/app/docs/(pages)/[slug]/page";
import { generateMetadata as docsHomeMetadata } from "@/app/docs/page";
import { metadata as landingMetadata } from "@/app/page";
import { metadata as privacyMetadata } from "@/app/privacy/page";
import { SITE_SOCIAL, SOCIAL_CARDS, SOCIAL_IMAGE_SIZE, docsCard, socialCardPath } from "@/lib/social";
import { loadPosts } from "@/server/blog";
import { DOC_SLUGS } from "@/server/docs";

const PUBLIC = join(process.cwd(), "public");

/** A JPEG's pixel size, from its start-of-frame marker. */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.readUInt16BE(0)).toBe(0xffd8);
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes.readUInt16BE(at);
    const length = bytes.readUInt16BE(at + 2);
    if (marker >= 0xffc0 && marker <= 0xffc3) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + length;
  }
  throw new Error("No frame in JPEG");
}

/** What a link preview reads: every tag a platform needs to draw a large card. */
function expectFullPreview(metadata: Metadata, label: string, { url = true } = {}) {
  const og = metadata.openGraph as Record<string, unknown> | undefined;
  expect(og, label).toBeDefined();
  expect(og!.siteName, label).toBe("Phean");
  expect(og!.title, label).toBeTruthy();
  expect(og!.description, label).toBeTruthy();
  if (url) expect(og!.url, label).toBeTruthy();
  const [image] = og!.images as { url: string; width: number; height: number; alt: string }[];
  expect(image, label).toBeDefined();
  expect({ width: image!.width, height: image!.height }, label).toEqual(SOCIAL_IMAGE_SIZE);
  expect(image!.alt, label).toBeTruthy();
  expect(readFileSync(join(PUBLIC, image!.url)).length, `${label}: ${image!.url}`).toBeGreaterThan(0);
  const twitter = metadata.twitter as Record<string, unknown> | undefined;
  expect(twitter?.card, label).toBe("summary_large_image");
  expect(twitter?.images, label).toBeTruthy();
}

describe("link previews", () => {
  const cards = [...SOCIAL_CARDS, ...DOC_SLUGS.map(docsCard)];

  it("have a 1200x630 card for every docs page and section, small enough for WhatsApp", () => {
    for (const card of cards) {
      const bytes = readFileSync(join(PUBLIC, socialCardPath(card)));
      expect(jpegSize(bytes), card).toEqual(SOCIAL_IMAGE_SIZE);
      // WhatsApp drops a preview image over about 300 KB.
      expect(bytes.length, card).toBeLessThan(250_000);
    }
  });

  it("keep no card for a page that is gone", () => {
    const expected = new Set(cards.map((card) => `${card}.jpg`));
    for (const file of readdirSync(join(PUBLIC, "social"))) expect(expected, file).toContain(file);
  });

  it("are complete on every public page", async () => {
    expectFullPreview(landingMetadata, "landing");
    expectFullPreview(blogMetadata, "blog");
    expectFullPreview(privacyMetadata, "privacy");
    expectFullPreview(await docsHomeMetadata(), "docs");
    for (const slug of DOC_SLUGS.filter((slug) => slug !== "index")) {
      const metadata = await docMetadata({ params: Promise.resolve({ slug }) } as never);
      expectFullPreview(metadata, slug);
      expect((metadata.openGraph!.images as { url: string }[])[0]!.url).toBe(socialCardPath(docsCard(slug)));
    }
    for (const post of await loadPosts()) expectFullPreview(await blogPostMetadata({ params: Promise.resolve({ slug: post.slug }) } as never), post.slug);
  });

  it("fall back to the site's card on pages that set none, such as the app's", () => {
    expectFullPreview(SITE_SOCIAL, "root", { url: false });
  });

  it("say what an app link is on the sign-in page a signed-out preview lands on", async () => {
    const preview = async (next?: string) => (await authMetadata("sign-in", Promise.resolve(next ? { next } : {}))).openGraph as { title: string; images: { url: string }[] };
    expect((await preview("/invite/inv_123")).title).toBe("You're invited to a Phean workspace");
    expect((await preview("/invite/inv_123")).images[0]!.url).toBe(socialCardPath("invite"));
    expect((await preview("/w/globex/tasks/tsk_1")).title).toBe("Open it in Phean");
    expect((await preview("/w/globex/tasks/tsk_1")).images[0]!.url).toBe(socialCardPath("app"));
    expect((await preview()).title).toBe("Sign in to Phean");
    for (const next of ["/invite/inv_123", "/w/globex", undefined]) expectFullPreview(await authMetadata("sign-in", Promise.resolve(next ? { next } : {})), `sign-in ${next}`, { url: !next });
    expectFullPreview(await authMetadata("sign-up", Promise.resolve({})), "sign-up");
  });
});

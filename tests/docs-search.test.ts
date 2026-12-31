import { expect, test } from "vitest";

import { findDocs, type DocsEntry } from "@/components/docs-search";

const entries: DocsEntry[] = [
  { slug: "webhooks", title: "Webhooks", description: "Signed events for your bot.", outline: [{ id: "verify-the-signature", title: "Verify the signature" }] },
  { slug: "security", title: "Security", description: "How a signature is checked.", outline: [{ id: "webhooks", title: "Webhooks" }] },
];

test("a page's title comes first, then sections, each with its page", () => {
  expect(findDocs(entries, "webhooks")).toEqual([
    { href: "/docs/webhooks", title: "Webhooks" },
    { href: "/docs/security#webhooks", title: "Webhooks", page: "Security" },
  ]);
});

test("every word must be found, in any case, and descriptions come last", () => {
  expect(findDocs(entries, "SIGNATURE").map(({ href }) => href)).toEqual(["/docs/webhooks#verify-the-signature", "/docs/security"]);
  expect(findDocs(entries, "webhooks signature")).toEqual([{ href: "/docs/webhooks#verify-the-signature", title: "Verify the signature", page: "Webhooks" }]);
  expect(findDocs(entries, "signature elephants")).toEqual([]);
  expect(findDocs(entries, "  ")).toEqual([]);
});

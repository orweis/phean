import { describe, expect, it } from "vitest";

import { parseDraft, sameWords } from "@/components/documents/use-draft";

const draft = { title: "Plan", summary: "", text: "My words", version: 2 };

describe("a kept document draft", () => {
  it("comes back as it was kept, with the version it was started from", () => {
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
  });

  it.each([null, "", "not json", "null", "{}", JSON.stringify({ ...draft, version: "2" }), JSON.stringify({ ...draft, text: undefined })])("is nothing when %s was kept", (raw) => {
    expect(parseDraft(raw)).toBeNull();
  });

  it("is told from the saved words by its words alone, not its version", () => {
    expect(sameWords(draft, { ...draft, text: "Their words" })).toBe(false);
    expect(sameWords(draft, { title: "Plan", summary: "", text: "My words" })).toBe(true);
  });
});

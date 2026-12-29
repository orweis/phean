import { describe, expect, it } from "vitest";

import { asDraft, sameWords } from "@/components/documents/use-draft";

const draft = { title: "Plan", summary: "", text: "My words", version: 2 };

describe("a kept document draft", () => {
  it("comes back as it was kept, with the version it was started from", () => {
    expect(asDraft({ ...draft })).toEqual(draft);
  });

  it.each([null, {}, { ...draft, version: "2" }, { ...draft, text: undefined }])("is nothing when %j was kept", (kept) => {
    expect(asDraft(kept)).toBeNull();
  });

  it("is the same words as what a form stored, which ends its lines with two characters", () => {
    expect(sameWords({ ...draft, text: "One\nTwo" }, { ...draft, text: "One\r\nTwo" })).toBe(true);
  });

  it("is told from the saved words by its words alone, not its version", () => {
    expect(sameWords(draft, { ...draft, text: "Their words" })).toBe(false);
    expect(sameWords(draft, { title: "Plan", summary: "", text: "My words" })).toBe(true);
  });
});

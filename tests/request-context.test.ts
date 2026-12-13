import { describe, expect, it } from "vitest";

import { contextMarkdown, contextOutline, hasMoreContext, plainHeading, requestSummary, requestTitle } from "@/lib/request-context";

describe("contextMarkdown", () => {
  it("keeps a lone line break as a line break", () => {
    expect(contextMarkdown("First line\nsecond line")).toBe("First line  \nsecond line");
  });

  it("leaves paragraphs, lists, headings, tables and code alone", () => {
    const text = ["## Options", "- one", "- two", "", "| a | b |", "| - | - |", "```", "x = 1", "y = 2", "```", "Last"].join("\n");
    expect(contextMarkdown(text)).toBe(text);
  });

  it("breaks a line before a list's continuation, never before a list item", () => {
    expect(contextMarkdown("Intro\n- item")).toBe("Intro\n- item");
    expect(contextMarkdown("- item\n  more")).toBe("- item  \n  more");
  });
});

describe("contextOutline", () => {
  it("lists # and ## headings outside code, with unique ids under the prefix", () => {
    const text = ["# Situation", "text", "## Options", "### Detail", "```", "## not a heading", "```", "## **Options**", "## Risks ##"].join("\n");
    expect(contextOutline(text, "ctx-q1-")).toEqual([
      { id: "ctx-q1-situation", text: "Situation" },
      { id: "ctx-q1-options", text: "Options" },
      { id: "ctx-q1-options-2", text: "Options" },
      { id: "ctx-q1-risks", text: "Risks" },
    ]);
  });

  it("strips marks from a heading's words", () => {
    expect(plainHeading("The [`Globex`](https://x.test) **reply**")).toBe("The Globex reply");
  });
});

describe("requestTitle and requestSummary", () => {
  it("falls back to the task's title", () => {
    expect(requestTitle({}, "Chase invoices")).toBe("Chase invoices");
    expect(requestTitle({ title: "Globex #4471: discount" }, "Chase invoices")).toBe("Globex #4471: discount");
  });

  it("shows the agent's summary in full", () => {
    expect(requestSummary({ summary: "I recommend 5%.", context: "## Situation\nLong." })).toEqual({ text: "I recommend 5%.", fallback: false });
  });

  it("takes the first paragraph of plain text as it was written", () => {
    expect(requestSummary({ context: "# Not a heading here\nstill text\n\nSecond" })).toEqual({ text: "# Not a heading here\nstill text", fallback: true });
  });

  it("takes the first words under a heading of Markdown, without marks or code", () => {
    const context = "## Situation\n```\nlog\n```\n\nThe **delivery** was [late](https://x.test).\n\n## Options";
    expect(requestSummary({ context, format: "markdown" })).toEqual({ text: "The delivery was late.", fallback: true });
    expect(requestSummary({ context: "## Situation\nIt was late.", format: "markdown" })).toEqual({ text: "It was late.", fallback: true });
    expect(requestSummary({ context: "", format: "markdown" })).toBeNull();
  });

  it("says whether the context holds more than the card shows", () => {
    expect(hasMoreContext({ context: "" })).toBe(false);
    expect(hasMoreContext({ context: "Only this." })).toBe(false);
    expect(hasMoreContext({ context: "One.\n\nTwo." })).toBe(true);
    expect(hasMoreContext({ summary: "Short.", context: "Only this." })).toBe(true);
  });
});

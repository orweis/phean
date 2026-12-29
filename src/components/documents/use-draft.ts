"use client";

import { startTransition, useEffect, useState } from "react";

import { keepDraft, readDraft, sameText } from "@/lib/drafts";

/** What a person can change in a document's editor. */
export interface DocumentDraft {
  title: string;
  summary: string;
  text: string;
}

/** A draft and the version of the document it was started from. */
export interface StartedDraft extends DocumentDraft {
  version: number;
}

export const sameWords = (a: DocumentDraft, b: DocumentDraft) => a.title === b.title && a.summary === b.summary && sameText(a.text, b.text);

/** A document's kept draft, or null when what was kept is not one. */
export function asDraft(kept: Record<string, unknown> | null): StartedDraft | null {
  const { title, summary, text, version } = kept ?? {};
  return typeof title === "string" && typeof summary === "string" && typeof text === "string" && typeof version === "number" ? { title, summary, text, version } : null;
}

/**
 * A document being edited, kept in this tab's `sessionStorage` until it is saved or cancelled, so Back
 * (an edge swipe on a phone) does not throw it away. The draft remembers the version it was started
 * from. When the document moves on underneath it (`latest` changes, or a kept draft is older),
 * `overtaken` is true and the person chooses whose words go on; an untouched editor just follows.
 */
export function useDraft(id: string, latest: StartedDraft) {
  const [draft, setDraft] = useState<StartedDraft>(latest);
  // What the fields held before the person changed anything.
  const [start, setStart] = useState<StartedDraft>(latest);
  const [restored, setRestored] = useState(false);
  const [opened] = useState<StartedDraft>(latest);
  const overtaken = draft.version !== latest.version;

  if (overtaken && (sameWords(draft, start) || sameWords(draft, latest))) {
    setStart(latest);
    setDraft(latest);
    setRestored(false);
  }

  useEffect(() => {
    const kept = asDraft(readDraft(id));
    if (!kept) return;
    if (sameWords(kept, opened)) {
      // Saved after all, though the reply never came.
      keepDraft(id, null);
      return;
    }
    startTransition(() => {
      setDraft(kept);
      setRestored(true);
    });
  }, [id, opened]);

  const keep = (next: StartedDraft) => {
    setDraft(next);
    keepDraft(id, sameWords(next, start) ? null : next);
  };

  return {
    draft,
    restored,
    overtaken,
    change: (part: Partial<DocumentDraft>) => keep({ ...draft, ...part }),
    /** Goes on with the person's words on top of the latest version, which saving then replaces. */
    keepMine: () => {
      setStart(latest);
      keep({ ...draft, version: latest.version });
    },
    /** Back to the document as saved, and the draft forgotten. */
    discard: () => {
      setStart(latest);
      setDraft(latest);
      setRestored(false);
      keepDraft(id, null);
    },
    /** The draft has been saved (or given up): this tab need not keep it. */
    forget: () => keepDraft(id, null),
  };
}

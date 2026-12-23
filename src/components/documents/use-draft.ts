"use client";

import { startTransition, useEffect, useState } from "react";

const PREFIX = "phean-draft:";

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

export const sameWords = (a: DocumentDraft, b: DocumentDraft) => a.title === b.title && a.summary === b.summary && a.text === b.text;

export function parseDraft(raw: string | null): StartedDraft | null {
  if (!raw) return null;
  try {
    const { title, summary, text, version } = JSON.parse(raw) as Partial<StartedDraft>;
    return typeof title === "string" && typeof summary === "string" && typeof text === "string" && typeof version === "number" ? { title, summary, text, version } : null;
  } catch {
    return null;
  }
}

/** Keeps a draft in this tab, or forgets it. */
function store(id: string, draft: StartedDraft | null) {
  try {
    if (draft) sessionStorage.setItem(PREFIX + id, JSON.stringify(draft));
    else sessionStorage.removeItem(PREFIX + id);
  } catch {
    // Storage full or refused: the editor works, without drafts.
  }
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
  const overtaken = draft.version !== latest.version;

  if (overtaken && (sameWords(draft, start) || sameWords(draft, latest))) {
    setStart(latest);
    setDraft(latest);
  }

  useEffect(() => {
    let kept: StartedDraft | null = null;
    try {
      kept = parseDraft(sessionStorage.getItem(PREFIX + id));
    } catch {
      // Storage refused.
    }
    if (!kept) return;
    const back = kept;
    startTransition(() => {
      setDraft(back);
      setRestored(true);
    });
  }, [id]);

  const keep = (next: StartedDraft) => {
    setDraft(next);
    store(id, sameWords(next, start) ? null : next);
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
      store(id, null);
    },
    /** The draft has been saved (or given up): this tab need not keep it. */
    forget: () => store(id, null),
  };
}

/** Forgets every draft in this tab, when the person signs out. */
export function forgetDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

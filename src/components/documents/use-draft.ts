"use client";

import { startTransition, useCallback, useEffect, useMemo, useState } from "react";

const PREFIX = "phean-draft:";

/** What a person can change in a document's editor. */
export interface DocumentDraft {
  title: string;
  summary: string;
  text: string;
}

const same = (a: DocumentDraft, b: DocumentDraft) => a.title === b.title && a.summary === b.summary && a.text === b.text;

function parseDraft(raw: string | null): DocumentDraft | null {
  if (!raw) return null;
  try {
    const { title, summary, text } = JSON.parse(raw) as Partial<DocumentDraft>;
    return typeof title === "string" && typeof summary === "string" && typeof text === "string" ? { title, summary, text } : null;
  } catch {
    return null;
  }
}

/**
 * A document being edited, kept in this tab's `sessionStorage` until it is saved or cancelled, so Back
 * (an edge swipe on a phone) does not throw it away. A draft belongs to one version: once the
 * document moves on, an old draft is never put over newer text.
 */
export function useDraft(id: string, version: number, saved: DocumentDraft) {
  const key = `${PREFIX}${id}:${version}`;
  // The caller builds `saved` on each render; its strings are what it is.
  const { title, summary, text } = saved;
  const original = useMemo(() => ({ title, summary, text }), [title, summary, text]);
  const [draft, setDraft] = useState(original);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    let kept: DocumentDraft | null = null;
    try {
      kept = parseDraft(sessionStorage.getItem(key));
      // Drafts of this document's earlier versions were saved, or overtaken by someone else's edit.
      for (const other of Object.keys(sessionStorage)) if (other.startsWith(`${PREFIX}${id}:`) && other !== key) sessionStorage.removeItem(other);
    } catch {
      // Storage refused: the editor works, without drafts.
    }
    if (!kept || same(kept, original)) return;
    const back = kept;
    startTransition(() => {
      setDraft(back);
      setRestored(true);
    });
  }, [id, key, original]);

  const keep = useCallback(
    (next: DocumentDraft) => {
      setDraft(next);
      try {
        if (same(next, original)) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Full or refused: nothing to keep it in.
      }
    },
    [key, original],
  );
  const change = (part: Partial<DocumentDraft>) => keep({ ...draft, ...part });
  /** Back to the document as saved, and the draft forgotten. */
  const discard = () => {
    keep(original);
    setRestored(false);
  };

  return { draft, change, restored, discard };
}

/** Forgets every draft in this tab, when the person signs out. */
export function forgetDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

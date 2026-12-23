"use client";

import { startTransition, useCallback, useEffect, useState } from "react";

const PREFIX = "phean-draft:";

/**
 * A text being edited, kept in this tab's `sessionStorage` until it is saved or cancelled, so Back (an
 * edge swipe on a phone) does not throw it away. A draft belongs to one version: once the document
 * moves on, an old draft is never put over newer text.
 */
export function useDraft(id: string, version: number, original: string) {
  const key = `${PREFIX}${id}:${version}`;
  const [text, setText] = useState(original);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    let kept: string | null = null;
    try {
      kept = sessionStorage.getItem(key);
      // Drafts of this document's earlier versions were saved, or overtaken by someone else's edit.
      for (const other of Object.keys(sessionStorage)) if (other.startsWith(`${PREFIX}${id}:`) && other !== key) sessionStorage.removeItem(other);
    } catch {
      // Storage refused: the editor works, without drafts.
    }
    if (kept === null || kept === original) return;
    const draft = kept;
    startTransition(() => {
      setText(draft);
      setRestored(true);
    });
  }, [id, key, original]);

  const change = useCallback(
    (next: string) => {
      setText(next);
      try {
        if (next === original) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, next);
      } catch {
        // Full or refused: nothing to keep it in.
      }
    },
    [key, original],
  );
  /** Back to the document's own text, and the draft forgotten. */
  const discard = useCallback(() => {
    change(original);
    setRestored(false);
  }, [change, original]);

  return { text, change, restored, discard };
}

/** Forgets every draft in this tab, when the person signs out. */
export function forgetDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

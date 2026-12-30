/** Words a person has typed and not saved, kept in this tab's `sessionStorage` until they are. Storage that is full or refused keeps nothing, and nothing breaks. */

const PREFIX = "phean-draft:";

/** Whether two texts are the same but for their line ends: a form sends each as two characters, and so they are stored, while a field holds one. */
export const sameText = (a: string, b: string) => a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");

/** Keeps a draft in this tab, or forgets it. */
export function keepDraft(name: string, draft: object | null): void {
  try {
    if (draft) sessionStorage.setItem(PREFIX + name, JSON.stringify(draft));
    else sessionStorage.removeItem(PREFIX + name);
  } catch {
    // Not kept.
  }
}

/** The draft kept under a name, as whatever object was kept. */
export function readDraft(name: string): Record<string, unknown> | null {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(PREFIX + name) ?? "null");
    return kept && typeof kept === "object" ? (kept as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Forgets every draft in this tab, when the person signs out. */
export function forgetDrafts(): void {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Nothing was kept.
  }
}

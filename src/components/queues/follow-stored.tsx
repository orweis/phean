"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { keepDraft, readDraft, sameText } from "@/lib/drafts";

type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isField = (element: unknown): element is FormField => element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement;

interface FollowStoredProps {
  /** Names what the person changes here, to keep it in this tab until it is saved. */
  draft: string;
  /** What is stored now, by field name, as the fields hold it. */
  values: Readonly<Record<string, string>>;
  disabled: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * A fieldset whose fields follow what is stored when someone else changes it, such as an agent
 * editing a queue while its settings are open. A field the person has typed in keeps their text,
 * also when they go to another tab of the queue and come back.
 */
export function FollowStored({ draft, values, disabled, className, children }: FollowStoredProps) {
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const shown = useRef(values);
  const [restored, setRestored] = useState(false);

  /** Each stored field, by name. */
  const fields = () => Object.keys(shown.current).flatMap((name) => {
    const field = fieldset.current?.elements.namedItem(name);
    return isField(field) ? [{ name, field }] : [];
  });
  /** Keeps what differs from what is stored, or forgets the draft when nothing does. */
  const keep = () => {
    const changed = fields().filter(({ name, field }) => !sameText(field.value, shown.current[name]!));
    keepDraft(draft, changed.length ? Object.fromEntries(changed.map(({ name, field }) => [name, field.value])) : null);
    if (!changed.length) setRestored(false);
  };

  useEffect(() => {
    const kept = disabled ? null : readDraft(draft);
    if (!kept) return;
    const back = fields().filter(({ name, field }) => typeof kept[name] === "string" && !sameText(kept[name], field.value));
    for (const { name, field } of back) field.value = String(kept[name]);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what this tab kept is only known in the browser
    if (back.length) setRestored(true);
  }, [draft, disabled]);

  useEffect(() => {
    const before = shown.current;
    if (Object.entries(values).every(([name, value]) => before[name] === value)) return;
    shown.current = values;
    for (const { name, field } of fields()) if (before[name] !== values[name] && sameText(field.value, before[name]!)) field.value = values[name]!;
    keep();
  });

  const takeStored = () => {
    for (const { name, field } of fields()) field.value = shown.current[name]!;
    keep();
  };

  return (
    <fieldset ref={fieldset} disabled={disabled} className={className} onInput={keep}>
      {children}
      {restored && (
        <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
          Your unsaved changes are back.
          <button type="button" className="font-semibold text-accent-ink link" onClick={takeStored}>
            Use what is saved
          </button>
        </p>
      )}
    </fieldset>
  );
}

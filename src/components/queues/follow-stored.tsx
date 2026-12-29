"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface FollowStoredProps {
  /** What is stored now, by field name, as the fields hold it. */
  values: Readonly<Record<string, string>>;
  disabled: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * A fieldset whose fields follow what is stored when someone else changes it, such as an agent
 * editing a queue while its settings are open. A field the person has typed in keeps their text.
 */
export function FollowStored({ values, disabled, className, children }: FollowStoredProps) {
  const fieldset = useRef<HTMLFieldSetElement>(null);
  const shown = useRef(values);
  useEffect(() => {
    const before = shown.current;
    shown.current = values;
    for (const [name, value] of Object.entries(values)) {
      if (before[name] === value) continue;
      const field = fieldset.current?.elements.namedItem(name);
      if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) && field.value === before[name]) field.value = value;
    }
  }, [values]);
  return (
    <fieldset ref={fieldset} disabled={disabled} className={className}>
      {children}
    </fieldset>
  );
}

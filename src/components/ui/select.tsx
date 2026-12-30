"use client";

import { useLayoutEffect, useRef, type ComponentProps } from "react";

/**
 * A `<select>` whose uncontrolled choice follows what is stored. React empties a form back to its
 * defaults once its action has run, but leaves a select's default at the first one it was given, so
 * a saved choice would jump back to the old one, and the next Save would store that.
 */
export function StoredSelect({ defaultValue, ...props }: Omit<ComponentProps<"select">, "ref">) {
  const select = useRef<HTMLSelectElement>(null);
  const stored = defaultValue === undefined ? undefined : String(defaultValue);
  const shown = useRef(stored);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = stored;
    const element = select.current;
    if (!element || stored === undefined || stored === before) return;
    // A choice the person made meanwhile stays.
    const value = element.value === before ? stored : element.value;
    for (const option of element.options) option.defaultSelected = option.value === stored;
    element.value = value;
  }, [stored]);
  return <select ref={select} defaultValue={defaultValue} {...props} />;
}

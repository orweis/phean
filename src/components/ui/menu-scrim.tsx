"use client";

import { useEffect, useRef } from "react";

import { SheetScrim } from "./popover";

/** The scrim under a server-rendered `<details>` menu on a phone: a tap on it closes that menu and nothing else. Escape closes the menu at every size. */
export function MenuScrim() {
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const menu = at.current?.closest("details");
      if (event.key !== "Escape" || !menu?.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <span ref={at}>
      <SheetScrim onClose={() => at.current?.closest("details")?.removeAttribute("open")} />
    </span>
  );
}

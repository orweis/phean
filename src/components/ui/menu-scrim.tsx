"use client";

import { useRef } from "react";

import { SheetScrim } from "./popover";

/** The scrim under a server-rendered `<details>` menu on a phone: a tap on it closes that menu and nothing else. */
export function MenuScrim() {
  const at = useRef<HTMLSpanElement>(null);
  return (
    <span ref={at}>
      <SheetScrim onClose={() => at.current?.closest("details")?.removeAttribute("open")} />
    </span>
  );
}

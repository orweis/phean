"use client";

import { X } from "lucide-react";
import { useId, useMemo, useRef, type ReactNode } from "react";

import { cx } from "@/lib/cx";

import { buttonClasses } from "./button";
import { PopoverProvider } from "./popover";

interface CellDialogProps {
  /** The link that opens it, and what it is about for screen readers (" access for Scout"). */
  label: string;
  subject: string;
  title: string;
  children: ReactNode;
  className?: string;
  /** A click outside does not close it: it holds something shown once. */
  sticky?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
}

/**
 * A small form opened from a cell of a table. A modal dialog rather than a `Popover`, since a table
 * that scrolls sideways would clip a panel. Forms and `PopoverCancel` inside close it as they would a popover.
 */
export function CellDialog({ label, subject, title, children, className, sticky = false, onOpen, onClose }: CellDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const panel = useMemo(() => ({ close: () => dialog.current?.close() }), []);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          onOpen?.();
          dialog.current?.showModal();
        }}
        className="relative inline-flex h-6 cursor-pointer items-center text-xs font-semibold text-accent-ink link after:absolute after:-inset-x-2 after:-inset-y-2.5"
      >
        {label}
        <span className="sr-only">{subject}</span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={onClose}
        onClick={(event) => {
          if (!sticky && event.target === dialog.current) dialog.current?.close();
        }}
        className={cx("glass-float m-auto rounded-xl p-0 text-left font-normal whitespace-normal text-ink backdrop:bg-ink/20 motion-safe:animate-glass-in", className ?? "w-[min(26rem,calc(100vw-1.5rem))]")}
      >
        <PopoverProvider value={panel}>
          <div className="p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 id={titleId} className="min-w-0 text-md font-semibold wrap-anywhere">
                {title}
              </h3>
              <button type="button" aria-label="Close" className={buttonClasses("ghost", "sm", "-mt-1 -mr-2 px-2")} onClick={panel.close}>
                <X aria-hidden />
              </button>
            </div>
            {children}
          </div>
        </PopoverProvider>
      </dialog>
    </>
  );
}

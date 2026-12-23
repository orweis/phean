"use client";

import { Undo2, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { IDLE, type ActionState } from "@/lib/action-state";
import { cx } from "@/lib/cx";
import { runAction } from "@/lib/run-action";
import { sendTracked, type Tracked } from "@/lib/tracked";

import { buttonClasses } from "./button";

type FormAction = (state: ActionState, formData: FormData) => Promise<ActionState>;

/** The reverse of an action that just ran: the transition that already exists (Drop to Restore, Done to Reopen). */
export interface UndoSpec {
  action: FormAction;
  fields: Record<string, string>;
  /** What the region says once the undo has run, e.g. "Restored 'Read the thread'". */
  done?: string;
  /** The analytics event to send once the undo has run (`task_undo`, `decision_undo`). */
  analytics?: Tracked;
}

export interface Notice {
  message: string;
  undo?: UndoSpec;
  /** Slug of the workspace the undo posts to. */
  workspace?: string;
  tone?: "plain" | "error";
  /**
   * One line, cut with an ellipsis (the region still reads it whole), that only its buttons catch:
   * taps anywhere else on it reach the page beneath, for a page whose own controls sit right there.
   */
  compact?: boolean;
}

interface Shown extends Notice {
  id: number;
}

interface StatusApi {
  announce: (notice: Notice) => void;
  /** Whether a notice is on screen, so background news never talks over what an action said. */
  isShowing: () => boolean;
  /** Moves the region into an open modal dialog, which covers and mutes the rest of the page; null brings it back. */
  showIn: (dialog: HTMLElement | null) => void;
}

const StatusContext = createContext<StatusApi | null>(null);

/** The workspace's one status region, or null outside a workspace (forms then report inline). */
export function useStatus(): StatusApi | null {
  return useContext(StatusContext);
}

/** How long a notice stays, unless it is hovered or holds focus. */
export const NOTICE_MS = 6000;

/**
 * One polite `role="status"` region for the whole workspace. Actions say what they did here,
 * naming the object ("Dropped 'Read the thread'"), and offer Undo where the reverse exists. A
 * notice stays about six seconds, longer while it is hovered or focused; Undo is reachable with Tab.
 * A page with its own bar along the bottom sets `--status-dock` (the distance from the bottom of the
 * screen to the top of its bar) so notices sit above the bar rather than over it. While a peek is
 * open the region lives inside it, since a modal dialog leaves nothing outside it in reach.
 */
export function StatusRegion({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Shown | null>(null);
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  const [held, setHeld] = useState(false);
  const [pending, startTransition] = useTransition();
  const next = useRef(0);
  // Where focus was before it came to a notice, to go back to when the notice leaves.
  const from = useRef<HTMLElement | null>(null);
  const giveBackFocus = () => {
    const back = from.current?.isConnected ? from.current : (dialog?.querySelector<HTMLElement>('[aria-label="Close"]') ?? document.getElementById("content"));
    back?.focus({ preventScroll: true });
  };
  const showing = useRef(false);
  useEffect(() => {
    showing.current = notice !== null;
  }, [notice]);

  const announce = useCallback((value: Notice) => {
    showing.current = true;
    setNotice({ ...value, id: ++next.current });
  }, []);
  const api = useMemo(() => ({ announce, isShowing: () => showing.current, showIn: setDialog }), [announce]);

  useEffect(() => {
    if (!notice || held || pending) return;
    const timer = setTimeout(() => setNotice((current) => (current?.id === notice.id ? null : current)), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, held, pending]);

  const undo = (shown: Shown) => {
    const spec = shown.undo!;
    const form = new FormData();
    if (shown.workspace) form.set("workspace", shown.workspace);
    for (const [name, value] of Object.entries(spec.fields)) form.set(name, value);
    startTransition(async () => {
      const result = await runAction(spec.action, IDLE, form);
      if (result.status !== "error") sendTracked(spec.analytics);
      announce(
        result.status === "error"
          ? { message: result.message ?? "Could not undo that.", tone: "error" }
          : { message: spec.done ?? "Undone." },
      );
    });
  };

  const region = (
    <div
      role="status"
      aria-live="polite"
      data-status-region
      className="pointer-events-none fixed inset-x-3 sm:in-[[data-peek=side]:not([data-full])]:left-auto sm:in-[[data-peek=side]:not([data-full])]:w-[min(44rem,calc(100vw-1.5rem))] bottom-[var(--status-dock,0.75rem)] z-50 flex justify-center sm:bottom-[var(--status-dock,1.25rem)]"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={(event) => {
        setHeld(true);
        const { relatedTarget, currentTarget } = event;
        if (!currentTarget.contains(relatedTarget)) from.current = relatedTarget as HTMLElement | null;
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      {notice && (
        <div
          key={notice.id}
          data-notice
          className={cx(
            "glass-float flex max-w-lg min-w-0 items-center gap-2 rounded-xl py-1.5 pr-1.5 pl-4 text-sm motion-safe:animate-rise-in",
            notice.compact ? "pointer-events-none [&_button]:pointer-events-auto" : "pointer-events-auto",
            notice.tone === "error" ? "text-late-ink" : "text-ink",
          )}
        >
          <p className={cx("min-w-0 flex-1 py-1 wrap-anywhere", notice.compact && "truncate")}>{notice.message}</p>
          {notice.undo && (
            <button type="button" className={buttonClasses("tinted", "sm")} disabled={pending} aria-busy={pending || undefined} onClick={() => {
                giveBackFocus();
                undo(notice);
              }}>
              <Undo2 aria-hidden />
              Undo
            </button>
          )}
          <button type="button" aria-label="Dismiss" className={buttonClasses("ghost", "sm", "px-2")} onClick={() => {
              giveBackFocus();
              setNotice(null);
            }}>
            <X aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
  return (
    <StatusContext.Provider value={api}>
      {children}
      {dialog ? createPortal(region, dialog) : region}
    </StatusContext.Provider>
  );
}

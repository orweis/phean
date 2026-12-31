"use client";

import { X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { cx } from "@/lib/cx";
import { sendTracked, type Tracked } from "@/lib/tracked";

import { buttonClasses, type ButtonSize, type ButtonVariant } from "./button";

interface PopoverProps {
  label: ReactNode;
  /** An icon element (not a component: server pages render this client component). */
  icon?: ReactNode;
  children: ReactNode;
  variant?: ButtonVariant;
  /** The trigger as a pane of glass (`keys.css`), for an action of the page rather than of a row. */
  glass?: boolean;
  /** The trigger's size: small by default; Quick Decisions' card takes a full-width `answer`. */
  size?: ButtonSize;
  /**
   * "link" sets the trigger as a compact text link, for panels that lead elsewhere rather than act;
   * "capsule" as a toolbar filter, matching `ToolbarSelect` beside it.
   */
  look?: "button" | "link" | "capsule";
  align?: "left" | "right";
  /** A small heading for a form panel ("Edit task"); it also names the panel for screen readers. */
  title?: string;
  /**
   * "inline" opens the panel in the flow under its trigger on phones, so what it answers stays in
   * view, and scrolls it up when it opens below the fold; the default is a sheet at the bottom of the
   * screen.
   */
  phone?: "sheet" | "inline";
  /** Names the trigger for screen readers when its visible label is ambiguous ("More actions for …"). */
  triggerLabel?: string;
  /** A narrow panel of menu rows (`Button` size "menu") instead of a form panel. */
  menu?: boolean;
  /** Draws the panel's content the first time it opens, for a panel repeated on every row of a list. */
  lazy?: boolean;
  className?: string;
  triggerClassName?: string;
  /** The analytics event to send each time the panel opens (`resume_session_click`, say). */
  analytics?: Tracked;
}

interface PopoverApi {
  close: () => void;
}

const PopoverContext = createContext<PopoverApi | null>(null);

/** For a panel that is not a `Popover` (a modal dialog), so forms and `PopoverCancel` inside close it the same way. */
export const PopoverProvider = PopoverContext.Provider;

/** The panel the caller sits in, so a form can close it once it has done its work. */
export function usePopover(): PopoverApi | null {
  return useContext(PopoverContext);
}

/** The pseudo-element extends the hit target to 44px, like small buttons. */
const LINK_TRIGGER =
  "relative inline-flex h-8 cursor-pointer items-center gap-1 rounded-sm text-xs font-semibold text-accent-ink after:absolute after:-inset-x-1 after:-inset-y-1.5 hover:underline [&_svg]:size-3.5";

/** A filter in a page's toolbar, at the height and in the look of `ToolbarSelect`. */
const CAPSULE_TRIGGER =
  "inline-flex h-8.5 max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-full bg-fill pr-2.5 pl-3.5 text-xs transition-colors duration-(--dur-micro) hover:bg-rule group-open/pop:bg-rule";

/** The first thing to type into, or the first control, so keyboard users start inside the panel. */
const FOCUS_FIRST = "input:not([type=hidden]):not([type=radio]):not(:disabled), textarea, select, [data-autofocus]";
const FOCUSABLE = "a[href], button:not(:disabled), input:not([type=hidden]):not(:disabled), textarea, select, [tabindex]:not([tabindex='-1'])";

/** Height a panel needs below its trigger before it opens upward instead. */
const ROOM_BELOW = 320;
/** Below this width a panel is a sheet (Tailwind's `sm`). */
const PHONE = "(max-width: 39.99rem)";

/**
 * The browser's own "go back or close" signal (Android's Back), where it is offered: without it, Back
 * with a sheet open would leave the page and lose what was typed.
 */
interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy: () => void;
}
type CloseWatcherClass = new () => CloseWatcherLike;

/** How much of the screen's bottom the on-screen keyboard covers, where it does not resize the page (iOS). */
function keyboardInset(): number {
  const view = window.visualViewport;
  // Pinched in, the visual viewport is small for another reason.
  if (!view || view.scale > 1.01) return 0;
  return Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
}

/** Space a panel keeps from the edge of the screen. */
const EDGE = 8;

/**
 * Which edge of the trigger the panel lines up with: the one asked for, unless the panel would run
 * off that side of the screen and fits the other way (a ⋯ menu at the start of a wrapped row).
 */
function sideToAlign(asked: "left" | "right", trigger: DOMRect, width: number, screen: number): "left" | "right" {
  if (!width) return asked;
  if (asked === "right" && trigger.right - width < EDGE && trigger.left + width <= screen - EDGE) return "left";
  if (asked === "left" && trigger.left + width > screen - EDGE && trigger.right - width >= EDGE) return "right";
  return asked;
}

/**
 * A small disclosure panel built on <details>, so it opens and closes from its trigger without
 * client JavaScript. With it, the panel takes focus when it opens (its first field, or itself),
 * opens upward when there is no room below, and Escape or a click outside closes it and returns
 * focus to the trigger. On phones the panel becomes a sheet at the bottom of the screen, above the
 * on-screen keyboard, so the content above it stays visible under a light scrim. A tap on the scrim
 * only closes the sheet, never presses what is under it; Android's Back closes it too, and it
 * carries its own close button.
 */
export function Popover({
  label,
  icon,
  children,
  variant = "secondary",
  size = "sm",
  look = "button",
  glass = false,
  align = "right",
  title,
  phone = "sheet",
  triggerLabel,
  menu = false,
  lazy = false,
  className,
  triggerClassName,
  analytics,
}: PopoverProps) {
  const ref = useRef<HTMLDetailsElement>(null);
  // Read when the panel opens, so a new object each render does not re-run the effect below.
  const opened = useRef(analytics);
  useEffect(() => {
    opened.current = analytics;
  });
  const panel = useRef<HTMLDivElement>(null);
  const inline = phone === "inline";
  const [drawn, setDrawn] = useState(!lazy);

  const close = useCallback(() => {
    const details = ref.current;
    if (!details?.open) return;
    const hadFocus = details.contains(document.activeElement) || document.activeElement === document.body;
    details.open = false;
    if (hadFocus) details.querySelector("summary")?.focus();
  }, []);
  const api = useMemo(() => ({ close }), [close]);

  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !details.open) return;
      event.preventDefault();
      close();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (details.open && !details.contains(event.target as Node)) details.open = false;
    };
    const placeAcross = () => {
      const trigger = details.querySelector("summary")!.getBoundingClientRect();
      details.dataset.align = sideToAlign(align, trigger, panel.current?.offsetWidth ?? 0, document.documentElement.clientWidth);
    };
    let watcher: CloseWatcherLike | null = null;
    const followKeyboard = () => panel.current?.style.setProperty("--keyboard", `${keyboardInset()}px`);
    const leaveSheet = () => {
      watcher?.destroy();
      watcher = null;
      window.visualViewport?.removeEventListener("resize", followKeyboard);
      window.visualViewport?.removeEventListener("scroll", followKeyboard);
    };
    const enterSheet = () => {
      leaveSheet();
      if (inline || !matchMedia(PHONE).matches) return;
      const Watcher = (window as { CloseWatcher?: CloseWatcherClass }).CloseWatcher;
      if (Watcher) {
        watcher = new Watcher();
        watcher.onclose = close;
      }
      followKeyboard();
      window.visualViewport?.addEventListener("resize", followKeyboard);
      window.visualViewport?.addEventListener("scroll", followKeyboard);
    };
    const place = () => {
      const trigger = details.querySelector("summary")!.getBoundingClientRect();
      const below = window.innerHeight - trigger.bottom;
      const side = below < ROOM_BELOW && trigger.top > below ? "top" : "bottom";
      details.dataset.side = side;
      panel.current?.style.setProperty("--room", `${Math.round((side === "top" ? trigger.top : below) - 2 * EDGE)}px`);
      placeAcross();
    };
    // A phone turned on its side: the sheet becomes a panel at its trigger, which may be off the screen.
    const upright = matchMedia(PHONE);
    const onTurn = () => {
      if (!details.open) return;
      enterSheet();
      details.querySelector("summary")!.scrollIntoView({ block: "center" });
      place();
      panel.current?.scrollIntoView({ block: "nearest" });
    };
    const onToggle = () => {
      if (!details.open) {
        leaveSheet();
        return;
      }
      // Drawn before the panel is placed and takes focus, which both read its content.
      if (lazy) flushSync(() => setDrawn(true));
      enterSheet();
      sendTracked(opened.current);
      place();
      const box = panel.current;
      if (!box) return;
      const field = box.querySelector<HTMLElement>(FOCUS_FIRST);
      // A search box over a list is an option, not the task: on a touch screen its keyboard would cover the list.
      const target = (field?.matches("[type=search]") && matchMedia("(pointer: coarse)").matches ? box : field) ?? box.querySelector<HTMLElement>(FOCUSABLE) ?? box;
      target.focus({ preventScroll: true });
      // In the flow (an inline panel on a phone), a trigger near the bottom of the screen opens the
      // panel below the fold, where the field just focused cannot be seen; bring it up.
      if (inline && getComputedStyle(box).position === "static") {
        box.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }
    };
    placeAcross();
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    details.addEventListener("toggle", onToggle);
    window.addEventListener("resize", placeAcross);
    upright.addEventListener("change", onTurn);
    return () => {
      leaveSheet();
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      details.removeEventListener("toggle", onToggle);
      window.removeEventListener("resize", placeAcross);
      upright.removeEventListener("change", onTurn);
    };
  }, [close, align, inline, lazy]);

  return (
    <details ref={ref} data-menu data-align={align} className={cx("group/pop relative", inline && "max-sm:open:basis-full")}>
      <summary
        aria-label={triggerLabel}
        className={cx(
          look === "link" ? LINK_TRIGGER : look === "capsule" ? CAPSULE_TRIGGER : cx(buttonClasses(variant, size, undefined, glass), variant === "ghost" && "group-open/pop:bg-fill group-open/pop:text-ink"),
          "list-none [&::-webkit-details-marker]:hidden",
          triggerClassName,
        )}
      >
        {icon}
        {label}
      </summary>
      {!inline && <SheetScrim onClose={close} />}
      <div
        ref={panel}
        data-sheet={!inline || undefined}
        tabIndex={-1}
        role={title ? "group" : undefined}
        aria-label={title}
        className={cx(
          "glass-float absolute z-40 rounded-xl outline-none motion-safe:animate-glass-in",
          menu ? "w-max max-w-[calc(100vw-1.5rem)] min-w-56 p-1.5" : "w-80 p-4",
          "sm:mt-2 sm:origin-top sm:group-data-[side=top]/pop:bottom-full sm:group-data-[side=top]/pop:mt-0 sm:group-data-[side=top]/pop:mb-2 sm:group-data-[side=top]/pop:origin-bottom",
          // The sheet covers the status region while it is open, so a notice never hides its Save or Send.
          inline
            ? "max-sm:static max-sm:mt-2 max-sm:w-full max-sm:scroll-mb-3"
            : "max-sm:fixed max-sm:z-[60] max-sm:inset-x-3 max-sm:bottom-[calc(0.75rem+var(--keyboard,0px))] max-sm:max-h-[calc(100dvh-1.5rem-var(--keyboard,0px))] max-sm:w-auto max-sm:origin-bottom max-sm:overflow-y-auto max-sm:overscroll-contain",
          // A phone on its side: too wide for a sheet, too short for a tall panel, so the panel scrolls in the room it has.
          "sm:[@media(max-height:30rem)]:max-h-(--room) sm:[@media(max-height:30rem)]:overflow-y-auto sm:[@media(max-height:30rem)]:overscroll-contain",
          "sm:group-data-[align=right]/pop:right-0 sm:group-data-[align=left]/pop:left-0",
          className,
        )}
      >
        {(title || !inline) && (
          <div className={cx("mb-3 flex items-center justify-between gap-2", !title && "-mt-2 -mr-2 sm:hidden", menu && "mt-0 mr-0 mb-1 pl-2.5")}>
            {title && <p className="text-sm font-semibold text-ink">{title}</p>}
            <button type="button" aria-label="Close" className={buttonClasses("ghost", "sm", cx("-my-1 -mr-2 ml-auto px-2", !inline && title && "sm:hidden", inline && "hidden"))} onClick={close}>
              <X aria-hidden />
            </button>
          </div>
        )}
        <PopoverContext.Provider value={api}>{drawn && children}</PopoverContext.Provider>
      </div>
    </details>
  );
}

/**
 * What lies between a sheet and the page on a phone: it dims the page, holds it still (see
 * `data-scrim` in globals.css) and takes the tap that dismisses the sheet. Focus stays in the sheet
 * through that tap, so closing hands it back to the trigger.
 */
export function SheetScrim({ onClose }: { onClose: () => void }) {
  return <div aria-hidden data-scrim className="fixed inset-0 z-40 touch-none bg-ink/25 motion-safe:animate-fade-in sm:hidden" onMouseDown={(event) => event.preventDefault()} onClick={onClose} />;
}

/** A ghost Cancel for a form panel: closes it without saving. */
export function PopoverCancel({ children = "Cancel" }: { children?: ReactNode }) {
  const popover = usePopover();
  if (!popover) return null;
  return (
    <button type="button" data-popover-cancel className={buttonClasses("ghost", "sm")} onClick={popover.close}>
      {children}
    </button>
  );
}

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { cx } from "@/lib/cx";

export type ButtonVariant = "primary" | "tinted" | "secondary" | "ghost" | "danger" | "dusk" | "signal";
export type ButtonSize = "sm" | "md" | "lg" | "menu" | "choice" | "answer" | "touch";

const VARIANTS: Record<ButtonVariant, string> = {
  /** The prominent action of a view; keep it to one or two per screen. */
  primary: "bg-accent text-on-accent hover:bg-accent-2 active:bg-accent-2",
  /** The forward step repeated on every row of a list, coloured but not prominent. */
  tinted: "bg-accent-tint text-accent-ink hover:bg-accent/20 active:bg-accent/25",
  secondary: "bg-panel text-ink ring-1 ring-rule ring-inset hover:bg-fill active:bg-fill",
  ghost: "text-ink-2 hover:bg-fill hover:text-ink active:bg-rule",
  /** Quiet until it is meant: late ink, a wash of red under the pointer; it always asks first. */
  danger: "text-late-ink hover:bg-late-tint active:bg-late-tint",
  /** For quiet controls on a dusk band. */
  dusk: "text-dusk-muted hover:bg-dusk-2 hover:text-dusk-ink active:bg-dusk-2",
  /** The one call to action on a dusk band: the ember of the logo's boulder. */
  signal: "bg-signal text-on-signal hover:bg-signal-2 active:bg-signal-2",
};

/** Small buttons are 32px tall; the pseudo-element extends the hit target to 44px. */
const SIZES: Record<ButtonSize, string> = {
  sm: "relative h-8 justify-center gap-1.5 rounded-full px-3 text-xs after:absolute after:inset-x-0 after:-inset-y-1.5 [&_svg]:size-3.5",
  md: "h-9 justify-center gap-2 rounded-full px-4 text-sm [&_svg]:size-4",
  /** A capsule made for a thumb, 44px tall: Quick Decisions' bars and docks. */
  touch: "h-11 justify-center gap-2 rounded-full px-4 text-sm [&_svg]:size-4",
  /** The marketing site's calls to action, 48px tall. */
  lg: "h-12 justify-center gap-2 rounded-full px-6 text-md [&_svg]:size-4",
  /** A row of a menu panel: full width, its label at the start, 36px tall. */
  menu: "h-9 w-full justify-start gap-2 rounded-md px-2.5 text-sm [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted",
  /**
   * An answer an agent wrote (a decision's option): 36px tall on one line, and when the words are
   * longer than the row it wraps inside its container instead of running out of it.
   */
  choice: "min-h-9 max-w-full justify-start gap-2 rounded-[1.125rem] px-4 py-1.5 text-left text-sm text-pretty wrap-anywhere [&_svg]:size-4",
  /**
   * An agent's answer on Quick Decisions' card, made for a thumb: full width, 44px tall at least, and
   * wrapping like `choice` when the words are long.
   */
  answer: "min-h-11 w-full justify-center gap-2 rounded-[1.375rem] px-4 py-2 text-center text-sm text-pretty wrap-anywhere [&_svg]:size-4 [&_svg]:shrink-0",
};

/** The variants the site cuts from glass (`keys.css`): the marketing size always, any other size with `glass`. */
const KEYS: Partial<Record<ButtonVariant, string>> = {
  primary: "key key-stone text-on-accent",
  secondary: "key key-clear text-ink",
  signal: "key key-signal key-stone text-on-signal",
  dusk: "key key-night text-dusk-ink",
};

export function buttonClasses(variant: ButtonVariant = "secondary", size: ButtonSize = "md", className?: string, glass = size === "lg") {
  const key = glass ? KEYS[variant] : undefined;
  // Its glare takes the pseudo-element a small button widens its target with, so on a phone the pane itself is 44px.
  if (key) return cx("inline-flex shrink-0 items-center font-semibold whitespace-nowrap", key, SIZES[size], size === "sm" && "max-md:h-11 max-md:min-w-11", className);
  return cx(
    "inline-flex shrink-0 items-center font-semibold transition-[color,background-color,box-shadow,scale] duration-(--dur-micro) ease-out",
    size !== "choice" && size !== "answer" && "whitespace-nowrap",
    // Pressed: a capsule gives a little under the finger. Menu rows and agents' long answers stay still.
    size !== "menu" && size !== "choice" && size !== "answer" && "motion-safe:active:not-disabled:not-aria-disabled:scale-[0.97]",
    "disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55",
    VARIANTS[variant],
    SIZES[size],
    className,
  );
}

interface ButtonStyleProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** A pane of glass in a metal bezel (`keys.css`); size `lg` always is. */
  glass?: boolean;
}

interface ButtonProps extends ComponentProps<"button">, ButtonStyleProps {
  /** While its work runs, the button is disabled and shows a spinner. */
  pending?: boolean;
  /** Shown instead of the spinner while pending, e.g. a tick on Done. */
  pendingIcon?: ReactNode;
}

export function Button({ variant, size, glass, className, type = "button", pending = false, pendingIcon, disabled, children, ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className, glass)}
      disabled={pending || disabled}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending && (pendingIcon ?? <LoaderCircle className="motion-safe:animate-spin" aria-hidden />)}
      {children}
    </button>
  );
}

export function ButtonLink({ variant, size, glass, className, ...props }: ComponentProps<typeof Link> & ButtonStyleProps) {
  return <Link className={buttonClasses(variant, size, className, glass)} {...props} />;
}

import type { ReactNode } from "react";

import { Logo } from "@/components/logo";
import { Art } from "@/components/marketing/art";
import { Hill } from "@/components/marketing/crew";
import { cx } from "@/lib/cx";

/**
 * The way in: one scene and its line on one side, the form on the other; on a phone the scene is a strip above
 * the form, without its line. `crew` is an account's own pages (agents bring the question up, you answer it) and
 * `messages` is an invitation (one agent sends word across to another's hill).
 */
export function AuthFrame({ scene, title, lede, children }: { scene: "crew" | "messages"; title: string; lede: string; children: ReactNode }) {
  const night = scene === "messages";
  return (
    <div className="fleet-page grid min-h-dvh max-lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside
        data-sky={night ? undefined : ""}
        data-night={night || undefined}
        data-dusk={night || undefined}
        className={cx("relative isolate flex h-56 flex-col gap-14 overflow-hidden px-4 py-6 sm:h-64 sm:px-10 lg:h-auto lg:py-12", night ? "dusk text-dusk-ink" : "bg-(--sky)")}
      >
        {night ? (
          <Art
            id="hearback"
            decorative
            priority
            sizes="(min-width: 64rem) 46vw, 100vw"
            className="night-edge absolute inset-x-0 bottom-0 -z-10 h-full w-full object-cover object-[50%_45%] lg:aspect-[3/2] lg:h-auto"
          />
        ) : (
          <div aria-hidden className="auth-hill absolute inset-0 -z-10">
            <Hill climb="pointer" />
          </div>
        )}
        <Logo />
        <div className="hidden lg:block">
          <p className={cx("display max-w-md text-[clamp(2.75rem,4.2vw,4rem)]", night ? "text-dusk-ink" : "text-ink")}>{title}</p>
          <p className={cx("mt-5 max-w-sm text-lg leading-relaxed", night ? "text-dusk-muted" : "text-ink")}>{lede}</p>
        </div>
      </aside>
      <main className="flex justify-center px-4 py-10 lg:items-center lg:py-12">
        {/* Fields made for a thumb: this is the one form every visitor fills in. */}
        <div className="w-full max-w-sm [&_input:not([type=radio])]:min-h-11 [&_label]:text-sm">{children}</div>
      </main>
    </div>
  );
}

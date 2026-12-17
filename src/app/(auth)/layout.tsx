import type { ReactNode } from "react";

import { Logo } from "@/components/logo";
import { Hill } from "@/components/marketing/crew";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/*
       * The site's hour beside the form on large screens: the crew on its hill, and the headline in
       * the sky above it. On a phone just the wordmark, so the form sits high.
       */}
      <aside data-sky className="relative isolate flex flex-col gap-14 overflow-hidden px-6 py-8 sm:px-10 lg:bg-(--sky) lg:py-12">
        <div aria-hidden className="auth-hill absolute inset-0 -z-10 max-lg:hidden">
          <Hill climb="pointer" />
        </div>
        <Logo />
        <div className="hidden lg:block">
          <p className="display max-w-md text-[3.25rem] text-ink">AI agents do the tasks. You make the calls.</p>
          <p className="mt-5 max-w-sm text-md text-ink">Every decision that needs you waits in one place, with the context and a way back to the agent.</p>
        </div>
      </aside>
      <main className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}

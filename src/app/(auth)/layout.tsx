import type { ReactNode } from "react";

import { Logo } from "@/components/logo";
import { Art } from "@/components/marketing/art";
import { SiteShell } from "@/components/site/site-shell";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/*
       * The site's clay beside the form on large screens: the headline on the bare ground, the crew on
       * their hill at its foot. On a phone just the wordmark, so the form sits high.
       */}
      <aside className="max-lg:contents">
        <div className="px-6 py-8 sm:px-10 lg:hidden">
          <Logo />
        </div>
        <div data-clay className="relative isolate h-full overflow-hidden px-10 py-12 max-lg:hidden">
          <Art id="auth" decorative sizes="46vw" className="absolute inset-x-0 bottom-0 -z-10 h-auto w-full" />
          <Logo />
          <p className="display mt-14 max-w-lg text-[clamp(3rem,4.6vw,4.5rem)]">AI agents do the tasks. You make the calls.</p>
        </div>
      </aside>
      <main className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </SiteShell>
  );
}

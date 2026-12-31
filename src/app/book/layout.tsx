import type { ReactNode } from "react";

import { Logo } from "@/components/logo";

/** The public scheduling pages: the host's page in the middle, and a quiet word on what it runs on. */
export default function BookLayout({ children }: { children: ReactNode }) {
  return (
    <div className="fleet-page flex min-h-dvh flex-col px-4 sm:px-6">
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center py-8 sm:py-12">{children}</main>
      <footer className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 pb-6 text-xs text-muted">
        <Logo className="text-sm" />
        <span>Kept up to date by an AI agent</span>
      </footer>
    </div>
  );
}

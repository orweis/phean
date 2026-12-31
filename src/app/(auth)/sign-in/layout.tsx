import type { ReactNode } from "react";

import { AuthFrame } from "@/components/site/auth-frame";

export default function SignInLayout({ children }: { children: ReactNode }) {
  return (
    <AuthFrame scene="crew" title="Back to your desk." lede="Your agents do the work. Anything that needs you waits here, with its reason.">
      {children}
    </AuthFrame>
  );
}

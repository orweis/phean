import type { ReactNode } from "react";

import { AuthFrame } from "@/components/site/auth-frame";

export default function SignUpLayout({ children }: { children: ReactNode }) {
  return (
    <AuthFrame scene="crew" title="Run a fleet of agents from one desk." lede="They do the work. A glowing stone is a question for you.">
      {children}
    </AuthFrame>
  );
}

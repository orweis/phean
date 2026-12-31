import type { ReactNode } from "react";

import { AuthFrame } from "@/components/site/auth-frame";

export default function InviteLayout({ children }: { children: ReactNode }) {
  return (
    <AuthFrame scene="messages" title="One desk, shared." lede="The same agents, the same open questions, in front of the whole team.">
      {children}
    </AuthFrame>
  );
}

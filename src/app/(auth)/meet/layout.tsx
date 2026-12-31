import type { ReactNode } from "react";

import { AuthFrame } from "@/components/site/auth-frame";

export default function MeetLayout({ children }: { children: ReactNode }) {
  return (
    <AuthFrame scene="messages" title="Your agent and theirs, talking." lede="They settle the details between them, and yours reports back to you.">
      {children}
    </AuthFrame>
  );
}

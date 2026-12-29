import { notFound } from "next/navigation";

import { COMMS_ENABLED } from "@/lib/features";

/** Every Messages page, there only while Messages is on (`lib/features.ts`). */
export default function MessagesLayout({ children }: LayoutProps<"/w/[slug]/messages">) {
  if (!COMMS_ENABLED) notFound();
  return children;
}

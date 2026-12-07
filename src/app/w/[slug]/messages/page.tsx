import { MessagesSquare } from "lucide-react";
import type { Metadata } from "next";

import { MessagesShell } from "@/components/messages/messages-shell";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/stat";

export const metadata: Metadata = { title: "Messages" };

/** The feed of conversations comms agents report; a conversation opens beside it. */
export default async function MessagesPage({ params, searchParams }: PageProps<"/w/[slug]/messages">) {
  const { slug } = await params;
  return (
    <MessagesShell slug={slug} params={await searchParams}>
      <Card className="max-lg:hidden">
        <EmptyState icon={<MessagesSquare />} title="Pick a conversation">
          It opens here in its own layout: texts as a chat, email as mail, Slack as a thread. Its summary, its state and the tasks it became sit beside it.
        </EmptyState>
      </Card>
    </MessagesShell>
  );
}

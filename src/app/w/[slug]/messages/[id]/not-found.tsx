"use client";

import { MessagesSquare } from "lucide-react";
import { useParams } from "next/navigation";

import { ButtonLink } from "@/components/ui/button";
import { routes } from "@/lib/routes";

/** An unknown conversation, or one the reader may not see: say so, and lead back to the feed. */
export default function ConversationNotFound() {
  const { slug } = useParams<{ slug: string }>();
  return (
    <div className="flex flex-col items-center py-16 text-center">
      <MessagesSquare className="size-8 text-faint" aria-hidden />
      <h1 className="mt-4 text-xl font-bold text-ink">This conversation is not here</h1>
      <p className="mt-1 max-w-sm text-sm text-ink-2">The link may be old, its account may have been removed, or it may be private to someone else.</p>
      <ButtonLink href={routes.messages(slug)} variant="primary" className="mt-6">
        All messages
      </ButtonLink>
    </div>
  );
}

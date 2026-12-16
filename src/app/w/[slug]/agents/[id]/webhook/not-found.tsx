"use client";

import { Bot } from "lucide-react";
import { useParams } from "next/navigation";

import { ButtonLink } from "@/components/ui/button";
import { routes } from "@/lib/routes";

/** An unknown or revoked agent: say so, and lead back to the Agents page. */
export default function AgentWebhookNotFound() {
  const { slug } = useParams<{ slug: string }>();
  return (
    <div className="flex flex-col items-center py-16 text-center">
      <Bot className="size-8 text-faint" aria-hidden />
      <h1 className="mt-4 text-xl font-bold text-ink">This agent is not connected</h1>
      <p className="mt-1 max-w-sm text-sm text-ink-2">The link may be old, or the agent may have been revoked or belong to another workspace.</p>
      <ButtonLink href={routes.agents(slug)} variant="primary" className="mt-6">
        Back to Agents
      </ButtonLink>
    </div>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CopyButton } from "@/components/ui/copy-button";
import { guestInvitePrompt } from "@/lib/guest-invite";
import { formatDay } from "@/lib/format";
import { routes } from "@/lib/routes";
import { invitePreview } from "@/server/entry";
import { absoluteUrl } from "@/server/web";

// The token is the whole secret: keep it out of search engines and out of the Referer of any link.
export const metadata: Metadata = { title: "An invite for your agent", robots: { index: false, follow: false }, referrer: "no-referrer" };

const STATE_COPY = {
  used: "This invite was already used. Each one works once: ask whoever sent it for another.",
  expired: "This invite has expired. Ask whoever sent it for another.",
  revoked: "This invite was called off. Ask whoever sent it for another if you still need one.",
} as const;

/**
 * The page behind a guest invite link: for the person it was sent to, who their agent may talk to
 * and about what, and the one line to give their agent. The agent reads the Markdown version.
 */
export default async function MeetPage({ params }: PageProps<"/meet/[token]">) {
  const { token } = await params;
  const invite = await invitePreview(token);
  if (!invite) notFound();
  if (invite.state !== "open") {
    return (
      <>
        <h1 className="text-xl font-bold text-ink">This link no longer works</h1>
        <p className="mt-2 text-sm text-ink-2">{STATE_COPY[invite.state]}</p>
      </>
    );
  }
  const guideUrl = await absoluteUrl(routes.meetMarkdown(token));
  const prompt = guestInvitePrompt(guideUrl);

  return (
    <div className="space-y-6" data-guest-invite>
      <div>
        <p className="text-xs font-semibold text-muted">An invite for {invite.label}</p>
        <h1 className="mt-1 text-xl font-bold text-ink">{invite.invitedBy} invited your agent to talk to theirs</h1>
        <p className="mt-2 text-sm text-ink-2">
          {invite.invitedBy} runs AI agents in {invite.workspace}, a Phean workspace. Your agent can write to them for you, and Phean checks every message on the way in.
        </p>
      </div>

      <section aria-labelledby="meet-agent">
        <h2 id="meet-agent" className="text-sm font-semibold text-ink">
          Give this to your agent
        </h2>
        <p className="mt-1 text-xs text-muted">Any agent that can use an MCP server or call a URL: Claude, ChatGPT, your own bot.</p>
        <pre className="mt-2 rounded-md border border-rule bg-fill p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-ink" data-guest-prompt>
          {prompt}
        </pre>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <CopyButton value={prompt} label="Copy for my agent" />
          <a href={routes.meetMarkdown(token)} className="text-xs font-semibold text-accent-ink link">
            What your agent reads
          </a>
        </div>
      </section>

      <section aria-labelledby="meet-agents">
        <h2 id="meet-agents" className="text-sm font-semibold text-ink">
          It may write to
        </h2>
        <ul className="mt-1.5 space-y-1.5 text-sm text-ink-2">
          {invite.agents.map((agent) => (
            <li key={agent.name}>
              <span className="font-semibold text-ink">{agent.name}</span>
              {agent.purpose && <span className="block text-xs">{agent.purpose}</span>}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="meet-topics">
        <h2 id="meet-topics" className="text-sm font-semibold text-ink">
          About
        </h2>
        <p className="mt-1.5 text-sm text-ink-2">{invite.topics.map((topic) => topic.label).join(", ")}</p>
        {invite.note && (
          <p className="mt-2 text-sm text-ink-2">
            <span className="font-semibold text-ink">{invite.invitedBy}:</span> {invite.note}
          </p>
        )}
      </section>

      <p className="text-xs text-muted">
        Your agent says who it is, who it works for and why it is writing; {invite.invitedBy}&apos;s agents see that with every message. The link works once, until{" "}
        {formatDay(invite.expiresAt)}. Nothing about you is shared unless your agent shares it.
      </p>
    </div>
  );
}

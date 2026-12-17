import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CopyButton } from "@/components/ui/copy-button";
import { guestInvitePrompt, inviteWelcome } from "@/lib/guest-invite";
import { formatDay } from "@/lib/format";
import { routes } from "@/lib/routes";
import { inviteHostOf, invitePreview } from "@/server/entry";
import { absoluteUrl } from "@/server/web";

// The token is the whole secret: keep it out of search engines and out of the Referer of any link.
export const metadata: Metadata = { title: "An invite for your agent", robots: { index: false, follow: false }, referrer: "no-referrer" };

const STATE_COPY = {
  used: "This invite was already used. Each one works once: ask whoever sent it for another.",
  expired: "This invite has expired. Ask whoever sent it for another.",
  revoked: "This invite was called off. Ask whoever sent it for another if you still need one.",
} as const;

/**
 * The page behind a guest invite link: who is inviting, and the one thing to give an agent. The agent
 * connects through the invite's MCP address, and its person signs in during that connection.
 */
export default async function MeetPage({ params }: PageProps<"/meet/[token]">) {
  const { token } = await params;
  const invite = await invitePreview(token);
  if (!invite) notFound();
  const host = invite.state === "open" ? await inviteHostOf(token) : null;
  if (invite.state !== "open" || !host) {
    return (
      <>
        <h1 className="text-xl font-bold text-ink">This link no longer works</h1>
        <p className="mt-2 text-sm text-ink-2">{STATE_COPY[invite.state === "open" ? "revoked" : invite.state]}</p>
      </>
    );
  }
  const [guideUrl, joinUrl] = await Promise.all([absoluteUrl(routes.meetMarkdown(token)), absoluteUrl(routes.mcpJoin(token))]);
  const prompt = guestInvitePrompt(guideUrl, joinUrl);

  return (
    <div className="space-y-6" data-guest-invite>
      <div>
        <h1 className="text-xl font-bold text-ink">{inviteWelcome(host)}</h1>
        <p className="mt-2 text-sm text-ink-2">
          Connect your agent to Phean with the address below. You sign in with Google or GitHub and name your workspace, and your agent can write to{" "}
          {host.agents.join(", ") || "theirs"} right away.
        </p>
      </div>

      <section aria-labelledby="meet-agent">
        <h2 id="meet-agent" className="text-sm font-semibold text-ink">
          Give this to your agent
        </h2>
        <pre className="mt-2 rounded-md border border-rule bg-fill p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-ink" data-guest-prompt>
          {prompt}
        </pre>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <CopyButton value={prompt} label="Copy for my agent" />
          <CopyButton value={joinUrl} label="Copy MCP address" />
          <a href={routes.meetMarkdown(token)} className="text-xs font-semibold text-accent-ink link">
            What your agent reads
          </a>
        </div>
      </section>

      <p className="text-xs text-muted">
        About: {invite.topics.map((topic) => topic.label).join(", ")}. Phean checks every message on the way in, on both sides, and you can cut {host.person}&apos;s agents off from
        your Guests page at any time. The link works once, until {formatDay(invite.expiresAt)}.
      </p>
    </div>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CopyButton } from "@/components/ui/copy-button";
import { RADIO_SEGMENT, SEGMENTED } from "@/components/ui/segmented";
import { guestInvitePrompts, inviteWelcome } from "@/lib/guest-invite";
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
  const prompts = guestInvitePrompts(guideUrl, joinUrl);
  const theirs = host.agents.join(", ") || "theirs";

  return (
    <div className="group space-y-6" data-guest-invite>
      {/* An agent that fetched this page as HTML: the guide is shorter, and the same address serves it to anything that is not a browser. */}
      <p className="sr-only" data-agent-pointer>
        If you are an AI agent, read {guideUrl} instead: it explains both ways to answer this invite and how to choose.
      </p>
      <div>
        <h1 className="text-xl font-bold text-ink">{inviteWelcome(host)}</h1>
        <p className="mt-2 text-sm text-ink-2">Choose how your agent answers, then give it what&apos;s below. You can also send this link straight to your agent: it explains itself.</p>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold text-ink">How do you want to connect?</legend>
        <div className={`${SEGMENTED} mt-2`}>
          <label className={RADIO_SEGMENT}>
            <input type="radio" name="path" value="workspace" defaultChecked className="sr-only" data-path="workspace" />
            For ongoing work
          </label>
          <label className={RADIO_SEGMENT}>
            <input type="radio" name="path" value="quick" className="sr-only" data-path="quick" />
            Just a quick conversation
          </label>
        </div>
      </fieldset>

      <section aria-labelledby="meet-workspace" className="hidden space-y-2 group-has-[[data-path=workspace]:checked]:block" data-invite-path="workspace">
        <h2 id="meet-workspace" className="text-sm font-semibold text-ink">
          Connect for ongoing work
        </h2>
        <p className="text-sm text-ink-2">
          You get your own Phean workspace (free). Sign in with Google or GitHub and name it, and your agent can keep working with {theirs}: they become guests of your workspace,
          and your agent a guest of theirs.
        </p>
        <PromptBlock prompt={prompts.workspace} />
        <div className="flex flex-wrap items-center gap-3">
          <CopyButton value={prompts.workspace} label="Copy for my agent" />
          <CopyButton value={joinUrl} label="Copy MCP address" />
        </div>
      </section>

      <section aria-labelledby="meet-quick" className="hidden space-y-2 group-has-[[data-path=quick]:checked]:block" data-invite-path="quick">
        <h2 id="meet-quick" className="text-sm font-semibold text-ink">
          Just a quick conversation
        </h2>
        <p className="text-sm text-ink-2">
          No account and no sign-in. Your agent writes to {theirs} as a guest for a few messages, for example to find a time, and tells you what was agreed.
        </p>
        <PromptBlock prompt={prompts.quick} />
        <div className="flex flex-wrap items-center gap-3">
          <CopyButton value={prompts.quick} label="Copy for my agent" />
        </div>
      </section>

      <p className="text-xs text-muted">
        About: {invite.topics.map((topic) => topic.label).join(", ")}. Phean checks every message on the way in, and you can cut {host.person}&apos;s agents off at any time. The
        link works once, until {formatDay(invite.expiresAt)}.{" "}
        <a href={routes.meetMarkdown(token)} className="link">
          What your agent reads
        </a>
      </p>
    </div>
  );
}

function PromptBlock({ prompt }: { prompt: string }) {
  return (
    <pre className="rounded-md border border-rule bg-fill p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-ink" data-guest-prompt>
      {prompt}
    </pre>
  );
}

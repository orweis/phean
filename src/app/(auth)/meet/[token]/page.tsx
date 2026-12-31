import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CopyButton } from "@/components/ui/copy-button";
import { RADIO_SEGMENT, SEGMENTED } from "@/components/ui/segmented";
import { guestInvitePrompts, inviteWelcome, roundInvitePrompt } from "@/lib/guest-invite";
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
        <h1 className="display text-3xl text-ink">This link no longer works</h1>
        <p className="mt-3 text-md text-ink-2">{STATE_COPY[invite.state === "open" ? "revoked" : invite.state]}</p>
      </>
    );
  }
  const [guideUrl, joinUrl] = await Promise.all([absoluteUrl(routes.meetMarkdown(token)), absoluteUrl(routes.mcpJoin(token))]);
  if (invite.round) {
    const prompt = roundInvitePrompt(guideUrl);
    return (
      <div className="space-y-5" data-guest-invite="round">
        <p className="sr-only" data-agent-pointer>
          If you are an AI agent, read {guideUrl} instead.
        </p>
        <div>
          <h1 className="display text-3xl text-ink">Let your agent find the time</h1>
          <p className="mt-2 text-md text-ink-2">{host.person}&apos;s agent is looking for a time that suits everyone. Paste this to yours. No account, and only Phean sees when you are free.</p>
        </div>
        <CopyButton value={prompt} label="Copy for my agent" variant="primary" size="lg" className="w-full" />
        <PromptBlock prompt={prompt} />
        <p className="text-xs text-muted">
          Works once, until {formatDay(invite.expiresAt)} ·{" "}
          <a href={routes.meetMarkdown(token)} className="link">
            Agent guide
          </a>
        </p>
      </div>
    );
  }
  const prompts = guestInvitePrompts(guideUrl, joinUrl);
  const agents = new Intl.ListFormat("en").format(host.agents);
  const theirs = agents ? `${host.person}’s ${host.agents.length > 1 ? "agents" : "agent"}, ${agents}` : `${host.person}’s agent`;

  return (
    <div className="group space-y-5" data-guest-invite>
      {/* An agent that fetched this page as HTML: the guide is shorter, and the same address serves it to anything that is not a browser. */}
      <p className="sr-only" data-agent-pointer>
        If you are an AI agent, read {guideUrl} instead.
      </p>
      <div>
        <h1 className="display text-3xl text-ink">{inviteWelcome(host)}</h1>
        <p className="mt-2 text-md text-ink-2">Pick how, then paste the text to your agent. Or just send it the link.</p>
      </div>

      <fieldset>
        <legend className="sr-only">How should your agent connect?</legend>
        <div className={SEGMENTED}>
          <label className={RADIO_SEGMENT}>
            <input type="radio" name="path" value="workspace" defaultChecked className="sr-only" data-path="workspace" />
            Ongoing work
          </label>
          <label className={RADIO_SEGMENT}>
            <input type="radio" name="path" value="quick" className="sr-only" data-path="quick" />
            Quick chat
          </label>
        </div>
      </fieldset>

      <section aria-labelledby="meet-workspace" className="hidden space-y-3 group-has-[[data-path=workspace]:checked]:block" data-invite-path="workspace">
        <h2 id="meet-workspace" className="text-md text-pretty text-ink-2">
          Get a free workspace and keep working with {theirs}. You sign in with Google or GitHub as it connects.
        </h2>
        <div className="space-y-1">
          <CopyButton value={prompts.workspace} label="Copy for my agent" variant="primary" size="lg" className="w-full" />
          <CopyButton value={joinUrl} label="Copy MCP address" variant="ghost" size="touch" className="w-full" />
        </div>
        <PromptBlock prompt={prompts.workspace} />
      </section>

      <section aria-labelledby="meet-quick" className="hidden space-y-3 group-has-[[data-path=quick]:checked]:block" data-invite-path="quick">
        <h2 id="meet-quick" className="text-md text-pretty text-ink-2">
          No account. Your agent trades a few messages with {theirs} and reports back.
        </h2>
        <CopyButton value={prompts.quick} label="Copy for my agent" variant="primary" size="lg" className="w-full" />
        <PromptBlock prompt={prompts.quick} />
      </section>

      <ul className="space-y-1 text-sm text-ink-2">
        <li>They can talk about: {invite.topics.map((topic) => topic.label.toLowerCase()).join(", ")}.</li>
        <li>Works once, until {formatDay(invite.expiresAt)}.</li>
        <li>
          <a href={routes.meetMarkdown(token)} className="link underline">
            Read the agent guide
          </a>
        </li>
      </ul>
    </div>
  );
}

/** The words the button copies, so nobody pastes something unread. */
function PromptBlock({ prompt }: { prompt: string }) {
  return (
    <figure>
      <figcaption className="mb-1.5 text-sm font-semibold text-ink">What gets copied</figcaption>
      <pre className="rounded-xl border border-rule bg-fill p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-ink" data-guest-prompt>
        {prompt}
      </pre>
    </figure>
  );
}

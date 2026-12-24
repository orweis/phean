import { ArrowUpRight, Bot, FileText, History, Link2, MessageCircleQuestionMark, MessagesSquare, Paperclip, Scale } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { resumeLabel, webUrl, type AgentSession, type InputRequest, type LinkKind, type TaskLink } from "@/lib/agent-sessions";
import { cx } from "@/lib/cx";
import { timeAgo, truncate } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { Tracked } from "@/lib/tracked";

import { Badge } from "./ui/badge";
import { buttonClasses, type ButtonVariant } from "./ui/button";
import { CopyButton } from "./ui/copy-button";
import { Popover } from "./ui/popover";
import { TrackedAnchor } from "./ui/tracked-anchor";

const REFERENCES = [
  { key: "sessionId", label: "Session", subject: "session id" },
  { key: "messageId", label: "Message", subject: "message id" },
  { key: "command", label: "Command", subject: "resume command" },
] as const;

/** An outside link: web links open in a new tab, app links (cursor://, slack://) in their app. */
export function OutsideLink({ href, className, children, analytics }: { href: string; className?: string; children: ReactNode; analytics?: Tracked }) {
  const web = webUrl(href) !== null;
  const content = (
    <>
      {children}
      <ArrowUpRight aria-hidden />
      {web && <span className="sr-only"> (opens in a new tab)</span>}
    </>
  );
  const props = { href, className, rel: "noopener noreferrer", ...(web && { target: "_blank" }) };
  return analytics ? (
    <TrackedAnchor {...props} analytics={analytics}>
      {content}
    </TrackedAnchor>
  ) : (
    <a {...props}>{content}</a>
  );
}

/** The one-click way back into an agent's session, when it gave a link. */
export function ResumeLink({ session, variant = "secondary" }: { session: AgentSession; variant?: ButtonVariant }) {
  if (!session.url) return null;
  return (
    <OutsideLink href={session.url} className={buttonClasses(variant, "sm")} analytics={{ event: "resume_session_click", params: { kind: "link" } }}>
      {resumeLabel(session)}
    </OutsideLink>
  );
}

function SessionEntry({ session }: { session: AgentSession }) {
  const references = REFERENCES.flatMap(({ key, ...reference }) => (session[key] ? [{ ...reference, value: session[key] }] : []));
  return (
    <li className="space-y-2 border-b border-rule pb-3 last:border-b-0 last:pb-0">
      <p className="flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5">
          <Bot className="size-3" aria-hidden />
          <span className="font-semibold text-ink">{session.agentName}</span>
          {session.app && <span>in {session.app}</span>}
        </span>
        <time dateTime={session.linkedAt}>{timeAgo(session.linkedAt)}</time>
      </p>
      {session.brief && <p className="text-sm text-ink-2">{session.brief}</p>}
      <ResumeLink session={session} variant="tinted" />
      {references.length > 0 && (
        <dl className="space-y-1.5">
          {references.map(({ label, subject, value }) => (
            <div key={label}>
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="mt-0.5 flex min-w-0 items-center gap-1">
                <code title={value} className="min-w-0 flex-1 truncate rounded-sm bg-fill px-1.5 py-1 font-mono text-xs text-ink">
                  {value}
                </code>
                <CopyButton value={value} subject={subject} variant="ghost" />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

/** Every agent's place to resume a task: its link, its ids and command to copy, and its brief. */
export function ResumePopover({ sessions }: { sessions: readonly AgentSession[] }) {
  if (sessions.length === 0) return null;
  return (
    // Narrower than the default panel at xl, so it opens inside the first of four board lanes.
    <Popover label="Resume" icon={<History aria-hidden />} look="link" className="xl:w-72" analytics={{ event: "resume_session_click", params: { kind: "popover" } }}>
      <p className="mb-3 text-xs font-semibold text-ink-2">Pick up where {sessions.length === 1 ? sessions[0]!.agentName : "an agent"} left off</p>
      <ul className="space-y-3">
        {sessions.map((session) => (
          <SessionEntry key={session.agentId} session={session} />
        ))}
      </ul>
    </Popover>
  );
}

/** Marks a task an agent is waiting on, linking to the very entry where its question can be answered. */
export function WaitingBadge({ slug, kind = "question", taskId }: { slug: string; kind?: InputRequest["kind"]; taskId?: string }) {
  return (
    <Link href={taskId ? routes.decision(slug, taskId) : routes.decisions(slug)} className="relative rounded-full after:absolute after:inset-x-0 after:-inset-y-1">
      <Badge tone="warning">
        {kind === "decision" ? <Scale aria-hidden /> : <MessageCircleQuestionMark aria-hidden />}
        {kind === "decision" ? "Decision for you" : "Waiting on you"}
      </Badge>
    </Link>
  );
}

const LINK_ICONS: Record<LinkKind, ReactNode> = {
  conversation: <MessagesSquare aria-hidden />,
  source: <Paperclip aria-hidden />,
  doc: <FileText aria-hidden />,
  other: <Link2 aria-hidden />,
};

/** A link's own title, or where it goes when the agent gave none. */
function linkLabel(link: TaskLink): string {
  if (link.title) return link.title;
  try {
    const url = new URL(link.url);
    return url.hostname || url.protocol.replace(/:$/, "");
  } catch {
    return link.url;
  }
}

/**
 * References an agent left: back to the conversation, to the source message, to docs. Each opens
 * outside Phean; the kind sets its icon so the way back to the conversation stands out.
 */
export function TaskLinks({ links, className, size = "sm", rail = false }: { links: readonly TaskLink[]; className?: string; size?: "sm" | "touch"; /** One sideways row, where height is dear. */ rail?: boolean }) {
  if (links.length === 0) return null;
  return (
    <ul aria-label="Links" className={cx("flex", rail ? "chip-rail" : "flex-wrap", size === "touch" ? "gap-2" : "gap-1.5", className)}>
      {links.map((link) => (
        <li key={`${link.kind}:${link.url}`} className={rail ? "max-w-64 shrink-0" : "max-w-full min-w-0"}>
          <OutsideLink
            href={link.url}
            className={cx(
              "relative inline-flex max-w-full items-center rounded-full border font-semibold hover:border-ink-2 [&_svg]:shrink-0",
              // A thumb's size where the links are the point of the screen (Quick Decisions); a small chip among a card's lines.
              size === "touch" ? "min-h-11 gap-1.5 px-3.5 text-sm [&_svg]:size-4" : "gap-1 px-2 py-0.5 text-xs after:absolute after:inset-x-0 after:-inset-y-1 [&_svg]:size-3",
              link.kind === "conversation" ? "border-accent/40 text-accent-ink" : "border-rule text-ink-2",
            )}
          >
            {LINK_ICONS[link.kind]}
            <span className="truncate" title={link.url}>
              {linkLabel(link)}
            </span>
          </OutsideLink>
        </li>
      ))}
    </ul>
  );
}

/**
 * The question on a task's card, cut to about three lines of the narrowest board lane; the clamp
 * catches a long agent name. The overview shows it whole.
 */
export function QuestionNote({ request, className }: { request: InputRequest; className?: string }) {
  return (
    <div className={cx("rounded-md bg-wait-tint px-2.5 py-1.5 text-xs text-wait-ink", className)}>
      <p className="line-clamp-3">
        <span className="font-semibold">{request.agentName} {request.kind === "decision" ? "needs a decision:" : "asks:"}</span>{" "}
        {truncate(request.question, 90)}
      </p>
    </div>
  );
}

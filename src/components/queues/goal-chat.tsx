import { SendHorizontal } from "lucide-react";

import { messageOrchestratorAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
import { timeAgo } from "@/lib/format";
import { RECORD_LIMITS } from "@/lib/goal-records";
import type { QueueView } from "@/server/domain/queues";

import { ActionForm } from "../ui/action-form";
import { Card, CardHeader } from "../ui/card";
import { CountedTextarea } from "../ui/counted-textarea";
import { SubmitButton } from "../ui/submit-button";

/** Where the last message stands, when it is a person's: read, on its way, or out of reach. */
function waitingFor({ queue, chat, orchestrator, backup }: QueueView): string | null {
  const last = chat.at(-1);
  if (!last || last.from === "orchestrator") return null;
  if (queue.readAt && queue.readAt >= last.createdAt) return `${orchestrator?.name ?? "The orchestrator"} has read this.`;
  if (queue.status !== "active") return "The goal is not running, so this is read once it is resumed.";
  const reachable = [orchestrator, backup].some((planner) => planner?.live && planner.reachable);
  return reachable ? "Sent. The orchestrator is being woken." : "Sent. Phean cannot wake the orchestrator, so it reads this when it next asks.";
}

/** The conversation with a goal's orchestrator: ask why, or ask for a change. */
export function GoalChat({ view, slug, canWrite }: { view: QueueView; slug: string; canWrite: boolean }) {
  const { queue, chat, orchestrator, backup } = view;
  const waiting = waitingFor(view);
  const open = canWrite && queue.status !== "archived" && Boolean(orchestrator || backup);
  return (
    <Card id="chat">
      <CardHeader title={`Ask ${orchestrator?.name ?? "the orchestrator"}`} description="Ask why something is planned the way it is, or for a change. It answers here, and changes only what it may change." />
      {chat.length > 0 && (
        <ol aria-label="Messages" className="flex max-h-96 flex-col-reverse overflow-y-auto px-5 py-4">
          {/* Newest first in the markup of a reversed column keeps the latest in view without a script. */}
          {[...chat].reverse().map((message) => (
            <li key={message.id} data-chat={message.from} className={cx("mt-3 flex last:mt-0", message.from === "person" ? "justify-end" : "justify-start")}>
              <div className={cx("max-w-[88%] min-w-0 rounded-lg border px-3.5 py-2.5", message.from === "person" ? "border-accent/30 bg-accent-tint" : "border-rule bg-panel")}>
                <p className="text-xs text-muted">
                  <span className="font-semibold text-ink">{message.authorName}</span> {timeAgo(message.createdAt)}
                </p>
                <p className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap text-ink-2">{message.text}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {waiting && (
        <p role="status" className="px-5 pb-3 text-xs text-muted">
          {waiting}
        </p>
      )}
      {open ? (
        <ActionForm action={messageOrchestratorAction} workspace={slug} quiet analytics={{ event: "goal_chat_send", params: {} }} className={cx("space-y-2 px-5 py-4", chat.length > 0 && "border-t border-rule")}>
          <input type="hidden" name="queueId" value={queue.id} />
          <label htmlFor="goal-chat" className="sr-only">
            Message
          </label>
          <CountedTextarea id="goal-chat" name="text" rows={3} required maxLength={RECORD_LIMITS.message} placeholder="Why is the invite not first? Move the docs up." />
          <SubmitButton size="sm" variant="primary">
            <SendHorizontal aria-hidden />
            Send
          </SubmitButton>
        </ActionForm>
      ) : (
        !orchestrator && !backup && <p className="px-5 py-4 text-sm text-muted">Pick an orchestrator in Settings to talk to it.</p>
      )}
    </Card>
  );
}

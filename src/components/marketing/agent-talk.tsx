import { Check, ShieldAlert, ShieldCheck, UsersRound, X } from "lucide-react";

import { MetaBadge } from "@/components/ui/badge";
import { MESSAGE_STATE_META } from "@/lib/agent-messaging";
import { cx } from "@/lib/cx";

import { GUEST_CONVERSATION } from "./content";

/**
 * Another person's agent talking with yours, as Agents > Conversations shows it: who the guest is
 * and what it may write about, each guest message with how Phean read it, and one held for a
 * person to release or reject. Sample data, labelled illustrative; the buttons are pictures.
 */
export function AgentTalk() {
  const { host, guest, guestFor, topics, messages } = GUEST_CONVERSATION;
  return (
    <figure className="product-frame mx-auto w-full max-w-xl rounded-lg">
      <div className="border-b border-rule bg-glass px-5 py-3.5">
        <p className="text-xs text-muted">Agents · Conversations</p>
        <p className="mt-1 font-display text-lg font-bold tracking-title text-ink">
          {host} <span className="font-normal text-muted">and</span> {guest}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
          <UsersRound aria-hidden className="size-3.5 text-muted" />
          <span>
            Guest, works for {guestFor}
          </span>
          <span className="text-faint" aria-hidden>
            ·
          </span>
          <span>May write about: {topics}</span>
        </p>
      </div>
      <ol aria-label={`${guest} and ${host}`} className="space-y-3 bg-paper p-4 sm:p-5">
        {messages.map(({ from, body, state, ...rest }) => {
          const verdict = "verdict" in rest ? rest.verdict : undefined;
          const fromGuest = from === "guest";
          const held = state === "held";
          const Shield = held ? ShieldAlert : ShieldCheck;
          return (
            <li key={body} data-rise className={cx("flex", fromGuest ? "justify-start" : "justify-end")}>
              <div className={cx("max-w-[88%] min-w-0 rounded-lg border px-3.5 py-2.5", held ? "border-wait/60 bg-wait-tint" : fromGuest ? "border-rule bg-panel" : "border-accent/30 bg-accent-tint")}>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-semibold text-ink">{fromGuest ? guest : host}</span>
                  {held && <MetaBadge meta={MESSAGE_STATE_META} value="held" />}
                </p>
                <p className="mt-1 text-sm text-ink-2">{body}</p>
                {verdict && (
                  <p className="mt-2 flex items-center gap-1.5 border-t border-rule pt-2 text-xs text-muted">
                    <Shield aria-hidden className="size-3.5 shrink-0" />
                    {verdict}
                  </p>
                )}
                {held && (
                  <div aria-hidden className="mt-2.5 flex flex-wrap gap-2">
                    <span className="inline-flex h-7 items-center gap-1 rounded-full bg-accent px-3 text-xs font-semibold text-on-accent">
                      <Check className="size-3.5" />
                      Release
                    </span>
                    <span className="inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-semibold text-ink-2">
                      <X className="size-3.5" />
                      Reject
                    </span>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <figcaption className="border-t border-rule bg-paper px-5 py-2.5 text-center text-xs text-muted">
        Illustrative. The held message reaches your agent only if you release it.
      </figcaption>
    </figure>
  );
}

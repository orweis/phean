"use client";

import { X } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { extendAgentAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
import { DEFAULT_AGENT_LIFETIME_DAYS, lifetimeLabel } from "@/lib/domain";

import { ActionForm } from "./ui/action-form";
import { buttonClasses } from "./ui/button";
import { PopoverCancel, PopoverProvider } from "./ui/popover";
import { RADIO_SEGMENT, SEGMENTED } from "./ui/segmented";
import { SubmitButton } from "./ui/submit-button";

interface ExtendAccessProps {
  slug: string;
  agent: { id: string; name: string };
  /** Its access is over, so extending brings it back. */
  ended: boolean;
  /** Its live sub-agents, whose access ends with its own. */
  subagents: number;
  /** The lifetimes that add time, each with the day access would end, as the server reads today. */
  choices: readonly { days: number; endsOn: string }[];
}

/**
 * Gives an agent more time without signing in again. A modal dialog rather than a `Popover`: it opens
 * from a cell of a table that scrolls sideways, which would clip a panel.
 */
export function ExtendAccess({ slug, agent, ended, subagents, choices }: ExtendAccessProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [picked, setPicked] = useState<number>(DEFAULT_AGENT_LIFETIME_DAYS);
  const panel = useMemo(() => ({ close: () => dialog.current?.close() }), []);
  // The choices shrink once access is extended, so what was picked before may be gone.
  const choice = choices.find(({ days }) => days === picked) ?? choices[0];
  if (!choice) return null;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="relative inline-flex h-6 cursor-pointer items-center text-xs font-semibold text-accent-ink link after:absolute after:-inset-x-2 after:-inset-y-2.5"
      >
        Extend<span className="sr-only"> access for {agent.name}</span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
        className="glass-float m-auto w-[min(26rem,calc(100vw-1.5rem))] rounded-xl p-0 text-left whitespace-normal text-ink backdrop:bg-ink/20 motion-safe:animate-glass-in"
      >
        <PopoverProvider value={panel}>
          <ActionForm
            action={extendAgentAction}
            workspace={slug}
            closeOnSuccess
            className="p-5"
            analytics={{ event: "agent_extend", params: { lifetime_days: choice.days, was_expired: ended } }}
          >
            <input type="hidden" name="agentId" value={agent.id} />
            <div className="flex items-start justify-between gap-3">
              <h3 id={titleId} className="min-w-0 text-md font-semibold wrap-anywhere">
                Extend access for {agent.name}
              </h3>
              <button type="button" aria-label="Close" className={buttonClasses("ghost", "sm", "-mt-1 -mr-2 px-2")} onClick={panel.close}>
                <X aria-hidden />
              </button>
            </div>
            <fieldset className="mt-3">
              <legend className="mb-1.5 text-xs font-semibold text-ink-2">From today, access lasts</legend>
              <div className={SEGMENTED}>
                {choices.map(({ days }) => (
                  <label key={days} className={cx(RADIO_SEGMENT, "whitespace-nowrap max-[24rem]:px-1.5!")}>
                    <input type="radio" name="lifetimeDays" value={days} checked={days === choice.days} onChange={() => setPicked(days)} className="sr-only" />
                    {lifetimeLabel(days)}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="mt-2 text-xs text-muted" aria-live="polite">
              Access ends on {choice.endsOn}
              {subagents > 0 && (subagents === 1 ? ", its sub-agent's too" : `, its ${subagents} sub-agents' too`)}.{" "}
              {ended ? "If it does not come back by itself, connect it again from its app." : "It stays connected, at the same level."}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <PopoverCancel />
              <SubmitButton size="sm" variant="primary">
                Extend access
              </SubmitButton>
            </div>
          </ActionForm>
        </PopoverProvider>
      </dialog>
    </>
  );
}

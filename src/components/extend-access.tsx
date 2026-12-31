"use client";

import { useState } from "react";

import { extendAgentAction } from "@/app/w/[slug]/actions";
import { cx } from "@/lib/cx";
import { DEFAULT_AGENT_LIFETIME_DAYS, lifetimeLabel } from "@/lib/domain";

import { ActionForm } from "./ui/action-form";
import { CellDialog } from "./ui/cell-dialog";
import { PopoverCancel } from "./ui/popover";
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

/** Gives an agent more time without signing in again. */
export function ExtendAccess({ slug, agent, ended, subagents, choices }: ExtendAccessProps) {
  const [picked, setPicked] = useState<number>(DEFAULT_AGENT_LIFETIME_DAYS);
  // The choices shrink once access is extended, so what was picked before may be gone.
  const choice = choices.find(({ days }) => days === picked) ?? choices[0];
  if (!choice) return null;
  return (
    <CellDialog label="Extend" subject={` access for ${agent.name}`} title={`Extend access for ${agent.name}`}>
      <ActionForm action={extendAgentAction} workspace={slug} closeOnSuccess analytics={{ event: "agent_extend", params: { lifetime_days: choice.days, was_expired: ended } }}>
        <input type="hidden" name="agentId" value={agent.id} />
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
    </CellDialog>
  );
}

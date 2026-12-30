"use client";

import { useState } from "react";

import { issueOwnKeyAction } from "@/app/w/[slug]/actions";
import { stringData } from "@/lib/action-state";

import { TokenReveal } from "./connect-agent-form";
import { ActionForm } from "./ui/action-form";
import { CellDialog } from "./ui/cell-dialog";
import { PopoverCancel } from "./ui/popover";
import { SubmitButton } from "./ui/submit-button";

interface OwnKeyProps {
  slug: string;
  mcpUrl: string;
  agent: { id: string; name: string };
  parentName: string;
  /** It connects with its parent's credential now. */
  shares: boolean;
}

/**
 * Gives a detected sub-agent a key of its own, shown once. Render it for every sub-agent: once the
 * key is issued the row no longer shares, and the dialog must outlive that to show it.
 */
export function OwnKey({ slug, mcpUrl, agent, parentName, shares }: OwnKeyProps) {
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState(false);
  if (!shares && !open) return null;
  return (
    <CellDialog
      label="Give own key"
      subject={` to ${agent.name}`}
      title={`Give ${agent.name} its own key`}
      className="w-[min(36rem,calc(100vw-1.5rem))]"
      sticky={issued}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    >
      <ActionForm
        action={issueOwnKeyAction}
        workspace={slug}
        quiet
        analytics={() => {
          setIssued(true);
          return null;
        }}
      >
        {(state) => {
          const made = stringData(state, "token", "agentName");
          return made ? (
            <>
              <p className="mt-2 text-xs text-ink-2">
                Put this key in {agent.name}&apos;s own MCP connection, in place of {parentName}&apos;s. Until you do, it still connects as part of {parentName}.
              </p>
              <TokenReveal key={made.token} {...made} slug={slug} mcpUrl={mcpUrl} subagent />
            </>
          ) : (
            <>
              <input type="hidden" name="agentId" value={agent.id} />
              <p className="mt-2 text-xs text-ink-2">
                {agent.name} connects with {parentName}&apos;s key and only gives its name, so it could act as {parentName} too. With its own key it is always {agent.name}, and you can limit it. It keeps its history,
                tasks and webhook.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <PopoverCancel />
                <SubmitButton size="sm" variant="primary">
                  Issue key
                </SubmitButton>
              </div>
            </>
          );
        }}
      </ActionForm>
    </CellDialog>
  );
}

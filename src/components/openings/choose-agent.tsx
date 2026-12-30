"use client";

import { useState } from "react";

import { setSchedulingAgentAction } from "@/app/w/[slug]/actions";

import type { AgentChoice } from "../queues/agent-choice";
import { ActionForm } from "../ui/action-form";
import { Field, Select } from "../ui/field";
import { Popover, PopoverCancel } from "../ui/popover";
import { SubmitButton } from "../ui/submit-button";

/** Choosing the agent that runs a person's scheduling, and whether it may do anything else in Phean. */
export function ChooseSchedulingAgent({ slug, agents, chosen }: { slug: string; agents: readonly AgentChoice[]; chosen: { agentId: string; onlyScheduling: boolean } | null }) {
  const [only, setOnly] = useState(chosen?.onlyScheduling ?? true);
  const current = agents.some((agent) => agent.id === chosen?.agentId) ? chosen!.agentId : "";
  return (
    <Popover variant={chosen ? "secondary" : "primary"} label={chosen ? "Change" : "Choose agent"} title="Who runs your scheduling" className="sm:w-104">
      <ActionForm action={setSchedulingAgentAction} workspace={slug} closeOnSuccess notice="Scheduling agent saved" analytics={{ event: "openings_agent_save", params: { only_scheduling: only } }} className="space-y-3">
        <Field label="Agent" htmlFor="scheduling-agent" hint="It has to be able to read your calendar and send invites. All your pages move to it.">
          <Select id="scheduling-agent" name="agent" required defaultValue={current}>
            <option value="" disabled>
              Choose an agent
            </option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="In Phean it can use"
          htmlFor="scheduling-only"
          hint={only ? "It can't see or change tasks, memory, documents or messages. Best for an agent that only does scheduling, since it reads what strangers write." : "It keeps all its access while reading what strangers write. Pick this only if the agent has other work here."}
        >
          <Select id="scheduling-only" name="onlyScheduling" value={String(only)} onChange={(event) => setOnly(event.target.value === "true")}>
            <option value="true">Scheduling only</option>
            <option value="false">Everything it can now</option>
          </Select>
        </Field>
        <div className="flex items-center gap-2">
          <SubmitButton size="sm" variant="primary">
            Save
          </SubmitButton>
          <PopoverCancel />
        </div>
      </ActionForm>
    </Popover>
  );
}

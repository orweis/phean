"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { createOpeningsPageAction } from "@/app/w/[slug]/actions";
import { OPENINGS_LIMITS } from "@/lib/openings";

import type { AgentChoice } from "../queues/agent-choice";
import { ActionForm } from "../ui/action-form";
import { Field, Input, Select } from "../ui/field";
import { Popover, PopoverCancel } from "../ui/popover";
import { SubmitButton } from "../ui/submit-button";
import { useBrowserZone } from "./zone";

/** Making a scheduling page: what it is, how long, and the agent that keeps it. The rest is on its own page. */
export function NewOpeningsPage({ slug, agents, chosen }: { slug: string; agents: readonly AgentChoice[]; chosen: string | null }) {
  const zone = useBrowserZone("UTC");
  const [agent, setAgent] = useState(chosen ?? "");
  return (
    <Popover variant="primary" icon={<Plus aria-hidden />} label="New page" title="New scheduling page" className="sm:w-104">
      <ActionForm action={createOpeningsPageAction} workspace={slug} analytics={{ event: "openings_page_create", params: { has_agent: Boolean(agent) } }} className="space-y-3">
        <input type="hidden" name="timeZone" value={zone} />
        <Field label="What is the meeting?" htmlFor="new-openings-title">
          <Input id="new-openings-title" name="title" required maxLength={OPENINGS_LIMITS.title} placeholder="Intro call" />
        </Field>
        <Field label="Minutes" htmlFor="new-openings-durations" hint="Several lengths? Separate them with commas.">
          <Input id="new-openings-durations" name="durations" required defaultValue="30" inputMode="numeric" />
        </Field>
        <Field label="Scheduling agent" htmlFor="new-openings-agent" hint={agents.length ? "The agent that can read your calendar. It keeps the times true and answers requests." : "No connected agent has Write access yet. You can pick one later."}>
          <Select id="new-openings-agent" name="agent" value={agent} onChange={(event) => setAgent(event.target.value)}>
            {!chosen && <option value="">Pick later</option>}
            {agents.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-center gap-2">
          <SubmitButton size="sm" variant="primary">
            Create
          </SubmitButton>
          <PopoverCancel />
        </div>
      </ActionForm>
    </Popover>
  );
}

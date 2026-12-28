"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { defineQueueAction } from "@/app/w/[slug]/actions";
import { LIMITS } from "@/lib/domain";

import { ActionForm } from "../ui/action-form";
import { CountedTextarea } from "../ui/counted-textarea";
import { Field, Input, Select } from "../ui/field";
import { Popover, PopoverCancel } from "../ui/popover";
import { SubmitButton } from "../ui/submit-button";
import type { AgentChoice } from "./agent-choice";

/** Making a queue: its name, the prompt it is planned by and who plans it. Workers and limits follow on its Settings. */
export function NewQueue({ slug, agents }: { slug: string; agents: readonly AgentChoice[] }) {
  const [orchestrator, setOrchestrator] = useState("");
  return (
    <Popover variant="primary" icon={<Plus aria-hidden />} label="New queue" title="New queue" className="sm:w-104">
      <ActionForm action={defineQueueAction} workspace={slug} analytics={{ event: "queue_create", params: { has_orchestrator: Boolean(orchestrator) } }} className="space-y-3">
        <Field label="Name" htmlFor="new-queue-name">
          <Input id="new-queue-name" name="name" required maxLength={LIMITS.name} placeholder="Product launch" />
        </Field>
        <Field label="Guidance" htmlFor="new-queue-guidance" hint="The prompt its orchestrator plans by. You can change it any time.">
          <CountedTextarea
            id="new-queue-guidance"
            name="guidance"
            rows={5}
            maxLength={LIMITS.queueGuidance}
            placeholder="Bugs customers reported come first. Keep tasks under two hours of work. Claude writes code, Grok does research."
          />
        </Field>
        <Field label="Orchestrator" htmlFor="new-queue-orchestrator" hint={agents.length ? "The agent that sorts, sharpens and hands out the work." : "No connected agent has Write access yet. You can pick one later."}>
          <Select id="new-queue-orchestrator" name="orchestrator" value={orchestrator} onChange={(event) => setOrchestrator(event.target.value)}>
            <option value="">Pick later</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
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

import { Bot, ChevronDown, Pencil, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { removeQueueWorkerAction, saveQueueWorkerAction, updateQueueAction } from "@/app/w/[slug]/actions";
import { LIMITS, QUEUE_ANSWERS, QUEUE_ANSWERS_META, QUEUE_REVIEW_MINUTES } from "@/lib/domain";
import { formatDuration, pluralize, timeAgo } from "@/lib/format";
import { cadencesOf, RECORD_CADENCE_META, RECORD_KINDS, type RecordKind } from "@/lib/goal-records";
import { describeParts, formatTokens, MICROS, QUEUE_LIMITS, WORKER_BLOCK_LABEL } from "@/lib/queues";
import type { EventParams } from "@/lib/analytics";
import type { QueueEdit, QueueView, QueueWorkerView } from "@/server/domain/queues";

import { AgentName } from "../pipelines/stuck";
import { ActionButton } from "../ui/action-button";
import { ActionForm } from "../ui/action-form";
import { Card, CardBody, CardHeader } from "../ui/card";
import { CountedTextarea } from "../ui/counted-textarea";
import { enumOptions, Field, Input, Select } from "../ui/field";
import { Popover, PopoverCancel } from "../ui/popover";
import { EmptyState } from "../ui/stat";
import { SubmitButton } from "../ui/submit-button";
import type { AgentChoice } from "./agent-choice";
import { FollowStored } from "./follow-stored";

const minutes = (value: number) => formatDuration(value * 60_000);

/** The agents to pick from, and the one picked before even when it is no longer connected. */
function AgentOptions({ agents, current, none }: { agents: readonly AgentChoice[]; current: AgentChoice | null; none: string }) {
  const gone = current && !agents.some((agent) => agent.id === current.id) ? current : null;
  return (
    <>
      <option value="">{none}</option>
      {gone && <option value={gone.id}>{gone.name} (not connected)</option>}
      {agents.map((agent) => (
        <option key={agent.id} value={agent.id}>
          {agent.name}
        </option>
      ))}
    </>
  );
}

interface SettingsFormProps {
  slug: string;
  queueId: string;
  section: NonNullable<EventParams<"queue_settings_save">["section"]>;
  disabled: boolean;
  /** What is stored, by field name. */
  values: Readonly<Record<string, string>>;
  children: ReactNode;
}

/** One card's worth of settings, saved together. Someone who may not change them still reads them. */
function SettingsForm({ slug, queueId, section, disabled, values, children }: SettingsFormProps) {
  return (
    <ActionForm action={updateQueueAction} workspace={slug} analytics={{ event: "queue_settings_save", params: { section } }}>
      <input type="hidden" name="queueId" value={queueId} />
      <FollowStored draft={`queue:${queueId}:${section}`} values={values} disabled={disabled} className="space-y-4">
        {children}
        {!disabled && (
          <SubmitButton size="sm" variant="secondary">
            Save
          </SubmitButton>
        )}
      </FollowStored>
    </ActionForm>
  );
}

interface WorkerFormProps {
  slug: string;
  queueId: string;
  /** Who may be added; for a worker already on the queue, the worker itself. */
  agents: readonly AgentChoice[];
  worker?: QueueWorkerView;
}

function WorkerForm({ slug, queueId, agents, worker }: WorkerFormProps) {
  const id = worker?.agentId ?? "new";
  return (
    <ActionForm action={saveQueueWorkerAction} workspace={slug} notice={worker ? `Saved ${worker.name}` : "Added the worker"} closeOnSuccess analytics={{ event: "queue_worker_change", params: { change: "save" } }} className="space-y-3">
      <input type="hidden" name="queueId" value={queueId} />
      {worker ? (
        <input type="hidden" name="agentId" value={worker.agentId} />
      ) : (
        <Field label="Agent" htmlFor="worker-agent-new">
          <Select id="worker-agent-new" name="agentId" required>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Skills" htmlFor={`worker-skills-${id}`} hint="Separated by commas. A task that needs a skill goes only to workers that have it.">
        <Input id={`worker-skills-${id}`} name="skills" defaultValue={worker?.skills.join(", ")} placeholder="code, research" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tasks at once" htmlFor={`worker-active-${id}`}>
          <Input id={`worker-active-${id}`} name="maxActive" type="number" min={1} max={QUEUE_LIMITS.maxActive} required defaultValue={worker?.maxActive ?? 1} />
        </Field>
        <Field label="Tokens a day" htmlFor={`worker-tokens-${id}`}>
          <Input id={`worker-tokens-${id}`} name="dailyTokens" type="number" min={1} step={1} defaultValue={worker?.dailyTokens ?? undefined} placeholder="No limit" />
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <SubmitButton size="sm" variant="primary">
          {worker ? "Save" : "Add"}
        </SubmitButton>
        <PopoverCancel />
      </div>
    </ActionForm>
  );
}

function WorkersCard({ view, slug, agents, canManage }: { view: QueueView; slug: string; agents: readonly AgentChoice[]; canManage: boolean }) {
  const queueId = view.queue.id;
  const free = agents.filter((agent) => !view.workers.some((worker) => worker.agentId === agent.id));
  return (
    <Card>
      <CardHeader
        title="Workers"
        description="The agents that take tasks from this queue. When several could take one, the one with the most to spare gets it."
        action={
          canManage && (
            <Popover variant="ghost" icon={<Plus aria-hidden />} label="Add worker" title="Add a worker">
              {free.length ? <WorkerForm slug={slug} queueId={queueId} agents={free} /> : <p className="text-sm text-muted">Every connected agent with Write access works on this queue already.</p>}
            </Popover>
          )
        }
      />
      {view.workers.length === 0 ? (
        <EmptyState icon={<Bot />} title="No workers yet">
          Add the agents that should do this queue&apos;s tasks.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-rule">
          {view.workers.map((worker) => (
            <li key={worker.agentId} data-queue-worker={worker.agentId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3">
              <div className="min-w-0">
                <p className="text-sm">
                  <AgentName slug={slug} agent={{ id: worker.agentId, name: worker.name }} fallback="" className="font-semibold text-ink" />
                  {worker.parentName && <span className="text-xs text-muted"> sub-agent of {worker.parentName}</span>}
                </p>
                <p className="text-xs text-muted">
                  {worker.skills.length ? worker.skills.join(", ") : "Any task"} · {pluralize(worker.maxActive, "task")} at once
                  {worker.dailyTokens !== null && ` · up to ${formatTokens(worker.dailyTokens)} tokens a day`}
                  {worker.block === "gone" && <span className="font-semibold text-wait-ink"> · {WORKER_BLOCK_LABEL.gone}</span>}
                </p>
              </div>
              {canManage && (
                <div className="flex items-center gap-1">
                  <Popover variant="ghost" icon={<Pencil aria-hidden />} label="Edit" triggerLabel={`Edit ${worker.name}`} title={worker.name}>
                    <WorkerForm slug={slug} queueId={queueId} agents={agents} worker={worker} />
                  </Popover>
                  <ActionButton
                    action={removeQueueWorkerAction}
                    workspace={slug}
                    fields={{ queueId, agentId: worker.agentId }}
                    confirm={`Take ${worker.name} off this queue? It finishes what it is working on and gets nothing more.`}
                    notice={`Took ${worker.name} off the queue`}
                    analytics={{ event: "queue_worker_change", params: { change: "remove" } }}
                    size="sm"
                    variant="ghost"
                    aria-label={`Take off ${worker.name}`}
                  >
                    Take off
                  </ActionButton>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const REVIEW_FIELDS: Record<RecordKind, { name: "statusEvery" | "retroEvery" | "strategyEvery"; label: string; hint: string }> = {
  status: { name: "statusEvery", label: "Status", hint: "Progress, what is next, when it will be done." },
  retro: { name: "retroEvery", label: "Retro", hint: "Scores, and lessons applied from the next task on." },
  strategy: { name: "strategyEvery", label: "Strategy", hint: "The bigger picture, new directions, the case against the plan." },
};

/** How often the orchestrator steps back, one frequency for each review. */
function ReviewsCard({ form, queue }: { form: Omit<SettingsFormProps, "section" | "values" | "children">; queue: QueueView["queue"] }) {
  const every = Object.fromEntries(RECORD_KINDS.map((kind) => [REVIEW_FIELDS[kind].name, queue[REVIEW_FIELDS[kind].name]]));
  return (
    <Card id="reviews">
      <CardHeader title="Reviews" description="What the orchestrator writes when it steps back from planning. It reads the latest of each on every run. A retro or a strategy takes a run of its own, so more often costs more." />
      <CardBody>
        <SettingsForm {...form} section="reviews" values={every}>
          <div className="space-y-4">
            {RECORD_KINDS.map((kind) => {
              const { name, label, hint } = REVIEW_FIELDS[kind];
              return (
                <Field key={kind} label={label} htmlFor={`review-${kind}`} hint={hint}>
                  <Select id={`review-${kind}`} name={name} defaultValue={queue[name]}>
                    {enumOptions(cadencesOf(kind), RECORD_CADENCE_META)}
                  </Select>
                </Field>
              );
            })}
          </div>
        </SettingsForm>
      </CardBody>
    </Card>
  );
}

/** The latest changes to these settings, by people and agents, and the guidance each replaced. */
function ChangesCard({ edits, slug, queueId, guidance, canManage }: { edits: readonly QueueEdit[]; slug: string; queueId: string; guidance: string; canManage: boolean }) {
  return (
    <Card>
      <CardHeader title="Latest changes" description="By people, and by the agents of anyone who may change this queue. An agent can lower a limit but never raise one, and never starts or pauses the queue." />
      <ul className="divide-y divide-rule">
        {edits.map((edit) => (
          <li key={edit.id} data-queue-edit={edit.id} className="space-y-1 px-5 py-3">
            <p className="text-sm wrap-anywhere text-ink-2">
              <span className="font-semibold text-ink">{edit.createdByName}</span> changed {describeParts(edit.changed)}
            </p>
            {edit.reason && <p className="text-sm wrap-anywhere text-ink-2">{edit.reason}</p>}
            <p className="text-xs text-muted">{timeAgo(edit.createdAt)}</p>
            {edit.previousGuidance && (
              <details className="group">
                <summary className="flex min-h-8 items-center gap-1.5 text-xs font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                  <ChevronDown aria-hidden className="size-3.5 transition-transform group-open:rotate-180" />
                  Guidance before this change
                </summary>
                <p className="mt-1 text-sm wrap-anywhere whitespace-pre-wrap text-ink-2">{edit.previousGuidance}</p>
                {canManage && edit.previousGuidance !== guidance && (
                  <div className="mt-2">
                    <ActionButton
                      action={updateQueueAction}
                      workspace={slug}
                      fields={{ queueId, guidance: edit.previousGuidance }}
                      notice="Brought the earlier guidance back"
                      analytics={{ event: "queue_settings_save", params: { section: "guidance" } }}
                      size="sm"
                      variant="secondary"
                    >
                      Bring this back
                    </ActionButton>
                  </div>
                )}
              </details>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** What a queue runs by: its guidance, who plans it and what that agent may decide, who works, and the limits. */
export function QueueSettings({ view, slug, agents, edits }: { view: QueueView; slug: string; agents: readonly AgentChoice[]; edits: readonly QueueEdit[] }) {
  const { queue } = view;
  const canManage = view.canManage && queue.status !== "archived";
  const form = { slug, queueId: queue.id, disabled: !canManage };
  return (
    <div className="space-y-6">
      {!canManage && (
        <p className="text-sm text-muted">{queue.status === "archived" ? "This queue is archived, so its settings are kept as they were." : `Only ${view.ownerName ?? "its owner"} and the workspace's owners and admins can change these.`}</p>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Guidance" description="The prompt the orchestrator plans by. Workers read it with every task." />
          <CardBody>
            <SettingsForm {...form} section="guidance" values={{ name: queue.name, purpose: queue.purpose, guidance: queue.guidance }}>
              <Field label="Name" htmlFor="queue-name">
                <Input id="queue-name" name="name" required maxLength={LIMITS.name} defaultValue={queue.name} />
              </Field>
              <Field label="Purpose" htmlFor="queue-purpose">
                <Input id="queue-purpose" name="purpose" maxLength={LIMITS.queuePurpose} defaultValue={queue.purpose} placeholder="What it is for, in one line" />
              </Field>
              <Field label="Guidance" htmlFor="queue-guidance" hint="What matters most, what to skip, how to split work, which agent is good at what.">
                <CountedTextarea id="queue-guidance" name="guidance" rows={12} maxLength={LIMITS.queueGuidance} defaultValue={queue.guidance} />
              </Field>
            </SettingsForm>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Orchestrator" description="The agent that plans the queue. It needs Write access, and a webhook to be woken around the clock." />
          <CardBody>
            <SettingsForm
              {...form}
              section="orchestrator"
              values={{
                orchestrator: view.orchestrator?.id ?? "",
                backup: view.backup?.id ?? "",
                answers: queue.answers,
                watchWorkspace: String(queue.watchWorkspace),
                reviewMinutes: String(queue.reviewMinutes),
                quietMinutes: String(queue.quietMinutes),
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Orchestrator" htmlFor="queue-orchestrator">
                  <Select id="queue-orchestrator" name="orchestrator" defaultValue={view.orchestrator?.id ?? ""}>
                    <AgentOptions agents={agents} current={view.orchestrator} none="None" />
                  </Select>
                </Field>
                <Field label="Backup" htmlFor="queue-backup" hint="Plans when the first does not answer.">
                  <Select id="queue-backup" name="backup" defaultValue={view.backup?.id ?? ""}>
                    <AgentOptions agents={agents} current={view.backup} none="None" />
                  </Select>
                </Field>
              </div>
              <Field label="What the orchestrator may answer" htmlFor="queue-answers" hint="So a worker with a question can go on. The rest comes to people, and a pipeline's approvals always do.">
                <Select id="queue-answers" name="answers" defaultValue={queue.answers}>
                  {enumOptions(QUEUE_ANSWERS, QUEUE_ANSWERS_META)}
                </Select>
              </Field>
              <Field label="Reacts to" htmlFor="queue-watch" hint="New tasks, goals and decisions there wake the orchestrator.">
                <Select id="queue-watch" name="watchWorkspace" defaultValue={String(queue.watchWorkspace)}>
                  <option value="true">The whole workspace</option>
                  <option value="false">Only this queue&apos;s own work</option>
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Looks at least every" htmlFor="queue-review">
                  <Select id="queue-review" name="reviewMinutes" defaultValue={queue.reviewMinutes}>
                    {QUEUE_REVIEW_MINUTES.map((value) => (
                      <option key={value} value={value}>
                        {minutes(value)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Quiet after (minutes)" htmlFor="queue-quiet" hint="With no sign of work for this long, the orchestrator checks on a task.">
                  <Input id="queue-quiet" name="quietMinutes" type="number" min={10} max={10080} required defaultValue={queue.quietMinutes} />
                </Field>
              </div>
            </SettingsForm>
          </CardBody>
        </Card>
        <ReviewsCard form={form} queue={queue} />
        <WorkersCard view={view} slug={slug} agents={agents} canManage={canManage} />
        <Card>
          <CardHeader title="Limits" description="Across every worker. Once one is reached nothing more goes out; work under way goes on. Daily budgets start again at 00:00 UTC." />
          <CardBody>
            <SettingsForm {...form} section="limits" values={{ maxActive: String(queue.maxActive ?? ""), dailyTokens: String(queue.dailyTokens ?? ""), dailyCostUsd: queue.dailyCostMicros === null ? "" : String(queue.dailyCostMicros / MICROS) }}>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Tasks at once" htmlFor="queue-max-active">
                  <Input id="queue-max-active" name="maxActive" type="number" min={1} max={QUEUE_LIMITS.maxActive} defaultValue={queue.maxActive ?? undefined} placeholder="No limit" />
                </Field>
                <Field label="Tokens a day" htmlFor="queue-daily-tokens">
                  <Input id="queue-daily-tokens" name="dailyTokens" type="number" min={1} step={1} defaultValue={queue.dailyTokens ?? undefined} placeholder="No limit" />
                </Field>
                <Field label="Dollars a day" htmlFor="queue-daily-cost">
                  <Input id="queue-daily-cost" name="dailyCostUsd" type="number" min={0.01} step={0.01} defaultValue={queue.dailyCostMicros === null ? undefined : queue.dailyCostMicros / MICROS} placeholder="No limit" />
                </Field>
              </div>
              <p className="text-xs text-muted">Budgets count what agents report, so they hold only as well as agents report.</p>
            </SettingsForm>
          </CardBody>
        </Card>
        {edits.length > 0 && <ChangesCard edits={edits} slug={slug} queueId={queue.id} guidance={queue.guidance} canManage={canManage} />}
      </div>
    </div>
  );
}

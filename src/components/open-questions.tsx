import { AlarmClock, Bot, Check, Ellipsis, Timer, Workflow } from "lucide-react";
import Link from "next/link";

import { answerInputAction, retractAnswerAction, snoozeRequestAction } from "@/app/w/[slug]/actions";
import { askedInApp, askerName, sessionOfAsker, type AgentSession, type InputRequest } from "@/lib/agent-sessions";
import { LIMITS, REQUEST_KIND_META } from "@/lib/domain";
import { cx } from "@/lib/cx";
import { timeAgo, truncate } from "@/lib/format";
import { runLabel } from "@/lib/pipelines";
import { answerReceipt } from "@/lib/quick-decisions";
import { routes } from "@/lib/routes";
import type { Tracked } from "@/lib/tracked";
import type { PipelineRequestContext } from "@/server/domain/pipelines";
import type { TaskView } from "@/server/domain/tasks";

import { ResumeLink, ResumePopover, TaskLinks } from "./agent-sessions";
import { DecisionKeys } from "./decision-keys";
import { DocumentChips } from "./documents/document-chips";
import { GoalLink } from "./goal-link";
import { MultipleChoice } from "./multiple-choice";
import { RecommendedTag } from "./recommended-tag";
import { RequestContextBody, RequestSummary } from "./request-context";
import { ActionButton } from "./ui/action-button";
import { ActionForm } from "./ui/action-form";
import { Badge, MetaBadge } from "./ui/badge";
import { CopyLinkButton } from "./ui/copy-link-button";
import { CountedTextarea } from "./ui/counted-textarea";
import { Field } from "./ui/field";
import { FoldOnPhone } from "./ui/fold-on-phone";
import { Popover, PopoverCancel } from "./ui/popover";
import type { UndoSpec } from "./ui/status-region";
import { SubmitButton } from "./ui/submit-button";

/** Where a request was answered, for `decision_answer`'s `via`. */
export type AnswerVia = "page" | "inbox" | "pipeline_card";

/**
 * `decision_answer` for an answer to `request` from this list: what kind of request it was and how it
 * was answered, never the words. The server adds `first_answer` (`answerInputAction`).
 */
export function answerEvent(request: InputRequest, via: AnswerVia, customAnswer: boolean): Tracked {
  return {
    event: "decision_answer",
    params: {
      via,
      kind: request.kind,
      with_options: request.options.length > 0,
      multiple: Boolean(request.multiple),
      custom_answer: customAnswer,
      is_pipeline: Boolean(request.pipeline),
    },
  };
}

/** Taking the answer back reopens the question, until the agent has collected it. */
const takeBack = (taskId: string, request: InputRequest): UndoSpec | undefined =>
  // A pipeline acts on its answer at once, so there is nothing to take back.
  request.pipeline
    ? undefined
    : {
        action: retractAnswerAction,
        fields: { taskId, requestId: request.id },
        done: `${request.agentName}'s question is open again.`,
        analytics: { event: "decision_undo" },
      };

/** A pipeline request's run as people know it: its name, or "Weekly newsletter #42". */
const pipelineRunLabel = (ref: NonNullable<InputRequest["pipeline"]>) => runLabel({ name: ref.runName, number: ref.runNumber }, ref.pipelineName);

/** What the status region says once an answer is sent: the receipt a person checks. */
const sent = answerReceipt;

/** Where the request's run stands and what each option leads to, for a decision a pipeline asked. */
function PipelineContext({ slug, request, context }: { slug: string; request: InputRequest; context?: PipelineRequestContext }) {
  const ref = request.pipeline!;
  return (
    <div data-pipeline-context className="mt-2 space-y-1 text-xs text-ink-2">
      {context && context.steps.length > 0 && (
        <ul aria-label="What each answer leads to" className="flex flex-wrap gap-x-3 gap-y-0.5">
          {context.steps.map((step) => (
            <li key={step.option}>
              <span className="font-semibold text-ink">{step.option}</span> <span aria-hidden>→</span>
              <span className="sr-only"> leads to</span> {step.next}
            </li>
          ))}
        </ul>
      )}
      {context?.dueAt && (
        <p className="flex items-center gap-1 text-wait-ink">
          <Timer className="size-3" aria-hidden />
          Time limit {timeAgo(context.dueAt)}
          {context.onTimeout ? `; then the run goes with “${context.onTimeout}”` : "; then the stop fails"}
        </p>
      )}
      <p className="sr-only">
        Asked by the pipeline {ref.pipelineName}, run {ref.runNumber}
        {(context?.runName ?? ref.runName) ? ` (${context?.runName ?? ref.runName})` : ""}, at {ref.stopName}.
      </p>
      <p>
        <Link href={routes.pipelineRun(slug, ref.runId)} className="link">
          Open {context?.runName ?? ref.runName ? `“${context?.runName ?? ref.runName}”` : `run #${ref.runNumber}`}
        </Link>
      </p>
    </div>
  );
}

/** A short reply, written here; the panel repeats the question so it stays in view while typing. */
function OtherAnswer({ taskId, slug, request, via }: { taskId: string; slug: string; request: InputRequest; via: AnswerVia }) {
  const field = `answer-${taskId}`;
  const decision = request.kind === "decision";
  return (
    <Popover
      label={request.options.length ? "Other answer" : decision ? "Decide here" : "Answer here"}
      variant="secondary"
      align="left"
      phone="inline"
      title={decision ? "Your decision" : "Your answer"}
    >
      <ActionForm action={answerInputAction} workspace={slug} className="space-y-3" notice={request.pipeline ? `Sent your answer to ${pipelineRunLabel(request.pipeline)}; the run has it now` : `Sent your answer to ${request.agentName}`} undo={takeBack(taskId, request)} analytics={answerEvent(request, via, true)} closeOnSuccess>
        <input type="hidden" name="taskId" value={taskId} />
        {/* Pinned to this request: a newer question on the task refuses the answer instead of taking it. */}
        <input type="hidden" name="requestId" value={request.id} />
        <p className="line-clamp-2 rounded-md bg-fill px-3 py-2 text-xs text-ink">{request.question}</p>
        <Field label={decision ? "Decision" : "Answer"} htmlFor={field} hint={`${request.agentName} gets this right away.`}>
          <CountedTextarea id={field} name="answer" required maxLength={LIMITS.note} />
        </Field>
        <div className="flex items-center gap-2">
          <SubmitButton size="sm" variant="primary">
            Send
          </SubmitButton>
          <PopoverCancel />
        </div>
      </ActionForm>
    </Popover>
  );
}

/**
 * Sends the request to the back of the queue, to answer after the others; S does the same for the
 * selected request. Undo puts it back where it was.
 */
function Snooze({ taskId, slug, request, title }: { taskId: string; slug: string; request: InputRequest; title: string }) {
  return (
    <ActionButton
      action={snoozeRequestAction}
      workspace={slug}
      fields={{ taskId, requestId: request.id }}
      notice={`Snoozed “${truncate(title, 60)}” to the back of the queue`}
      undo={{ action: snoozeRequestAction, fields: { taskId, requestId: request.id, undo: "true" }, done: `“${truncate(title, 60)}” is back in its place.` }}
      analytics={{ event: "decision_snooze" }}
      data-snooze=""
      aria-keyshortcuts="S"
      aria-label={`Snooze ${title}`}
      title="Snooze: move to the back of the queue (S)"
      variant="ghost"
      size="sm"
    >
      <AlarmClock aria-hidden />
      Snooze
    </ActionButton>
  );
}

/** Rarer moves, behind ⋯: saying it was answered in the agent's own conversation. */
function MoreAnswers({ taskId, slug, request, title }: { taskId: string; slug: string; request: InputRequest; title: string }) {
  return (
    <Popover menu variant="ghost" label={<Ellipsis aria-hidden />} triggerLabel={`More for ${title}`} triggerClassName="px-2">
      <ActionButton
        action={answerInputAction}
        workspace={slug}
        fields={{ taskId, requestId: request.id }}
        confirm={`Mark ${request.agentName}'s question answered? Do this only if you answered it in their conversation.`}
        notice={`Marked ${request.agentName}'s question answered`}
        undo={takeBack(taskId, request)}
        analytics={{ event: "decision_mark_answered" }}
        closeOnSuccess
        size="menu"
        variant="ghost"
      >
        <Check aria-hidden />
        Answered in the conversation
      </ActionButton>
    </Popover>
  );
}

/**
 * The request's options, first and largest, as one-click answers; on phones they stack as
 * full-width capsules. Each shows its number key. A request that takes several answers renders
 * `MultipleChoice` instead.
 */
function OptionButtons({ taskId, slug, request, via }: { taskId: string; slug: string; request: InputRequest; via: AnswerVia }) {
  const recommended = new Set(request.recommended ?? []);
  return request.options.map((option, index) => (
    <ActionButton
      key={option}
      action={answerInputAction}
      workspace={slug}
      fields={{ taskId, requestId: request.id, answer: option }}
      notice={sent(option, request)}
      undo={takeBack(taskId, request)}
      analytics={answerEvent(request, via, false)}
      data-option={index < 9 ? String(index + 1) : undefined}
      aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
      // The agent's own pick is the tinted one; with no pick, every answer weighs the same.
      variant={recommended.size > 0 && !recommended.has(index) ? "secondary" : "tinted"}
      size="choice"
      className="max-sm:min-h-11 max-sm:w-full"
    >
      {index < 9 && (
        <kbd aria-hidden className="hidden h-5 min-w-5 shrink-0 items-center justify-center self-start rounded-xs bg-panel/70 px-1 font-sans text-2xs pointer-fine:inline-flex">
          {index + 1}
        </kbd>
      )}
      {option}
      {recommended.has(index) && <RecommendedTag />}
    </ActionButton>
  ));
}

/** The way back into the asking agent's session: primary for a plain question, a quiet link after a decision's options. */
function Resume({ session, prominent }: { session: AgentSession | undefined; prominent: boolean }) {
  if (!session) return null;
  return prominent && session.url ? <ResumeLink session={session} variant="primary" /> : <ResumePopover sessions={[session]} />;
}

/** The full context under a request. With the agent's summary above it, a phone folds it, and the overview does on any screen, so the next request is not a brief away. */
function RequestBrief({ request, folded, className }: { request: InputRequest; folded: boolean; className: string }) {
  if (!request.context.trim()) return null;
  if (!request.summary) return <RequestContextBody request={request} className={className} />;
  return (
    <FoldOnPhone label="Full context" everywhere={folded} className={className}>
      <RequestContextBody request={request} />
    </FoldOnPhone>
  );
}

/** A context of a few lines is the reason itself, so it stands between the question and the answers. */
const SHORT_REASON = 280;
const reasonFirst = (request: InputRequest) => !request.summary && request.context.trim().length > 0 && request.context.length <= SHORT_REASON;

const pipelineContext = (pipelines: Record<string, PipelineRequestContext> | undefined, request: InputRequest) =>
  request.pipeline ? pipelines?.[`${request.pipeline.runId}:${request.pipeline.stopId}`] : undefined;

/**
 * Questions and decisions agents asked, longest waiting first. A decision leads with its options,
 * directly under the question; a plain question leads with the way back into the asking agent's
 * session, where the answer is quickest. Each entry is `#task-<id>`, so a link can land on it.
 */
export function OpenQuestions({
  tasks,
  slug,
  canAnswer,
  showGoal = false,
  focus,
  pipelines,
  keys = true,
  via = "page",
}: {
  tasks: readonly TaskView[];
  slug: string;
  canAnswer: boolean;
  showGoal?: boolean;
  /** The request a link pointed at, marked so `FocusOnLoad` can bring it into view. */
  focus?: string;
  /** For decisions pipelines asked: where each run stands, by `${runId}:${stopId}`. */
  pipelines?: Record<string, PipelineRequestContext>;
  /** False when the page wraps several lists in one `DecisionKeys`, so one request is selected among them all. */
  keys?: boolean;
  /** Where these requests are answered, for analytics: a page of their own, the overview's inbox, or a pipeline's card. */
  via?: AnswerVia;
}) {
  const list = (
    <ul>
      {tasks.map((task) => {
        const request = task.inputRequest!;
        const session = sessionOfAsker(task.agentSessions, request);
        const options = canAnswer && request.options.length > 0;
        return (
          <li
            key={task.id}
            id={`task-${task.id}`}
            data-task={task.id}
            data-focused={request.id === focus ? focus : undefined}
            data-entry
            tabIndex={-1}
            aria-label={task.title}
            className={cx(
              "relative -mx-3 scroll-mt-2 rounded-lg px-3 py-4 not-last:border-b not-last:border-rule outline-none motion-safe:transition-[color,background-color,opacity] motion-safe:duration-(--dur-micro)",
              // Selected (it holds focus, or J and K moved to it): a tint inside a ring, never a hue alone.
              "ring-inset data-selected:bg-accent-tint/25 data-selected:ring-[1.5px] data-selected:ring-accent/45 pointer-coarse:data-selected:bg-transparent pointer-coarse:data-selected:ring-0 pointer-coarse:rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
              // The one a link pointed at keeps the same ring, so it reads as where the link landed.
              "data-focused:ring-[1.5px] data-focused:ring-accent/45",
            )}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {request.kind === "decision" && <MetaBadge meta={REQUEST_KIND_META} value={request.kind} />}
              {request.pipeline && (
                <Badge>
                  <Workflow aria-hidden />
                  Pipeline
                </Badge>
              )}
              {request.title ? (
                <p className="text-sm font-semibold text-ink" data-request-title>
                  {request.title}
                  <span className="font-normal text-muted">
                    {" "}
                    on{" "}
                    <Link href={routes.task(slug, task.id)} scroll={false} data-task-link className="hover:underline hover:underline-offset-2">
                      {task.title}
                    </Link>
                  </span>
                </p>
              ) : (
                <p className="text-sm font-semibold text-ink">
                  <Link href={routes.task(slug, task.id)} scroll={false} data-task-link className="hover:underline hover:underline-offset-2">
                    {task.title}
                  </Link>
                </p>
              )}
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-muted">
              <Bot className="size-3" aria-hidden />
              {askerName(request)} asked {timeAgo(request.askedAt)}
              {askedInApp(request, session?.app) && ` in ${askedInApp(request, session?.app)}`}
              {request.pipeline && (
                <>
                  <span aria-hidden> · </span>
                  <span data-pipeline-position>
                    {pipelineContext(pipelines, request)?.position ? `Stop ${pipelineContext(pipelines, request)!.position!.index} of ${pipelineContext(pipelines, request)!.position!.total} · ` : ""}
                    {runLabel({ name: pipelineContext(pipelines, request)?.runName ?? request.pipeline.runName, number: request.pipeline.runNumber }, request.pipeline.pipelineName)}
                  </span>
                </>
              )}
              {request.snoozedAt && (
                <>
                  <span aria-hidden> · </span>
                  <span data-snoozed>snoozed {timeAgo(request.snoozedAt)}</span>
                </>
              )}
              {showGoal && task.goalId && task.goalTitle && (
                <>
                  <span aria-hidden> · </span>
                  <GoalLink slug={slug} goalId={task.goalId} title={task.goalTitle} />
                </>
              )}
            </p>
            <blockquote className="mt-2 max-w-[60ch] text-md font-semibold text-pretty wrap-anywhere text-ink">{request.question}</blockquote>
            {request.summary && <RequestSummary request={request} className="mt-2 text-ink" />}
            {reasonFirst(request) && <RequestContextBody request={request} className="mt-1.5" />}
            {options ? (
              <>
                <div
                  role="group"
                  aria-label={`Answer ${task.title}`}
                  className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-2 max-sm:gap-x-0 max-sm:[&>form:has([data-option])]:basis-full"
                >
                  {request.multiple ? (
                    <MultipleChoice taskId={task.id} slug={slug} request={request} title={task.title} analytics={answerEvent(request, via, false)} />
                  ) : (
                    <OptionButtons taskId={task.id} slug={slug} request={request} via={via} />
                  )}
                  {/* The agent's answers first; the other ways to deal with it, on a quieter row of their own. */}
                  <span aria-hidden className="h-0 basis-full max-sm:hidden" />
                  <OtherAnswer taskId={task.id} slug={slug} request={request} via={via} />
                  <Snooze taskId={task.id} slug={slug} request={request} title={task.title} />
                  <span className="sm:ml-1.5">
                    <Resume session={session} prominent={false} />
                  </span>
                  <MoreAnswers taskId={task.id} slug={slug} request={request} title={task.title} />
                  {/* The overview is for answering; the link to share stands on the Decisions page. */}
                  {via !== "inbox" && (
                    <span className="max-sm:-mr-3 max-sm:-ml-2">
                      <CopyLinkButton path={routes.request(slug, request.id)} subject={`link to the request on ${task.title}`} compact />
                    </span>
                  )}
                </div>
                {request.pipeline && <PipelineContext slug={slug} request={request} context={pipelineContext(pipelines, request)} />}
                {!reasonFirst(request) && <RequestBrief request={request} folded={via === "inbox"} className="mt-2.5" />}
                <TaskLinks links={request.links} className="mt-2.5" />
                <DocumentChips documents={task.documents} slug={slug} className="mt-2" />
              </>
            ) : (
              <>
                {request.pipeline && <PipelineContext slug={slug} request={request} context={pipelineContext(pipelines, request)} />}
                {!reasonFirst(request) && <RequestBrief request={request} folded={via === "inbox"} className="mt-2" />}
                <TaskLinks links={request.links} className="mt-2.5" />
                <DocumentChips documents={task.documents} slug={slug} className="mt-2" />
                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Resume session={session} prominent />
                  {canAnswer && <OtherAnswer taskId={task.id} slug={slug} request={request} via={via} />}
                  {canAnswer && <Snooze taskId={task.id} slug={slug} request={request} title={task.title} />}
                  {canAnswer && <MoreAnswers taskId={task.id} slug={slug} request={request} title={task.title} />}
                  <CopyLinkButton path={routes.request(slug, request.id)} subject={`link to the request on ${task.title}`} compact />
                </div>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
  return canAnswer && keys ? <DecisionKeys>{list}</DecisionKeys> : list;
}

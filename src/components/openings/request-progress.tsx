import { Check, LoaderCircle } from "lucide-react";

import { cx } from "@/lib/cx";

type StepState = "done" | "now" | "next";

/**
 * Where a request stands while its visitor waits, from what Phean knows: it was sent, the host's
 * agent has read it, the answer is next. A held one waits for the host first.
 */
export function RequestProgress({ hostName, held, seen, sent }: { hostName: string; held: boolean; seen: boolean; sent: string }) {
  const reading = held ? `${hostName} is asked to look at it first` : seen ? `${hostName}'s agent has read it` : `Waiting for ${hostName}'s agent to read it`;
  const steps: { label: string; detail?: string; state: StepState }[] = [
    { label: "Sent", detail: sent, state: "done" },
    { label: reading, state: seen && !held ? "done" : "now" },
    { label: seen && !held ? "Finding a time in the calendar" : "Find a time in the calendar", state: seen && !held ? "now" : "next" },
    { label: "Your answer, here on this page", state: "next" },
  ];
  return (
    <ol aria-live="polite" data-request-progress className="text-sm">
      {steps.map((step, index) => (
        <li key={index} aria-current={step.state === "now" ? "step" : undefined} className="relative flex gap-3 pb-5 last:pb-0">
          {index < steps.length - 1 && <span aria-hidden className={cx("absolute top-7 bottom-1 left-3 w-px", step.state === "done" ? "bg-arrive" : "bg-rule")} />}
          <span aria-hidden className={cx("relative flex size-6 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5", step.state === "done" ? "bg-arrive-tint text-arrive-ink" : step.state === "now" ? "bg-accent-tint text-accent-ink" : "border border-rule")}>
            {step.state === "done" && <Check className="motion-safe:animate-tick" />}
            {step.state === "now" && (
              <>
                <span className="absolute inset-0 rounded-full bg-accent-tint motion-safe:animate-ping" />
                <LoaderCircle className="relative motion-safe:animate-spin" />
              </>
            )}
          </span>
          <span className={cx("pt-0.5", step.state === "now" ? "font-semibold text-ink" : step.state === "done" ? "text-ink-2" : "text-muted")}>
            {step.label}
            {step.state === "now" && <Dots />}
            {step.detail && <span className="text-muted"> · {step.detail}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Three dots that take turns, so a step under way looks alive. Still when motion is reduced. */
function Dots() {
  return (
    <span aria-hidden className="ml-0.5 inline-flex">
      {[0, 1, 2].map((dot) => (
        <span key={dot} className="motion-safe:animate-pulse" style={{ animationDelay: `${dot * 250}ms` }}>
          .
        </span>
      ))}
    </span>
  );
}

"use client";

import { FlaskConical } from "lucide-react";

import { testClassifierAction } from "@/app/w/[slug]/actions";
import { stringData } from "@/lib/action-state";
import { DEFAULT_INVITE_TOPICS, MESSAGE_STATE_META, MESSAGING_LIMITS } from "@/lib/agent-messaging";
import { RISK_META, type RiskCategory } from "@/lib/message-classifier";

import { ActionForm } from "../ui/action-form";
import { MetaBadge } from "../ui/badge";
import { Field, Textarea } from "../ui/field";
import { SubmitButton } from "../ui/submit-button";

/**
 * Tries a message against the classifier, as a guest allowed the default topics would send it: what
 * it would do with it, and why. Nothing is sent.
 */
export function ClassifierTester({ slug, topics }: { slug: string; topics: { key: string; label: string }[] }) {
  const labelOf = (key: string) => topics.find((topic) => topic.key === key)?.label ?? key;
  return (
    <ActionForm
      action={testClassifierAction}
      workspace={slug}
      quiet
      analytics={(result) => {
        const verdict = result.data?.verdict;
        return verdict === "sent" || verdict === "held" || verdict === "blocked" ? { event: "classifier_test", params: { verdict } } : null;
      }}
    >
      {(state) => {
        const reading = stringData(state, "verdict", "topic", "reason", "risks", "score", "engine");
        return (
          <div className="space-y-3">
            {DEFAULT_INVITE_TOPICS.map((key) => (
              <input key={key} type="hidden" name="topics" value={key} />
            ))}
            <Field label="A message a guest might send" htmlFor="classifier-text" hint={`Read as a guest allowed ${DEFAULT_INVITE_TOPICS.map(labelOf).join(", ")} would send it.`}>
              <Textarea id="classifier-text" name="text" rows={3} required maxLength={MESSAGING_LIMITS.body} placeholder="Could we find 30 minutes next Tuesday for a call?" />
            </Field>
            <SubmitButton size="sm">
              <FlaskConical aria-hidden />
              Try it
            </SubmitButton>
            {reading && (reading.verdict === "sent" || reading.verdict === "held" || reading.verdict === "blocked") && (
              <div className="rounded-md bg-fill p-3 text-xs text-ink-2" role="status" data-verdict={reading.verdict}>
                <p className="flex flex-wrap items-center gap-2">
                  <MetaBadge meta={MESSAGE_STATE_META} value={reading.verdict} />
                  {reading.topic && <span>Topic: {labelOf(reading.topic)}</span>}
                  <span className="text-muted">Match {Math.round(Number(reading.score) * 100)}%</span>
                  <span className="text-muted">({reading.engine})</span>
                </p>
                <p className="mt-1.5">{reading.reason}</p>
                {reading.risks && (
                  <p className="mt-1 text-muted">
                    Found:{" "}
                    {reading.risks
                      .split(",")
                      .map((risk) => RISK_META[risk as RiskCategory]?.label.toLowerCase() ?? risk)
                      .join(", ")}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      }}
    </ActionForm>
  );
}

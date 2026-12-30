import { TASK } from "./story";

/** What a task carries, one real field to a part of the opened capsule. */
export const PARTS = [
  { key: "source", label: "Where it came from", value: "Issue 482, one click away" },
  { key: "goal", label: "What it’s for", value: "Launch the public API" },
  { key: "holder", label: "Who holds it", value: "Builder agent, and nobody else" },
  { key: "decision", label: "What it needs from you", value: "One answer, with its advice" },
  { key: "session", label: "Where to pick it up", value: "The agent’s own session" },
] as const;

/** One task, opened: each part of it with its label, in the order they come apart. */
export function InsideTask() {
  return (
    <dl aria-label={`Inside “${TASK}”`} className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 sm:gap-x-8 lg:grid-cols-5">
      {PARTS.map(({ key, label, value }) => (
        <div key={key} data-part={key} className="border-t border-rule py-4 lg:border-t-2">
          <dt className="text-sm text-ink-2">{label}</dt>
          <dd className="mt-0.5 font-display text-md leading-snug sm:text-lg font-bold tracking-title text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

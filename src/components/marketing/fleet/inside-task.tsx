import { CALLS, TASK } from "./story";

/** What a task carries, one real field to a part of the opened capsule. */
export const PARTS = [
  { key: "source", label: "Where it came from", value: "Issue 482, one click away" },
  { key: "goal", label: "What it's for", value: "Launch the public API, a goal you approved" },
  { key: "holder", label: "Who holds it", value: "Builder agent, and nobody else" },
  { key: "notes", label: "What they told each other", value: "“Check empty pages.”" },
  { key: "decision", label: "What you decided", value: `${CALLS[0]!.options[0]!.label}, at 11:52` },
] as const;

/** One task, opened: each part of it with its label, in the order they come apart. */
export function InsideTask() {
  return (
    <dl aria-label={`Inside “${TASK}”`} className="inside-parts">
      {PARTS.map(({ key, label, value }) => (
        <div key={key} data-part={key} className="border-t border-rule py-4">
          <dt className="text-sm text-ink-2">{label}</dt>
          <dd className="mt-0.5 font-display text-xl leading-snug font-bold tracking-title text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

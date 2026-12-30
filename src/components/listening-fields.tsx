import { WEBHOOK_TOPIC_META, WEBHOOK_TOPICS, type WebhookTopic } from "@/lib/domain";
import { COMMS_ENABLED } from "@/lib/features";

/** Which events an agent hears, and how widely: the same choice for its webhook and its email address. */
export function ListeningFields({ agentName, current }: { agentName: string; current: { topics: readonly WebhookTopic[]; scope: "related" | "all" } | null }) {
  return (
    <fieldset>
      <legend className="text-xs font-semibold text-ink-2">What it hears about</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {WEBHOOK_TOPICS.filter((topic) => COMMS_ENABLED || topic !== "comms").map((topic) => (
          <label key={topic} className="flex items-start gap-2 text-sm text-ink-2">
            <input type="checkbox" name="topics" value={topic} defaultChecked={current ? current.topics.includes(topic) : true} className="mt-1" />
            <span>
              <span className="font-semibold text-ink">{WEBHOOK_TOPIC_META[topic].label}</span>
              <span className="block text-xs text-muted">{WEBHOOK_TOPIC_META[topic].hint}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-2">
        <label className="flex items-center gap-2">
          <input type="radio" name="scope" value="related" defaultChecked={(current?.scope ?? "related") === "related"} />
          Only what {agentName} follows
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="scope" value="all" defaultChecked={current?.scope === "all"} />
          Everything in the workspace
        </label>
      </div>
    </fieldset>
  );
}

import { ListOrdered } from "lucide-react";
import Link from "next/link";

import { routes } from "@/lib/routes";

import { AddToQueue } from "./queue-add";

interface QueuePlaceProps {
  slug: string;
  place: { on: { id: string; name: string } | null; options: readonly { id: string; name: string }[] };
  item: { taskId: string } | { goalId: string };
  /** Whether this person may queue it, and it is still open. */
  canAdd: boolean;
}

/** The queue a task or goal is on, or the way to put it on one. Nothing in a workspace without queues. */
export function QueuePlace({ slug, place, item, canAdd }: QueuePlaceProps) {
  if (place.on) {
    return (
      <Link href={routes.queue(slug, place.on.id)} data-on-queue={place.on.id} className="inline-flex h-8 items-center gap-1.5 text-xs font-semibold text-ink-2 link">
        <ListOrdered className="size-3.5" aria-hidden />
        On {place.on.name}
      </Link>
    );
  }
  return canAdd && place.options.length > 0 ? <AddToQueue slug={slug} queues={place.options} item={item} /> : null;
}

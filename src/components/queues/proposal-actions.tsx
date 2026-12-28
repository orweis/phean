import { setQueueStatusAction } from "@/app/w/[slug]/actions";

import { ActionButton } from "../ui/action-button";

/** A proposed queue's two answers. Nothing runs until a person starts it. */
export function ProposalActions({ slug, queue }: { slug: string; queue: { id: string; name: string } }) {
  return (
    <>
      <ActionButton
        action={setQueueStatusAction}
        workspace={slug}
        fields={{ queueId: queue.id, status: "active" }}
        notice={`Started “${queue.name}”`}
        analytics={{ event: "queue_status", params: { status: "active", was_proposal: true } }}
        size="sm"
        variant="primary"
      >
        Start
      </ActionButton>
      <ActionButton
        action={setQueueStatusAction}
        workspace={slug}
        fields={{ queueId: queue.id, status: "archived" }}
        confirm={`Decline “${queue.name}”? The proposal is archived, and its tasks stay in the workspace.`}
        notice={`Declined “${queue.name}”`}
        analytics={{ event: "queue_status", params: { status: "archived", was_proposal: true } }}
        size="sm"
        variant="ghost"
      >
        Decline
      </ActionButton>
    </>
  );
}

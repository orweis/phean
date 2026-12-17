ALTER TABLE "agent_guests" ALTER COLUMN "invite_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_guests" ADD COLUMN "linked_tenant_id" text;--> statement-breakpoint
ALTER TABLE "agent_guests" ADD COLUMN "linked_agent_id" text;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD COLUMN "linked_message_id" text;
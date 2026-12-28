ALTER TABLE "queues" ADD COLUMN IF NOT EXISTS "planned_news" jsonb;--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN IF NOT EXISTS "read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN IF NOT EXISTS "read_news" jsonb;--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN IF NOT EXISTS "stalled_as" text;--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN IF NOT EXISTS "stalled_at" timestamp with time zone;
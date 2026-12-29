CREATE TABLE "queue_edits" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"changed" jsonb NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"previous_guidance" text,
	"created_by_type" "actor_type" NOT NULL,
	"created_by_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "queue_edits" ADD CONSTRAINT "queue_edits_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_edits" ADD CONSTRAINT "queue_edits_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "queue_edits_queue_idx" ON "queue_edits" USING btree ("tenant_id","queue_id","created_at");
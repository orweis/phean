CREATE TABLE "queue_lessons" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"record_id" text NOT NULL,
	"audience" text NOT NULL,
	"agent_id" text,
	"text" text NOT NULL,
	"because" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by_type" "actor_type",
	"ended_by_name" text,
	"ended_reason" text DEFAULT '' NOT NULL,
	CONSTRAINT "queue_lessons_worker_ck" CHECK (("queue_lessons"."audience" = 'worker') = ("queue_lessons"."agent_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "queue_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"created_by_type" "actor_type" NOT NULL,
	"created_by_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"text" text NOT NULL,
	"may_change" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queue_records" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"kind" text NOT NULL,
	"headline" text NOT NULL,
	"body" jsonb NOT NULL,
	"agent_id" text NOT NULL,
	"agent_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "queue_records_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN "status_every" text DEFAULT 'every_run' NOT NULL;--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN "retro_every" text DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN "strategy_every" text DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "queues" ADD COLUMN "records_asked" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "queue_lessons" ADD CONSTRAINT "queue_lessons_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_lessons" ADD CONSTRAINT "queue_lessons_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_lessons" ADD CONSTRAINT "queue_lessons_record_fk" FOREIGN KEY ("tenant_id","record_id") REFERENCES "public"."queue_records"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_lessons" ADD CONSTRAINT "queue_lessons_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_messages" ADD CONSTRAINT "queue_messages_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_messages" ADD CONSTRAINT "queue_messages_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_records" ADD CONSTRAINT "queue_records_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_records" ADD CONSTRAINT "queue_records_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "queue_lessons_queue_idx" ON "queue_lessons" USING btree ("tenant_id","queue_id","created_at");--> statement-breakpoint
CREATE INDEX "queue_messages_queue_idx" ON "queue_messages" USING btree ("tenant_id","queue_id","created_at");--> statement-breakpoint
CREATE INDEX "queue_records_queue_idx" ON "queue_records" USING btree ("tenant_id","queue_id","kind","created_at");
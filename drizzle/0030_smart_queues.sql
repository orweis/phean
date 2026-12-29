CREATE TYPE "public"."queue_answers" AS ENUM('none', 'questions', 'decisions');--> statement-breakpoint
CREATE TYPE "public"."queue_status" AS ENUM('proposed', 'active', 'paused', 'archived');--> statement-breakpoint
CREATE TABLE "queue_items" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"task_id" text,
	"goal_id" text,
	"position" integer DEFAULT 0 NOT NULL,
	"why" text DEFAULT '' NOT NULL,
	"needs" text[] DEFAULT '{}'::text[] NOT NULL,
	"assigned_agent_id" text,
	"waits_for" text[] DEFAULT '{}'::text[] NOT NULL,
	"held_by" text,
	"pinned_at" timestamp with time zone,
	"planned_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"taken_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"removed_as" text,
	"removed_reason" text DEFAULT '' NOT NULL,
	"removed_by_name" text,
	"created_by_type" "actor_type" NOT NULL,
	"created_by_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "queue_items_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "queue_items_one_thing_ck" CHECK (num_nonnulls("queue_items"."task_id", "queue_items"."goal_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "queue_passes" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"agent_name" text NOT NULL,
	"reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queue_workers" (
	"tenant_id" text NOT NULL,
	"queue_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"skills" text[] DEFAULT '{}'::text[] NOT NULL,
	"max_active" integer DEFAULT 1 NOT NULL,
	"daily_tokens" bigint,
	"quota_percent" integer,
	"quota_resets_at" timestamp with time zone,
	"quota_reported_at" timestamp with time zone,
	"last_heard_at" timestamp with time zone,
	"woken_at" timestamp with time zone,
	"wakes" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "queue_workers_pk" PRIMARY KEY("queue_id","agent_id")
);
--> statement-breakpoint
CREATE TABLE "queues" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"purpose" text DEFAULT '' NOT NULL,
	"guidance" text DEFAULT '' NOT NULL,
	"status" "queue_status" NOT NULL,
	"owner_user_id" text,
	"orchestrator_agent_id" text,
	"backup_agent_id" text,
	"answers" "queue_answers" DEFAULT 'questions' NOT NULL,
	"watch_workspace" boolean DEFAULT true NOT NULL,
	"review_minutes" integer DEFAULT 60 NOT NULL,
	"quiet_minutes" integer DEFAULT 120 NOT NULL,
	"max_active" integer,
	"daily_tokens" bigint,
	"daily_cost_micros" bigint,
	"guidance_changed_at" timestamp with time zone,
	"last_planned_at" timestamp with time zone,
	"planned_through" timestamp with time zone,
	"plan_requested_at" timestamp with time zone,
	"plan_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"plan_nudges" integer DEFAULT 0 NOT NULL,
	"plan_nudged_at" timestamp with time zone,
	"last_served_at" timestamp with time zone,
	"pulsed_at" timestamp with time zone,
	"created_by_type" "actor_type" NOT NULL,
	"created_by_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "queues_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "usage_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"queue_id" text,
	"task_id" text,
	"agent_id" text NOT NULL,
	"agent_name" text NOT NULL,
	"model" text,
	"input_tokens" bigint,
	"output_tokens" bigint,
	"tokens" bigint,
	"cost_micros" bigint,
	"minutes" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "queue_items" ADD CONSTRAINT "queue_items_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_items" ADD CONSTRAINT "queue_items_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_items" ADD CONSTRAINT "queue_items_task_fk" FOREIGN KEY ("tenant_id","task_id") REFERENCES "public"."tasks"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_items" ADD CONSTRAINT "queue_items_goal_fk" FOREIGN KEY ("tenant_id","goal_id") REFERENCES "public"."goals"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_items" ADD CONSTRAINT "queue_items_agent_fk" FOREIGN KEY ("tenant_id","assigned_agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_passes" ADD CONSTRAINT "queue_passes_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_passes" ADD CONSTRAINT "queue_passes_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_workers" ADD CONSTRAINT "queue_workers_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_workers" ADD CONSTRAINT "queue_workers_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_workers" ADD CONSTRAINT "queue_workers_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queues" ADD CONSTRAINT "queues_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queues" ADD CONSTRAINT "queues_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queues" ADD CONSTRAINT "queues_orchestrator_fk" FOREIGN KEY ("tenant_id","orchestrator_agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queues" ADD CONSTRAINT "queues_backup_fk" FOREIGN KEY ("tenant_id","backup_agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_reports" ADD CONSTRAINT "usage_reports_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_reports" ADD CONSTRAINT "usage_reports_queue_fk" FOREIGN KEY ("tenant_id","queue_id") REFERENCES "public"."queues"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_reports" ADD CONSTRAINT "usage_reports_task_fk" FOREIGN KEY ("tenant_id","task_id") REFERENCES "public"."tasks"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_reports" ADD CONSTRAINT "usage_reports_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "queue_items_task_uq" ON "queue_items" USING btree ("tenant_id","task_id") WHERE removed_at is null and task_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "queue_items_goal_uq" ON "queue_items" USING btree ("tenant_id","goal_id") WHERE removed_at is null and goal_id is not null;--> statement-breakpoint
CREATE INDEX "queue_items_queue_idx" ON "queue_items" USING btree ("tenant_id","queue_id");--> statement-breakpoint
CREATE INDEX "queue_passes_queue_idx" ON "queue_passes" USING btree ("tenant_id","queue_id","created_at");--> statement-breakpoint
CREATE INDEX "queue_workers_agent_idx" ON "queue_workers" USING btree ("tenant_id","agent_id");--> statement-breakpoint
CREATE INDEX "queues_tenant_status_idx" ON "queues" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "queues_pulse_idx" ON "queues" USING btree ("pulsed_at") WHERE status = 'active';--> statement-breakpoint
CREATE INDEX "usage_reports_queue_idx" ON "usage_reports" USING btree ("tenant_id","queue_id","created_at");--> statement-breakpoint
CREATE INDEX "usage_reports_task_idx" ON "usage_reports" USING btree ("tenant_id","task_id");
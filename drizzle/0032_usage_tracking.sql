CREATE TABLE "usage_plans" (
	"tenant_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"limits" jsonb NOT NULL,
	"beyond" jsonb,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_plans_pk" PRIMARY KEY("tenant_id","agent_id","name")
);
--> statement-breakpoint
CREATE TABLE "usage_reporters" (
	"tenant_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"every" text,
	"note" text DEFAULT '' NOT NULL,
	"last_reported_at" timestamp with time zone,
	"reminded_at" timestamp with time zone,
	CONSTRAINT "usage_reporters_pk" PRIMARY KEY("tenant_id","agent_id")
);
--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "usage_reporting" jsonb;--> statement-breakpoint
ALTER TABLE "usage_plans" ADD CONSTRAINT "usage_plans_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_plans" ADD CONSTRAINT "usage_plans_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_reporters" ADD CONSTRAINT "usage_reporters_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_reporters" ADD CONSTRAINT "usage_reporters_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "usage_reports_recent_idx" ON "usage_reports" USING btree ("tenant_id","created_at");
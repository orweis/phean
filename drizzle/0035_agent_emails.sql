-- Idempotent: preview databases may already hold these tables from this migration's first number (0034).
CREATE TABLE IF NOT EXISTS "agent_emails" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"address" text NOT NULL,
	"topics" text[] NOT NULL,
	"scope" text DEFAULT 'related' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"disabled_reason" text,
	"code_hash" text,
	"code_expires_at" timestamp with time zone,
	"code_attempts" integer DEFAULT 0 NOT NULL,
	"link_token" text NOT NULL,
	"confirmed_at" timestamp with time zone,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"day_started_at" timestamp with time zone,
	"day_count" integer DEFAULT 0 NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_emails_agent_uq" UNIQUE("agent_id"),
	CONSTRAINT "agent_emails_link_uq" UNIQUE("link_token")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "email_deliveries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "email_deliveries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" text NOT NULL,
	"email_id" text NOT NULL,
	"event_id" bigint NOT NULL,
	"reasons" text[] NOT NULL,
	"for_agents" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "email_deliveries_event_uq" UNIQUE("email_id","event_id")
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "agent_emails" ADD CONSTRAINT "agent_emails_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "agent_emails" ADD CONSTRAINT "agent_emails_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_email_id_agent_emails_id_fk" FOREIGN KEY ("email_id") REFERENCES "public"."agent_emails"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "email_deliveries" ADD CONSTRAINT "email_deliveries_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_emails_tenant_idx" ON "agent_emails" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_emails_address_idx" ON "agent_emails" USING btree ("address");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_deliveries_pending_idx" ON "email_deliveries" USING btree ("email_id","status","id");
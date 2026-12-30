-- Idempotent: this branch's preview database already holds these tables from this migration's first number (0034).
CREATE TABLE IF NOT EXISTS "openings_pages" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"handle" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"host_user_id" text NOT NULL,
	"agent_id" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"confirm" text DEFAULT 'instant' NOT NULL,
	"durations" integer[] NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"rules" jsonb NOT NULL,
	"availability" jsonb,
	"reported_at" timestamp with time zone,
	"reminded_at" timestamp with time zone,
	"created_by_type" "actor_type" NOT NULL,
	"created_by_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openings_pages_handle_unique" UNIQUE("handle"),
	CONSTRAINT "openings_pages_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "openings_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"page_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"visitor_name" text NOT NULL,
	"visitor_email" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"time_zone" text NOT NULL,
	"minutes" integer NOT NULL,
	"source" text NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"windows" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"proposed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"state" text NOT NULL,
	"classification" jsonb,
	"reply" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"reviewed_by_user_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openings_requests_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "openings_requests_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "openings_requests_time" CHECK (("openings_requests"."starts_at" is null) = ("openings_requests"."ends_at" is null) and ("openings_requests"."starts_at" is null or "openings_requests"."starts_at" < "openings_requests"."ends_at"))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "openings_round_parties" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"round_id" text NOT NULL,
	"agent_id" text,
	"invite_id" text,
	"label" text NOT NULL,
	"windows" jsonb,
	"offers" integer DEFAULT 0 NOT NULL,
	"accepted" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openings_round_parties_agent_uq" UNIQUE("round_id","agent_id"),
	CONSTRAINT "openings_round_parties_invite_uq" UNIQUE("invite_id"),
	CONSTRAINT "openings_round_parties_one" CHECK (num_nonnulls("openings_round_parties"."agent_id", "openings_round_parties"."invite_id") = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "openings_rounds" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"title" text NOT NULL,
	"minutes" integer NOT NULL,
	"page_id" text,
	"host_agent_id" text NOT NULL,
	"earliest" timestamp with time zone NOT NULL,
	"latest" timestamp with time zone NOT NULL,
	"state" text DEFAULT 'collecting' NOT NULL,
	"candidates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"agreed_start" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openings_rounds_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "agent_invites" ADD COLUMN IF NOT EXISTS "round_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_pages" ADD CONSTRAINT "openings_pages_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_pages" ADD CONSTRAINT "openings_pages_host_user_id_user_id_fk" FOREIGN KEY ("host_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_pages" ADD CONSTRAINT "openings_pages_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_requests" ADD CONSTRAINT "openings_requests_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_requests" ADD CONSTRAINT "openings_requests_reviewed_by_user_id_user_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_requests" ADD CONSTRAINT "openings_requests_page_fk" FOREIGN KEY ("tenant_id","page_id") REFERENCES "public"."openings_pages"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_round_parties" ADD CONSTRAINT "openings_round_parties_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_round_parties" ADD CONSTRAINT "openings_round_parties_round_fk" FOREIGN KEY ("tenant_id","round_id") REFERENCES "public"."openings_rounds"("tenant_id","id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_round_parties" ADD CONSTRAINT "openings_round_parties_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_round_parties" ADD CONSTRAINT "openings_round_parties_invite_fk" FOREIGN KEY ("tenant_id","invite_id") REFERENCES "public"."agent_invites"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_rounds" ADD CONSTRAINT "openings_rounds_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "openings_rounds" ADD CONSTRAINT "openings_rounds_host_fk" FOREIGN KEY ("tenant_id","host_agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "openings_pages_tenant_idx" ON "openings_pages" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "openings_requests_page_idx" ON "openings_requests" USING btree ("tenant_id","page_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "openings_requests_updated_idx" ON "openings_requests" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "openings_rounds_tenant_idx" ON "openings_rounds" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "openings_rounds_expires_idx" ON "openings_rounds" USING btree ("expires_at");
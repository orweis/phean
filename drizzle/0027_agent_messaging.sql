-- Idempotent: preview databases may already hold these tables from this migration's first number (0026).
CREATE TABLE IF NOT EXISTS "agent_guests" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"invite_id" text NOT NULL,
	"name" text NOT NULL,
	"about" text DEFAULT '' NOT NULL,
	"human_name" text NOT NULL,
	"human_contact" text DEFAULT '' NOT NULL,
	"intent" text NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"agent_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"invited_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_guests_key_hash_unique" UNIQUE("key_hash"),
	CONSTRAINT "agent_guests_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "agent_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"label" text NOT NULL,
	"agent_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"guest_id" text,
	"revoked_at" timestamp with time zone,
	"created_by_type" "actor_type" NOT NULL,
	"created_by_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_invites_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "agent_invites_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "agent_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"reply_to_id" text,
	"pair_key" text NOT NULL,
	"from_agent_id" text,
	"from_guest_id" text,
	"from_name" text NOT NULL,
	"to_agent_id" text,
	"to_guest_id" text,
	"to_name" text NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"state" text DEFAULT 'sent' NOT NULL,
	"classification" jsonb,
	"read_at" timestamp with time zone,
	"reviewed_by_user_id" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_messages_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "agent_messages_one_sender" CHECK (num_nonnulls("agent_messages"."from_agent_id", "agent_messages"."from_guest_id") = 1),
	CONSTRAINT "agent_messages_one_recipient" CHECK (num_nonnulls("agent_messages"."to_agent_id", "agent_messages"."to_guest_id") = 1),
	CONSTRAINT "agent_messages_guest_to_agent" CHECK ("agent_messages"."from_guest_id" is null or "agent_messages"."to_guest_id" is null)
);
--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN IF NOT EXISTS "agent_messaging" jsonb;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_guests" ADD CONSTRAINT "agent_guests_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_guests" ADD CONSTRAINT "agent_guests_invite_fk" FOREIGN KEY ("tenant_id","invite_id") REFERENCES "public"."agent_invites"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_invites" ADD CONSTRAINT "agent_invites_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_reviewed_by_user_id_user_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_from_agent_fk" FOREIGN KEY ("tenant_id","from_agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_to_agent_fk" FOREIGN KEY ("tenant_id","to_agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_from_guest_fk" FOREIGN KEY ("tenant_id","from_guest_id") REFERENCES "public"."agent_guests"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_to_guest_fk" FOREIGN KEY ("tenant_id","to_guest_id") REFERENCES "public"."agent_guests"("tenant_id","id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_invites_tenant_idx" ON "agent_invites" USING btree ("tenant_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_messages_tenant_created_idx" ON "agent_messages" USING btree ("tenant_id","created_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_messages_pair_idx" ON "agent_messages" USING btree ("tenant_id","pair_key","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_messages_inbox_agent_idx" ON "agent_messages" USING btree ("tenant_id","to_agent_id","created_at") WHERE "agent_messages"."read_at" is null and "agent_messages"."state" = 'sent';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_messages_inbox_guest_idx" ON "agent_messages" USING btree ("tenant_id","to_guest_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_messages_thread_idx" ON "agent_messages" USING btree ("tenant_id","thread_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_messages_created_idx" ON "agent_messages" USING btree ("created_at");
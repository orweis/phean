CREATE TABLE "comms_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"agent_id" text NOT NULL,
	"owner_user_id" text,
	"channel" text NOT NULL,
	"handle" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"ingest_mode" text DEFAULT 'summary' NOT NULL,
	"can_send" boolean DEFAULT false NOT NULL,
	"sync_note" text DEFAULT '' NOT NULL,
	"sync_minutes" integer,
	"status" text DEFAULT 'proposed' NOT NULL,
	"status_reason" text,
	"sync_cursor" text,
	"last_sync_at" timestamp with time zone,
	"skipped" jsonb,
	"decided_by_user_id" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comms_accounts_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "comms_links" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"message_id" text DEFAULT '' NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text NOT NULL,
	"relation" text DEFAULT 'related' NOT NULL,
	"created_by_type" "actor_type" NOT NULL,
	"created_by_id" text NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comms_links_uq" UNIQUE("tenant_id","conversation_id","message_id","target_type","target_id")
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"account_id" text NOT NULL,
	"external_ref" text NOT NULL,
	"layout" text NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"participants" text[] DEFAULT '{}'::text[] NOT NULL,
	"source_url" text,
	"state" text DEFAULT 'needs_you' NOT NULL,
	"urgent" boolean DEFAULT false NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"low_priority" boolean DEFAULT true NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sender" text DEFAULT '' NOT NULL,
	"last_preview" text DEFAULT '' NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(last_preview, '') || ' ' || coalesce(last_sender, '')), 'B')) STORED,
	CONSTRAINT "conversations_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "conversations_source_uq" UNIQUE("tenant_id","account_id","external_ref")
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"conversation_id" text NOT NULL,
	"account_id" text NOT NULL,
	"external_ref" text NOT NULL,
	"parent_ref" text,
	"direction" text NOT NULL,
	"sender_name" text DEFAULT '' NOT NULL,
	"sender_handle" text DEFAULT '' NOT NULL,
	"recipients" text[] DEFAULT '{}'::text[] NOT NULL,
	"cc" text[] DEFAULT '{}'::text[] NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"fidelity" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source_url" text,
	"verdict" text DEFAULT 'surface' NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"intents" text[] DEFAULT '{}'::text[] NOT NULL,
	"urgent" boolean DEFAULT false NOT NULL,
	"policy_version" integer,
	"reported_by_agent_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce(subject, '') || ' ' || coalesce(sender_name, '')), 'A') || setweight(to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(body, '')), 'B')) STORED,
	CONSTRAINT "messages_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "messages_source_uq" UNIQUE("tenant_id","account_id","external_ref")
);
--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD COLUMN "comms_policy" jsonb;--> statement-breakpoint
ALTER TABLE "comms_accounts" ADD CONSTRAINT "comms_accounts_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comms_accounts" ADD CONSTRAINT "comms_accounts_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comms_accounts" ADD CONSTRAINT "comms_accounts_decided_by_user_id_user_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comms_accounts" ADD CONSTRAINT "comms_accounts_agent_fk" FOREIGN KEY ("tenant_id","agent_id") REFERENCES "public"."agents"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comms_links" ADD CONSTRAINT "comms_links_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comms_links" ADD CONSTRAINT "comms_links_conversation_fk" FOREIGN KEY ("tenant_id","conversation_id") REFERENCES "public"."conversations"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_account_fk" FOREIGN KEY ("tenant_id","account_id") REFERENCES "public"."comms_accounts"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_fk" FOREIGN KEY ("tenant_id","conversation_id") REFERENCES "public"."conversations"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "comms_accounts_live_uq" ON "comms_accounts" USING btree ("tenant_id","channel",lower("handle")) WHERE "comms_accounts"."status" <> 'revoked';--> statement-breakpoint
CREATE INDEX "comms_accounts_agent_idx" ON "comms_accounts" USING btree ("tenant_id","agent_id");--> statement-breakpoint
CREATE INDEX "comms_links_target_idx" ON "comms_links" USING btree ("tenant_id","target_type","target_id");--> statement-breakpoint
CREATE INDEX "conversations_feed_idx" ON "conversations" USING btree ("tenant_id","last_message_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "conversations_search_idx" ON "conversations" USING gin ("search");--> statement-breakpoint
CREATE INDEX "messages_conversation_idx" ON "messages" USING btree ("tenant_id","conversation_id","sent_at");--> statement-breakpoint
CREATE INDEX "messages_search_idx" ON "messages" USING gin ("search");
CREATE TABLE "workspace_setups" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"guest_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"code_hash" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"workspace_name" text NOT NULL,
	"person_name" text NOT NULL,
	"person_email" text DEFAULT '' NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"allow_agent" boolean DEFAULT false NOT NULL,
	"created_user" boolean DEFAULT false NOT NULL,
	"user_id" text,
	"new_tenant_id" text,
	"agent_id" text,
	"redeemed_at" timestamp with time zone,
	"collected_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_setups_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "workspace_setups" ADD CONSTRAINT "workspace_setups_tenant_id_organization_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_setups" ADD CONSTRAINT "workspace_setups_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_setups" ADD CONSTRAINT "workspace_setups_new_tenant_id_organization_id_fk" FOREIGN KEY ("new_tenant_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_setups" ADD CONSTRAINT "workspace_setups_guest_fk" FOREIGN KEY ("tenant_id","guest_id") REFERENCES "public"."agent_guests"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_setups_guest_idx" ON "workspace_setups" USING btree ("tenant_id","guest_id","created_at" DESC NULLS LAST);
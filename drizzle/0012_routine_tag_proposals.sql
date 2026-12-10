CREATE TABLE "routine_tag_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "routine_id" uuid NOT NULL,
  "tag_id" uuid NOT NULL,
  "origin" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "applied_at" timestamp with time zone,
  "applied_by_user_id" text,
  CONSTRAINT "routine_tag_proposals_routine_id_tag_id_unique" UNIQUE("routine_id", "tag_id"),
  CONSTRAINT "routine_tag_proposals_origin_check" CHECK ("origin" in ('backfill', 'suggest')),
  CONSTRAINT "routine_tag_proposals_status_check" CHECK ("status" in ('pending', 'applied', 'dismissed')),
  CONSTRAINT "routine_tag_proposals_routine_id_routines_id_fk" FOREIGN KEY ("routine_id") REFERENCES "public"."routines"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "routine_tag_proposals_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "routine_tag_proposals_applied_by_user_id_users_id_fk" FOREIGN KEY ("applied_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "routine_tag_proposals_routine_id_status_idx" ON "routine_tag_proposals" USING btree ("routine_id","status");

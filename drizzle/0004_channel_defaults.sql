ALTER TABLE "tags" ADD CONSTRAINT "tags_id_kind_unique" UNIQUE("id","kind");
--> statement-breakpoint
CREATE TABLE "channel_default_tags" (
  "channel_id" uuid NOT NULL,
  "tag_id" uuid NOT NULL,
  "kind" "tag_kind" NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "channel_default_tags_channel_id_tag_id_pk" PRIMARY KEY("channel_id","tag_id"),
  CONSTRAINT "channel_default_tags_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "channel_default_tags_tag_id_kind_fk" FOREIGN KEY ("tag_id","kind") REFERENCES "public"."tags"("id","kind") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "channel_default_tags_tag_id_idx" ON "channel_default_tags" USING btree ("tag_id");

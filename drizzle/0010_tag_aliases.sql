CREATE TABLE "tag_aliases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tag_id" uuid NOT NULL,
  "alias" text NOT NULL,
  "normalized_alias" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "tag_aliases_tag_id_normalized_alias_unique" UNIQUE("tag_id", "normalized_alias"),
  CONSTRAINT "tag_aliases_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX "tag_aliases_normalized_alias_idx" ON "tag_aliases" USING btree ("normalized_alias");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "set_tag_alias_normalized_alias"() RETURNS trigger AS $$
BEGIN
  NEW."normalized_alias" := lower(btrim(regexp_replace(normalize(NEW."alias", NFKC), '\s+', ' ', 'g')));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "tag_aliases_set_normalized_alias"
BEFORE INSERT OR UPDATE ON "tag_aliases"
FOR EACH ROW EXECUTE FUNCTION "set_tag_alias_normalized_alias"();

CREATE TYPE "public"."tag_kind" AS ENUM('body_focus', 'discipline', 'experience_level', 'equipment');
--> statement-breakpoint
CREATE TABLE "tags" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "kind" "tag_kind" NOT NULL,
  "name" text NOT NULL,
  "normalized_name" text DEFAULT '' NOT NULL,
  "slug" text NOT NULL,
  "parent_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "tags_kind_normalized_name_unique" UNIQUE("kind", "normalized_name"),
  CONSTRAINT "tags_kind_slug_unique" UNIQUE("kind", "slug"),
  CONSTRAINT "tags_parent_kind_check" CHECK ("parent_id" is null or "kind" = 'body_focus'),
  CONSTRAINT "tags_parent_id_tags_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."tags"("id") ON DELETE no action ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE "routine_tags" (
  "routine_id" uuid NOT NULL,
  "tag_id" uuid NOT NULL,
  CONSTRAINT "routine_tags_routine_id_tag_id_pk" PRIMARY KEY("routine_id", "tag_id"),
  CONSTRAINT "routine_tags_routine_id_routines_id_fk" FOREIGN KEY ("routine_id") REFERENCES "public"."routines"("id") ON DELETE no action ON UPDATE no action,
  CONSTRAINT "routine_tags_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE restrict ON UPDATE no action
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "set_tag_normalized_name"() RETURNS trigger AS $$
BEGIN
  NEW."normalized_name" := lower(btrim(normalize(NEW."name", NFKC)));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "tags_set_normalized_name"
BEFORE INSERT OR UPDATE ON "tags"
FOR EACH ROW EXECUTE FUNCTION "set_tag_normalized_name"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "reject_tag_cycle"() RETURNS trigger AS $$
DECLARE
  cycle boolean;
BEGIN
  IF NEW."parent_id" IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW."parent_id" = NEW."id" THEN
    RAISE EXCEPTION 'tag hierarchy cycle' USING ERRCODE = '23514';
  END IF;
  WITH RECURSIVE ancestors AS (
    SELECT id, parent_id FROM tags WHERE id = NEW."parent_id"
    UNION ALL
    SELECT t.id, t.parent_id FROM tags t JOIN ancestors a ON t.id = a.parent_id
  )
  SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = NEW."id") INTO cycle;
  IF cycle THEN
    RAISE EXCEPTION 'tag hierarchy cycle' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER "tags_reject_cycle"
BEFORE INSERT OR UPDATE ON "tags"
FOR EACH ROW EXECUTE FUNCTION "reject_tag_cycle"();

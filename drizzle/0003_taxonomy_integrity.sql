CREATE OR REPLACE FUNCTION "reject_tag_cycle"() RETURNS trigger AS $$
DECLARE
  cycle boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('freeflow_tags_hierarchy'));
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
  ) CYCLE id SET is_cycle USING path
  SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = NEW."id") INTO cycle;
  IF cycle THEN
    RAISE EXCEPTION 'tag hierarchy cycle' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE INDEX "routine_tags_tag_id_idx" ON "routine_tags" USING btree ("tag_id");
--> statement-breakpoint
CREATE INDEX "tags_parent_id_idx" ON "tags" USING btree ("parent_id");

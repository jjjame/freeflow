CREATE INDEX "routines_channel_id_idx" ON "routines" USING btree ("channel_id");
--> statement-breakpoint
ALTER TABLE "routine_tags" DROP CONSTRAINT "routine_tags_routine_id_routines_id_fk";
--> statement-breakpoint
ALTER TABLE "routine_tags" ADD CONSTRAINT "routine_tags_routine_id_routines_id_fk" FOREIGN KEY ("routine_id") REFERENCES "public"."routines"("id") ON DELETE cascade ON UPDATE no action;

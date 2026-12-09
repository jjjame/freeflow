ALTER TABLE "routines" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "routines" DROP CONSTRAINT "routines_duration_positive";
--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_duration_positive" CHECK ("status" <> 'published' OR "duration_seconds" > 0);

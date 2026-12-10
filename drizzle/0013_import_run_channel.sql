ALTER TABLE "import_runs" ADD COLUMN "channel_id" uuid;
--> statement-breakpoint
ALTER TABLE "import_runs" ADD CONSTRAINT "import_runs_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "import_runs_channel_id_started_at_idx" ON "import_runs" USING btree ("channel_id","started_at");

CREATE TYPE "public"."routine_classification" AS ENUM('clear', 'uncertain');
--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "source_title" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "source_description" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "classification" "routine_classification" DEFAULT 'uncertain' NOT NULL;
--> statement-breakpoint
CREATE TABLE "import_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "status" text NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "import_issues" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "run_id" uuid NOT NULL,
  "source_item_id" text NOT NULL,
  "reason_code" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "import_issues_run_id_import_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."import_runs"("id") ON DELETE cascade ON UPDATE no action
);

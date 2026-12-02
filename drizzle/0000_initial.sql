CREATE TYPE routine_status AS ENUM ('draft', 'published', 'unpublished');
--> statement-breakpoint
CREATE TYPE source_status AS ENUM ('available', 'unavailable');
--> statement-breakpoint
CREATE TABLE channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  youtube_channel_id text NOT NULL UNIQUE,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE routines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  youtube_video_id text NOT NULL UNIQUE,
  channel_id uuid NOT NULL REFERENCES channels(id),
  title text NOT NULL,
  duration_seconds integer NOT NULL,
  status routine_status NOT NULL DEFAULT 'draft',
  source_status source_status NOT NULL DEFAULT 'available',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT routines_duration_positive CHECK (duration_seconds > 0)
);
--> statement-breakpoint
CREATE INDEX routines_public_discovery_idx ON routines (status, source_status);

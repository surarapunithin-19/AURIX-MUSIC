-- AURIX Migration 0002: Jamendo Full-Length Track Import & Licensing Support
-- Extends the Supabase `tracks` table to store Jamendo full-length stream URLs (`audio_url`),
-- artwork, artist/album metadata, Creative Commons licence details, and trending/genre flags.

ALTER TABLE tracks
  ALTER COLUMN artist_id DROP NOT NULL;

ALTER TABLE tracks
  ADD COLUMN IF NOT EXISTS external_id TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'aurix',
  ADD COLUMN IF NOT EXISTS artist_name TEXT,
  ADD COLUMN IF NOT EXISTS album_title TEXT,
  ADD COLUMN IF NOT EXISTS license_name TEXT,
  ADD COLUMN IF NOT EXISTS license_url TEXT,
  ADD COLUMN IF NOT EXISTS is_trending BOOLEAN NOT NULL DEFAULT FALSE;

-- Enforce full-length audio integrity (rejects 30-second preview clips)
ALTER TABLE tracks
  DROP CONSTRAINT IF EXISTS tracks_full_length_check;

ALTER TABLE tracks
  ADD CONSTRAINT tracks_full_length_check CHECK (duration_seconds > 30);

CREATE INDEX IF NOT EXISTS idx_tracks_external_id ON tracks(external_id);
CREATE INDEX IF NOT EXISTS idx_tracks_trending ON tracks(is_trending) WHERE is_trending = TRUE;
CREATE INDEX IF NOT EXISTS idx_tracks_source_genre ON tracks(source, genre);

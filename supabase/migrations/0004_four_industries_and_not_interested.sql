-- AURIX Migration 0004: Drop language preference feature & add Not Interested persistence columns

ALTER TABLE profiles
  DROP COLUMN IF EXISTS preferred_languages,
  ADD COLUMN IF NOT EXISTS not_interested_track_ids TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS not_interested_artists TEXT[] NOT NULL DEFAULT '{}';

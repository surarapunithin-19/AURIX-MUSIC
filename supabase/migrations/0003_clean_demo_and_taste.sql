-- AURIX Migration 0003: Remove non-YouTube demo tracks & add personalized taste preference columns
-- Ensures every track row in Supabase has a real playable YouTube source and removes seeded demo tracks.

DELETE FROM tracks
WHERE source <> 'youtube'
   OR external_id IS NULL
   OR external_id NOT LIKE 'youtube:%';

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS preferred_artists TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS taste_onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;

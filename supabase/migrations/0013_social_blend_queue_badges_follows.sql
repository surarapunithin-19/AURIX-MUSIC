-- 0013_social_blend_queue_badges_follows.sql
-- Adds Friend Blends, Persistent User Queues, Playlist Import Daily Usage,
-- Achievements & Streaks, Artist Follows, and Artist New-Release Alert tracking.
-- Safe & idempotent for both new and existing Supabase projects.

CREATE TABLE IF NOT EXISTS public.friend_blends (
  pair_key TEXT PRIMARY KEY,
  user_a TEXT NOT NULL,
  user_b TEXT NOT NULL,
  date_key TEXT NOT NULL,
  match_percent INTEGER NOT NULL DEFAULT 50 CHECK (match_percent >= 0 AND match_percent <= 100),
  shared_artists JSONB NOT NULL DEFAULT '[]'::jsonb,
  track_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  tracks_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_friend_blends_users
  ON public.friend_blends (user_a, user_b, date_key);

ALTER TABLE public.friend_blends ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "friend_blends_service_role_all" ON public.friend_blends;
CREATE POLICY "friend_blends_service_role_all"
  ON public.friend_blends
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Users read own friend blends" ON public.friend_blends;
CREATE POLICY "Users read own friend blends"
  ON public.friend_blends
  FOR SELECT
  USING (auth.uid()::text = user_a OR auth.uid()::text = user_b);

CREATE TABLE IF NOT EXISTS public.user_queues (
  user_id TEXT PRIMARY KEY,
  queue_tracks JSONB NOT NULL DEFAULT '[]'::jsonb,
  current_index INTEGER NOT NULL DEFAULT -1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_queues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_queues_service_role_all" ON public.user_queues;
CREATE POLICY "user_queues_service_role_all"
  ON public.user_queues
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Users read own queue" ON public.user_queues;
CREATE POLICY "Users read own queue"
  ON public.user_queues
  FOR SELECT
  USING (auth.uid()::text = user_id);

CREATE TABLE IF NOT EXISTS public.playlist_import_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  date_key TEXT NOT NULL,
  import_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, date_key)
);

CREATE INDEX IF NOT EXISTS idx_playlist_import_usage_user_date
  ON public.playlist_import_usage (user_id, date_key);

ALTER TABLE public.playlist_import_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "playlist_import_usage_service_role_all" ON public.playlist_import_usage;
CREATE POLICY "playlist_import_usage_service_role_all"
  ON public.playlist_import_usage
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Users read own import usage" ON public.playlist_import_usage;
CREATE POLICY "Users read own import usage"
  ON public.playlist_import_usage
  FOR SELECT
  USING (auth.uid()::text = user_id);

CREATE TABLE IF NOT EXISTS public.user_achievements (
  user_id TEXT PRIMARY KEY,
  unlocked_badges JSONB NOT NULL DEFAULT '[]'::jsonb,
  first_jam_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_achievements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_achievements_service_role_all" ON public.user_achievements;
CREATE POLICY "user_achievements_service_role_all"
  ON public.user_achievements
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Users read own achievements" ON public.user_achievements;
CREATE POLICY "Users read own achievements"
  ON public.user_achievements
  FOR SELECT
  USING (auth.uid()::text = user_id);

CREATE TABLE IF NOT EXISTS public.artist_follows (
  user_id TEXT NOT NULL,
  artist_id TEXT NOT NULL,
  artist_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, artist_id)
);

CREATE INDEX IF NOT EXISTS idx_artist_follows_artist
  ON public.artist_follows (artist_id);

ALTER TABLE public.artist_follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "artist_follows_service_role_all" ON public.artist_follows;
CREATE POLICY "artist_follows_service_role_all"
  ON public.artist_follows
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Users read own artist follows" ON public.artist_follows;
CREATE POLICY "Users read own artist follows"
  ON public.artist_follows
  FOR SELECT
  USING (auth.uid()::text = user_id);

CREATE TABLE IF NOT EXISTS public.artist_release_alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  artist_id TEXT NOT NULL,
  artist_name TEXT NOT NULL DEFAULT '',
  release_key TEXT NOT NULL,
  date_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, release_key)
);

CREATE INDEX IF NOT EXISTS idx_artist_release_alerts_user_date
  ON public.artist_release_alerts (user_id, date_key);

ALTER TABLE public.artist_release_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "artist_release_alerts_service_role_all" ON public.artist_release_alerts;
CREATE POLICY "artist_release_alerts_service_role_all"
  ON public.artist_release_alerts
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Users read own artist release alerts" ON public.artist_release_alerts;
CREATE POLICY "Users read own artist release alerts"
  ON public.artist_release_alerts
  FOR SELECT
  USING (auth.uid()::text = user_id);

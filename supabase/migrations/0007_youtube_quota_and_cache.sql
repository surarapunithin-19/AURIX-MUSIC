-- 0007_youtube_quota_and_cache.sql
-- Shared permanent YouTube video-ID cache per track, 24-hour normalized search query cache,
-- and daily YouTube Data API v3 quota counter shared across all AURIX users and deploys.

CREATE TABLE IF NOT EXISTS public.track_video_cache (
  cache_key TEXT PRIMARY KEY,
  youtube_video_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  track_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_track_video_cache_video_id
  ON public.track_video_cache (youtube_video_id);

CREATE TABLE IF NOT EXISTS public.search_query_cache (
  query_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_search_query_cache_expires_at
  ON public.search_query_cache (expires_at);

CREATE TABLE IF NOT EXISTS public.youtube_daily_quota (
  quota_date TEXT PRIMARY KEY,
  units_used INTEGER NOT NULL DEFAULT 0,
  search_calls INTEGER NOT NULL DEFAULT 0,
  videos_calls INTEGER NOT NULL DEFAULT 0,
  playlist_calls INTEGER NOT NULL DEFAULT 0,
  exhausted_by_api BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep server-managed cache & quota tables inaccessible from anonymous client keys;
-- AURIX backend accesses them exclusively via SUPABASE_SERVICE_ROLE_KEY.
ALTER TABLE public.track_video_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_query_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.youtube_daily_quota ENABLE ROW LEVEL SECURITY;

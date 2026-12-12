-- 0008_song_share_links.sql
-- Short unguessable song share links (/s/<code>) with open counters and zero visitor PII.

CREATE TABLE IF NOT EXISTS public.song_share_links (
  code TEXT PRIMARY KEY,
  song_key TEXT UNIQUE NOT NULL,
  track_id TEXT NOT NULL,
  youtube_video_id TEXT,
  title TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  album_title TEXT,
  cover_url TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 210,
  genre TEXT,
  industry TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  open_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_song_share_links_song_key
  ON public.song_share_links (song_key);

CREATE INDEX IF NOT EXISTS idx_song_share_links_created_by
  ON public.song_share_links (created_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_song_share_links_video_id
  ON public.song_share_links (youtube_video_id);

-- Server-only access via SUPABASE_SERVICE_ROLE_KEY; never expose internal creator IDs or visitor data publicly.
ALTER TABLE public.song_share_links ENABLE ROW LEVEL SECURITY;

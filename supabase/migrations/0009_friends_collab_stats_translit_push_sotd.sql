-- AURIX Migration 0009:
-- Friends Activity, Collaborative Playlists, Listening Stats Support,
-- Lyrics Transliterations Cache, Web Push Subscriptions & Rate-Limit Log,
-- Song of the Day 14-Day History, and User Feedback.
-- Every table enables Row Level Security (RLS).

-- 1. FRIEND LISTENING ACTIVITY (strictly accepted friends only, never public)
CREATE TABLE IF NOT EXISTS public.friend_listening_activity (
  user_id TEXT PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  track_id TEXT,
  track_snapshot JSONB,
  jam_room_id TEXT,
  jam_room_code TEXT,
  is_playing BOOLEAN NOT NULL DEFAULT FALSE,
  share_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  private_session BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_friend_activity_updated_at
  ON public.friend_listening_activity (updated_at DESC);

ALTER TABLE public.friend_listening_activity ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own listening activity" ON public.friend_listening_activity;
CREATE POLICY "Users manage own listening activity"
  ON public.friend_listening_activity
  FOR ALL
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Accepted friends read shared listening activity" ON public.friend_listening_activity;
CREATE POLICY "Accepted friends read shared listening activity"
  ON public.friend_listening_activity
  FOR SELECT
  USING (
    share_enabled = TRUE
    AND private_session = FALSE
    AND EXISTS (
      SELECT 1
      FROM public.friendships f
      WHERE (f.user_a::text = auth.uid()::text AND f.user_b::text = friend_listening_activity.user_id)
         OR (f.user_b::text = auth.uid()::text AND f.user_a::text = friend_listening_activity.user_id)
    )
  );

-- 2. COLLABORATIVE PLAYLISTS (collaborators, revocable /p/<code> links, track attribution)
ALTER TABLE public.playlists
  ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS public.playlist_collaborators (
  playlist_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'collaborator')),
  added_by TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (playlist_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_playlist_collaborators_user
  ON public.playlist_collaborators (user_id);

ALTER TABLE public.playlist_collaborators ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read playlist collaborators" ON public.playlist_collaborators;
CREATE POLICY "Members read playlist collaborators"
  ON public.playlist_collaborators
  FOR SELECT
  USING (
    auth.uid()::text = user_id
    OR EXISTS (
      SELECT 1 FROM public.playlist_collaborators pc
      WHERE pc.playlist_id = playlist_collaborators.playlist_id
        AND pc.user_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "Owner manages playlist collaborators" ON public.playlist_collaborators;
CREATE POLICY "Owner manages playlist collaborators"
  ON public.playlist_collaborators
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.playlist_collaborators pc
      WHERE pc.playlist_id = playlist_collaborators.playlist_id
        AND pc.user_id = auth.uid()::text
        AND pc.role = 'owner'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.playlist_collaborators pc
      WHERE pc.playlist_id = playlist_collaborators.playlist_id
        AND pc.user_id = auth.uid()::text
        AND pc.role = 'owner'
    )
  );

CREATE TABLE IF NOT EXISTS public.playlist_invite_links (
  code TEXT PRIMARY KEY,
  playlist_id TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_playlist_invite_links_playlist
  ON public.playlist_invite_links (playlist_id);

ALTER TABLE public.playlist_invite_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner manages playlist invite links" ON public.playlist_invite_links;
CREATE POLICY "Owner manages playlist invite links"
  ON public.playlist_invite_links
  FOR ALL
  USING (auth.uid()::text = created_by)
  WITH CHECK (auth.uid()::text = created_by);

CREATE TABLE IF NOT EXISTS public.playlist_track_entries (
  id TEXT PRIMARY KEY,
  playlist_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  track_id TEXT NOT NULL,
  track_snapshot JSONB,
  added_by_user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_playlist_track_entries_playlist
  ON public.playlist_track_entries (playlist_id, position ASC);

ALTER TABLE public.playlist_track_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members read collaborative playlist tracks" ON public.playlist_track_entries;
CREATE POLICY "Members read collaborative playlist tracks"
  ON public.playlist_track_entries
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.playlist_collaborators pc
      WHERE pc.playlist_id = playlist_track_entries.playlist_id
        AND pc.user_id = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "Collaborators manage playlist tracks" ON public.playlist_track_entries;
CREATE POLICY "Collaborators manage playlist tracks"
  ON public.playlist_track_entries
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.playlist_collaborators pc
      WHERE pc.playlist_id = playlist_track_entries.playlist_id
        AND pc.user_id = auth.uid()::text
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.playlist_collaborators pc
      WHERE pc.playlist_id = playlist_track_entries.playlist_id
        AND pc.user_id = auth.uid()::text
    )
  );

-- 3. PERMANENT LYRICS TRANSLITERATION CACHE (shared across all users)
CREATE TABLE IF NOT EXISTS public.lyric_transliterations (
  track_id TEXT PRIMARY KEY,
  source_script TEXT NOT NULL,
  lines JSONB NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('rule', 'gemini')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.lyric_transliterations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone reads lyric transliterations" ON public.lyric_transliterations;
CREATE POLICY "Anyone reads lyric transliterations"
  ON public.lyric_transliterations
  FOR SELECT
  USING (TRUE);

-- Writes performed strictly via server service role.

-- 4. WEB PUSH SUBSCRIPTIONS & HOURLY DELIVERY LOG (5/hr rate cap)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT 'Web Browser',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Users manage own push subscriptions"
  ON public.push_subscriptions
  FOR ALL
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

CREATE TABLE IF NOT EXISTS public.push_delivery_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_delivery_user_time
  ON public.push_delivery_log (user_id, sent_at DESC);

ALTER TABLE public.push_delivery_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own push delivery log" ON public.push_delivery_log;
CREATE POLICY "Users read own push delivery log"
  ON public.push_delivery_log
  FOR SELECT
  USING (auth.uid()::text = user_id);

-- 5. SONG OF THE DAY (daily cache + 14-day non-repeat history)
CREATE TABLE IF NOT EXISTS public.song_of_the_day_history (
  user_id TEXT NOT NULL,
  date_key TEXT NOT NULL,
  track_id TEXT NOT NULL,
  track_snapshot JSONB NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('friends', 'taste', 'trending')),
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, date_key)
);

CREATE INDEX IF NOT EXISTS idx_sotd_user_created
  ON public.song_of_the_day_history (user_id, created_at DESC);

ALTER TABLE public.song_of_the_day_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own song of the day" ON public.song_of_the_day_history;
CREATE POLICY "Users read own song of the day"
  ON public.song_of_the_day_history
  FOR SELECT
  USING (auth.uid()::text = user_id OR user_id = 'guest');

-- 6. USER FEEDBACK SUBMISSIONS
CREATE TABLE IF NOT EXISTS public.user_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (category IN ('bug', 'feature', 'playback', 'general')),
  message TEXT NOT NULL,
  rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_created
  ON public.user_feedback (created_at DESC);

ALTER TABLE public.user_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own feedback" ON public.user_feedback;
CREATE POLICY "Users read own feedback"
  ON public.user_feedback
  FOR SELECT
  USING (auth.uid()::text = user_id);

DROP POLICY IF EXISTS "Users submit own feedback" ON public.user_feedback;
CREATE POLICY "Users submit own feedback"
  ON public.user_feedback
  FOR INSERT
  WITH CHECK (auth.uid()::text = user_id OR user_id IS NULL);

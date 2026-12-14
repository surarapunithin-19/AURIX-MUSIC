-- ============================================================================
-- AURIX Complete Supabase Schema (Combined Migrations 0001 -> 0012)
-- Safe to run on a brand-new empty Supabase project (idempotent, no duplicates).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0001_initial_schema.sql
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT DEFAULT '',
  favourite_genres TEXT[] DEFAULT '{}',
  is_suspended BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. user_roles
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('listener', 'artist', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, role)
);

-- 3. artists
CREATE TABLE IF NOT EXISTS public.artists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  avatar_url TEXT,
  bio TEXT DEFAULT '',
  verified BOOLEAN DEFAULT FALSE,
  region TEXT DEFAULT 'Global',
  genres TEXT[] DEFAULT '{}',
  follower_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. artist_members
CREATE TABLE IF NOT EXISTS public.artist_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artist_id UUID NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_role TEXT NOT NULL DEFAULT 'owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (artist_id, user_id)
);

-- 5. albums
CREATE TABLE IF NOT EXISTS public.albums (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  artist_id UUID NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  cover_url TEXT NOT NULL,
  release_year INTEGER NOT NULL,
  release_type TEXT NOT NULL DEFAULT 'album' CHECK (release_type IN ('album', 'single', 'ep')),
  genre TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. tracks
CREATE TABLE IF NOT EXISTS public.tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  album_id UUID REFERENCES public.albums(id) ON DELETE SET NULL,
  artist_id UUID NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds > 0),
  audio_url TEXT NOT NULL,
  cover_url TEXT NOT NULL,
  genre TEXT NOT NULL,
  moods TEXT[] DEFAULT '{}',
  region TEXT DEFAULT 'Global',
  play_count INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  is_explicit BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tracks_artist ON public.tracks(artist_id);
CREATE INDEX IF NOT EXISTS idx_tracks_genre ON public.tracks(genre);
CREATE INDEX IF NOT EXISTS idx_tracks_status ON public.tracks(approval_status);

-- 7. track_rights
CREATE TABLE IF NOT EXISTS public.track_rights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL UNIQUE REFERENCES public.tracks(id) ON DELETE CASCADE,
  license_type TEXT NOT NULL,
  rights_holder TEXT NOT NULL,
  territories TEXT[] DEFAULT ARRAY['WORLDWIDE'],
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. playlists
CREATE TABLE IF NOT EXISTS public.playlists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  cover_url TEXT,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  is_collaborative BOOLEAN NOT NULL DEFAULT FALSE,
  like_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_playlists_owner ON public.playlists(owner_id);

-- 9. playlist_tracks
CREATE TABLE IF NOT EXISTS public.playlist_tracks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id UUID NOT NULL REFERENCES public.playlists(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  added_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (playlist_id, track_id)
);

-- 10. favourites
CREATE TABLE IF NOT EXISTS public.favourites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, track_id)
);

-- 11. listening_history
CREATE TABLE IF NOT EXISTS public.listening_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  progress_seconds INTEGER NOT NULL DEFAULT 0,
  skipped BOOLEAN NOT NULL DEFAULT FALSE,
  played_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_history_user_played ON public.listening_history(user_id, played_at DESC);

-- 12. lyrics
CREATE TABLE IF NOT EXISTS public.lyrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id UUID NOT NULL UNIQUE REFERENCES public.tracks(id) ON DELETE CASCADE,
  lrc_content TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'AURIX Verified',
  is_synced BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. follows
CREATE TABLE IF NOT EXISTS public.follows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  artist_id UUID NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, artist_id)
);

-- 14. friend_requests
CREATE TABLE IF NOT EXISTS public.friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sender_id, receiver_id)
);

-- 15. friendships
CREATE TABLE IF NOT EXISTS public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_b UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_a, user_b)
);

-- 16. jam_rooms
CREATE TABLE IF NOT EXISTS public.jam_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  room_code TEXT UNIQUE NOT NULL,
  host_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  allow_participant_controls BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. jam_participants
CREATE TABLE IF NOT EXISTS public.jam_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.jam_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (room_id, user_id)
);

-- 18. jam_playback_state
CREATE TABLE IF NOT EXISTS public.jam_playback_state (
  room_id UUID PRIMARY KEY REFERENCES public.jam_rooms(id) ON DELETE CASCADE,
  current_track_id UUID REFERENCES public.tracks(id) ON DELETE SET NULL,
  is_playing BOOLEAN NOT NULL DEFAULT FALSE,
  position_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  started_at_ms BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. jam_queue
CREATE TABLE IF NOT EXISTS public.jam_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.jam_rooms(id) ON DELETE CASCADE,
  track_id UUID NOT NULL REFERENCES public.tracks(id) ON DELETE CASCADE,
  added_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. jam_votes
CREATE TABLE IF NOT EXISTS public.jam_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_item_id UUID NOT NULL REFERENCES public.jam_queue(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (queue_item_id, user_id)
);

-- 21. jam_messages
CREATE TABLE IF NOT EXISTS public.jam_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.jam_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  reaction TEXT,
  shared_track_id UUID REFERENCES public.tracks(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. recommendations
CREATE TABLE IF NOT EXISTS public.recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  prompt TEXT,
  mood TEXT,
  track_ids UUID[] NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'gemini',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. user_preferences
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  show_listening_activity TEXT NOT NULL DEFAULT 'friends' CHECK (show_listening_activity IN ('everyone', 'friends', 'nobody')),
  allow_friend_requests TEXT NOT NULL DEFAULT 'everyone' CHECK (allow_friend_requests IN ('everyone', 'nobody')),
  allow_jam_invites TEXT NOT NULL DEFAULT 'friends' CHECK (allow_jam_invites IN ('everyone', 'friends', 'nobody')),
  public_playlists_default BOOLEAN NOT NULL DEFAULT TRUE,
  appear_online BOOLEAN NOT NULL DEFAULT TRUE,
  notify_friend_requests BOOLEAN NOT NULL DEFAULT TRUE,
  notify_jam_invites BOOLEAN NOT NULL DEFAULT TRUE,
  notify_artist_releases BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. reports
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('track', 'jam_room', 'jam_message', 'user')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row Level Security (0001 tables)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favourites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listening_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public profiles are readable" ON public.profiles;
CREATE POLICY "Public profiles are readable" ON public.profiles FOR SELECT USING (true);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);

DROP POLICY IF EXISTS "Public playlists or own playlists readable" ON public.playlists;
CREATE POLICY "Public playlists or own playlists readable" ON public.playlists FOR SELECT USING (is_public = true OR auth.uid() = owner_id);

DROP POLICY IF EXISTS "Users manage own playlists" ON public.playlists;
CREATE POLICY "Users manage own playlists" ON public.playlists FOR ALL USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Users manage own favourites" ON public.favourites;
CREATE POLICY "Users manage own favourites" ON public.favourites FOR ALL USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own listening history" ON public.listening_history;
CREATE POLICY "Users manage own listening history" ON public.listening_history FOR ALL USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users view own notifications" ON public.notifications;
CREATE POLICY "Users view own notifications" ON public.notifications FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own preferences" ON public.user_preferences;
CREATE POLICY "Users manage own preferences" ON public.user_preferences FOR ALL USING (auth.uid() = user_id);

-- 26. Server-side credentials, legacy sessions, and durable state snapshot
CREATE TABLE IF NOT EXISTS public.user_credentials (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_key TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires ON public.user_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_key ON public.user_sessions(user_key);

CREATE TABLE IF NOT EXISTS public.aurix_app_state (
  state_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aurix_app_state ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 0002_jamendo_full_length_tracks.sql
-- ----------------------------------------------------------------------------
ALTER TABLE public.tracks
  ALTER COLUMN artist_id DROP NOT NULL;

ALTER TABLE public.tracks
  ADD COLUMN IF NOT EXISTS external_id TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'aurix',
  ADD COLUMN IF NOT EXISTS artist_name TEXT,
  ADD COLUMN IF NOT EXISTS album_title TEXT,
  ADD COLUMN IF NOT EXISTS license_name TEXT,
  ADD COLUMN IF NOT EXISTS license_url TEXT,
  ADD COLUMN IF NOT EXISTS is_trending BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.tracks
  DROP CONSTRAINT IF EXISTS tracks_full_length_check;

ALTER TABLE public.tracks
  ADD CONSTRAINT tracks_full_length_check CHECK (duration_seconds > 30);

CREATE INDEX IF NOT EXISTS idx_tracks_external_id ON public.tracks(external_id);
CREATE INDEX IF NOT EXISTS idx_tracks_trending ON public.tracks(is_trending) WHERE is_trending = TRUE;
CREATE INDEX IF NOT EXISTS idx_tracks_source_genre ON public.tracks(source, genre);

-- ----------------------------------------------------------------------------
-- 0003_clean_demo_and_taste.sql
-- ----------------------------------------------------------------------------
DELETE FROM public.tracks
WHERE source <> 'youtube'
   OR external_id IS NULL
   OR external_id NOT LIKE 'youtube:%';

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_artists TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS taste_onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;

-- ----------------------------------------------------------------------------
-- 0004_four_industries_and_not_interested.sql
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS preferred_languages,
  ADD COLUMN IF NOT EXISTS not_interested_track_ids TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS not_interested_artists TEXT[] NOT NULL DEFAULT '{}';

-- ----------------------------------------------------------------------------
-- 0005_avatars_storage.sql
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_id TEXT;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  FALSE,
  2097152,
  ARRAY['image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/webp'];

DROP POLICY IF EXISTS "avatars_owner_select" ON storage.objects;
CREATE POLICY "avatars_owner_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_owner_insert" ON storage.objects;
CREATE POLICY "avatars_owner_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_owner_update" ON storage.objects;
CREATE POLICY "avatars_owner_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_owner_delete" ON storage.objects;
CREATE POLICY "avatars_owner_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ----------------------------------------------------------------------------
-- 0006_persistent_users_and_sessions.sql
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  avatar_id TEXT,
  previous_avatar_id TEXT,
  avatar_storage_path TEXT,
  avatar_updated_at BIGINT,
  bio TEXT NOT NULL DEFAULT '',
  favourite_genres TEXT[] NOT NULL DEFAULT '{}',
  preferred_artists TEXT[] NOT NULL DEFAULT '{}',
  taste_onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  not_interested_track_ids TEXT[] NOT NULL DEFAULT '{}',
  not_interested_artists TEXT[] NOT NULL DEFAULT '{}',
  roles TEXT[] NOT NULL DEFAULT ARRAY['listener'],
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  current_track_id TEXT,
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_users_email_lower ON public.users (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_users_username_lower ON public.users (LOWER(username));

CREATE TABLE IF NOT EXISTS public.sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  auth_mode TEXT NOT NULL DEFAULT 'cookie' CHECK (auth_mode IN ('cookie', 'bearer')),
  expires_at TIMESTAMPTZ NOT NULL,
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_aurix_sessions_user_id ON public.sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_aurix_sessions_expires_at ON public.sessions (expires_at);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 0007_youtube_quota_and_cache.sql
-- ----------------------------------------------------------------------------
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

ALTER TABLE public.track_video_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_query_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.youtube_daily_quota ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 0008_song_share_links.sql
-- ----------------------------------------------------------------------------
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

ALTER TABLE public.song_share_links ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 0009_friends_collab_stats_translit_push_sotd.sql
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 0010_devices_and_owner_admin.sql
-- ----------------------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS session_id TEXT,
  ADD COLUMN IF NOT EXISTS device_name TEXT NOT NULL DEFAULT 'Unknown device',
  ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ip_address TEXT,
  ADD COLUMN IF NOT EXISTS admin_unlocked_until TIMESTAMPTZ;

UPDATE public.sessions
SET session_id = 'sess-' || SUBSTRING(token_hash FROM 1 FOR 16)
WHERE session_id IS NULL;

ALTER TABLE public.sessions
  ALTER COLUMN session_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_sessions_session_id ON public.sessions (session_id);
CREATE INDEX IF NOT EXISTS idx_aurix_sessions_user_active ON public.sessions (user_id, last_active_at DESC);

CREATE TABLE IF NOT EXISTS public.admin_settings (
  setting_key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  admin_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  ip_address TEXT,
  outcome TEXT NOT NULL DEFAULT 'allowed' CHECK (outcome IN ('allowed', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_aurix_admin_audit_created_at
  ON public.admin_audit_logs (created_at DESC);

ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 0011_admin_dashboard_controls.sql
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.users
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_users_last_seen_at
  ON public.users (last_seen_at DESC);

ALTER TABLE IF EXISTS public.admin_settings
  ADD COLUMN IF NOT EXISTS admin_claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS admin_claimed_by TEXT,
  ADD COLUMN IF NOT EXISTS allow_signups BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS require_invite_code BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS invite_code TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS quota_guard_percent INTEGER NOT NULL DEFAULT 80
    CHECK (quota_guard_percent >= 10 AND quota_guard_percent <= 95),
  ADD COLUMN IF NOT EXISTS maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS maintenance_message TEXT NOT NULL DEFAULT 'AURIX is getting a quick upgrade. We will be back soon.',
  ADD COLUMN IF NOT EXISTS announcement_id TEXT,
  ADD COLUMN IF NOT EXISTS announcement_message TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS announcement_starts_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS announcement_ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pinned_track_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pinned_tracks JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.blocked_content (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('song', 'artist')),
  target_key TEXT NOT NULL UNIQUE,
  track_id TEXT,
  youtube_video_id TEXT,
  title TEXT,
  artist_name TEXT,
  reason TEXT NOT NULL DEFAULT '',
  blocked_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_blocked_content_kind
  ON public.blocked_content (kind, created_at DESC);

ALTER TABLE public.blocked_content ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "blocked_content_service_role_all" ON public.blocked_content;
CREATE POLICY "blocked_content_service_role_all"
  ON public.blocked_content
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.daily_metrics (
  metric_date TEXT PRIMARY KEY,
  plays INTEGER NOT NULL DEFAULT 0,
  searches INTEGER NOT NULL DEFAULT 0,
  quota_units INTEGER NOT NULL DEFAULT 0,
  cache_hits INTEGER NOT NULL DEFAULT 0,
  cache_misses INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.daily_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "daily_metrics_service_role_all" ON public.daily_metrics;
CREATE POLICY "daily_metrics_service_role_all"
  ON public.daily_metrics
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

ALTER TABLE IF EXISTS public.user_feedback
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'done')),
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_user_feedback_status_created
  ON public.user_feedback (status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 0012_account_persistence_hardening.sql
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_users_email_lower
  ON public.users (LOWER(email));

CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_users_username_lower
  ON public.users (LOWER(username));

CREATE INDEX IF NOT EXISTS idx_users_last_seen_at
  ON public.users (last_seen_at DESC);

ALTER TABLE IF EXISTS public.sessions
  ADD COLUMN IF NOT EXISTS session_id TEXT,
  ADD COLUMN IF NOT EXISTS device_name TEXT NOT NULL DEFAULT 'Unknown device',
  ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS ip_address TEXT,
  ADD COLUMN IF NOT EXISTS admin_unlocked_until TIMESTAMPTZ;

UPDATE public.sessions
SET session_id = 'sess-' || SUBSTRING(token_hash FROM 1 FOR 16)
WHERE session_id IS NULL;

ALTER TABLE IF EXISTS public.sessions
  ALTER COLUMN session_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_sessions_session_id
  ON public.sessions (session_id);

CREATE INDEX IF NOT EXISTS idx_aurix_sessions_user_id
  ON public.sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_aurix_sessions_expires_at
  ON public.sessions (expires_at);

ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.aurix_app_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_service_role_all" ON public.users;
CREATE POLICY "users_service_role_all"
  ON public.users
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "sessions_service_role_all" ON public.sessions;
CREATE POLICY "sessions_service_role_all"
  ON public.sessions
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "aurix_app_state_service_role_all" ON public.aurix_app_state;
CREATE POLICY "aurix_app_state_service_role_all"
  ON public.aurix_app_state
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 0013_social_blend_queue_badges_follows.sql
-- ----------------------------------------------------------------------------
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

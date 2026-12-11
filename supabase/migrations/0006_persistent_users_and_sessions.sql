-- AURIX Persistent Users & Sessions Migration (PostgreSQL / Supabase)
-- Ensures accounts and 30-day sliding sessions persist durably across Render restarts/deploys.
-- RLS is enabled with no public/anon policies so only the server's SUPABASE_SERVICE_ROLE_KEY can access these tables.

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

-- AURIX Devices, 365-Day Rolling Sessions & Owner-Only Admin Migration (PostgreSQL / Supabase)
-- Run this migration in your Supabase SQL Editor AFTER 0006_persistent_users_and_sessions.sql.
-- RLS is enabled with no public/anon policies so only the server's SUPABASE_SERVICE_ROLE_KEY can read/write.

-- 1. Extend public.users with email verification & password change metadata
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

-- Ensure case-insensitive unique indexes exist for username and email login
CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_users_email_lower ON public.users (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS idx_aurix_users_username_lower ON public.users (LOWER(username));

-- 2. Extend public.sessions for per-device management, rolling 365-day expiry & admin passcode unlock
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

-- 3. Persistent server-side owner admin settings (e.g. IP allowlist toggle)
CREATE TABLE IF NOT EXISTS public.admin_settings (
  setting_key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Persistent admin audit logs (including blocked admin attempts — never store secrets)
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

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

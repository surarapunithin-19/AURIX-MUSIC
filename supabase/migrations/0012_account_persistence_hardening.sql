-- ============================================================================
-- 0012_account_persistence_hardening.sql
-- Guarantees durable public.users / public.sessions schema columns, indexes,
-- and explicit service_role RLS policies without altering existing accounts.
-- ============================================================================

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

-- Preserve RLS enabled and grant explicit service_role access for backend operations.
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

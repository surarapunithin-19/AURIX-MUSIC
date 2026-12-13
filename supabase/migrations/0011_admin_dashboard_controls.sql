-- 0011_admin_dashboard_controls.sql
-- Adds full owner Admin dashboard tables & settings with strict service_role-only RLS:
--   1. Extends public.admin_settings with claim lock, sign-up/invite controls, quota guard,
--      scheduled announcement banner, maintenance mode, and pinned featured picks.
--   2. Creates public.blocked_content (hidden songs & artists across search, trending, suggestions).
--   3. Creates public.daily_metrics (7-day plays, searches, quota units, cache hit/miss telemetry).
--   4. Extends public.user_feedback with inbox status (new/done) & resolved_at.
--   5. Extends public.users with last_seen_at for active user analytics.

-- 1. Extend public.users
alter table if exists public.users
  add column if not exists last_seen_at timestamptz not null default now();

create index if not exists idx_users_last_seen_at
  on public.users (last_seen_at desc);

-- 2. Extend public.admin_settings
alter table if exists public.admin_settings
  add column if not exists admin_claimed_at timestamptz,
  add column if not exists admin_claimed_by text,
  add column if not exists allow_signups boolean not null default true,
  add column if not exists require_invite_code boolean not null default false,
  add column if not exists invite_code text not null default '',
  add column if not exists quota_guard_percent integer not null default 80
    check (quota_guard_percent >= 10 and quota_guard_percent <= 95),
  add column if not exists maintenance_mode boolean not null default false,
  add column if not exists maintenance_message text not null default 'AURIX is getting a quick upgrade. We will be back soon.',
  add column if not exists announcement_id text,
  add column if not exists announcement_message text not null default '',
  add column if not exists announcement_starts_at timestamptz,
  add column if not exists announcement_ends_at timestamptz,
  add column if not exists pinned_track_ids jsonb not null default '[]'::jsonb,
  add column if not exists pinned_tracks jsonb not null default '[]'::jsonb;

-- 3. Blocked songs & artists table
create table if not exists public.blocked_content (
  id text primary key,
  kind text not null check (kind in ('song', 'artist')),
  target_key text not null unique,
  track_id text,
  youtube_video_id text,
  title text,
  artist_name text,
  reason text not null default '',
  blocked_by text,
  created_at timestamptz not null default now()
);

create index if not exists idx_blocked_content_kind
  on public.blocked_content (kind, created_at desc);

alter table public.blocked_content enable row level security;

drop policy if exists "blocked_content_service_role_all" on public.blocked_content;
create policy "blocked_content_service_role_all"
  on public.blocked_content
  for all
  to service_role
  using (true)
  with check (true);

-- 4. Daily platform metrics (7-day chart & cache hit rate)
create table if not exists public.daily_metrics (
  metric_date text primary key,
  plays integer not null default 0,
  searches integer not null default 0,
  quota_units integer not null default 0,
  cache_hits integer not null default 0,
  cache_misses integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.daily_metrics enable row level security;

drop policy if exists "daily_metrics_service_role_all" on public.daily_metrics;
create policy "daily_metrics_service_role_all"
  on public.daily_metrics
  for all
  to service_role
  using (true)
  with check (true);

-- 5. Extend public.user_feedback with inbox status (new / done)
alter table if exists public.user_feedback
  add column if not exists status text not null default 'new'
    check (status in ('new', 'done')),
  add column if not exists resolved_at timestamptz;

create index if not exists idx_user_feedback_status_created
  on public.user_feedback (status, created_at desc);

import crypto from 'crypto';
import type {
  AdminAuditLog,
  Album,
  Artist,
  FriendRequest,
  JamRoom,
  ListeningHistoryEntry,
  ModerationReport,
  NotificationItem,
  Playlist,
  SongOfTheDayRecord,
  StoredPushSubscription,
  Track,
  TrackLyrics,
  TransliterationCacheRecord,
  UserFeedbackEntry,
  UserPreferences,
  UserProfile,
} from '../src/types/aurix.ts';
import { isPlayableYouTubeTrack } from '../src/utils/audioSync.ts';
import type {
  CachedSearchPayload,
  PersistedSearchCacheEntry,
  PersistedYouTubeQuotaState,
} from './youtubeQuota.ts';
import type { StoredSongShareLink } from './shareLinks.ts';
import type {
  AnnouncementConfig,
  BlockedContentItem,
  DailyMetricPoint,
} from './adminMetrics.ts';

export interface SupabaseSyncResult {
  configured: boolean;
  syncedCount: number;
  error?: string;
}

function isValidSupabaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getMissingSupabaseEnvVars(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = [];
  const url = env.SUPABASE_URL?.trim() || '';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!url || !isValidSupabaseUrl(url)) {
    missing.push('SUPABASE_URL');
  }
  if (!serviceKey) {
    missing.push('SUPABASE_SERVICE_ROLE_KEY');
  }
  return missing;
}

export function isSupabaseConfigured(): boolean {
  return getMissingSupabaseEnvVars().length === 0;
}

/**
 * Upserts full-length YouTube/AURIX tracks into the Supabase `tracks` table via PostgREST.
 * Uses server-side SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from environment secrets.
 */
export async function syncTracksToSupabase(tracks: Track[]): Promise<SupabaseSyncResult> {
  const baseUrl = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  if (!baseUrl || !serviceKey || !isValidSupabaseUrl(baseUrl)) {
    return { configured: false, syncedCount: 0 };
  }

  if (tracks.length === 0) {
    return { configured: true, syncedCount: 0 };
  }

  const rows = tracks
    .filter((t) => isPlayableYouTubeTrack(t))
    .map((t) => ({
      external_id: t.externalId || `youtube:${t.youtubeVideoId}`,
      source: 'youtube',
      title: t.title,
      artist_name: t.artistName,
      album_title: t.albumTitle,
      duration_seconds: Math.round(t.durationSeconds),
      audio_url: t.audioUrl,
      cover_url: t.coverUrl,
      genre: t.genre,
      moods: t.moods,
      region: t.region || 'India',
      play_count: t.playCount,
      approval_status: 'approved',
      license_name: t.rights.licenseType,
      license_url: t.rights.licenseUrl || null,
      is_trending: Boolean(t.isTrending),
    }));

  if (rows.length === 0) {
    return { configured: true, syncedCount: 0 };
  }

  const endpoint = new URL('/rest/v1/tracks', baseUrl);
  endpoint.searchParams.set('on_conflict', 'external_id');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(endpoint.toString(), {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows),
    });

    if (!response.ok) {
      return {
        configured: true,
        syncedCount: 0,
        error: `Supabase tracks upsert returned HTTP ${response.status}. Ensure migration 0002 is applied.`,
      };
    }

    return { configured: true, syncedCount: rows.length };
  } catch {
    return {
      configured: true,
      syncedCount: 0,
      error: 'Unable to reach Supabase tracks table at this time.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

interface SupabaseTrackRow {
  id?: string;
  external_id?: string | null;
  source?: string | null;
  title?: string;
  artist_name?: string | null;
  album_title?: string | null;
  duration_seconds?: number;
  audio_url?: string;
  cover_url?: string | null;
  genre?: string | null;
  moods?: string[] | null;
  region?: string | null;
  play_count?: number | null;
  license_name?: string | null;
  license_url?: string | null;
  is_trending?: boolean | null;
  created_at?: string | null;
}

/**
 * Queries the Supabase `tracks` table live for case-insensitive partial matches across
 * track title, artist_name, and album_title, returning full-length approved tracks only.
 */
export async function searchSupabaseTracks(query: string, limit = 20): Promise<Track[]> {
  const baseUrl = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  if (!baseUrl || !serviceKey || !isValidSupabaseUrl(baseUrl)) {
    return [];
  }

  // Strip PostgREST filter syntax characters so the `or=(...)` expression is injection-safe
  const safeToken = query
    .trim()
    .slice(0, 80)
    .replace(/[,()*%"'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!safeToken) return [];

  const boundedLimit = Math.max(1, Math.min(limit, 30));
  const endpoint = new URL('/rest/v1/tracks', baseUrl);
  endpoint.searchParams.set(
    'select',
    'id,external_id,source,title,artist_name,album_title,duration_seconds,audio_url,cover_url,genre,moods,region,play_count,license_name,license_url,is_trending,created_at'
  );
  endpoint.searchParams.set('approval_status', 'eq.approved');
  endpoint.searchParams.set('duration_seconds', 'gt.44');
  endpoint.searchParams.set(
    'or',
    `(title.ilike.*${safeToken}*,artist_name.ilike.*${safeToken}*,album_title.ilike.*${safeToken}*)`
  );
  endpoint.searchParams.set('order', 'play_count.desc');
  endpoint.searchParams.set('limit', String(boundedLimit));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const resp = await fetch(endpoint.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as SupabaseTrackRow[];
    if (!Array.isArray(rows)) return [];

    const mapped: Track[] = [];
    for (const row of rows) {
      if (row.source === 'jamendo' || row.external_id?.startsWith('jamendo:')) continue;
      const extId = row.external_id ? String(row.external_id) : undefined;
      const youtubeVideoId = extId?.startsWith('youtube:')
        ? extId.slice('youtube:'.length).trim()
        : undefined;
      if (!youtubeVideoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(youtubeVideoId)) continue;

      const title = String(row.title ?? '').trim();
      const artistName = String(row.artist_name ?? '').trim();
      const audioUrl = String(row.audio_url ?? '').trim() || `https://www.youtube.com/watch?v=${youtubeVideoId}`;
      const durationSeconds = Number(row.duration_seconds ?? 0);
      if (!title || !artistName || durationSeconds < 45 || durationSeconds > 2400) continue;

      const trackId = `yt-${youtubeVideoId}`;
      const albumTitle = String(row.album_title || '').trim() || `${title} — Single`;
      const artistSlug = artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const albumSlug = albumTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');

      mapped.push({
        id: trackId,
        externalId: `youtube:${youtubeVideoId}`,
        source: 'youtube',
        youtubeVideoId,
        albumId: `yt-alb-${albumSlug}`,
        albumTitle,
        artistId: `yt-art-${artistSlug}`,
        artistName,
        title,
        durationSeconds: Math.round(durationSeconds),
        audioUrl,
        coverUrl:
          row.cover_url && row.cover_url.startsWith('https://')
            ? row.cover_url
            : `https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`,
        genre: String(row.genre || 'Independent'),
        moods: Array.isArray(row.moods) ? row.moods.map(String) : ['full-length'],
        region: String(row.region || 'India'),
        playCount: Number(row.play_count ?? 0) || 1000,
        isTrending: Boolean(row.is_trending),
        approvalStatus: 'approved',
        isExternal: row.source === 'youtube' || Boolean(youtubeVideoId),
        rights: {
          licenseType: String(row.license_name || 'Licensed Full-Length'),
          licenseUrl: row.license_url || undefined,
          rightsHolder: artistName,
          territories: ['WORLDWIDE'],
          verified: true,
        },
        createdAt: row.created_at || new Date().toISOString(),
      });
    }
    return mapped;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// FULL SUPABASE PERSISTENCE (Render ephemeral disk -> Supabase PostgreSQL)
// Uses tables defined in supabase/migrations/0001_initial_schema.sql
// ---------------------------------------------------------------------------

export interface PersistedUserRecord extends UserProfile {
  passwordHash: string;
  previousAvatarId?: string | null;
  avatarStoragePath?: string | null;
}

export interface PersistedDatabaseSnapshot {
  users: PersistedUserRecord[];
  artists: Artist[];
  albums: Album[];
  tracks: Track[];
  lyrics: Record<string, TrackLyrics>;
  playlists: Playlist[];
  favourites: Record<string, string[]>;
  likedPlaylists: Record<string, string[]>;
  follows: Record<string, string[]>;
  listeningHistory: ListeningHistoryEntry[];
  friendRequests: FriendRequest[];
  friendships: Array<{ userA: string; userB: string; createdAt: string }>;
  jamRooms: JamRoom[];
  notifications: NotificationItem[];
  reports: ModerationReport[];
  adminAuditLogs: AdminAuditLog[];
  adminPasscodeHash: string | null;
  matchedVideoCache?: Record<string, Track>;
  searchQueryCache?: Record<string, PersistedSearchCacheEntry>;
  youtubeDailyQuota?: PersistedYouTubeQuotaState | null;
}

export interface PersistedSessionRow {
  id: string;
  tokenHash: string;
  userId: string;
  authMode: 'cookie' | 'bearer';
  deviceName: string;
  userAgent: string;
  ipAddress: string | null;
  createdAt: number;
  expiresAt: number;
  lastActiveAt: number;
  adminUnlockedUntil?: number | null;
}

export interface PersistedAdminSettings {
  enforceAdminIpRule: boolean;
  adminClaimedAt?: string | null;
  adminClaimedBy?: string | null;
  verifiedAdminUserIds?: string[];
  allowSignups?: boolean;
  requireInviteCode?: boolean;
  inviteCode?: string;
  quotaGuardPercent?: number;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  announcement?: AnnouncementConfig | null;
  pinnedTrackIds?: string[];
  pinnedTracks?: Track[];
}

function getSupabaseCredentials(): { baseUrl: string; serviceKey: string } | null {
  const baseUrl = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!baseUrl || !serviceKey || !isValidSupabaseUrl(baseUrl)) {
    return null;
  }
  return { baseUrl, serviceKey };
}

/**
 * Deterministic UUID derived from an AURIX string identifier so relational tables
 * in 0001_initial_schema.sql (UUID primary keys) accept seeded and runtime IDs cleanly.
 */
export function toStableUuid(rawId: string): string {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId)) {
    return rawId.toLowerCase();
  }
  const hex = crypto.createHash('sha256').update(`aurix:${rawId}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function supabaseRestRequest(
  pathWithQuery: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    prefer?: string;
    timeoutMs?: number;
  } = {}
): Promise<Response | null> {
  const creds = getSupabaseCredentials();
  if (!creds) return null;

  const endpoint = new URL(pathWithQuery, creds.baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      apikey: creds.serviceKey,
      Authorization: `Bearer ${creds.serviceKey}`,
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.prefer) {
      headers.Prefer = options.prefer;
    }
    return await fetch(endpoint.toString(), {
      method: options.method ?? 'GET',
      signal: controller.signal,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

interface SupabaseUserTableRow {
  id?: string;
  email?: string;
  username?: string;
  display_name?: string;
  password_hash?: string;
  avatar_url?: string | null;
  avatar_id?: string | null;
  previous_avatar_id?: string | null;
  avatar_storage_path?: string | null;
  avatar_updated_at?: number | string | null;
  bio?: string | null;
  favourite_genres?: string[] | null;
  preferred_artists?: string[] | null;
  taste_onboarding_completed?: boolean | null;
  not_interested_track_ids?: string[] | null;
  not_interested_artists?: string[] | null;
  roles?: string[] | null;
  email_verified?: boolean | null;
  is_suspended?: boolean | null;
  is_online?: boolean | null;
  current_track_id?: string | null;
  preferences?: Partial<UserPreferences> | null;
  last_seen_at?: string | null;
  created_at?: string | null;
}

function defaultUserPreferencesRow(raw?: Partial<UserPreferences> | null): UserPreferences {
  return {
    showListeningActivity:
      raw?.showListeningActivity === 'everyone' || raw?.showListeningActivity === 'nobody'
        ? raw.showListeningActivity
        : 'friends',
    privateSession: Boolean(raw?.privateSession),
    keepScreenOn: Boolean(raw?.keepScreenOn),
    allowFriendRequests: raw?.allowFriendRequests === 'nobody' ? 'nobody' : 'everyone',
    allowJamInvites:
      raw?.allowJamInvites === 'everyone' || raw?.allowJamInvites === 'nobody'
        ? raw.allowJamInvites
        : 'friends',
    publicPlaylistsDefault: raw?.publicPlaylistsDefault !== false,
    appearOnline: raw?.appearOnline !== false,
    pushEnabled: Boolean(raw?.pushEnabled),
    notifyFriendRequests: raw?.notifyFriendRequests !== false,
    notifyJamInvites: raw?.notifyJamInvites !== false,
    notifyJamStarted: raw?.notifyJamStarted !== false,
    notifyPlaylistInvite: raw?.notifyPlaylistInvite !== false,
    notifyArtistReleases: raw?.notifyArtistReleases !== false,
    quietHoursEnabled: Boolean(raw?.quietHoursEnabled),
    quietHoursStart: typeof raw?.quietHoursStart === 'string' ? raw.quietHoursStart : '23:00',
    quietHoursEnd: typeof raw?.quietHoursEnd === 'string' ? raw.quietHoursEnd : '07:00',
  };
}

function mapSupabaseRowToUser(row: SupabaseUserTableRow): PersistedUserRecord | null {
  if (!row.id || !row.email || !row.username || !row.password_hash) return null;
  const roles = (Array.isArray(row.roles) ? row.roles : ['listener']).filter(
    (r): r is UserProfile['roles'][number] => r === 'listener' || r === 'artist' || r === 'admin'
  );
  return {
    id: String(row.id),
    email: String(row.email),
    username: String(row.username),
    displayName: String(row.display_name || row.username),
    passwordHash: String(row.password_hash),
    avatarUrl: String(row.avatar_url || ''),
    avatarId: row.avatar_id ? String(row.avatar_id) : null,
    previousAvatarId: row.previous_avatar_id ? String(row.previous_avatar_id) : null,
    avatarStoragePath: row.avatar_storage_path ? String(row.avatar_storage_path) : null,
    avatarUpdatedAt:
      row.avatar_updated_at !== null && row.avatar_updated_at !== undefined
        ? Number(row.avatar_updated_at) || undefined
        : undefined,
    bio: String(row.bio || ''),
    favouriteGenres: Array.isArray(row.favourite_genres) ? row.favourite_genres.map(String) : [],
    preferredArtists: Array.isArray(row.preferred_artists) ? row.preferred_artists.map(String) : [],
    tasteOnboardingCompleted: Boolean(row.taste_onboarding_completed),
    notInterestedTrackIds: Array.isArray(row.not_interested_track_ids)
      ? row.not_interested_track_ids.map(String)
      : [],
    notInterestedArtists: Array.isArray(row.not_interested_artists)
      ? row.not_interested_artists.map(String)
      : [],
    roles: roles.length > 0 ? roles : ['listener'],
    emailVerified: row.email_verified !== false,
    isSuspended: Boolean(row.is_suspended),
    isOnline: Boolean(row.is_online),
    currentTrackId: row.current_track_id ? String(row.current_track_id) : null,
    preferences: defaultUserPreferencesRow(row.preferences),
    lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : row.created_at ? String(row.created_at) : new Date().toISOString(),
    createdAt: row.created_at ? String(row.created_at) : new Date().toISOString(),
  };
}

function mapUserToSupabaseRow(u: PersistedUserRecord) {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    display_name: u.displayName,
    password_hash: u.passwordHash,
    avatar_url: u.avatarUrl || '',
    avatar_id: u.avatarId ?? null,
    previous_avatar_id: u.previousAvatarId ?? null,
    avatar_storage_path: u.avatarStoragePath ?? null,
    avatar_updated_at: u.avatarUpdatedAt ?? null,
    bio: u.bio || '',
    favourite_genres: u.favouriteGenres || [],
    preferred_artists: u.preferredArtists || [],
    taste_onboarding_completed: Boolean(u.tasteOnboardingCompleted),
    not_interested_track_ids: u.notInterestedTrackIds || [],
    not_interested_artists: u.notInterestedArtists || [],
    roles: u.roles && u.roles.length > 0 ? u.roles : ['listener'],
    is_suspended: Boolean(u.isSuspended),
    is_online: Boolean(u.isOnline),
    current_track_id: u.currentTrackId ?? null,
    preferences: u.preferences,
    last_seen_at: u.lastSeenAt || new Date().toISOString(),
    created_at: u.createdAt || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

export async function loadUsersFromSupabase(): Promise<PersistedUserRecord[] | null> {
  if (!isSupabaseConfigured()) return null;
  const resp = await supabaseRestRequest('/rest/v1/users?select=*&order=created_at.asc&limit=5000');
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as SupabaseUserTableRow[];
    if (!Array.isArray(rows)) return null;
    return rows
      .map(mapSupabaseRowToUser)
      .filter((u): u is PersistedUserRecord => Boolean(u));
  } catch {
    return null;
  }
}

export async function loadUserByIdFromSupabase(
  userId: string
): Promise<PersistedUserRecord | null> {
  if (!isSupabaseConfigured() || !userId) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/users?id=eq.${encodeURIComponent(userId)}&select=*&limit=1`
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as SupabaseUserTableRow[];
    if (!Array.isArray(rows) || !rows[0]) return null;
    return mapSupabaseRowToUser(rows[0]);
  } catch {
    return null;
  }
}

export async function upsertUserToSupabase(user: PersistedUserRecord): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const fullRow = mapUserToSupabaseRow(user);
  const resp = await supabaseRestRequest('/rest/v1/users?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [fullRow],
  });
  if (resp && resp.ok) {
    return true;
  }
  // Fallback if migration 0011 (last_seen_at) has not been applied yet
  const { last_seen_at: _ignoredLastSeen, ...legacyRow } = fullRow;
  const fallbackResp = await supabaseRestRequest('/rest/v1/users?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [legacyRow],
  });
  if (fallbackResp && fallbackResp.ok) {
    return true;
  }
  if (resp && resp.status >= 400) {
    console.warn(
      `[AURIX] Supabase public.users upsert failed (HTTP ${resp.status}). Ensure migration 0006_persistent_users_and_sessions.sql has been applied.`
    );
  }
  return false;
}

export async function deleteUserFromSupabase(userId: string): Promise<boolean> {
  if (!isSupabaseConfigured() || !userId) return false;
  const resp = await supabaseRestRequest(`/rest/v1/users?id=eq.${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
  return Boolean(resp && resp.ok);
}

export async function loadAppStateFromSupabase(): Promise<PersistedDatabaseSnapshot | null> {
  if (!isSupabaseConfigured()) return null;
  const resp = await supabaseRestRequest(
    '/rest/v1/aurix_app_state?state_key=eq.primary&select=payload&limit=1'
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as Array<{ payload?: PersistedDatabaseSnapshot }>;
    if (Array.isArray(rows) && rows[0]?.payload && Array.isArray(rows[0].payload.users)) {
      return rows[0].payload;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Persists full AURIX state into `aurix_app_state` and mirrors users into `public.users`
 * plus relational tables created by `supabase/migrations/0001_initial_schema.sql`.
 */
export async function saveAppStateToSupabase(state: PersistedDatabaseSnapshot): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;

  const snapshotResp = await supabaseRestRequest('/rest/v1/aurix_app_state?on_conflict=state_key', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [
      {
        state_key: 'primary',
        payload: state,
        updated_at: new Date().toISOString(),
      },
    ],
  });

  // Mirror users to dedicated public.users table and legacy relational tables
  try {
    if (state.users.length > 0) {
      await supabaseRestRequest('/rest/v1/users?on_conflict=id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: state.users.map(mapUserToSupabaseRow),
      });

      const profileRows = state.users.map((u) => ({
        id: toStableUuid(u.id),
        email: u.email,
        username: u.username,
        display_name: u.displayName,
        avatar_url: u.avatarUrl,
        bio: u.bio || '',
        favourite_genres: u.favouriteGenres || [],
        is_suspended: Boolean(u.isSuspended),
        updated_at: new Date().toISOString(),
      }));
      await supabaseRestRequest('/rest/v1/profiles?on_conflict=id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: profileRows,
      });

      const credRows = state.users.map((u) => ({
        user_id: toStableUuid(u.id),
        password_hash: u.passwordHash,
        updated_at: new Date().toISOString(),
      }));
      await supabaseRestRequest('/rest/v1/user_credentials?on_conflict=user_id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: credRows,
      });

      const prefRows = state.users.map((u) => {
        const p: UserPreferences = u.preferences;
        return {
          user_id: toStableUuid(u.id),
          show_listening_activity: p.showListeningActivity,
          allow_friend_requests: p.allowFriendRequests,
          allow_jam_invites: p.allowJamInvites,
          public_playlists_default: Boolean(p.publicPlaylistsDefault),
          appear_online: Boolean(p.appearOnline),
          notify_friend_requests: Boolean(p.notifyFriendRequests),
          notify_jam_invites: Boolean(p.notifyJamInvites),
          notify_artist_releases: Boolean(p.notifyArtistReleases),
          updated_at: new Date().toISOString(),
        };
      });
      await supabaseRestRequest('/rest/v1/user_preferences?on_conflict=user_id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: prefRows,
      });
    }

    const userIds = new Set(state.users.map((u) => u.id));
    const playlistRows = state.playlists
      .filter((p) => userIds.has(p.ownerId))
      .map((p) => ({
        id: toStableUuid(p.id),
        owner_id: toStableUuid(p.ownerId),
        title: p.title,
        description: p.description || '',
        cover_url: p.coverUrl || null,
        is_public: Boolean(p.isPublic),
        is_collaborative: Boolean(p.isCollaborative),
        like_count: p.likeCount || 0,
        updated_at: p.updatedAt || new Date().toISOString(),
      }));
    if (playlistRows.length > 0) {
      await supabaseRestRequest('/rest/v1/playlists?on_conflict=id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: playlistRows,
      });
    }

    const jamRows = state.jamRooms
      .filter((r) => userIds.has(r.hostId))
      .map((r) => ({
        id: toStableUuid(r.id),
        name: r.name,
        room_code: r.roomCode,
        host_id: toStableUuid(r.hostId),
        is_public: Boolean(r.isPublic),
        allow_participant_controls: Boolean(r.allowParticipantControls),
        is_active: Boolean(r.isActive),
        updated_at: new Date().toISOString(),
      }));
    if (jamRows.length > 0) {
      await supabaseRestRequest('/rest/v1/jam_rooms?on_conflict=id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: jamRows,
      });
    }
  } catch {
    // Primary snapshot already saved; relational mirror is best-effort
  }

  return Boolean(snapshotResp && snapshotResp.ok);
}

interface RawSupabaseSessionRow {
  session_id?: string | null;
  token_hash?: string;
  user_id?: string;
  auth_mode?: string;
  device_name?: string | null;
  user_agent?: string | null;
  ip_address?: string | null;
  created_at?: string | null;
  expires_at?: string;
  last_active_at?: string | null;
  admin_unlocked_until?: string | null;
}

function mapRawSessionRow(r: RawSupabaseSessionRow): PersistedSessionRow | null {
  if (!r.token_hash || !r.user_id || !r.expires_at) return null;
  const expiresAt = new Date(String(r.expires_at)).getTime();
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
  const now = Date.now();
  const createdAt = r.created_at ? new Date(String(r.created_at)).getTime() || now : now;
  const lastActiveAt = r.last_active_at ? new Date(String(r.last_active_at)).getTime() || now : now;
  const adminUnlockedUntil = r.admin_unlocked_until
    ? new Date(String(r.admin_unlocked_until)).getTime() || null
    : null;
  return {
    id: r.session_id ? String(r.session_id) : `sess-${String(r.token_hash).slice(0, 16)}`,
    tokenHash: String(r.token_hash),
    userId: String(r.user_id),
    authMode: r.auth_mode === 'bearer' ? 'bearer' : 'cookie',
    deviceName: r.device_name ? String(r.device_name) : 'Unknown device',
    userAgent: r.user_agent ? String(r.user_agent) : '',
    ipAddress: r.ip_address ? String(r.ip_address) : null,
    createdAt,
    expiresAt,
    lastActiveAt,
    adminUnlockedUntil,
  };
}

export async function saveSessionToSupabase(
  session: PersistedSessionRow
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const fullPayload = {
    token_hash: session.tokenHash,
    session_id: session.id,
    user_id: session.userId,
    auth_mode: session.authMode,
    device_name: session.deviceName,
    user_agent: session.userAgent.slice(0, 220),
    ip_address: session.ipAddress ?? null,
    created_at: new Date(session.createdAt).toISOString(),
    expires_at: new Date(session.expiresAt).toISOString(),
    last_active_at: new Date(session.lastActiveAt).toISOString(),
    admin_unlocked_until: session.adminUnlockedUntil
      ? new Date(session.adminUnlockedUntil).toISOString()
      : null,
  };

  const resp = await supabaseRestRequest('/rest/v1/sessions?on_conflict=token_hash', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [fullPayload],
  });
  if (resp && resp.ok) return true;

  // Backward-compatible fallback if migration 0010 columns are not applied yet
  const baseResp = await supabaseRestRequest('/rest/v1/sessions?on_conflict=token_hash', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [
      {
        token_hash: session.tokenHash,
        user_id: session.userId,
        auth_mode: session.authMode,
        expires_at: new Date(session.expiresAt).toISOString(),
        last_active_at: new Date(session.lastActiveAt).toISOString(),
      },
    ],
  });
  if (baseResp && baseResp.ok) return true;

  // Fallback to legacy user_sessions table if migration 0006 has not been applied yet
  const legacyResp = await supabaseRestRequest('/rest/v1/user_sessions?on_conflict=token_hash', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [
      {
        token_hash: session.tokenHash,
        user_id: toStableUuid(session.userId),
        user_key: session.userId,
        expires_at: new Date(session.expiresAt).toISOString(),
      },
    ],
  });
  if (!legacyResp || !legacyResp.ok) {
    console.warn(
      '[AURIX] Failed to persist session to Supabase. Run migrations 0006 and 0010.'
    );
    return false;
  }
  return true;
}

export async function touchSessionInSupabase(
  tokenHash: string,
  expiresAtMs: number,
  lastActiveAtMs = Date.now(),
  extra?: { adminUnlockedUntil?: number | null; ipAddress?: string | null }
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const patchBody: Record<string, unknown> = {
    expires_at: new Date(expiresAtMs).toISOString(),
    last_active_at: new Date(lastActiveAtMs).toISOString(),
  };
  if (extra && extra.adminUnlockedUntil !== undefined) {
    patchBody.admin_unlocked_until = extra.adminUnlockedUntil
      ? new Date(extra.adminUnlockedUntil).toISOString()
      : null;
  }
  if (extra && extra.ipAddress !== undefined) {
    patchBody.ip_address = extra.ipAddress;
  }

  const resp = await supabaseRestRequest(
    `/rest/v1/sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: patchBody,
    }
  );
  if (resp && resp.ok) return true;

  const baseResp = await supabaseRestRequest(
    `/rest/v1/sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        expires_at: new Date(expiresAtMs).toISOString(),
        last_active_at: new Date(lastActiveAtMs).toISOString(),
      },
    }
  );
  if (baseResp && baseResp.ok) return true;

  const legacyResp = await supabaseRestRequest(
    `/rest/v1/user_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      body: {
        expires_at: new Date(expiresAtMs).toISOString(),
      },
    }
  );
  return Boolean(legacyResp && legacyResp.ok);
}

export async function findSessionInSupabase(
  tokenHash: string
): Promise<PersistedSessionRow | null> {
  if (!isSupabaseConfigured() || !tokenHash) return null;
  const nowIso = encodeURIComponent(new Date().toISOString());
  const resp = await supabaseRestRequest(
    `/rest/v1/sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&expires_at=gt.${nowIso}&select=*&limit=1`
  );
  if (resp && resp.ok) {
    try {
      const rows = (await resp.json()) as RawSupabaseSessionRow[];
      const r = Array.isArray(rows) ? rows[0] : undefined;
      return r ? mapRawSessionRow(r) : null;
    } catch {
      return null;
    }
  }

  // Fallback to legacy user_sessions table if migration 0006 is not applied yet
  const legacyResp = await supabaseRestRequest(
    `/rest/v1/user_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&expires_at=gt.${nowIso}&select=token_hash,user_key,expires_at&limit=1`
  );
  if (!legacyResp || !legacyResp.ok) return null;
  try {
    const rows = (await legacyResp.json()) as Array<{
      token_hash?: string;
      user_key?: string;
      expires_at?: string;
    }>;
    const r = Array.isArray(rows) ? rows[0] : undefined;
    if (r?.token_hash && r.user_key && r.expires_at) {
      const expiresAt = new Date(String(r.expires_at)).getTime();
      if (Number.isFinite(expiresAt) && expiresAt > Date.now()) {
        return {
          id: `sess-${String(r.token_hash).slice(0, 16)}`,
          tokenHash: String(r.token_hash),
          userId: String(r.user_key),
          authMode: 'cookie',
          deviceName: 'Unknown device',
          userAgent: '',
          ipAddress: null,
          createdAt: Date.now(),
          expiresAt,
          lastActiveAt: Date.now(),
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function loadValidSessionsFromSupabase(): Promise<PersistedSessionRow[]> {
  if (!isSupabaseConfigured()) return [];
  const nowIso = encodeURIComponent(new Date().toISOString());
  const resp = await supabaseRestRequest(
    `/rest/v1/sessions?expires_at=gt.${nowIso}&select=*&limit=2000`
  );
  if (resp && resp.ok) {
    try {
      const rows = (await resp.json()) as RawSupabaseSessionRow[];
      if (Array.isArray(rows)) {
        return rows
          .map(mapRawSessionRow)
          .filter((r): r is PersistedSessionRow => Boolean(r));
      }
    } catch {
      return [];
    }
  }

  // Fallback to legacy user_sessions table if migration 0006 is not applied yet
  const legacyResp = await supabaseRestRequest(
    `/rest/v1/user_sessions?expires_at=gt.${nowIso}&select=token_hash,user_key,expires_at&limit=500`
  );
  if (!legacyResp || !legacyResp.ok) return [];
  try {
    const rows = (await legacyResp.json()) as Array<{
      token_hash?: string;
      user_key?: string;
      expires_at?: string;
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => r.token_hash && r.user_key && r.expires_at)
      .map((r) => ({
        id: `sess-${String(r.token_hash).slice(0, 16)}`,
        tokenHash: String(r.token_hash),
        userId: String(r.user_key),
        authMode: 'cookie' as const,
        deviceName: 'Unknown device',
        userAgent: '',
        ipAddress: null,
        createdAt: Date.now(),
        expiresAt: new Date(String(r.expires_at)).getTime(),
        lastActiveAt: Date.now(),
      }))
      .filter((r) => Number.isFinite(r.expiresAt) && r.expiresAt > Date.now());
  } catch {
    return [];
  }
}

export async function loadUserSessionsFromSupabase(
  userId: string
): Promise<PersistedSessionRow[] | null> {
  if (!isSupabaseConfigured() || !userId) return null;
  const nowIso = encodeURIComponent(new Date().toISOString());
  const resp = await supabaseRestRequest(
    `/rest/v1/sessions?user_id=eq.${encodeURIComponent(userId)}&expires_at=gt.${nowIso}&select=*&order=last_active_at.desc&limit=100`
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as RawSupabaseSessionRow[];
    if (!Array.isArray(rows)) return [];
    return rows
      .map(mapRawSessionRow)
      .filter((r): r is PersistedSessionRow => Boolean(r));
  } catch {
    return null;
  }
}

export async function deleteSessionFromSupabase(tokenHash: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await Promise.all([
    supabaseRestRequest(`/rest/v1/sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, {
      method: 'DELETE',
    }),
    supabaseRestRequest(`/rest/v1/user_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, {
      method: 'DELETE',
    }),
  ]);
}

export async function deleteUserSessionsFromSupabase(userId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await Promise.all([
    supabaseRestRequest(`/rest/v1/sessions?user_id=eq.${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
    supabaseRestRequest(`/rest/v1/user_sessions?user_key=eq.${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
  ]);
}

export async function loadAdminSettingsFromSupabase(): Promise<PersistedAdminSettings | null> {
  if (!isSupabaseConfigured()) return null;
  const resp = await supabaseRestRequest(
    '/rest/v1/admin_settings?setting_key=eq.security&select=value&limit=1',
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as Array<{ value?: Partial<PersistedAdminSettings> }>;
    const val = Array.isArray(rows) ? rows[0]?.value : undefined;
    if (val && typeof val === 'object') {
      return {
        ...val,
        enforceAdminIpRule: val.enforceAdminIpRule !== false,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveAdminSettingsToSupabase(
  settings: PersistedAdminSettings
): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const resp = await supabaseRestRequest('/rest/v1/admin_settings?on_conflict=setting_key', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 3500,
    body: [
      {
        setting_key: 'security',
        value: settings,
        updated_at: new Date().toISOString(),
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function insertAdminAuditLogToSupabase(log: AdminAuditLog): Promise<boolean> {
  if (!isSupabaseConfigured() || !log.id) return false;
  const resp = await supabaseRestRequest('/rest/v1/admin_audit_logs?on_conflict=id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 3500,
    body: [
      {
        id: log.id,
        admin_id: log.adminId,
        admin_name: log.adminName,
        action: log.action,
        target_type: log.targetType,
        target_id: log.targetId,
        details: log.details,
        ip_address: log.ipAddress ?? null,
        outcome: log.outcome === 'blocked' ? 'blocked' : 'allowed',
        created_at: log.createdAt,
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

// ---------------------------------------------------------------------------
// SHARED YOUTUBE VIDEO-ID CACHE, 24H SEARCH CACHE & DAILY QUOTA PERSISTENCE
// Uses tables from supabase/migrations/0007_youtube_quota_and_cache.sql
// ---------------------------------------------------------------------------

export async function loadTrackVideoCacheFromSupabase(
  limit = 2000
): Promise<Record<string, Track>> {
  if (!isSupabaseConfigured()) return {};
  const resp = await supabaseRestRequest(
    `/rest/v1/track_video_cache?select=cache_key,track_json&order=updated_at.desc&limit=${Math.min(limit, 5000)}`,
    { timeoutMs: 5000 }
  );
  if (!resp || !resp.ok) return {};
  try {
    const rows = (await resp.json()) as Array<{ cache_key?: string; track_json?: Track }>;
    const out: Record<string, Track> = {};
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row.cache_key && row.track_json && isPlayableYouTubeTrack(row.track_json)) {
        out[row.cache_key] = row.track_json;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function loadSingleTrackVideoCacheFromSupabase(
  cacheKey: string
): Promise<Track | null> {
  if (!isSupabaseConfigured() || !cacheKey) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/track_video_cache?cache_key=eq.${encodeURIComponent(cacheKey)}&select=track_json&limit=1`,
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as Array<{ track_json?: Track }>;
    const track = Array.isArray(rows) ? rows[0]?.track_json : undefined;
    if (track && isPlayableYouTubeTrack(track)) {
      return track;
    }
    return null;
  } catch {
    return null;
  }
}

export async function upsertTrackVideoCacheToSupabase(
  cacheKey: string,
  track: Track
): Promise<boolean> {
  if (!isSupabaseConfigured() || !cacheKey || !track.youtubeVideoId) return false;
  const resp = await supabaseRestRequest('/rest/v1/track_video_cache?on_conflict=cache_key', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 4500,
    body: [
      {
        cache_key: cacheKey,
        youtube_video_id: track.youtubeVideoId,
        title: track.title,
        artist_name: track.artistName,
        track_json: track,
        updated_at: new Date().toISOString(),
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function loadSearchQueryCacheFromSupabase(
  queryKey: string
): Promise<PersistedSearchCacheEntry | null> {
  if (!isSupabaseConfigured() || !queryKey) return null;
  const nowIso = encodeURIComponent(new Date().toISOString());
  const resp = await supabaseRestRequest(
    `/rest/v1/search_query_cache?query_key=eq.${encodeURIComponent(queryKey)}&expires_at=gt.${nowIso}&select=query_key,payload,expires_at,updated_at&limit=1`,
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as Array<{
      query_key?: string;
      payload?: CachedSearchPayload;
      expires_at?: string;
      updated_at?: string;
    }>;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row?.query_key || !row.payload || !row.expires_at) return null;
    const expiresAt = Date.parse(row.expires_at);
    const updatedAt = row.updated_at ? Date.parse(row.updated_at) : Date.now();
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
    return {
      queryKey: row.query_key,
      payload: row.payload,
      expiresAt,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export async function upsertSearchQueryCacheToSupabase(
  entry: PersistedSearchCacheEntry
): Promise<boolean> {
  if (!isSupabaseConfigured() || !entry?.queryKey) return false;
  const resp = await supabaseRestRequest('/rest/v1/search_query_cache?on_conflict=query_key', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 4500,
    body: [
      {
        query_key: entry.queryKey,
        payload: entry.payload,
        expires_at: new Date(entry.expiresAt).toISOString(),
        updated_at: new Date(entry.updatedAt).toISOString(),
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function loadYouTubeDailyQuotaFromSupabase(
  dateKey: string
): Promise<PersistedYouTubeQuotaState | null> {
  if (!isSupabaseConfigured() || !dateKey) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/youtube_daily_quota?quota_date=eq.${encodeURIComponent(dateKey)}&select=*&limit=1`,
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as Array<{
      quota_date?: string;
      units_used?: number;
      search_calls?: number;
      videos_calls?: number;
      playlist_calls?: number;
      exhausted_by_api?: boolean;
      updated_at?: string;
    }>;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row?.quota_date) return null;
    return {
      dateKey: row.quota_date,
      unitsUsed: Number(row.units_used) || 0,
      searchCalls: Number(row.search_calls) || 0,
      videosCalls: Number(row.videos_calls) || 0,
      playlistCalls: Number(row.playlist_calls) || 0,
      exhaustedByApi: Boolean(row.exhausted_by_api),
      updatedAt: row.updated_at || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function upsertYouTubeDailyQuotaToSupabase(
  state: PersistedYouTubeQuotaState
): Promise<boolean> {
  if (!isSupabaseConfigured() || !state?.dateKey) return false;
  const resp = await supabaseRestRequest('/rest/v1/youtube_daily_quota?on_conflict=quota_date', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 4000,
    body: [
      {
        quota_date: state.dateKey,
        units_used: state.unitsUsed,
        search_calls: state.searchCalls,
        videos_calls: state.videosCalls,
        playlist_calls: state.playlistCalls,
        exhausted_by_api: state.exhaustedByApi,
        updated_at: state.updatedAt || new Date().toISOString(),
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

interface SupabaseShareLinkRow {
  code?: string;
  song_key?: string;
  track_id?: string;
  youtube_video_id?: string | null;
  title?: string;
  artist_name?: string;
  album_title?: string | null;
  cover_url?: string | null;
  duration_seconds?: number | null;
  genre?: string | null;
  industry?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  open_count?: number | null;
}

function mapRowToShareLink(row: SupabaseShareLinkRow): StoredSongShareLink | null {
  if (!row.code || !row.song_key || !row.track_id) return null;
  const industry =
    row.industry === 'tollywood' ||
    row.industry === 'bollywood' ||
    row.industry === 'kollywood' ||
    row.industry === 'sandalwood'
      ? row.industry
      : null;
  return {
    code: String(row.code),
    songKey: String(row.song_key),
    trackId: String(row.track_id),
    youtubeVideoId: row.youtube_video_id ? String(row.youtube_video_id) : null,
    title: String(row.title || ''),
    artistName: String(row.artist_name || ''),
    albumTitle: row.album_title ? String(row.album_title) : null,
    coverUrl: row.cover_url ? String(row.cover_url) : null,
    durationSeconds: Number(row.duration_seconds) || 210,
    genre: row.genre ? String(row.genre) : null,
    industry,
    createdBy: row.created_by ? String(row.created_by) : null,
    createdAt: row.created_at || new Date().toISOString(),
    openCount: Math.max(0, Math.floor(Number(row.open_count) || 0)),
  };
}

export async function loadShareLinkByCodeFromSupabase(
  code: string
): Promise<StoredSongShareLink | null> {
  if (!isSupabaseConfigured() || !code) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/song_share_links?code=eq.${encodeURIComponent(code)}&select=*&limit=1`,
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as SupabaseShareLinkRow[];
    const row = Array.isArray(rows) ? rows[0] : undefined;
    return row ? mapRowToShareLink(row) : null;
  } catch {
    return null;
  }
}

export async function loadShareLinkBySongKeyFromSupabase(
  songKey: string
): Promise<StoredSongShareLink | null> {
  if (!isSupabaseConfigured() || !songKey) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/song_share_links?song_key=eq.${encodeURIComponent(songKey)}&select=*&limit=1`,
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as SupabaseShareLinkRow[];
    const row = Array.isArray(rows) ? rows[0] : undefined;
    return row ? mapRowToShareLink(row) : null;
  } catch {
    return null;
  }
}

export async function upsertShareLinkToSupabase(record: StoredSongShareLink): Promise<boolean> {
  if (!isSupabaseConfigured() || !record?.code) return false;
  const resp = await supabaseRestRequest('/rest/v1/song_share_links?on_conflict=code', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 4500,
    body: [
      {
        code: record.code,
        song_key: record.songKey,
        track_id: record.trackId,
        youtube_video_id: record.youtubeVideoId,
        title: record.title,
        artist_name: record.artistName,
        album_title: record.albumTitle,
        cover_url: record.coverUrl,
        duration_seconds: record.durationSeconds,
        genre: record.genre,
        industry: record.industry,
        created_by: record.createdBy,
        created_at: record.createdAt,
        open_count: record.openCount,
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function incrementShareLinkOpenCountInSupabase(
  code: string
): Promise<number | null> {
  if (!isSupabaseConfigured() || !code) return null;
  const existing = await loadShareLinkByCodeFromSupabase(code);
  if (!existing) return null;
  const nextCount = Math.max(0, existing.openCount) + 1;
  const resp = await supabaseRestRequest(
    `/rest/v1/song_share_links?code=eq.${encodeURIComponent(code)}`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      timeoutMs: 3500,
      body: { open_count: nextCount },
    }
  );
  return resp && resp.ok ? nextCount : null;
}

export async function loadUserShareLinksFromSupabase(
  userId: string
): Promise<StoredSongShareLink[] | null> {
  if (!isSupabaseConfigured() || !userId) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/song_share_links?created_by=eq.${encodeURIComponent(userId)}&select=*&order=created_at.desc&limit=50`,
    { timeoutMs: 4000 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as SupabaseShareLinkRow[];
    if (!Array.isArray(rows)) return [];
    return rows.map(mapRowToShareLink).filter((r): r is StoredSongShareLink => Boolean(r));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// MIGRATION 0009 TABLES: TRANSLITERATIONS, FRIEND ACTIVITY, PUSH, SOTD, FEEDBACK
// ---------------------------------------------------------------------------

export async function loadTransliterationFromSupabase(
  trackId: string
): Promise<TransliterationCacheRecord | null> {
  if (!isSupabaseConfigured() || !trackId) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/lyric_transliterations?track_id=eq.${encodeURIComponent(trackId)}&select=*&limit=1`,
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as Array<{
      track_id?: string;
      source_script?: string;
      lines?: TransliterationCacheRecord['lines'];
      provider?: string;
      created_at?: string;
    }>;
    const r = Array.isArray(rows) ? rows[0] : undefined;
    if (!r?.track_id || !Array.isArray(r.lines)) return null;
    return {
      trackId: String(r.track_id),
      sourceScript:
        r.source_script === 'telugu' ||
        r.source_script === 'hindi' ||
        r.source_script === 'tamil' ||
        r.source_script === 'kannada' ||
        r.source_script === 'latin'
          ? r.source_script
          : 'other',
      provider: r.provider === 'gemini' ? 'gemini' : 'rule',
      lines: r.lines,
      createdAt: r.created_at || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function upsertTransliterationToSupabase(
  record: TransliterationCacheRecord
): Promise<boolean> {
  if (!isSupabaseConfigured() || !record.trackId) return false;
  const resp = await supabaseRestRequest('/rest/v1/lyric_transliterations?on_conflict=track_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 4000,
    body: [
      {
        track_id: record.trackId,
        source_script: record.sourceScript,
        lines: record.lines,
        provider: record.provider,
        created_at: record.createdAt,
        updated_at: new Date().toISOString(),
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function upsertFriendActivityToSupabase(record: {
  userId: string;
  trackId: string | null;
  trackSnapshot: Track | null;
  jamRoomId: string | null;
  jamRoomCode: string | null;
  isPlaying: boolean;
  shareEnabled: boolean;
  privateSession: boolean;
  updatedAt: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured() || !record.userId) return false;
  const resp = await supabaseRestRequest('/rest/v1/friend_listening_activity?on_conflict=user_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 3500,
    body: [
      {
        user_id: record.userId,
        track_id: record.trackId,
        track_snapshot: record.trackSnapshot,
        jam_room_id: record.jamRoomId,
        jam_room_code: record.jamRoomCode,
        is_playing: record.isPlaying,
        share_enabled: record.shareEnabled,
        private_session: record.privateSession,
        updated_at: record.updatedAt,
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function upsertPushSubscriptionToSupabase(
  sub: StoredPushSubscription
): Promise<boolean> {
  if (!isSupabaseConfigured() || !sub.endpoint) return false;
  const resp = await supabaseRestRequest('/rest/v1/push_subscriptions?on_conflict=endpoint', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 3500,
    body: [
      {
        id: sub.id,
        user_id: sub.userId,
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        device_label: sub.deviceLabel,
        created_at: sub.createdAt,
        updated_at: sub.updatedAt,
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function deletePushSubscriptionFromSupabase(endpoint: string): Promise<boolean> {
  if (!isSupabaseConfigured() || !endpoint) return false;
  const resp = await supabaseRestRequest(
    `/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
    { method: 'DELETE', timeoutMs: 3500 }
  );
  return Boolean(resp && resp.ok);
}

export async function upsertSongOfTheDayToSupabase(record: SongOfTheDayRecord): Promise<boolean> {
  if (!isSupabaseConfigured() || !record.userId || !record.dateKey) return false;
  const resp = await supabaseRestRequest(
    '/rest/v1/song_of_the_day_history?on_conflict=user_id,date_key',
    {
      method: 'POST',
      prefer: 'resolution=merge-duplicates,return=minimal',
      timeoutMs: 3500,
      body: [
        {
          user_id: record.userId,
          date_key: record.dateKey,
          track_id: record.trackId,
          track_snapshot: record.track,
          source: record.source,
          reason: record.reason,
          created_at: record.createdAt,
        },
      ],
    }
  );
  return Boolean(resp && resp.ok);
}

export async function upsertUserFeedbackToSupabase(entry: UserFeedbackEntry): Promise<boolean> {
  if (!isSupabaseConfigured() || !entry.id) return false;
  const resp = await supabaseRestRequest('/rest/v1/user_feedback', {
    method: 'POST',
    prefer: 'return=minimal',
    timeoutMs: 3500,
    body: [
      {
        id: entry.id,
        user_id: entry.userId,
        category: entry.category,
        message: entry.message,
        rating: entry.rating,
        status: entry.status ?? 'new',
        resolved_at: entry.resolvedAt ?? null,
        created_at: entry.createdAt,
      },
    ],
  });
  if (resp && resp.ok) return true;
  const fallbackResp = await supabaseRestRequest('/rest/v1/user_feedback', {
    method: 'POST',
    prefer: 'return=minimal',
    timeoutMs: 3500,
    body: [
      {
        id: entry.id,
        user_id: entry.userId,
        category: entry.category,
        message: entry.message,
        rating: entry.rating,
        created_at: entry.createdAt,
      },
    ],
  });
  return Boolean(fallbackResp && fallbackResp.ok);
}

// ---------------------------------------------------------------------------
// MIGRATION 0011 ADMIN DASHBOARD CONTROLS & METRICS HELPERS
// ---------------------------------------------------------------------------

export async function loadBlockedContentFromSupabase(): Promise<BlockedContentItem[]> {
  if (!isSupabaseConfigured()) return [];
  const resp = await supabaseRestRequest(
    '/rest/v1/blocked_content?select=*&order=created_at.desc&limit=1000',
    { timeoutMs: 4000 }
  );
  if (!resp || !resp.ok) return [];
  try {
    const rows = (await resp.json()) as Array<{
      id?: string;
      kind?: string;
      target_key?: string;
      track_id?: string | null;
      youtube_video_id?: string | null;
      title?: string | null;
      artist_name?: string | null;
      reason?: string | null;
      blocked_by?: string | null;
      created_at?: string | null;
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => r.id && r.target_key && (r.kind === 'song' || r.kind === 'artist'))
      .map((r) => ({
        id: String(r.id),
        kind: r.kind === 'artist' ? 'artist' : 'song',
        targetKey: String(r.target_key),
        trackId: r.track_id ?? null,
        youtubeVideoId: r.youtube_video_id ?? null,
        title: r.title ?? null,
        artistName: r.artist_name ?? null,
        reason: r.reason || '',
        blockedBy: r.blocked_by ?? null,
        createdAt: r.created_at || new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

export async function upsertBlockedContentToSupabase(item: BlockedContentItem): Promise<boolean> {
  if (!isSupabaseConfigured() || !item.id || !item.targetKey) return false;
  const resp = await supabaseRestRequest('/rest/v1/blocked_content?on_conflict=target_key', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 3500,
    body: [
      {
        id: item.id,
        kind: item.kind,
        target_key: item.targetKey,
        track_id: item.trackId ?? null,
        youtube_video_id: item.youtubeVideoId ?? null,
        title: item.title ?? null,
        artist_name: item.artistName ?? null,
        reason: item.reason || '',
        blocked_by: item.blockedBy ?? null,
        created_at: item.createdAt,
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function deleteBlockedContentFromSupabase(id: string): Promise<boolean> {
  if (!isSupabaseConfigured() || !id) return false;
  const resp = await supabaseRestRequest(
    `/rest/v1/blocked_content?id=eq.${encodeURIComponent(id)}`,
    { method: 'DELETE', timeoutMs: 3500 }
  );
  return Boolean(resp && resp.ok);
}

export async function loadDailyMetricsFromSupabase(days = 30): Promise<DailyMetricPoint[]> {
  if (!isSupabaseConfigured()) return [];
  const resp = await supabaseRestRequest(
    `/rest/v1/daily_metrics?select=*&order=metric_date.desc&limit=${Math.min(days, 60)}`,
    { timeoutMs: 3500 }
  );
  if (!resp || !resp.ok) return [];
  try {
    const rows = (await resp.json()) as Array<{
      metric_date?: string;
      plays?: number;
      searches?: number;
      quota_units?: number;
      cache_hits?: number;
      cache_misses?: number;
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => r.metric_date)
      .map((r) => ({
        dateKey: String(r.metric_date),
        plays: Math.max(0, Number(r.plays) || 0),
        searches: Math.max(0, Number(r.searches) || 0),
        quotaUnits: Math.max(0, Number(r.quota_units) || 0),
        cacheHits: Math.max(0, Number(r.cache_hits) || 0),
        cacheMisses: Math.max(0, Number(r.cache_misses) || 0),
      }));
  } catch {
    return [];
  }
}

export async function upsertDailyMetricToSupabase(point: DailyMetricPoint): Promise<boolean> {
  if (!isSupabaseConfigured() || !point.dateKey) return false;
  const resp = await supabaseRestRequest('/rest/v1/daily_metrics?on_conflict=metric_date', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    timeoutMs: 3500,
    body: [
      {
        metric_date: point.dateKey,
        plays: point.plays,
        searches: point.searches,
        quota_units: point.quotaUnits,
        cache_hits: point.cacheHits,
        cache_misses: point.cacheMisses,
        updated_at: new Date().toISOString(),
      },
    ],
  });
  return Boolean(resp && resp.ok);
}

export async function loadUserFeedbackFromSupabase(): Promise<UserFeedbackEntry[]> {
  if (!isSupabaseConfigured()) return [];
  const resp = await supabaseRestRequest(
    '/rest/v1/user_feedback?select=*&order=created_at.desc&limit=300',
    { timeoutMs: 4000 }
  );
  if (!resp || !resp.ok) return [];
  try {
    const rows = (await resp.json()) as Array<{
      id?: string;
      user_id?: string | null;
      category?: string;
      message?: string;
      rating?: number | null;
      status?: string | null;
      resolved_at?: string | null;
      created_at?: string | null;
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => r.id && r.message)
      .map((r) => ({
        id: String(r.id),
        userId: r.user_id ?? null,
        category:
          r.category === 'bug' || r.category === 'feature' || r.category === 'playback'
            ? r.category
            : 'general',
        message: String(r.message),
        rating: typeof r.rating === 'number' ? r.rating : null,
        status: r.status === 'done' ? 'done' : 'new',
        resolvedAt: r.resolved_at ?? null,
        createdAt: r.created_at || new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

export async function updateUserFeedbackStatusInSupabase(
  id: string,
  status: 'new' | 'done',
  resolvedAt: string | null
): Promise<boolean> {
  if (!isSupabaseConfigured() || !id) return false;
  const resp = await supabaseRestRequest(
    `/rest/v1/user_feedback?id=eq.${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      prefer: 'return=minimal',
      timeoutMs: 3500,
      body: { status, resolved_at: resolvedAt },
    }
  );
  return Boolean(resp && resp.ok);
}

export async function deleteUserFeedbackFromSupabase(id: string): Promise<boolean> {
  if (!isSupabaseConfigured() || !id) return false;
  const resp = await supabaseRestRequest(
    `/rest/v1/user_feedback?id=eq.${encodeURIComponent(id)}`,
    { method: 'DELETE', timeoutMs: 3500 }
  );
  return Boolean(resp && resp.ok);
}

export async function deleteTrackVideoCacheEntryFromSupabase(cacheKey: string): Promise<boolean> {
  if (!isSupabaseConfigured() || !cacheKey) return false;
  const resp = await supabaseRestRequest(
    `/rest/v1/track_video_cache?cache_key=eq.${encodeURIComponent(cacheKey)}`,
    { method: 'DELETE', timeoutMs: 3500 }
  );
  return Boolean(resp && resp.ok);
}

export async function deleteAllSearchQueryCacheFromSupabase(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const resp = await supabaseRestRequest('/rest/v1/search_query_cache?query_key=neq.', {
    method: 'DELETE',
    timeoutMs: 4000,
  });
  return Boolean(resp && resp.ok);
}

export async function loadAllShareLinksFromSupabase(limit = 500): Promise<StoredSongShareLink[] | null> {
  if (!isSupabaseConfigured()) return null;
  const resp = await supabaseRestRequest(
    `/rest/v1/song_share_links?select=*&order=created_at.desc&limit=${Math.min(limit, 1000)}`,
    { timeoutMs: 4000 }
  );
  if (!resp || !resp.ok) return null;
  try {
    const rows = (await resp.json()) as SupabaseShareLinkRow[];
    if (!Array.isArray(rows)) return [];
    return rows.map(mapRowToShareLink).filter((r): r is StoredSongShareLink => Boolean(r));
  } catch {
    return null;
  }
}

export async function deleteShareLinkFromSupabase(code: string): Promise<boolean> {
  if (!isSupabaseConfigured() || !code) return false;
  const resp = await supabaseRestRequest(
    `/rest/v1/song_share_links?code=eq.${encodeURIComponent(code)}`,
    { method: 'DELETE', timeoutMs: 3500 }
  );
  return Boolean(resp && resp.ok);
}








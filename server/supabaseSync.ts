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
  Track,
  TrackLyrics,
  UserPreferences,
  UserProfile,
} from '../src/types/aurix.ts';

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

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  return Boolean(url && serviceKey && isValidSupabaseUrl(url));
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
    .filter((t) => t.durationSeconds > 30 && Boolean(t.audioUrl))
    .map((t) => ({
      external_id: t.externalId || t.id,
      source: t.source || 'aurix',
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
      const title = String(row.title ?? '').trim();
      const artistName = String(row.artist_name ?? '').trim();
      const audioUrl = String(row.audio_url ?? '').trim();
      const durationSeconds = Number(row.duration_seconds ?? 0);
      if (!title || !artistName || !audioUrl || durationSeconds < 45) continue;

      const extId = row.external_id ? String(row.external_id) : undefined;
      const youtubeVideoId = extId?.startsWith('youtube:')
        ? extId.slice('youtube:'.length)
        : undefined;
      const trackId = youtubeVideoId
        ? `yt-${youtubeVideoId}`
        : String(row.id || `sb-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
      const albumTitle = String(row.album_title || '').trim() || `${title} — Single`;
      const artistSlug = artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const albumSlug = albumTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');

      mapped.push({
        id: trackId,
        externalId: extId,
        source: row.source === 'youtube' || youtubeVideoId ? 'youtube' : 'aurix',
        youtubeVideoId,
        albumId: `sb-alb-${albumSlug}`,
        albumTitle,
        artistId: `sb-art-${artistSlug}`,
        artistName,
        title,
        durationSeconds: Math.round(durationSeconds),
        audioUrl,
        coverUrl:
          row.cover_url && (row.cover_url.startsWith('https://') || row.cover_url.startsWith('/'))
            ? row.cover_url
            : '/src/assets/images/album_nocturne_glass_1796450253769.jpg',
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
}

export interface PersistedSessionRow {
  tokenHash: string;
  userId: string;
  expiresAt: number;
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
 * Persists full AURIX state into `aurix_app_state` and mirrors core user, playlist,
 * credential, preference, and Jam room records into the normalized relational tables
 * created by `supabase/migrations/0001_initial_schema.sql`.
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

  // Best-effort relational table mirror for SQL inspection / PostgREST queries
  try {
    if (state.users.length > 0) {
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

export async function saveSessionToSupabase(
  tokenHash: string,
  userId: string,
  expiresAtMs: number
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await supabaseRestRequest('/rest/v1/user_sessions?on_conflict=token_hash', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: [
      {
        token_hash: tokenHash,
        user_id: toStableUuid(userId),
        user_key: userId,
        expires_at: new Date(expiresAtMs).toISOString(),
      },
    ],
  });
}

export async function loadValidSessionsFromSupabase(): Promise<PersistedSessionRow[]> {
  if (!isSupabaseConfigured()) return [];
  const nowIso = encodeURIComponent(new Date().toISOString());
  const resp = await supabaseRestRequest(
    `/rest/v1/user_sessions?expires_at=gt.${nowIso}&select=token_hash,user_key,expires_at&limit=500`
  );
  if (!resp || !resp.ok) return [];
  try {
    const rows = (await resp.json()) as Array<{
      token_hash?: string;
      user_key?: string;
      expires_at?: string;
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => r.token_hash && r.user_key && r.expires_at)
      .map((r) => ({
        tokenHash: String(r.token_hash),
        userId: String(r.user_key),
        expiresAt: new Date(String(r.expires_at)).getTime(),
      }))
      .filter((r) => Number.isFinite(r.expiresAt) && r.expiresAt > Date.now());
  } catch {
    return [];
  }
}

export async function deleteSessionFromSupabase(tokenHash: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await supabaseRestRequest(
    `/rest/v1/user_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`,
    { method: 'DELETE' }
  );
}

export async function deleteUserSessionsFromSupabase(userId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  await supabaseRestRequest(
    `/rest/v1/user_sessions?user_key=eq.${encodeURIComponent(userId)}`,
    { method: 'DELETE' }
  );
}



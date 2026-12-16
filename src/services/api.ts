import type {
  AchievementBadge,
  AchievementsSummary,
  AiPlaylistResult,
  Album,
  Artist,
  ConsolePanelDescriptor,
  DeviceSessionSummary,
  FriendActivityItem,
  FriendBlend,
  FriendRequest,
  HomeFeedResponse,
  ImportedPlaylistPreview,
  IndustryFilter,
  JamRoom,
  ListeningHistoryEntry,
  ModerationReport,
  NotificationItem,
  Playlist,
  PlaylistCollaborator,
  PublicAnnouncement,
  PublicMaintenanceState,
  PublicSignupPolicy,
  RecommendationResult,
  SongOfTheDayRecord,
  Track,
  TrackLyrics,
  TransliteratedLyricLine,
  UserFeedbackEntry,
  UserPreferences,
  UserProfile,
} from '../types/aurix';
import type { ListeningStatsSummary, StatsTimeframe } from '../utils/listeningStats';
import {
  clearEmbeddedSessionToken,
  isBlockedCookieLikelyEnvironment,
  loadEmbeddedSessionToken,
  resolveFetchCredentials,
  saveEmbeddedSessionToken,
  shouldClearSessionOnStatus,
} from '../utils/embeddedSession';
import { resolveApiUrl } from '../utils/endpoints';

export interface PersistenceStatusInfo {
  mode: 'supabase' | 'local-dev' | 'memory-ephemeral';
  supabaseConfigured: boolean;
  accountsPersist: boolean;
  storageBlocked?: boolean;
  isProduction: boolean;
  missingEnvVars?: string[];
  warning: string | null;
}

// Primary auth uses a 365-day HttpOnly rolling session cookie.
// Whenever cookies are blocked or stripped (embedded previews, iPhone PWAs, in-app browsers),
// we also persist the device token in localStorage and send it via Authorization: Bearer.
let authToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;
let onServerResponseCallback: (() => void) | null = null;

if (typeof window !== 'undefined') {
  const saved = loadEmbeddedSessionToken();
  authToken = saved?.token ?? null;
}

export function setAuthToken(token: string | null): void {
  authToken = token;
  if (!token) {
    clearEmbeddedSessionToken();
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

export function setServerResponseHandler(handler: (() => void) | null): void {
  onServerResponseCallback = handler;
}

export function syncEmbeddedTokenExpiry(expiresAt: number): void {
  if (typeof window === 'undefined') return;
  if (authToken && Number.isFinite(expiresAt) && expiresAt > Date.now()) {
    saveEmbeddedSessionToken(authToken, expiresAt);
  }
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly fieldErrors?: Record<string, string>;
  public readonly sessionExpired?: boolean;
  public readonly retryAfterMinutes?: number;

  constructor(
    message: string,
    status: number,
    extra?: {
      fieldErrors?: Record<string, string>;
      sessionExpired?: boolean;
      retryAfterMinutes?: number;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = extra?.fieldErrors;
    this.sessionExpired = extra?.sessionExpired;
    this.retryAfterMinutes = extra?.retryAfterMinutes;
  }
}

const OFFLINE_CATALOG_KEY = 'aurix_offline_catalog_v1';

interface InternalRequestOptions extends RequestInit {
  skipBearer?: boolean;
  skipUnauthorizedHandler?: boolean;
}

async function request<T>(path: string, options: InternalRequestOptions = {}): Promise<T> {
  const { skipBearer = false, skipUnauthorizedHandler = false, ...fetchInit } = options;
  const headers = new Headers(fetchInit.headers);
  const isFormData = typeof FormData !== 'undefined' && fetchInit.body instanceof FormData;
  if (!isFormData && !headers.has('Content-Type') && fetchInit.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'AURIX-App');
  if (authToken && !skipBearer) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const url = resolveApiUrl(path, import.meta.env.VITE_API_BASE_URL);
  const res = await fetch(url, {
    ...fetchInit,
    credentials: resolveFetchCredentials(url),
    headers,
  });
  const text = await res.text();
  let data: unknown = {};
  let jsonValid = !text;
  if (text) {
    try {
      data = JSON.parse(text);
      jsonValid = true;
    } catch {
      data = {};
      jsonValid = false;
    }
  }

  if (jsonValid && res.status < 500) {
    onServerResponseCallback?.();
  }

  if (!res.ok) {
    const obj = typeof data === 'object' && data ? (data as Record<string, unknown>) : {};
    const msg =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
        : !jsonValid && res.status >= 500
          ? 'Server is waking up or temporarily unavailable. Please try again in a moment.'
          : 'Something went wrong. Please try again.';
    const fieldErrors =
      obj.fieldErrors && typeof obj.fieldErrors === 'object'
        ? (obj.fieldErrors as Record<string, string>)
        : undefined;
    const sessionExpired = Boolean(obj.sessionExpired);
    const retryAfterMinutes =
      typeof obj.retryAfterMinutes === 'number' ? obj.retryAfterMinutes : undefined;

    // Never log the user out on network errors or 5xx responses — ONLY on a genuine 401.
    if (
      !skipUnauthorizedHandler &&
      shouldClearSessionOnStatus(res.status) &&
      !path.startsWith('/api/auth/login') &&
      !path.startsWith('/api/auth/register') &&
      !path.startsWith('/api/auth/change-password') &&
      !path.startsWith('/api/account')
    ) {
      setAuthToken(null);
      onUnauthorizedCallback?.();
    }

    throw new ApiError(msg, res.status, {
      fieldErrors,
      sessionExpired,
      retryAfterMinutes,
    });
  }
  if (!jsonValid) {
    throw new Error('Unexpected response format from AURIX server.');
  }
  return data as T;
}

/**
 * Verifies whether the 365-day HttpOnly session cookie stuck after login/register/password change.
 * - Normal browser tab where cookie sticks: uses cookie-only auth (clears localStorage fallback).
 * - Blocked-cookie environments (iframes, iPhone PWAs, in-app browsers, or failed cookie probe):
 *   persists the device token in localStorage (kept hashed server-side) and sends it via Authorization header.
 */
export async function configureSessionAfterAuth(
  token: string,
  expiresAt?: number
): Promise<void> {
  const effectiveExpiry = expiresAt ?? Date.now() + 1000 * 60 * 60 * 24 * 365;
  const keepFallbackToken = isBlockedCookieLikelyEnvironment();

  try {
    await aurixApi.fetchMe({ skipBearer: true });
    if (keepFallbackToken) {
      authToken = token;
      saveEmbeddedSessionToken(token, effectiveExpiry);
    } else {
      clearEmbeddedSessionToken();
      authToken = null;
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      authToken = token;
      saveEmbeddedSessionToken(token, effectiveExpiry);
    } else {
      // Transient network error while probing — preserve device token fallback so user stays signed in
      authToken = token;
      saveEmbeddedSessionToken(token, effectiveExpiry);
    }
  }
}

export interface FriendSummary {
  id: string;
  username: string;
  displayName: string;
  avatarId?: string | null;
  avatarUrl: string;
  isOnline: boolean;
  currentTrackId?: string | null;
}

export interface CatalogPayload {
  currentUser?: UserProfile | null;
  panel?: ConsolePanelDescriptor | null;
  tracks: Track[];
  featuredPicks?: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  jamRooms: JamRoom[];
  friends: FriendSummary[];
  favourites: string[];
  likedPlaylists: string[];
  follows: string[];
  listeningHistory: ListeningHistoryEntry[];
  notifications: NotificationItem[];
  friendRequests: FriendRequest[];
  announcement?: PublicAnnouncement | null;
  maintenance?: PublicMaintenanceState;
  signupPolicy?: PublicSignupPolicy;
  supabaseConfigured?: boolean;
  persistenceStatus?: PersistenceStatusInfo;
  youtubeConfigured?: boolean;
}

export const aurixApi = {
  pingHealth(signal?: AbortSignal) {
    return request<{ ok?: boolean; status: string; uptimeSeconds?: number; timestamp: number }>(
      '/api/health',
      {
        method: 'GET',
        cache: 'no-store',
        skipBearer: true,
        skipUnauthorizedHandler: true,
        signal,
      }
    );
  },

  fetchMe(options?: { skipBearer?: boolean; signal?: AbortSignal }) {
    return request<{
      user: UserProfile;
      authMethod: 'cookie' | 'bearer';
      expiresAt: number;
      sessionId?: string | null;
      panel?: ConsolePanelDescriptor | null;
    }>('/api/auth/me', {
      cache: 'no-store',
      skipBearer: options?.skipBearer,
      skipUnauthorizedHandler: true,
      signal: options?.signal,
    });
  },

  fetchSessions(signal?: AbortSignal) {
    return request<{ sessions: DeviceSessionSummary[] }>('/api/auth/sessions', {
      cache: 'no-store',
      signal,
    });
  },

  revokeSession(sessionId: string) {
    return request<{ ok: boolean; revokedCurrent: boolean }>(
      `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' }
    );
  },

  revokeAllSessions() {
    return request<{ ok: boolean }>('/api/auth/sessions/revoke-all', {
      method: 'POST',
    });
  },

  async fetchCatalog(signal?: AbortSignal): Promise<CatalogPayload> {
    try {
      const data = await request<CatalogPayload>('/api/catalog', { cache: 'no-store', signal });
      if (!data || !Array.isArray(data.tracks)) {
        throw new Error('Invalid catalog payload received from server.');
      }
      try {
        // Cache only public catalog data offline, never user credentials, playlists, friends, or private history
        const publicCatalog = {
          tracks: data.tracks,
          albums: data.albums,
          artists: data.artists,
          jamRooms: data.jamRooms,
          featuredPicks: data.featuredPicks,
          announcement: data.announcement,
          maintenance: data.maintenance,
          signupPolicy: data.signupPolicy,
          supabaseConfigured: data.supabaseConfigured,
          persistenceStatus: data.persistenceStatus,
          youtubeConfigured: data.youtubeConfigured,
        };
        localStorage.setItem(OFFLINE_CATALOG_KEY, JSON.stringify(publicCatalog));
      } catch {
        // Ignore storage quota errors
      }
      return data;
    } catch (err) {
      try {
        const cached = localStorage.getItem(OFFLINE_CATALOG_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as CatalogPayload;
          if (parsed && Array.isArray(parsed.tracks)) {
            return {
              ...parsed,
              currentUser: null,
              panel: null,
              playlists: [],
              friends: [],
              favourites: [],
              likedPlaylists: [],
              follows: [],
              listeningHistory: [],
              notifications: [],
              friendRequests: [],
            };
          }
        }
      } catch {
        // Ignore cache parse error
      }
      throw err;
    }
  },

  register(payload: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    confirmPassword?: string;
    accountType?: 'listener' | 'artist';
    inviteCode?: string;
    website?: string;
  }) {
    return request<{
      token: string;
      expiresAt?: number;
      sessionId?: string;
      user: UserProfile;
      panel?: ConsolePanelDescriptor | null;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { identifier: string; password: string }) {
    return request<{
      token: string;
      expiresAt?: number;
      sessionId?: string;
      user: UserProfile;
      panel?: ConsolePanelDescriptor | null;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  changePassword(payload: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) {
    return request<{ ok: boolean; token: string; expiresAt?: number; user: UserProfile }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  logout() {
    return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  updateProfile(payload: {
    displayName?: string;
    bio?: string;
    avatarId?: string;
    favouriteGenres?: string[];
    preferences?: Partial<UserPreferences>;
  }) {
    return request<{ user: UserProfile }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  selectBuiltInAvatar(avatarId: string) {
    return request<{ user: UserProfile }>('/api/profile/avatar', {
      method: 'POST',
      body: JSON.stringify({ avatarId }),
    });
  },

  uploadAvatarPhoto(blob: Blob, filename = 'avatar.webp') {
    const form = new FormData();
    form.append('file', blob, filename);
    return request<{ user: UserProfile }>('/api/profile/avatar', {
      method: 'POST',
      body: form,
    });
  },

  removeAvatarPhoto() {
    return request<{ user: UserProfile }>('/api/profile/avatar', {
      method: 'DELETE',
    });
  },

  deleteAccount(password: string) {
    return request<{ ok: boolean }>('/api/account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    });
  },

  searchExternalTracks(query: string, signal?: AbortSignal) {
    return request<{
      tracks: Track[];
      youtubeConfigured?: boolean;
      source?: string;
      fromCache?: boolean;
      quotaLimited?: boolean;
      notice?: string | null;
    }>(`/api/external/search?q=${encodeURIComponent(query)}`, { signal });
  },

  searchGlobal(query: string, signal?: AbortSignal) {
    return request<{
      query: string;
      songs: Track[];
      artists: Artist[];
      albums: Album[];
      supabaseConfigured: boolean;
      youtubeConfigured: boolean;
      fromCache?: boolean;
      quotaLimited?: boolean;
      notice?: string | null;
    }>(`/api/search/global?q=${encodeURIComponent(query)}`, { signal });
  },

  resolveTrackPlayback(
    track: Pick<
      Track,
      | 'title'
      | 'artistName'
      | 'albumTitle'
      | 'durationSeconds'
      | 'coverUrl'
      | 'genre'
      | 'industry'
      | 'youtubeVideoId'
    >,
    options?: { excludeVideoIds?: string[]; signal?: AbortSignal }
  ) {
    return request<{
      track: Track | null;
      candidates?: Track[];
      fromCache: boolean;
      quotaLimited: boolean;
      reason?: 'ok' | 'quota_exceeded' | 'no_embeddable' | 'error';
      notice: string | null;
      youtubeUrl?: string;
    }>('/api/tracks/resolve', {
      method: 'POST',
      signal: options?.signal,
      body: JSON.stringify({
        title: track.title,
        artistName: track.artistName,
        albumTitle: track.albumTitle,
        durationSeconds: track.durationSeconds,
        coverUrl: track.coverUrl,
        genre: track.genre,
        industry: track.industry,
        youtubeVideoId: track.youtubeVideoId,
        excludeVideoIds: options?.excludeVideoIds,
      }),
    });
  },

  confirmTrackVideoMatch(track: Track) {
    if (!track.youtubeVideoId) return Promise.resolve({ saved: false });
    return request<{ saved: boolean }>('/api/tracks/cache-match', {
      method: 'POST',
      body: JSON.stringify({
        title: track.title,
        artistName: track.artistName,
        albumTitle: track.albumTitle,
        durationSeconds: Math.max(45, Math.min(2400, Math.round(track.durationSeconds || 210))),
        coverUrl: track.coverUrl,
        genre: track.genre,
        industry: track.industry,
        youtubeVideoId: track.youtubeVideoId,
        audioMatchTier: track.audioMatchTier,
        isAudioFallback: track.isAudioFallback,
      }),
    });
  },

  fetchAlbumTracks(albumId: string, signal?: AbortSignal, meta?: { title?: string; artist?: string }) {
    const qs = new URLSearchParams();
    if (meta?.title) qs.set('title', meta.title);
    if (meta?.artist) qs.set('artist', meta.artist);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ tracks: Track[] }>(
      `/api/albums/${encodeURIComponent(albumId)}/tracks${suffix}`,
      { signal }
    );
  },

  fetchRegionalIndia(
    params: { tag?: string; limit?: number } = {},
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.tag) qs.set('tag', params.tag);
    if (params.limit) qs.set('limit', String(params.limit));
    return request<{
      tracks: Track[];
      tag: string;
      tags: Array<{ id: string; label: string }>;
      youtubeConfigured: boolean;
      quotaLimited?: boolean;
      notice?: string | null;
    }>(`/api/explore/regional-india?${qs.toString()}`, { signal });
  },

  fetchWorldArtists(
    params: { query?: string; region?: string; limit?: number } = {},
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.query) qs.set('q', params.query);
    if (params.region) qs.set('region', params.region);
    if (params.limit) qs.set('limit', String(params.limit));
    return request<{
      artists: Artist[];
      youtubeConfigured: boolean;
      quotaLimited?: boolean;
      notice?: string | null;
      query: string;
      region: string;
    }>(`/api/artists/world?${qs.toString()}`, { signal });
  },

  fetchArtistTracks(artistId: string, signal?: AbortSignal, artistName?: string) {
    const qs = artistName ? `?name=${encodeURIComponent(artistName)}` : '';
    return request<{
      artist?: Artist | null;
      tracks: Track[];
      albums?: Array<{
        id: string;
        title: string;
        artistName: string;
        coverUrl: string;
        trackCount: number;
        tracks: Track[];
      }>;
      similarArtists?: Artist[];
      quotaLimited?: boolean;
      notice?: string | null;
    }>(`/api/artists/${encodeURIComponent(artistId)}/tracks${qs}`, { signal });
  },

  fetchExploreDiscover(
    params: { mode?: 'trending' | 'genre'; genre?: string; limit?: number } = {},
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    qs.set('mode', params.mode === 'genre' ? 'genre' : 'trending');
    if (params.genre) qs.set('genre', params.genre);
    if (params.limit) qs.set('limit', String(params.limit));
    return request<{
      tracks: Track[];
      youtubeConfigured: boolean;
      quotaLimited?: boolean;
      notice?: string | null;
      mode: 'trending' | 'genre';
      genre?: string;
      genres: string[];
    }>(`/api/explore/discover?${qs.toString()}`, { signal });
  },

  fetchLyrics(trackId: string, title?: string, artist?: string) {
    const params = new URLSearchParams();
    if (title) params.set('title', title);
    if (artist) params.set('artist', artist);
    const qs = params.toString();
    return request<{ available: boolean; lyrics?: TrackLyrics; message?: string }>(
      `/api/lyrics/${encodeURIComponent(trackId)}${qs ? `?${qs}` : ''}`
    );
  },

  fetchTrackPreview(trackId: string) {
    return request<{ track: Track }>(`/api/tracks/${encodeURIComponent(trackId)}/preview`);
  },

  fetchTrackCredits(
    track: Pick<Track, 'id' | 'title' | 'artistName' | 'albumTitle'>,
    signal?: AbortSignal
  ) {
    const params = new URLSearchParams();
    if (track.title) params.set('title', track.title);
    if (track.artistName) params.set('artist', track.artistName);
    if (track.albumTitle) params.set('album', track.albumTitle);
    const qs = params.toString();
    return request<{
      credits: {
        trackId: string;
        title: string;
        artist: string;
        album: string;
        releaseYear: string;
        label: string;
        genre: string;
        durationSeconds: number;
      };
    }>(`/api/tracks/${encodeURIComponent(track.id)}/credits${qs ? `?${qs}` : ''}`, { signal });
  },

  createSongStation(
    track: Pick<Track, 'id' | 'title' | 'artistName' | 'albumTitle' | 'genre' | 'industry'>
  ) {
    return request<{ tracks: Track[] }>('/api/tracks/station', {
      method: 'POST',
      body: JSON.stringify({
        id: track.id,
        title: track.title,
        artistName: track.artistName,
        albumTitle: track.albumTitle,
        genre: track.genre,
        industry: track.industry,
      }),
    });
  },

  fetchHomeTrending(
    params: {
      industry?: IndustryFilter;
      includeBgm?: boolean;
      sort?: 'latest' | 'popular';
      notInterestedTrackIds?: string[];
      notInterestedArtists?: string[];
    } = {},
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.industry) {
      qs.set('industry', params.industry);
    }
    if (params.includeBgm) {
      qs.set('includeBgm', '1');
    }
    if (params.sort) {
      qs.set('sort', params.sort);
    }
    if (params.notInterestedTrackIds && params.notInterestedTrackIds.length > 0) {
      qs.set('notInterestedTrack', params.notInterestedTrackIds.slice(0, 60).join(','));
    }
    if (params.notInterestedArtists && params.notInterestedArtists.length > 0) {
      qs.set('notInterestedArtist', params.notInterestedArtists.slice(0, 40).join(','));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{
      tracks: Track[];
      trendingIndia: Track[];
      industry: IndustryFilter;
      trendingIndustry: IndustryFilter;
      cachedAt: string;
      trendingCachedAt: string;
      youtubeConfigured: boolean;
      quotaLimited: boolean;
      notice: string | null;
      fromCache?: boolean;
      stale?: boolean;
    }>(`/api/home/trending${suffix}`, { signal, cache: 'no-store' });
  },

  fetchHomeSuggestions(
    params: {
      artists?: string[];
      notInterestedTrackIds?: string[];
      notInterestedArtists?: string[];
    } = {},
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.artists && params.artists.length > 0) {
      qs.set('artists', params.artists.join(','));
    }
    if (params.notInterestedTrackIds && params.notInterestedTrackIds.length > 0) {
      qs.set('notInterestedTrack', params.notInterestedTrackIds.slice(0, 60).join(','));
    }
    if (params.notInterestedArtists && params.notInterestedArtists.length > 0) {
      qs.set('notInterestedArtist', params.notInterestedArtists.slice(0, 40).join(','));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{
      madeForYou: HomeFeedResponse['madeForYou'];
      topArtists: HomeFeedResponse['topArtists'];
      tasteProfile: HomeFeedResponse['tasteProfile'];
      hasHistory: boolean;
      cachedAt: string;
      youtubeConfigured: boolean;
      quotaLimited: boolean;
      notice: string | null;
      fromCache?: boolean;
      stale?: boolean;
    }>(`/api/home/suggestions${suffix}`, { signal, cache: 'no-store' });
  },

  fetchHomeFeed(
    params: {
      industry?: IndustryFilter;
      includeBgm?: boolean;
      sort?: 'latest' | 'popular';
      artists?: string[];
      notInterestedTrackIds?: string[];
      notInterestedArtists?: string[];
    } = {},
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.industry) {
      qs.set('industry', params.industry);
    }
    if (params.includeBgm) {
      qs.set('includeBgm', '1');
    }
    if (params.sort) {
      qs.set('sort', params.sort);
    }
    if (params.artists && params.artists.length > 0) {
      qs.set('artists', params.artists.join(','));
    }
    if (params.notInterestedTrackIds && params.notInterestedTrackIds.length > 0) {
      qs.set('notInterestedTrack', params.notInterestedTrackIds.slice(0, 60).join(','));
    }
    if (params.notInterestedArtists && params.notInterestedArtists.length > 0) {
      qs.set('notInterestedArtist', params.notInterestedArtists.slice(0, 40).join(','));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<HomeFeedResponse>(`/api/home/feed${suffix}`, { signal });
  },

  saveTastePreferences(payload: { preferredArtists: string[] }) {
    return request<{ user: UserProfile }>('/api/taste/preferences', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  markNotInterested(payload: {
    kind: 'track' | 'artist';
    trackId?: string;
    artistName?: string;
  }) {
    return request<{ user: UserProfile }>('/api/taste/not-interested', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  removeNotInterested(kind?: 'track' | 'artist', value?: string) {
    const qs = new URLSearchParams();
    if (kind && value) {
      qs.set('kind', kind);
      qs.set('value', value);
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ user: UserProfile }>(`/api/taste/not-interested${suffix}`, {
      method: 'DELETE',
    });
  },

  clearHistory() {
    return request<{ ok: boolean }>('/api/history', { method: 'DELETE' });
  },

  recordPlay(
    trackId: string,
    progressSeconds = 0,
    skipped = false,
    extra?: {
      durationSeconds?: number;
      eventType?: 'play' | 'repeat' | 'like' | 'playlist_add' | 'skip';
      trackSnapshot?: Track;
    }
  ) {
    return request<{ ok: boolean; qualified?: boolean; earlySkip?: boolean }>(
      `/api/tracks/${encodeURIComponent(trackId)}/play`,
      {
        method: 'POST',
        body: JSON.stringify({
          progressSeconds,
          skipped,
          ...(extra ?? {}),
        }),
      }
    );
  },

  toggleFavourite(trackId: string, trackSnapshot?: Track) {
    return request<{ favourites: string[]; liked: boolean }>('/api/favourites/toggle', {
      method: 'POST',
      body: JSON.stringify({ trackId, trackSnapshot }),
    });
  },

  toggleFollowArtist(
    artistId: string,
    meta?: { artistName?: string; avatarUrl?: string; region?: string; genres?: string[] }
  ) {
    return request<{
      follows: string[];
      following: boolean;
      followerCount: number;
      artist?: Artist;
    }>(`/api/artists/${encodeURIComponent(artistId)}/follow`, {
      method: 'POST',
      body: JSON.stringify(meta ?? {}),
    });
  },

  createPlaylist(payload: {
    title: string;
    description?: string;
    isPublic?: boolean;
    isCollaborative?: boolean;
    coverUrl?: string;
    trackIds?: string[];
  }) {
    return request<{ playlist: Playlist }>('/api/playlists', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updatePlaylist(
    id: string,
    payload: {
      title?: string;
      description?: string;
      isPublic?: boolean;
      isCollaborative?: boolean;
      trackIds?: string[];
    }
  ) {
    return request<{ playlist: Playlist }>(`/api/playlists/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  duplicatePlaylist(id: string) {
    return request<{ playlist: Playlist }>(`/api/playlists/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    });
  },

  likePlaylist(id: string) {
    return request<{ likedPlaylists: string[]; likeCount: number }>(
      `/api/playlists/${encodeURIComponent(id)}/like`,
      { method: 'POST' }
    );
  },

  deletePlaylist(id: string) {
    return request<{ ok: boolean }>(`/api/playlists/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  submitArtistTrack(payload: {
    title: string;
    genre: string;
    audioUrl: string;
    licenseType: string;
    rightsHolder: string;
    moods?: string[];
    lrcContent?: string;
  }) {
    return request<{ track: Track; message: string }>('/api/artist/tracks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getMyArtistTracks() {
    return request<{ artist: Artist | null; tracks: Track[] }>('/api/artist/my-tracks');
  },

  searchUsers(q: string) {
    return request<{
      users: Array<{
        id: string;
        username: string;
        displayName: string;
        avatarId?: string | null;
        avatarUrl: string;
        isOnline: boolean;
        allowFriendRequests: string;
      }>;
    }>(`/api/users/search?q=${encodeURIComponent(q)}`);
  },

  sendFriendRequest(receiverId: string) {
    return request<{ request: FriendRequest }>('/api/friends/request', {
      method: 'POST',
      body: JSON.stringify({ receiverId }),
    });
  },

  respondFriendRequest(requestId: string, action: 'accept' | 'reject') {
    return request<{ request: FriendRequest }>('/api/friends/respond', {
      method: 'POST',
      body: JSON.stringify({ requestId, action }),
    });
  },

  markNotificationsRead(id?: string) {
    return request<{ ok: boolean }>('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
  },

  clearNotifications() {
    return request<{ ok: boolean }>('/api/notifications', { method: 'DELETE' });
  },

  createJamRoom(payload: {
    name: string;
    isPublic?: boolean;
    allowParticipantControls?: boolean;
    initialTrackId?: string;
    guestId?: string;
    guestName?: string;
  }) {
    return request<{ room: JamRoom }>('/api/jam/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  findJamRoomByCode(code: string) {
    return request<{ room: JamRoom }>(`/api/jam/rooms/by-code/${encodeURIComponent(code)}`);
  },

  inviteFriendToJam(roomId: string, friendId: string) {
    return request<{ ok: boolean }>(`/api/jam/rooms/${encodeURIComponent(roomId)}/invite`, {
      method: 'POST',
      body: JSON.stringify({ friendId }),
    });
  },

  recommendAi(payload: { mood?: string; query?: string; smartPlaylistType?: string }) {
    return request<RecommendationResult>('/api/ai/recommend', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateAiPlaylist(prompt: string) {
    return request<AiPlaylistResult>('/api/ai/playlist', {
      method: 'POST',
      body: JSON.stringify({ prompt }),
    });
  },

  submitReport(payload: {
    targetType: 'track' | 'jam_room' | 'jam_message' | 'user';
    targetId: string;
    reason: string;
  }) {
    return request<{ report: ModerationReport }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createShareLink(
    track: Pick<
      Track,
      'id' | 'youtubeVideoId' | 'title' | 'artistName' | 'albumTitle' | 'coverUrl' | 'durationSeconds' | 'genre' | 'industry'
    >,
    signal?: AbortSignal
  ) {
    return request<{
      link: {
        code: string;
        trackId: string;
        youtubeVideoId: string | null;
        title: string;
        artistName: string;
        albumTitle: string | null;
        coverUrl: string | null;
        durationSeconds: number;
        genre: string | null;
        industry: Track['industry'] | null;
        createdAt: string;
        openCount: number;
      };
      shortUrl: string;
      reused: boolean;
    }>('/api/share-links', {
      method: 'POST',
      signal,
      body: JSON.stringify({
        trackId: track.id,
        youtubeVideoId: track.youtubeVideoId ?? null,
        title: track.title,
        artistName: track.artistName,
        albumTitle: track.albumTitle ?? null,
        coverUrl: track.coverUrl ?? null,
        durationSeconds: Math.max(45, Math.min(2400, Math.round(track.durationSeconds || 210))),
        genre: track.genre ?? null,
        industry: track.industry ?? null,
      }),
    });
  },

  resolveShareLink(code: string, options: { preview?: boolean; signal?: AbortSignal } = {}) {
    const suffix = options.preview ? '?preview=1' : '';
    return request<{
      link: {
        code: string;
        trackId: string;
        youtubeVideoId: string | null;
        title: string;
        artistName: string;
        albumTitle: string | null;
        coverUrl: string | null;
        durationSeconds: number;
        genre: string | null;
        industry: Track['industry'] | null;
        createdAt: string;
        openCount: number;
      };
      track: Track;
      shortUrl: string;
    }>(`/api/share-links/${encodeURIComponent(code)}${suffix}`, { signal: options.signal });
  },

  fetchMySharedSongs(signal?: AbortSignal) {
    return request<{
      links: Array<{
        code: string;
        trackId: string;
        youtubeVideoId: string | null;
        title: string;
        artistName: string;
        albumTitle: string | null;
        coverUrl: string | null;
        durationSeconds: number;
        genre: string | null;
        industry: Track['industry'] | null;
        createdAt: string;
        openCount: number;
        shortUrl: string;
      }>;
    }>('/api/share-links/mine', { signal });
  },

  // Friends Activity & Management
  fetchFriendsActivity(signal?: AbortSignal) {
    return request<{ items: FriendActivityItem[]; serverTimeMs: number }>('/api/friends/activity', {
      cache: 'no-store',
      signal,
    });
  },

  updatePresence(payload: {
    trackId?: string | null;
    isPlaying: boolean;
    trackSnapshot?: Pick<
      Track,
      'id' | 'title' | 'artistName' | 'albumTitle' | 'coverUrl' | 'durationSeconds' | 'youtubeVideoId' | 'audioUrl'
    > | null;
  }) {
    return request<{ ok: boolean }>('/api/friends/presence', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  removeFriend(friendId: string) {
    return request<{ ok: boolean }>(`/api/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
    });
  },

  // Collaborative Playlists
  invitePlaylistCollaborator(
    playlistId: string,
    payload: { username?: string; userId?: string }
  ) {
    return request<{ playlist: Playlist; collaborator: PlaylistCollaborator }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/collaborators`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  removePlaylistCollaborator(playlistId: string, userId: string) {
    return request<{ playlist: Playlist }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/collaborators/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
  },

  createPlaylistInviteLink(playlistId: string, rotate = false) {
    return request<{ inviteCode: string; inviteUrl: string; playlist: Playlist }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/invite-link`,
      {
        method: 'POST',
        body: JSON.stringify({ rotate }),
      }
    );
  },

  revokePlaylistInviteLink(playlistId: string) {
    return request<{ ok: boolean; playlist: Playlist }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/invite-link`,
      { method: 'DELETE' }
    );
  },

  previewPlaylistInvite(code: string) {
    return request<{
      preview: {
        id: string;
        title: string;
        description: string;
        ownerName: string;
        trackCount: number;
        collaboratorCount: number;
        coverUrl: string;
      };
      alreadyMember: boolean;
    }>(`/api/playlists/invite/${encodeURIComponent(code)}`);
  },

  joinPlaylistByCode(code: string) {
    return request<{ playlist: Playlist; joined: boolean }>(
      `/api/playlists/join/${encodeURIComponent(code)}`,
      { method: 'POST' }
    );
  },

  updatePlaylistTracks(playlistId: string, trackIds: string[], baseRevision?: number) {
    return request<{ playlist: Playlist; conflictMerged: boolean }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/tracks`,
      {
        method: 'PUT',
        body: JSON.stringify({ trackIds, baseRevision }),
      }
    );
  },

  // Wrapped Listening Stats
  fetchWrappedStats(timeframe: StatsTimeframe = 'week', signal?: AbortSignal) {
    return request<{ stats: ListeningStatsSummary }>(
      `/api/stats/wrapped?timeframe=${encodeURIComponent(timeframe)}`,
      { cache: 'no-store', signal }
    );
  },

  // Lyrics Transliteration (English letters)
  transliterateLyrics(
    trackId: string,
    payload: {
      title?: string;
      artist?: string;
      lines?: Array<{ timeSeconds: number; text: string }>;
      preferAi?: boolean;
    } = {}
  ) {
    return request<{
      available: boolean;
      fromCache: boolean;
      source?: 'rules' | 'gemini' | 'passthrough';
      sourceScript?: string;
      lines?: TransliteratedLyricLine[];
      message?: string;
    }>(`/api/lyrics/${encodeURIComponent(trackId)}/transliterate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Web Push Notifications
  fetchVapidPublicKey() {
    return request<{ configured: boolean; publicKey: string | null }>('/api/push/vapid-public-key');
  },

  subscribePush(payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    deviceLabel?: string;
  }) {
    return request<{ ok: boolean; id: string }>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  unsubscribePush(endpoint?: string) {
    return request<{ ok: boolean }>('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify(endpoint ? { endpoint } : {}),
    });
  },

  // Song of the Day
  fetchSongOfTheDay(signal?: AbortSignal) {
    return request<{ songOfTheDay: SongOfTheDayRecord | null; fromCache?: boolean }>(
      '/api/song-of-the-day',
      { signal }
    );
  },

  // User Feedback
  submitFeedback(payload: {
    category: 'bug' | 'feature' | 'general';
    message: string;
    rating?: number | null;
  }) {
    return request<{ ok: boolean; feedback: UserFeedbackEntry }>('/api/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Friend Blend & Badges
  fetchFriendBlend(friendId: string, signal?: AbortSignal) {
    return request<{ blend: FriendBlend }>(
      `/api/friends/${encodeURIComponent(friendId)}/blend`,
      { signal }
    );
  },

  saveFriendBlend(friendId: string, payload?: { title?: string; isPublic?: boolean }) {
    return request<{ playlist: Playlist }>(
      `/api/friends/${encodeURIComponent(friendId)}/blend/save`,
      {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }
    );
  },

  fetchFriendBadges(friendId: string, signal?: AbortSignal) {
    return request<{
      hidden: boolean;
      streakDays: number;
      unlockedCount: number;
      badges: AchievementBadge[];
    }>(`/api/friends/${encodeURIComponent(friendId)}/badges`, { signal });
  },

  // YouTube / YT Music Playlist Import
  previewPlaylistImport(url: string) {
    return request<{ preview: ImportedPlaylistPreview }>('/api/playlists/import/preview', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  commitPlaylistImport(payload: {
    title: string;
    description?: string;
    isPublic?: boolean;
    tracks: Track[];
  }) {
    return request<{ playlist: Playlist; importedCount: number }>('/api/playlists/import/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Persistent Queue
  fetchUserQueue(signal?: AbortSignal) {
    return request<{ queue: Track[]; currentIndex: number; updatedAt: string }>('/api/queue', {
      cache: 'no-store',
      signal,
    });
  },

  saveUserQueue(queue: Track[], currentIndex: number) {
    return request<{ queue: Track[]; currentIndex: number; updatedAt: string }>('/api/queue', {
      method: 'PUT',
      body: JSON.stringify({ queue, currentIndex }),
    });
  },

  // Achievements & Streaks
  fetchAchievements(
    tz?: { timeZone?: string; tzOffsetMinutes?: number },
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (tz?.timeZone) qs.set('timeZone', tz.timeZone);
    if (typeof tz?.tzOffsetMinutes === 'number') {
      qs.set('tzOffsetMinutes', String(tz.tzOffsetMinutes));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ summary: AchievementsSummary; newlyUnlocked: AchievementBadge[] }>(
      `/api/achievements${suffix}`,
      { cache: 'no-store', signal }
    );
  },

  syncAchievements(tz?: { timeZone?: string; tzOffsetMinutes?: number }) {
    return request<{ summary: AchievementsSummary; newlyUnlocked: AchievementBadge[] }>(
      '/api/achievements/sync',
      {
        method: 'POST',
        body: JSON.stringify(tz ?? {}),
      }
    );
  },
};


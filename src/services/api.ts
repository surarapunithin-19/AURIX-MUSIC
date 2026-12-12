import type {
  AdminAuditLog,
  AiPlaylistResult,
  Album,
  Artist,
  FriendActivityItem,
  FriendRequest,
  HomeFeedResponse,
  IndustryFilter,
  JamRoom,
  ListeningHistoryEntry,
  ModerationReport,
  NotificationItem,
  Playlist,
  PlaylistCollaborator,
  RecommendationResult,
  SongOfTheDayRecord,
  Track,
  TrackLyrics,
  TransliteratedLyricLine,
  UserFeedbackEntry,
  UserPreferences,
  UserProfile,
  YouTubeQuotaStatusSummary,
} from '../types/aurix';
import type { ListeningStatsSummary, StatsTimeframe } from '../utils/listeningStats';
import {
  clearEmbeddedSessionToken,
  isRunningInIframe,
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
  isProduction: boolean;
  warning: string | null;
}

// Normal tabs & installed PWAs rely on HttpOnly 30-day session cookies (never localStorage).
// Inside an embedded iframe where third-party/sandboxed cookies may be blocked, we fall back
// to an expiring signed Bearer token stored in localStorage.
let authToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

if (typeof window !== 'undefined') {
  if (isRunningInIframe()) {
    const saved = loadEmbeddedSessionToken();
    authToken = saved?.token ?? null;
  } else {
    clearEmbeddedSessionToken();
  }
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

export function syncEmbeddedTokenExpiry(expiresAt: number): void {
  if (typeof window === 'undefined' || !isRunningInIframe()) return;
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

  if (!res.ok) {
    const obj = typeof data === 'object' && data ? (data as Record<string, unknown>) : {};
    const msg =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error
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
 * Verifies whether the HttpOnly session cookie stuck after login/register/password change.
 * - Normal browser/PWA tab: keeps cookie-only auth (no localStorage token).
 * - Embedded iframe with blocked cookies: persists the signed expiring Bearer token in localStorage.
 */
export async function configureSessionAfterAuth(
  token: string,
  expiresAt?: number
): Promise<void> {
  const effectiveExpiry = expiresAt ?? Date.now() + 1000 * 60 * 60 * 24 * 30;
  if (!isRunningInIframe()) {
    clearEmbeddedSessionToken();
    try {
      await aurixApi.fetchMe({ skipBearer: true });
      authToken = null;
      return;
    } catch (err) {
      // If cookie was not sent (e.g., cross-origin dev setup), keep token in memory only (never localStorage)
      if (err instanceof ApiError && err.status === 401) {
        authToken = token;
      } else {
        authToken = null;
      }
      return;
    }
  }

  // Inside an iframe: test if cookies work first; only fall back to localStorage Bearer if blocked
  try {
    await aurixApi.fetchMe({ skipBearer: true });
    clearEmbeddedSessionToken();
    authToken = null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      authToken = token;
      saveEmbeddedSessionToken(token, effectiveExpiry);
    } else {
      // Transient network error while probing — keep token available in embedded fallback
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
  tracks: Track[];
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
  adminClaimed: boolean;
  adminClaimEnabled?: boolean;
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

  fetchMe(options?: { skipBearer?: boolean }) {
    return request<{
      user: UserProfile;
      authMethod: 'cookie' | 'bearer';
      expiresAt: number;
    }>('/api/auth/me', {
      cache: 'no-store',
      skipBearer: options?.skipBearer,
      skipUnauthorizedHandler: true,
    });
  },

  async fetchCatalog(): Promise<CatalogPayload> {
    try {
      const data = await request<CatalogPayload>('/api/catalog', { cache: 'no-store' });
      if (!data || !Array.isArray(data.tracks)) {
        throw new Error('Invalid catalog payload received from server.');
      }
      try {
        // Cache only public catalog data offline, never user credentials/profile
        const { currentUser: _ignored, ...publicCatalog } = data;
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
            return parsed;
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
    website?: string;
  }) {
    return request<{ token: string; expiresAt?: number; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { identifier: string; password: string }) {
    return request<{ token: string; expiresAt?: number; user: UserProfile }>('/api/auth/login', {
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
      tracks: Track[];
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

  fetchHomeFeed(
    params: {
      industry?: IndustryFilter;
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

  toggleFollowArtist(artistId: string) {
    return request<{ follows: string[]; following: boolean; followerCount: number }>(
      `/api/artists/${encodeURIComponent(artistId)}/follow`,
      { method: 'POST' }
    );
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

  claimAdmin(passcode: string) {
    return request<{ user: UserProfile }>('/api/admin/claim', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
  },

  fetchAdminOverview() {
    return request<{
      stats: {
        totalUsers: number;
        activeUsers: number;
        totalTracks: number;
        pendingTracks: number;
        totalArtists: number;
        totalAlbums: number;
        totalPlaylists: number;
        activeJamRooms: number;
        openReports: number;
        totalPlays: number;
      };
      users: UserProfile[];
      tracks: Track[];
      reports: ModerationReport[];
      jamRooms: JamRoom[];
      auditLogs: AdminAuditLog[];
      youtubeConfigured?: boolean;
      youtubeStatus?: {
        configured: boolean;
        ok: boolean | null;
        status?: number;
        reason?: string;
        message?: string;
      };
      youtubeQuota?: YouTubeQuotaStatusSummary;
      supabaseConfigured?: boolean;
      persistenceStatus?: PersistenceStatusInfo;
    }>('/api/admin/overview');
  },

  adminSetTrackStatus(trackId: string, status: 'approved' | 'rejected' | 'pending') {
    return request<{ track: Track }>(`/api/admin/tracks/${encodeURIComponent(trackId)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
  },

  adminSuspendUser(userId: string, suspend: boolean) {
    return request<{ user: UserProfile }>(`/api/admin/users/${encodeURIComponent(userId)}/suspend`, {
      method: 'POST',
      body: JSON.stringify({ suspend }),
    });
  },

  adminResetUserPassword(userId: string, newPassword: string) {
    return request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    });
  },

  adminResolveReport(reportId: string, status: 'resolved' | 'dismissed') {
    return request<{ report: ModerationReport }>(
      `/api/admin/reports/${encodeURIComponent(reportId)}/resolve`,
      { method: 'POST', body: JSON.stringify({ status }) }
    );
  },

  adminCloseJamRoom(roomId: string) {
    return request<{ ok: boolean }>(`/api/admin/jam/${encodeURIComponent(roomId)}/close`, {
      method: 'POST',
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
};


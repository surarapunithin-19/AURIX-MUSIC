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
  RecommendationResult,
  Track,
  TrackLyrics,
  UserPreferences,
  UserProfile,
} from '../types/aurix';
import { resolveApiUrl } from '../utils/endpoints';

// Auth bearer token stays strictly in JS memory (never persisted to localStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

const OFFLINE_CATALOG_KEY = 'aurix_offline_catalog_v1';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const url = resolveApiUrl(path, import.meta.env.VITE_API_BASE_URL);
  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    const msg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: string }).error)
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export interface FriendSummary {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isOnline: boolean;
  currentTrackId?: string | null;
}

export interface YouTubeApiError {
  status?: number;
  reason?: string;
  message: string;
}

export interface CatalogPayload {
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
  inviteCodeRequired?: boolean;
  supabaseConfigured?: boolean;
  youtubeConfigured?: boolean;
}

export const aurixApi = {
  async fetchCatalog(): Promise<CatalogPayload> {
    try {
      const data = await request<CatalogPayload>('/api/catalog');
      try {
        localStorage.setItem(OFFLINE_CATALOG_KEY, JSON.stringify(data));
      } catch {
        // Ignore storage quota errors
      }
      return data;
    } catch (err) {
      try {
        const cached = localStorage.getItem(OFFLINE_CATALOG_KEY);
        if (cached) return JSON.parse(cached) as CatalogPayload;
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
    accountType?: 'listener' | 'artist';
    inviteCode?: string;
  }) {
    return request<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }) {
    return request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  logout() {
    return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  updateProfile(payload: {
    displayName?: string;
    bio?: string;
    favouriteGenres?: string[];
    preferences?: Partial<UserPreferences>;
  }) {
    return request<{ user: UserProfile }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteAccount() {
    return request<{ ok: boolean }>('/api/account', { method: 'DELETE' });
  },

  searchExternalTracks(query: string, signal?: AbortSignal) {
    return request<{
      tracks: Track[];
      youtubeConfigured?: boolean;
      source?: string;
      youtubeError?: YouTubeApiError | null;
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
      youtubeError?: YouTubeApiError | null;
    }>(`/api/search/global?q=${encodeURIComponent(query)}`, { signal });
  },

  fetchAlbumTracks(albumId: string, signal?: AbortSignal) {
    return request<{ tracks: Track[] }>(
      `/api/albums/${encodeURIComponent(albumId)}/tracks`,
      { signal }
    );
  },

  fetchRegionalIndia(
    params: { tag?: string; language?: string; limit?: number } = {},
    signal?: AbortSignal
  ) {
    const qs = new URLSearchParams();
    if (params.tag) qs.set('tag', params.tag);
    if (params.language) qs.set('language', params.language);
    if (params.limit) qs.set('limit', String(params.limit));
    return request<{
      tracks: Track[];
      tag: string;
      language: string;
      tags: Array<{ id: string; label: string }>;
      languages: Array<{ id: string; label: string }>;
      youtubeConfigured: boolean;
      youtubeError?: YouTubeApiError | null;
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
      youtubeError?: YouTubeApiError | null;
      query: string;
      region: string;
    }>(`/api/artists/world?${qs.toString()}`, { signal });
  },

  fetchArtistTracks(artistId: string, signal?: AbortSignal, artistName?: string) {
    const qs = artistName ? `?name=${encodeURIComponent(artistName)}` : '';
    return request<{ tracks: Track[]; youtubeError?: YouTubeApiError | null }>(
      `/api/artists/${encodeURIComponent(artistId)}/tracks${qs}`,
      { signal }
    );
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
      youtubeError?: YouTubeApiError | null;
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

  recordPlay(trackId: string, progressSeconds = 0, skipped = false) {
    return request<{ ok: boolean }>(`/api/tracks/${encodeURIComponent(trackId)}/play`, {
      method: 'POST',
      body: JSON.stringify({ progressSeconds, skipped }),
    });
  },

  toggleFavourite(trackId: string) {
    return request<{ favourites: string[]; liked: boolean }>('/api/favourites/toggle', {
      method: 'POST',
      body: JSON.stringify({ trackId }),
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
      supabaseConfigured?: boolean;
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
};

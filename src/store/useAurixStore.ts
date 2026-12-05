import { create } from 'zustand';
import { aurixApi, setAuthToken, type FriendSummary } from '../services/api';
import { jamSyncService } from '../services/jamSyncService';
import type {
  Album,
  Artist,
  FriendRequest,
  JamRoom,
  ListeningHistoryEntry,
  NavSection,
  NotificationItem,
  Playlist,
  Track,
  UserProfile,
} from '../types/aurix';

interface ToastMessage {
  id: string;
  text: string;
  kind?: 'neutral' | 'error';
}

interface AurixStore {
  activeNav: NavSection;
  selectedArtistId: string | null;
  selectedPlaylistId: string | null;
  authModalOpen: boolean;
  loading: boolean;
  error: string | null;

  user: UserProfile | null;
  guestId: string;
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
  adminClaimEnabled: boolean;
  inviteCodeRequired: boolean;
  supabaseConfigured: boolean;
  youtubeConfigured: boolean;
  recentSearches: string[];
  toasts: ToastMessage[];

  setNav: (nav: NavSection) => void;
  openArtist: (artistId: string, artistRecord?: Artist) => void;
  openPlaylist: (playlistId: string) => void;
  setAuthModalOpen: (open: boolean) => void;
  pushToast: (text: string, kind?: 'neutral' | 'error') => void;
  dismissToast: (id: string) => void;
  addRecentSearch: (term: string) => void;

  bootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    accountType?: 'listener' | 'artist';
    inviteCode?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: UserProfile | null) => void;

  toggleFavourite: (trackId: string) => Promise<void>;
  toggleFollowArtist: (artistId: string) => Promise<void>;
  createPlaylist: (payload: {
    title: string;
    description?: string;
    isPublic?: boolean;
    isCollaborative?: boolean;
    trackIds?: string[];
  }) => Promise<Playlist | null>;
  updatePlaylist: (
    id: string,
    payload: {
      title?: string;
      description?: string;
      isPublic?: boolean;
      isCollaborative?: boolean;
      trackIds?: string[];
    }
  ) => Promise<void>;
  duplicatePlaylist: (id: string) => Promise<void>;
  likePlaylist: (id: string) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
}

const RECENT_SEARCH_KEY = 'aurix_recent_searches_v1';
const OFFLINE_CATALOG_KEY = 'aurix_offline_catalog_v1';

function loadCachedCatalog() {
  try {
    const raw = localStorage.getItem(OFFLINE_CATALOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    if (raw) return JSON.parse(raw) as string[];
  } catch {
    // Ignore
  }
  return ['Anirudh Ravichander', 'A.R. Rahman', 'Arijit Singh', 'Monsoon Raga'];
}

const initialCache = typeof window !== 'undefined' ? loadCachedCatalog() : null;

export const useAurixStore = create<AurixStore>((set, get) => ({
  activeNav: 'home',
  selectedArtistId: null,
  selectedPlaylistId: null,
  authModalOpen: false,
  loading: !initialCache,
  error: null,

  user: null,
  guestId: `guest-${Math.random().toString(36).slice(2, 8)}`,
  tracks: initialCache?.tracks ?? [],
  albums: initialCache?.albums ?? [],
  artists: initialCache?.artists ?? [],
  playlists: initialCache?.playlists ?? [],
  jamRooms: initialCache?.jamRooms ?? [],
  friends: initialCache?.friends ?? [],
  favourites: initialCache?.favourites ?? [],
  likedPlaylists: initialCache?.likedPlaylists ?? [],
  follows: initialCache?.follows ?? [],
  listeningHistory: initialCache?.listeningHistory ?? [],
  notifications: initialCache?.notifications ?? [],
  friendRequests: initialCache?.friendRequests ?? [],
  adminClaimed: Boolean(initialCache?.adminClaimed),
  adminClaimEnabled: initialCache?.adminClaimEnabled !== false,
  inviteCodeRequired: Boolean(initialCache?.inviteCodeRequired),
  supabaseConfigured: Boolean(initialCache?.supabaseConfigured),
  youtubeConfigured: Boolean(initialCache?.youtubeConfigured),
  recentSearches: loadRecentSearches(),
  toasts: [],

  setNav: (nav) => set({ activeNav: nav }),

  openArtist: (artistId, artistRecord) =>
    set((s) => ({
      activeNav: 'artists',
      selectedArtistId: artistId,
      artists:
        artistRecord && !s.artists.some((a) => a.id === artistRecord.id)
          ? [...s.artists, artistRecord]
          : s.artists,
    })),

  openPlaylist: (playlistId) => set({ activeNav: 'playlists', selectedPlaylistId: playlistId }),

  setAuthModalOpen: (open) => set({ authModalOpen: open }),

  pushToast: (text, kind = 'neutral') => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, kind }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3600);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  addRecentSearch: (term) => {
    const clean = term.trim();
    if (!clean) return;
    set((s) => {
      const next = [clean, ...s.recentSearches.filter((r) => r.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
      try {
        localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return { recentSearches: next };
    });
  },

  bootstrap: async () => {
    const hasTracks = get().tracks.length > 0;
    if (!hasTracks) {
      set({ loading: true, error: null });
    } else {
      set({ error: null });
    }
    try {
      const data = await aurixApi.fetchCatalog();
      set({
        tracks: data.tracks,
        albums: data.albums,
        artists: data.artists,
        playlists: data.playlists,
        jamRooms: data.jamRooms,
        friends: data.friends,
        favourites: data.favourites,
        likedPlaylists: data.likedPlaylists,
        follows: data.follows,
        listeningHistory: data.listeningHistory,
        notifications: data.notifications,
        friendRequests: data.friendRequests,
        adminClaimed: data.adminClaimed,
        adminClaimEnabled: data.adminClaimEnabled !== false,
        inviteCodeRequired: Boolean(data.inviteCodeRequired),
        supabaseConfigured: Boolean(data.supabaseConfigured),
        youtubeConfigured: Boolean(data.youtubeConfigured),
        loading: false,
      });
      jamSyncService.setTrackLookup((trackId) => get().tracks.find((t) => t.id === trackId));
    } catch (err) {
      set({
        loading: false,
        error: hasTracks
          ? null
          : err instanceof Error
            ? err.message
            : 'Unable to load AURIX catalog.',
      });
    }
  },

  login: async (email, password) => {
    const res = await aurixApi.login({ email, password });
    setAuthToken(res.token);
    set({ user: res.user, authModalOpen: false });
    await get().bootstrap();
    get().pushToast(`Signed in as ${res.user.displayName}`);
  },

  register: async (payload) => {
    const res = await aurixApi.register(payload);
    setAuthToken(res.token);
    set({ user: res.user, authModalOpen: false });
    await get().bootstrap();
    get().pushToast(`Welcome to AURIX, ${res.user.displayName}`);
  },

  logout: async () => {
    try {
      await aurixApi.logout();
    } catch {
      // Clear local session regardless
    }
    setAuthToken(null);
    set({
      user: null,
      favourites: [],
      follows: [],
      listeningHistory: [],
      notifications: [],
      friendRequests: [],
    });
    await get().bootstrap();
    get().pushToast('Signed out');
  },

  setUser: (user) => set({ user }),

  toggleFavourite: async (trackId) => {
    if (!get().user) {
      set({ authModalOpen: true });
      get().pushToast('Sign in to save tracks to your library');
      return;
    }
    try {
      const res = await aurixApi.toggleFavourite(trackId);
      set({ favourites: res.favourites });
      get().pushToast(res.liked ? 'Added to Liked Tracks' : 'Removed from Liked Tracks');
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : 'Could not update favourites', 'error');
    }
  },

  toggleFollowArtist: async (artistId) => {
    if (!get().user) {
      set({ authModalOpen: true });
      get().pushToast('Sign in to follow artists');
      return;
    }
    try {
      const res = await aurixApi.toggleFollowArtist(artistId);
      set((s) => ({
        follows: res.follows,
        artists: s.artists.map((a) =>
          a.id === artistId ? { ...a, followerCount: res.followerCount } : a
        ),
      }));
      get().pushToast(res.following ? 'Following artist' : 'Unfollowed artist');
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  },

  createPlaylist: async (payload) => {
    if (!get().user) {
      set({ authModalOpen: true });
      get().pushToast('Sign in to create playlists');
      return null;
    }
    const res = await aurixApi.createPlaylist(payload);
    set((s) => ({
      playlists: [res.playlist, ...s.playlists],
      selectedPlaylistId: res.playlist.id,
    }));
    get().pushToast(`Created "${res.playlist.title}"`);
    return res.playlist;
  },

  updatePlaylist: async (id, payload) => {
    const res = await aurixApi.updatePlaylist(id, payload);
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === id ? res.playlist : p)),
    }));
  },

  duplicatePlaylist: async (id) => {
    if (!get().user) {
      set({ authModalOpen: true });
      return;
    }
    const res = await aurixApi.duplicatePlaylist(id);
    set((s) => ({
      playlists: [res.playlist, ...s.playlists],
      selectedPlaylistId: res.playlist.id,
    }));
    get().pushToast(`Duplicated "${res.playlist.title}"`);
  },

  likePlaylist: async (id) => {
    if (!get().user) {
      set({ authModalOpen: true });
      return;
    }
    const res = await aurixApi.likePlaylist(id);
    set((s) => ({
      likedPlaylists: res.likedPlaylists,
      playlists: s.playlists.map((p) => (p.id === id ? { ...p, likeCount: res.likeCount } : p)),
    }));
  },

  deletePlaylist: async (id) => {
    await aurixApi.deletePlaylist(id);
    set((s) => ({
      playlists: s.playlists.filter((p) => p.id !== id),
      selectedPlaylistId: s.selectedPlaylistId === id ? null : s.selectedPlaylistId,
    }));
    get().pushToast('Playlist deleted');
  },
}));

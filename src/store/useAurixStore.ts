import { create } from 'zustand';
import {
  ApiError,
  aurixApi,
  configureSessionAfterAuth,
  setAuthToken,
  setUnauthorizedHandler,
  syncEmbeddedTokenExpiry,
  type FriendSummary,
  type PersistenceStatusInfo,
} from '../services/api';
import { shouldClearSessionOnStatus } from '../utils/embeddedSession';
import { clearAllUserLocalCaches } from '../utils/userCacheCleanup';
import { jamSyncService } from '../services/jamSyncService';
import type {
  Album,
  Artist,
  ConsolePanelDescriptor,
  FriendActivityItem,
  FriendRequest,
  HomeFeedResponse,
  IndustryFilter,
  JamRoom,
  ListeningHistoryEntry,
  NavSection,
  NotificationItem,
  Playlist,
  PublicAnnouncement,
  PublicMaintenanceState,
  PublicSignupPolicy,
  SongOfTheDayRecord,
  Track,
  UserProfile,
} from '../types/aurix';
import { isPlayableYouTubeTrack, isResolvableCatalogTrack } from '../utils/audioSync';
import { loadKeepScreenOnPref, saveKeepScreenOnPref } from '../utils/wakeLock';
import { matchesNotInterested } from '../utils/industryTrending';
import {
  buildTasteProfile,
  GUEST_HISTORY_STORAGE_KEY,
  LAST_PLAYED_STORAGE_KEY,
  loadGuestHistory,
  loadNotInterestedLocal,
  loadSavedTastePrefs,
  REDUCE_EFFECTS_STORAGE_KEY,
  saveGuestHistory,
  saveNotInterestedLocal,
  saveTastePrefsLocal,
  TRENDING_INDUSTRY_STORAGE_KEY,
} from '../utils/tasteEngine';

export interface ToastAction {
  label: string;
  href?: string;
  external?: boolean;
  onClick?: () => void;
  variant?: 'primary' | 'secondary';
  testId?: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  kind?: 'neutral' | 'error';
  action?: ToastAction;
  actions?: ToastAction[];
}

const toastTimers = new Map<string, number>();

export interface TastePrefsState {
  preferredArtists: string[];
  onboardingCompleted: boolean;
}

export type ActiveTrackSheet =
  | { kind: 'song-menu'; track: Track }
  | { kind: 'share-song'; track: Track; lyricLines?: string[] }
  | { kind: 'share-lyrics'; track: Track }
  | { kind: 'credits'; track: Track }
  | { kind: 'playlist-picker'; track: Track };

interface AurixStore {
  activeNav: NavSection;
  selectedArtistId: string | null;
  selectedPlaylistId: string | null;
  authModalOpen: boolean;
  loading: boolean;
  error: string | null;

  authStatus: 'checking' | 'authenticated' | 'guest';
  user: UserProfile | null;
  guestId: string;
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  jamRooms: JamRoom[];
  friends: FriendSummary[];
  friendsActivity: FriendActivityItem[];
  songOfTheDay: SongOfTheDayRecord | null;
  keepScreenOn: boolean;
  favourites: string[];
  libraryTrackIds: string[];
  likedPlaylists: string[];
  follows: string[];
  listeningHistory: ListeningHistoryEntry[];
  guestHistory: ListeningHistoryEntry[];
  homeFeed: HomeFeedResponse | null;
  homeFeedLoading: boolean;
  trendingIndustry: IndustryFilter;
  tastePrefs: TastePrefsState;
  notInterestedTrackIds: string[];
  notInterestedArtists: string[];
  reduceEffects: boolean;
  activeSheet: ActiveTrackSheet | null;

  notifications: NotificationItem[];
  friendRequests: FriendRequest[];
  consolePanel: ConsolePanelDescriptor | null;
  consoleOpen: boolean;
  featuredPicks: Track[];
  announcement: PublicAnnouncement | null;
  maintenance: PublicMaintenanceState | null;
  signupPolicy: PublicSignupPolicy;
  supabaseConfigured: boolean;
  persistenceStatus: PersistenceStatusInfo | null;
  youtubeConfigured: boolean;
  recentSearches: string[];
  toasts: ToastMessage[];
  isSearchInputFocused: boolean;

  setNav: (nav: NavSection) => void;
  openConsolePanel: () => void;
  closeConsolePanel: () => void;
  setSearchInputFocused: (focused: boolean) => void;
  openArtist: (artistId: string, artistRecord?: Artist) => void;
  openPlaylist: (playlistId: string) => void;
  setAuthModalOpen: (open: boolean) => void;
  pushToast: (
    text: string,
    kind?: 'neutral' | 'error',
    options?: {
      action?: ToastAction;
      actions?: ToastAction[];
      durationMs?: number;
      replaceId?: string;
    }
  ) => void;
  dismissToast: (id: string) => void;
  addRecentSearch: (term: string) => void;
  setReduceEffects: (enabled: boolean) => void;
  setTrendingIndustry: (industry: IndustryFilter) => void;
  openSongMenu: (track: Track) => void;
  openShareSong: (track: Track, lyricLines?: string[]) => void;
  openShareLyrics: (track: Track) => void;
  openTrackCredits: (track: Track) => void;
  openPlaylistPicker: (track: Track) => void;
  closeActiveSheet: () => void;
  toggleLibraryTrack: (track: Track) => boolean;

  bootstrap: () => Promise<void>;
  fetchHomeFeed: (force?: boolean, industryOverride?: IndustryFilter) => Promise<void>;
  saveTastePreferences: (payload: {
    preferredArtists: string[];
    skip?: boolean;
  }) => Promise<void>;
  markNotInterested: (payload: {
    kind: 'track' | 'artist';
    track: Track;
  }) => Promise<void>;
  recordListeningEvent: (entry: ListeningHistoryEntry) => void;
  clearListeningHistory: () => Promise<void>;

  login: (identifier: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    username: string;
    displayName: string;
    password: string;
    confirmPassword?: string;
    accountType?: 'listener' | 'artist';
    inviteCode?: string;
    website?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  clearExpiredSession: () => void;
  setUser: (user: UserProfile | null) => void;

  toggleFavourite: (trackId: string, trackSnapshot?: Track) => Promise<void>;
  toggleFollowArtist: (artistId: string) => Promise<void>;
  mergeCatalogTracks: (newTracks: Track[]) => void;
  createPlaylist: (payload: {
    title: string;
    description?: string;
    isPublic?: boolean;
    isCollaborative?: boolean;
    coverUrl?: string;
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
  applySyncedPlaylist: (playlist: Playlist) => void;
  setFriendsActivity: (items: FriendActivityItem[]) => void;
  refreshFriendsActivity: () => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
  fetchSongOfTheDay: () => Promise<void>;
  setKeepScreenOn: (enabled: boolean) => void;
}

const RECENT_SEARCH_KEY = 'aurix_recent_searches_v1';
const OFFLINE_CATALOG_KEY = 'aurix_offline_catalog_v1';
const LIBRARY_TRACKS_STORAGE_KEY = 'aurix_library_tracks_v1';
const BANNED_DEMO_TERMS = new Set([
  'monsoon raga',
  'kaito sorel',
  'elena vance',
  'sora lin',
  'shyam velvet',
  'diljit dosanjh',
  'sushin shyam',
]);
const VALID_INDUSTRIES = new Set<IndustryFilter>([
  'all',
  'tollywood',
  'bollywood',
  'kollywood',
  'sandalwood',
]);

function loadSavedTrendingIndustry(): IndustryFilter {
  if (typeof window === 'undefined') return 'all';
  try {
    const val = window.localStorage.getItem(TRENDING_INDUSTRY_STORAGE_KEY) as IndustryFilter | null;
    if (val && VALID_INDUSTRIES.has(val)) return val;
  } catch {
    // Ignore storage errors
  }
  return 'all';
}

function loadCachedCatalog() {
  try {
    const raw = localStorage.getItem(OFFLINE_CATALOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tracks)) {
        const cleanTracks = parsed.tracks.filter((t: Track) => isPlayableYouTubeTrack(t));
        const cleanIds = new Set(cleanTracks.map((t: Track) => t.id));
        return {
          ...parsed,
          tracks: cleanTracks,
          playlists: Array.isArray(parsed.playlists)
            ? parsed.playlists.map((p: Playlist) => ({
                ...p,
                trackIds: Array.isArray(p.trackIds)
                  ? p.trackIds.filter((id) => cleanIds.has(id))
                  : [],
              }))
            : [],
        };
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
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const filtered = parsed
          .map(String)
          .filter((term) => !BANNED_DEMO_TERMS.has(term.trim().toLowerCase()));
        if (filtered.length > 0) return filtered;
      }
    }
  } catch {
    // Ignore
  }
  return ['Anirudh Ravichander', 'A.R. Rahman', 'Arijit Singh', 'Shreya Ghoshal'];
}

function loadReduceEffects(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const val = window.localStorage.getItem(REDUCE_EFFECTS_STORAGE_KEY) === 'true';
    document.documentElement.dataset.reduceEffects = val ? 'true' : 'false';
    return val;
  } catch {
    return false;
  }
}

function loadSavedLibraryTrackIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LIBRARY_TRACKS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.map(String).filter(Boolean))).slice(0, 500);
      }
    }
  } catch {
    // Ignore
  }
  return [];
}

const initialCache = typeof window !== 'undefined' ? loadCachedCatalog() : null;
const initialGuestHistory =
  typeof window !== 'undefined'
    ? loadGuestHistory().filter((h) => !h.trackSnapshot || isPlayableYouTubeTrack(h.trackSnapshot))
    : [];
const initialTastePrefs =
  typeof window !== 'undefined'
    ? loadSavedTastePrefs()
    : { preferredArtists: [], onboardingCompleted: false };
const initialNotInterested =
  typeof window !== 'undefined' ? loadNotInterestedLocal() : { trackIds: [], artists: [] };
const initialTrendingIndustry = loadSavedTrendingIndustry();
const initialReduceEffects = typeof window !== 'undefined' ? loadReduceEffects() : false;
const initialLibraryTrackIds = typeof window !== 'undefined' ? loadSavedLibraryTrackIds() : [];

let homeFeedInFlight: Promise<void> | null = null;

export const useAurixStore = create<AurixStore>((set, get) => ({
  activeNav: 'home',
  selectedArtistId: null,
  selectedPlaylistId: null,
  authModalOpen: false,
  loading: !initialCache,
  error: null,

  authStatus: 'checking',
  user: null,
  guestId: `guest-${Math.random().toString(36).slice(2, 8)}`,
  tracks: initialCache?.tracks ?? [],
  albums: initialCache?.albums ?? [],
  artists: initialCache?.artists ?? [],
  playlists: initialCache?.playlists ?? [],
  jamRooms: initialCache?.jamRooms ?? [],
  friends: initialCache?.friends ?? [],
  friendsActivity: [],
  songOfTheDay: null,
  keepScreenOn: typeof window !== 'undefined' ? loadKeepScreenOnPref() : false,
  favourites: initialCache?.favourites ?? [],
  libraryTrackIds: initialLibraryTrackIds,
  likedPlaylists: initialCache?.likedPlaylists ?? [],
  follows: initialCache?.follows ?? [],
  listeningHistory: initialCache?.listeningHistory ?? [],
  guestHistory: initialGuestHistory,
  homeFeed: null,
  homeFeedLoading: false,
  trendingIndustry: initialTrendingIndustry,
  tastePrefs: initialTastePrefs,
  notInterestedTrackIds: initialNotInterested.trackIds,
  notInterestedArtists: initialNotInterested.artists,
  reduceEffects: initialReduceEffects,
  activeSheet: null,

  notifications: initialCache?.notifications ?? [],
  friendRequests: initialCache?.friendRequests ?? [],
  consolePanel: null,
  consoleOpen: false,
  featuredPicks: Array.isArray(initialCache?.featuredPicks) ? initialCache.featuredPicks : [],
  announcement: initialCache?.announcement ?? null,
  maintenance: initialCache?.maintenance ?? null,
  signupPolicy: initialCache?.signupPolicy ?? { allowSignups: true, requireInviteCode: false },
  supabaseConfigured: Boolean(initialCache?.supabaseConfigured),
  persistenceStatus: initialCache?.persistenceStatus ?? null,
  youtubeConfigured: Boolean(initialCache?.youtubeConfigured),
  recentSearches: loadRecentSearches(),
  toasts: [],
  isSearchInputFocused: false,

  setNav: (nav) => set({ activeNav: nav, consoleOpen: false, isSearchInputFocused: false }),

  openConsolePanel: () =>
    set((s) => (s.consolePanel ? { consoleOpen: true, isSearchInputFocused: false } : s)),

  closeConsolePanel: () => set({ consoleOpen: false }),

  setSearchInputFocused: (focused) => set({ isSearchInputFocused: focused }),

  openArtist: (artistId, artistRecord) =>
    set((s) => ({
      activeNav: 'artists',
      selectedArtistId: artistId,
      isSearchInputFocused: false,
      artists:
        artistRecord && !s.artists.some((a) => a.id === artistRecord.id)
          ? [...s.artists, artistRecord]
          : s.artists,
    })),

  openPlaylist: (playlistId) =>
    set({ activeNav: 'playlists', selectedPlaylistId: playlistId, isSearchInputFocused: false }),

  setAuthModalOpen: (open) => set({ authModalOpen: open }),

  pushToast: (text, kind = 'neutral', options) => {
    const id =
      options?.replaceId?.trim() ||
      `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const action = options?.action;
    const actions = options?.actions;
    const hasActions = Boolean(action || (actions && actions.length > 0));
    const durationMs =
      options?.durationMs !== undefined ? options.durationMs : hasActions ? 8500 : 3600;

    const existingTimer = toastTimers.get(id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      toastTimers.delete(id);
    }

    set((s) => {
      const withoutSame = s.toasts.filter((t) => t.id !== id);
      return {
        toasts: [...withoutSame.slice(-2), { id, text, kind, action, actions }],
      };
    });

    if (durationMs > 0) {
      const timerId = window.setTimeout(() => {
        toastTimers.delete(id);
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, durationMs);
      toastTimers.set(id, timerId);
    }
  },

  dismissToast: (id) => {
    const existingTimer = toastTimers.get(id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  addRecentSearch: (term) => {
    const clean = term.trim();
    if (!clean || BANNED_DEMO_TERMS.has(clean.toLowerCase())) return;
    set((s) => {
      const next = [
        clean,
        ...s.recentSearches.filter((r) => r.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, 8);
      try {
        localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      return { recentSearches: next };
    });
  },

  setReduceEffects: (enabled) => {
    set({ reduceEffects: enabled });
    if (typeof window !== 'undefined') {
      document.documentElement.dataset.reduceEffects = enabled ? 'true' : 'false';
      try {
        window.localStorage.setItem(REDUCE_EFFECTS_STORAGE_KEY, enabled ? 'true' : 'false');
      } catch {
        // Ignore
      }
    }
  },

  setTrendingIndustry: (industry) => {
    const clean: IndustryFilter = VALID_INDUSTRIES.has(industry) ? industry : 'all';
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TRENDING_INDUSTRY_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
    }
    set({ trendingIndustry: clean });
    void get().fetchHomeFeed(true, clean);
  },

  openSongMenu: (track) => {
    get().mergeCatalogTracks([track]);
    set({ activeSheet: { kind: 'song-menu', track } });
  },

  openShareSong: (track, lyricLines) => {
    get().mergeCatalogTracks([track]);
    set({ activeSheet: { kind: 'share-song', track, lyricLines } });
  },

  openShareLyrics: (track) => {
    get().mergeCatalogTracks([track]);
    set({ activeSheet: { kind: 'share-lyrics', track } });
  },

  openTrackCredits: (track) => {
    get().mergeCatalogTracks([track]);
    set({ activeSheet: { kind: 'credits', track } });
  },

  openPlaylistPicker: (track) => {
    get().mergeCatalogTracks([track]);
    set({ activeSheet: { kind: 'playlist-picker', track } });
  },

  closeActiveSheet: () => set({ activeSheet: null }),

  toggleLibraryTrack: (track) => {
    get().mergeCatalogTracks([track]);
    const current = get().libraryTrackIds;
    const exists = current.includes(track.id);
    const next = exists ? current.filter((id) => id !== track.id) : [track.id, ...current].slice(0, 500);
    set({ libraryTrackIds: next });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(LIBRARY_TRACKS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
    }
    get().pushToast(exists ? 'Removed from Library' : 'Added to Library');
    return !exists;
  },

  bootstrap: async () => {
    const hasTracks = get().tracks.length > 0;
    if (!hasTracks) {
      set({ loading: true, error: null });
    } else {
      set({ error: null });
    }

    // Step 1: Always verify active session via GET /api/auth/me before showing Sign In.
    // Never log out on network errors, sleeping servers, or 5xx responses — ONLY on a genuine HTTP 401.
    let restoredUser: UserProfile | null | undefined = undefined;
    let restoredPanel: ConsolePanelDescriptor | null | undefined = undefined;
    const retryDelaysMs = [500, 1200];
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
      try {
        const me = await aurixApi.fetchMe();
        restoredUser = me.user;
        restoredPanel = me.panel ?? null;
        if (me.expiresAt) {
          syncEmbeddedTokenExpiry(me.expiresAt);
        }
        set({
          user: me.user,
          authStatus: 'authenticated',
          consolePanel: restoredPanel,
        });
        break;
      } catch (err) {
        if (err instanceof ApiError && shouldClearSessionOnStatus(err.status)) {
          setAuthToken(null);
          void clearAllUserLocalCaches();
          restoredUser = null;
          restoredPanel = null;
          set({
            user: null,
            authStatus: 'guest',
            consolePanel: null,
            consoleOpen: false,
          });
          break;
        }
        // Network error or 5xx (e.g., Render server waking up): quietly retry, never clear session/token
        if (attempt < retryDelaysMs.length) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        } else {
          set((state) => ({
            authStatus: state.user ? 'authenticated' : 'guest',
          }));
        }
      }
    }

    try {
      const data = await aurixApi.fetchCatalog();
      const validTracks = Array.isArray(data.tracks)
        ? data.tracks.filter((t) => isPlayableYouTubeTrack(t))
        : [];
      set((state) => {
        const nextUser =
          restoredUser !== undefined
            ? restoredUser
            : data.currentUser !== undefined && data.currentUser !== null
              ? data.currentUser
              : state.user;
        const nextAuthStatus = nextUser
          ? 'authenticated'
          : state.authStatus === 'checking'
            ? 'guest'
            : state.authStatus;
        const nextTastePrefs: TastePrefsState = nextUser
          ? {
              preferredArtists: nextUser.preferredArtists ?? state.tastePrefs.preferredArtists,
              onboardingCompleted: Boolean(
                nextUser.tasteOnboardingCompleted || state.tastePrefs.onboardingCompleted
              ),
            }
          : state.tastePrefs;
        const nextNotTracks = nextUser?.notInterestedTrackIds ?? state.notInterestedTrackIds;
        const nextNotArtists = nextUser?.notInterestedArtists ?? state.notInterestedArtists;
        const dedupeById = <T extends { id: string }>(items: T[]): T[] => {
          const seen = new Set<string>();
          return items.filter((item) => {
            if (!item?.id || seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          });
        };
        const nextPanel =
          nextUser
            ? (restoredPanel !== undefined ? restoredPanel : (data.panel ?? state.consolePanel ?? null))
            : null;
        const nextFeatured = Array.isArray(data.featuredPicks)
          ? dedupeById(data.featuredPicks.filter((t) => isResolvableCatalogTrack(t)))
          : [];
        return {
          authStatus: nextAuthStatus,
          user: nextUser,
          consolePanel: nextPanel,
          consoleOpen: nextPanel ? state.consoleOpen : false,
          featuredPicks: nextFeatured,
          announcement: data.announcement ?? null,
          maintenance: data.maintenance ?? { enabled: false, message: '' },
          signupPolicy: data.signupPolicy ?? { allowSignups: true, requireInviteCode: false },
          tastePrefs: nextTastePrefs,
          notInterestedTrackIds: nextNotTracks,
          notInterestedArtists: nextNotArtists,
          tracks: dedupeById(validTracks),
          albums: Array.isArray(data.albums) ? dedupeById(data.albums) : [],
          artists: Array.isArray(data.artists) ? dedupeById(data.artists) : [],
          playlists: Array.isArray(data.playlists) ? dedupeById(data.playlists) : [],
          jamRooms: Array.isArray(data.jamRooms) ? dedupeById(data.jamRooms) : [],
          friends: Array.isArray(data.friends) ? data.friends : [],
          favourites: Array.isArray(data.favourites) ? data.favourites : [],
          likedPlaylists: Array.isArray(data.likedPlaylists) ? data.likedPlaylists : [],
          follows: Array.isArray(data.follows) ? data.follows : [],
          listeningHistory: Array.isArray(data.listeningHistory) ? data.listeningHistory : [],
          notifications: Array.isArray(data.notifications) ? data.notifications : [],
          friendRequests: Array.isArray(data.friendRequests) ? data.friendRequests : [],
          supabaseConfigured: Boolean(data.supabaseConfigured),
          persistenceStatus: data.persistenceStatus ?? state.persistenceStatus,
          youtubeConfigured: Boolean(data.youtubeConfigured),
          keepScreenOn:
            typeof nextUser?.preferences?.keepScreenOn === 'boolean'
              ? nextUser.preferences.keepScreenOn
              : state.keepScreenOn,
          loading: false,
        };
      });
      jamSyncService.setTrackLookup((trackId) => get().tracks.find((t) => t.id === trackId));
      void get().fetchHomeFeed(true);
      void get().fetchSongOfTheDay();
      if (get().user) {
        void get().refreshFriendsActivity();
      }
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

  fetchHomeFeed: async (force = false, industryOverride) => {
    const state = get();
    if (homeFeedInFlight && !force) return homeFeedInFlight;
    if (state.homeFeed && !force) return;

    const run = (async () => {
      set({ homeFeedLoading: true });
      try {
        const s = get();
        const activeIndustry = industryOverride ?? s.trendingIndustry;
        const guestTaste = !s.user
          ? buildTasteProfile({
              history: s.guestHistory,
              catalogTracks: s.tracks,
              preferredArtists: s.tastePrefs.preferredArtists,
            })
          : null;

        const artists = s.user
          ? s.user.preferredArtists ?? s.tastePrefs.preferredArtists
          : Array.from(
              new Set([
                ...(guestTaste?.topArtists ?? []),
                ...s.tastePrefs.preferredArtists,
              ])
            ).slice(0, 6);

        const feed = await aurixApi.fetchHomeFeed({
          industry: activeIndustry,
          artists,
          notInterestedTrackIds: s.notInterestedTrackIds,
          notInterestedArtists: s.notInterestedArtists,
        });

        const latestNotTracks = get().notInterestedTrackIds;
        const latestNotArtists = get().notInterestedArtists;
        const filteredTrending = feed.trendingIndia.filter(
          (t) =>
            isResolvableCatalogTrack(t) &&
            !matchesNotInterested(t, latestNotTracks, latestNotArtists)
        );
        const filteredMadeForYou = feed.madeForYou.filter(
          (m) =>
            isResolvableCatalogTrack(m.track) &&
            !matchesNotInterested(m.track, latestNotTracks, latestNotArtists)
        );

        const feedTracks = [
          ...filteredTrending,
          ...filteredMadeForYou.map((m) => m.track),
        ];

        get().mergeCatalogTracks(feedTracks);

        const normalizedFeed: HomeFeedResponse = {
          ...feed,
          trendingIndia: filteredTrending,
          madeForYou: filteredMadeForYou,
        };

        // For guests, blend local qualified topArtists & tasteProfile into feed cleanly
        if (!get().user && guestTaste) {
          const blendedFeed: HomeFeedResponse = {
            ...normalizedFeed,
            topArtists:
              guestTaste.topArtistsByPlays.length > 0
                ? guestTaste.topArtistsByPlays.slice(0, 8)
                : normalizedFeed.topArtists,
            tasteProfile: guestTaste.hasHistory ? guestTaste : normalizedFeed.tasteProfile,
            hasHistory: guestTaste.hasHistory || normalizedFeed.hasHistory,
          };
          set({ homeFeed: blendedFeed, homeFeedLoading: false });
        } else {
          set({ homeFeed: normalizedFeed, homeFeedLoading: false });
        }
      } catch {
        set({ homeFeedLoading: false });
      } finally {
        homeFeedInFlight = null;
      }
    })();

    homeFeedInFlight = run;
    return run;
  },

  saveTastePreferences: async ({ preferredArtists, skip = false }) => {
    const nextPrefs: TastePrefsState = {
      preferredArtists: skip ? [] : preferredArtists,
      onboardingCompleted: true,
    };
    saveTastePrefsLocal(nextPrefs);
    set({ tastePrefs: nextPrefs });

    if (get().user) {
      try {
        const res = await aurixApi.saveTastePreferences({
          preferredArtists: nextPrefs.preferredArtists,
        });
        set({ user: res.user });
      } catch {
        // Keep local prefs if network failed
      }
    }

    if (!skip && preferredArtists.length > 0) {
      get().pushToast('Taste preferences saved');
    }
    await get().fetchHomeFeed(true);
  },

  markNotInterested: async ({ kind, track }) => {
    const state = get();
    const nextTrackIds =
      kind === 'track'
        ? Array.from(
            new Set([
              ...state.notInterestedTrackIds,
              track.id,
              ...(track.youtubeVideoId ? [`yt-${track.youtubeVideoId}`] : []),
            ])
          ).slice(-200)
        : state.notInterestedTrackIds;
    const nextArtists =
      kind === 'artist' && track.artistName.trim()
        ? Array.from(new Set([...state.notInterestedArtists, track.artistName.trim()])).slice(-100)
        : state.notInterestedArtists;

    saveNotInterestedLocal({ trackIds: nextTrackIds, artists: nextArtists });

    set((s) => ({
      notInterestedTrackIds: nextTrackIds,
      notInterestedArtists: nextArtists,
      homeFeed: s.homeFeed
        ? {
            ...s.homeFeed,
            trendingIndia: s.homeFeed.trendingIndia.filter(
              (t) => !matchesNotInterested(t, nextTrackIds, nextArtists)
            ),
            madeForYou: s.homeFeed.madeForYou.filter(
              (m) => !matchesNotInterested(m.track, nextTrackIds, nextArtists)
            ),
          }
        : null,
    }));

    if (state.user) {
      try {
        const res = await aurixApi.markNotInterested({
          kind,
          trackId: kind === 'track' ? track.id : undefined,
          artistName: kind === 'artist' ? track.artistName : undefined,
        });
        set({
          user: res.user,
          notInterestedTrackIds: res.user.notInterestedTrackIds ?? nextTrackIds,
          notInterestedArtists: res.user.notInterestedArtists ?? nextArtists,
        });
      } catch {
        // Local persistence still applies immediately
      }
    }

    get().pushToast(
      kind === 'track'
        ? `Hidden "${track.title}" from recommendations`
        : `Stopped suggesting songs by ${track.artistName}`
    );
    void get().fetchHomeFeed(true);
  },

  recordListeningEvent: (entry) => {
    set((s) => {
      const nextGuest = [entry, ...s.guestHistory].slice(0, 120);
      saveGuestHistory(nextGuest);
      const nextAuthHistory = s.user
        ? [entry, ...s.listeningHistory].slice(0, 120)
        : s.listeningHistory;
      return {
        guestHistory: nextGuest,
        listeningHistory: nextAuthHistory,
      };
    });
  },

  clearListeningHistory: async () => {
    if (get().user) {
      await aurixApi.clearHistory();
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(GUEST_HISTORY_STORAGE_KEY);
        window.localStorage.removeItem(LAST_PLAYED_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
    set((s) => ({
      guestHistory: [],
      listeningHistory: [],
      user: s.user ? { ...s.user, currentTrackId: null } : null,
    }));
    await get().fetchHomeFeed(true);
    get().pushToast('Listening history cleared');
  },

  login: async (identifier, password) => {
    const prevUserId = get().user?.id ?? null;
    const res = await aurixApi.login({ identifier, password });
    // Wipe previous account's memory, localStorage, and SW caches before hydrating the new account
    if (prevUserId && prevUserId !== res.user.id) {
      await clearAllUserLocalCaches();
      set({
        friends: [],
        friendsActivity: [],
        favourites: [],
        libraryTrackIds: [],
        likedPlaylists: [],
        follows: [],
        listeningHistory: [],
        guestHistory: [],
        notifications: [],
        friendRequests: [],
        playlists: [],
        homeFeed: null,
        songOfTheDay: null,
        tastePrefs: { preferredArtists: [], onboardingCompleted: false },
        notInterestedTrackIds: [],
        notInterestedArtists: [],
        consolePanel: null,
        consoleOpen: false,
      });
    }
    await configureSessionAfterAuth(res.token, res.expiresAt);
    set({
      user: res.user,
      authStatus: 'authenticated',
      authModalOpen: false,
      consolePanel: res.panel ?? null,
    });
    await get().bootstrap();
    get().pushToast(`Welcome back, ${res.user.displayName}`);
  },

  register: async (payload) => {
    const prevUserId = get().user?.id ?? null;
    const res = await aurixApi.register(payload);
    if (prevUserId && prevUserId !== res.user.id) {
      await clearAllUserLocalCaches();
    }
    await configureSessionAfterAuth(res.token, res.expiresAt);
    set({
      user: res.user,
      authStatus: 'authenticated',
      authModalOpen: false,
      consolePanel: res.panel ?? null,
      friends: [],
      friendsActivity: [],
      favourites: [],
      libraryTrackIds: [],
      likedPlaylists: [],
      follows: [],
      listeningHistory: [],
      guestHistory: [],
      notifications: [],
      friendRequests: [],
      homeFeed: null,
    });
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
    await clearAllUserLocalCaches();
    set({
      activeNav: 'home',
      user: null,
      authStatus: 'guest',
      consolePanel: null,
      consoleOpen: false,
      friends: [],
      friendsActivity: [],
      favourites: [],
      libraryTrackIds: [],
      likedPlaylists: [],
      follows: [],
      listeningHistory: [],
      guestHistory: [],
      notifications: [],
      friendRequests: [],
      playlists: [],
      homeFeed: null,
      songOfTheDay: null,
      tastePrefs: { preferredArtists: [], onboardingCompleted: false },
      notInterestedTrackIds: [],
      notInterestedArtists: [],
      recentSearches: ['Anirudh Ravichander', 'A.R. Rahman', 'Arijit Singh', 'Shreya Ghoshal'],
    });
    await get().bootstrap();
    get().pushToast('Signed out');
  },

  clearExpiredSession: () => {
    if (!get().user) return;
    setAuthToken(null);
    void clearAllUserLocalCaches();
    set({
      activeNav: 'home',
      user: null,
      authStatus: 'guest',
      consolePanel: null,
      consoleOpen: false,
      friends: [],
      friendsActivity: [],
      favourites: [],
      libraryTrackIds: [],
      likedPlaylists: [],
      follows: [],
      listeningHistory: [],
      guestHistory: [],
      notifications: [],
      friendRequests: [],
      playlists: [],
      homeFeed: null,
      songOfTheDay: null,
      tastePrefs: { preferredArtists: [], onboardingCompleted: false },
      notInterestedTrackIds: [],
      notInterestedArtists: [],
    });
    get().pushToast('Your session expired. Please sign in again.', 'error');
  },

  setUser: (user) =>
    set((s) => ({
      user,
      authStatus: user ? 'authenticated' : 'guest',
      keepScreenOn:
        typeof user?.preferences?.keepScreenOn === 'boolean'
          ? user.preferences.keepScreenOn
          : s.keepScreenOn,
    })),

  toggleFavourite: async (trackId, trackSnapshot) => {
    if (!get().user) {
      set({ authModalOpen: true });
      get().pushToast('Sign in to save tracks to your library');
      return;
    }
    try {
      const snapshot = trackSnapshot || get().tracks.find((t) => t.id === trackId);
      const res = await aurixApi.toggleFavourite(trackId, snapshot);
      set({ favourites: res.favourites });
      get().pushToast(res.liked ? 'Added to Liked Tracks' : 'Removed from Liked Tracks');
      void get().fetchHomeFeed(true);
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

  mergeCatalogTracks: (newTracks) => {
    if (!newTracks || newTracks.length === 0) return;
    const valid = newTracks.filter((t) => isPlayableYouTubeTrack(t));
    if (valid.length === 0) return;
    set((s) => {
      const existingIds = new Set(s.tracks.map((t) => t.id));
      const additions = valid.filter((t) => !existingIds.has(t.id));
      if (additions.length === 0) return s;
      return { tracks: [...s.tracks, ...additions] };
    });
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
    void get().fetchHomeFeed(true);
    return res.playlist;
  },

  updatePlaylist: async (id, payload) => {
    const res = await aurixApi.updatePlaylist(id, payload);
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === id ? res.playlist : p)),
    }));
    if (Array.isArray(payload.trackIds)) {
      void get().fetchHomeFeed(true);
    }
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

  applySyncedPlaylist: (playlist) => {
    if (!playlist?.id) return;
    set((s) => {
      const exists = s.playlists.some((p) => p.id === playlist.id);
      return {
        playlists: exists
          ? s.playlists.map((p) => (p.id === playlist.id ? playlist : p))
          : [playlist, ...s.playlists],
      };
    });
  },

  setFriendsActivity: (items) => {
    set({ friendsActivity: Array.isArray(items) ? items : [] });
  },

  refreshFriendsActivity: async () => {
    if (!get().user) {
      set({ friendsActivity: [] });
      return;
    }
    try {
      const res = await aurixApi.fetchFriendsActivity();
      set({ friendsActivity: res.items });
    } catch {
      // Non-fatal
    }
  },

  removeFriend: async (friendId) => {
    await aurixApi.removeFriend(friendId);
    set((s) => ({
      friends: s.friends.filter((f) => f.id !== friendId),
      friendsActivity: s.friendsActivity.filter((a) => a.userId !== friendId),
    }));
    get().pushToast('Removed from friends');
  },

  fetchSongOfTheDay: async () => {
    try {
      const res = await aurixApi.fetchSongOfTheDay();
      if (res.songOfTheDay?.track) {
        get().mergeCatalogTracks([res.songOfTheDay.track]);
      }
      set({ songOfTheDay: res.songOfTheDay ?? null });
    } catch {
      // Non-fatal
    }
  },

  setKeepScreenOn: (enabled) => {
    saveKeepScreenOnPref(enabled);
    set({ keepScreenOn: enabled });
  },
}));

if (typeof window !== 'undefined') {
  setUnauthorizedHandler(() => {
    useAurixStore.getState().clearExpiredSession();
  });
}

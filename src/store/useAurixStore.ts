import { create } from 'zustand';
import {
  ApiError,
  aurixApi,
  configureSessionAfterAuth,
  setAuthToken,
  setServerResponseHandler,
  setUnauthorizedHandler,
  syncEmbeddedTokenExpiry,
  type FriendSummary,
  type PersistenceStatusInfo,
} from '../services/api';
import { shouldClearSessionOnStatus } from '../utils/embeddedSession';
import {
  buildHomeFeedFromCache,
  createInitialSectionStatuses,
  createServerWakeTracker,
  EMPTY_TASTE_PROFILE,
  loadHomeCache,
  loadStartupHomeCache,
  runWithTimeout,
  saveHomeCache,
  SECTION_TIMEOUT_MS,
  SectionTimeoutError,
  type HomeSectionKey,
  type HomeSectionStatusMap,
  type ServerWakeTracker,
} from '../utils/homeCache';
import { clearAllUserLocalCaches } from '../utils/userCacheCleanup';
import { jamSyncService } from '../services/jamSyncService';
import { liveSyncService } from '../services/liveSyncService';
import type {
  AchievementsSummary,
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
import type { RebelwoodSortMode, RebelwoodViewMode } from '../utils/rebelwood';
import type { BhaaiSortMode, BhaaiViewMode } from '../utils/bhaai';
import type { BobSortMode, BobViewMode } from '../utils/bob';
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
  rebelwoodSort: RebelwoodSortMode;
  rebelwoodView: RebelwoodViewMode;
  rebelwoodIncludeBgm: boolean;
  bhaaiSort: BhaaiSortMode;
  bhaaiView: BhaaiViewMode;
  bhaaiIncludeBgm: boolean;
  bobSort: BobSortMode;
  bobView: BobViewMode;
  bobIncludeBgm: boolean;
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
  wakingServer: boolean;
  sectionStatus: HomeSectionStatusMap;
  achievements: AchievementsSummary | null;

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
  setRebelwoodSort: (sort: RebelwoodSortMode) => void;
  setRebelwoodView: (view: RebelwoodViewMode) => void;
  setRebelwoodIncludeBgm: (includeBgm: boolean) => void;
  setBhaaiSort: (sort: BhaaiSortMode) => void;
  setBhaaiView: (view: BhaaiViewMode) => void;
  setBhaaiIncludeBgm: (includeBgm: boolean) => void;
  setBobSort: (sort: BobSortMode) => void;
  setBobView: (view: BobViewMode) => void;
  setBobIncludeBgm: (includeBgm: boolean) => void;
  openSongMenu: (track: Track) => void;
  openShareSong: (track: Track, lyricLines?: string[]) => void;
  openShareLyrics: (track: Track) => void;
  openTrackCredits: (track: Track) => void;
  openPlaylistPicker: (track: Track) => void;
  closeActiveSheet: () => void;
  toggleLibraryTrack: (track: Track) => boolean;

  startServerWakeWatch: () => void;
  markServerAwake: () => void;
  bootstrap: () => Promise<void>;
  fetchTrendingSection: (force?: boolean, industryOverride?: IndustryFilter) => Promise<void>;
  fetchSuggestionsSection: (force?: boolean) => Promise<void>;
  fetchHomeFeed: (force?: boolean, industryOverride?: IndustryFilter) => Promise<void>;
  retryHomeSection: (section: HomeSectionKey) => Promise<void>;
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
  toggleFollowArtist: (
    artistId: string,
    meta?: { artistName?: string; avatarUrl?: string; region?: string; genres?: string[] }
  ) => Promise<void>;
  setAchievements: (summary: AchievementsSummary | null) => void;
  syncAchievements: (opts?: { silent?: boolean }) => Promise<AchievementsSummary | null>;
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
  refreshFriendsActivity: (force?: boolean) => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
  fetchSongOfTheDay: (force?: boolean) => Promise<void>;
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
  'rebelwood',
  'bhaai',
  'bob',
]);
const REBELWOOD_SORT_STORAGE_KEY = 'aurix_rebelwood_sort_v1';
const REBELWOOD_VIEW_STORAGE_KEY = 'aurix_rebelwood_view_v1';
const REBELWOOD_BGM_STORAGE_KEY = 'aurix_rebelwood_bgm_v1';
const BHAAI_SORT_STORAGE_KEY = 'aurix_bhaai_sort_v1';
const BHAAI_VIEW_STORAGE_KEY = 'aurix_bhaai_view_v1';
const BHAAI_BGM_STORAGE_KEY = 'aurix_bhaai_bgm_v1';
const BOB_SORT_STORAGE_KEY = 'aurix_bob_sort_v1';
const BOB_VIEW_STORAGE_KEY = 'aurix_bob_view_v1';
const BOB_BGM_STORAGE_KEY = 'aurix_bob_bgm_v1';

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

function loadSavedRebelwoodSort(): RebelwoodSortMode {
  if (typeof window === 'undefined') return 'latest';
  try {
    const val = window.localStorage.getItem(REBELWOOD_SORT_STORAGE_KEY);
    return val === 'popular' ? 'popular' : 'latest';
  } catch {
    return 'latest';
  }
}

function loadSavedRebelwoodView(): RebelwoodViewMode {
  if (typeof window === 'undefined') return 'list';
  try {
    const val = window.localStorage.getItem(REBELWOOD_VIEW_STORAGE_KEY);
    return val === 'by-movie' ? 'by-movie' : 'list';
  } catch {
    return 'list';
  }
}

function loadSavedRebelwoodIncludeBgm(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(REBELWOOD_BGM_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadSavedBhaaiSort(): BhaaiSortMode {
  if (typeof window === 'undefined') return 'latest';
  try {
    const val = window.localStorage.getItem(BHAAI_SORT_STORAGE_KEY);
    return val === 'popular' ? 'popular' : 'latest';
  } catch {
    return 'latest';
  }
}

function loadSavedBhaaiView(): BhaaiViewMode {
  if (typeof window === 'undefined') return 'list';
  try {
    const val = window.localStorage.getItem(BHAAI_VIEW_STORAGE_KEY);
    return val === 'by-movie' ? 'by-movie' : 'list';
  } catch {
    return 'list';
  }
}

function loadSavedBhaaiIncludeBgm(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(BHAAI_BGM_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadSavedBobSort(): BobSortMode {
  if (typeof window === 'undefined') return 'latest';
  try {
    const val = window.localStorage.getItem(BOB_SORT_STORAGE_KEY);
    return val === 'popular' ? 'popular' : 'latest';
  } catch {
    return 'latest';
  }
}

function loadSavedBobView(): BobViewMode {
  if (typeof window === 'undefined') return 'list';
  try {
    const val = window.localStorage.getItem(BOB_VIEW_STORAGE_KEY);
    return val === 'by-movie' ? 'by-movie' : 'list';
  } catch {
    return 'list';
  }
}

function loadSavedBobIncludeBgm(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(BOB_BGM_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadCachedCatalog() {
  try {
    const raw = localStorage.getItem(OFFLINE_CATALOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.tracks)) {
        const cleanTracks = parsed.tracks.filter((t: Track) => isPlayableYouTubeTrack(t));
        return {
          tracks: cleanTracks,
          albums: Array.isArray(parsed.albums) ? parsed.albums : [],
          artists: Array.isArray(parsed.artists) ? parsed.artists : [],
          jamRooms: Array.isArray(parsed.jamRooms) ? parsed.jamRooms : [],
          featuredPicks: Array.isArray(parsed.featuredPicks) ? parsed.featuredPicks : [],
          announcement: parsed.announcement ?? null,
          maintenance: parsed.maintenance ?? null,
          signupPolicy: parsed.signupPolicy ?? { allowSignups: true, requireInviteCode: false },
          supabaseConfigured: Boolean(parsed.supabaseConfigured),
          persistenceStatus: parsed.persistenceStatus ?? null,
          youtubeConfigured: Boolean(parsed.youtubeConfigured),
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
const initialHomeCache = typeof window !== 'undefined' ? loadStartupHomeCache() : null;
const initialHomeFeed =
  typeof window !== 'undefined'
    ? buildHomeFeedFromCache(initialHomeCache, initialTrendingIndustry)
    : null;
const initialFeaturedPicks =
  Array.isArray(initialCache?.featuredPicks) && initialCache.featuredPicks.length > 0
    ? initialCache.featuredPicks
    : initialHomeCache?.featuredPicks ?? [];
const initialJamRooms =
  Array.isArray(initialCache?.jamRooms) && initialCache.jamRooms.length > 0
    ? initialCache.jamRooms
    : initialHomeCache?.jamRooms ?? [];

let trendingInFlight: Promise<void> | null = null;
let suggestionsInFlight: Promise<void> | null = null;
let songOfTheDayInFlight: Promise<void> | null = null;
let friendsActivityInFlight: Promise<void> | null = null;
let wakeTracker: ServerWakeTracker | null = null;

function ensureWakeTracker(): ServerWakeTracker {
  if (!wakeTracker) {
    wakeTracker = createServerWakeTracker({
      onChange: (waking) => {
        useAurixStore.setState({ wakingServer: waking });
      },
    });
  }
  return wakeTracker;
}

export const useAurixStore = create<AurixStore>((set, get) => ({
  activeNav: 'home',
  selectedArtistId: null,
  selectedPlaylistId: null,
  authModalOpen: false,
  loading: !initialCache && !initialHomeCache,
  error: null,

  authStatus: 'checking',
  user: null,
  guestId: `guest-${Math.random().toString(36).slice(2, 8)}`,
  tracks: initialCache?.tracks ?? [],
  albums: initialCache?.albums ?? [],
  artists: initialCache?.artists ?? [],
  playlists: [],
  jamRooms: initialJamRooms,
  friends: [],
  friendsActivity: initialHomeCache?.friendsActivity ?? [],
  songOfTheDay: initialHomeCache?.songOfTheDay ?? null,
  keepScreenOn: typeof window !== 'undefined' ? loadKeepScreenOnPref() : false,
  favourites: [],
  libraryTrackIds: initialLibraryTrackIds,
  likedPlaylists: [],
  follows: [],
  listeningHistory: [],
  guestHistory: initialGuestHistory,
  homeFeed: initialHomeFeed,
  homeFeedLoading: false,
  trendingIndustry: initialTrendingIndustry,
  rebelwoodSort: loadSavedRebelwoodSort(),
  rebelwoodView: loadSavedRebelwoodView(),
  rebelwoodIncludeBgm: loadSavedRebelwoodIncludeBgm(),
  bhaaiSort: loadSavedBhaaiSort(),
  bhaaiView: loadSavedBhaaiView(),
  bhaaiIncludeBgm: loadSavedBhaaiIncludeBgm(),
  bobSort: loadSavedBobSort(),
  bobView: loadSavedBobView(),
  bobIncludeBgm: loadSavedBobIncludeBgm(),
  tastePrefs: initialTastePrefs,
  notInterestedTrackIds: initialNotInterested.trackIds,
  notInterestedArtists: initialNotInterested.artists,
  reduceEffects: initialReduceEffects,
  activeSheet: null,

  notifications: [],
  friendRequests: [],
  consolePanel: null,
  consoleOpen: false,
  featuredPicks: initialFeaturedPicks,
  announcement: initialCache?.announcement ?? null,
  maintenance: initialCache?.maintenance ?? null,
  signupPolicy: initialCache?.signupPolicy ?? { allowSignups: true, requireInviteCode: false },
  supabaseConfigured: Boolean(initialCache?.supabaseConfigured),
  persistenceStatus: initialCache?.persistenceStatus ?? null,
  youtubeConfigured: Boolean(initialCache?.youtubeConfigured),
  recentSearches: loadRecentSearches(),
  toasts: [],
  isSearchInputFocused: false,
  wakingServer: false,
  sectionStatus: createInitialSectionStatuses({
    songOfTheDay: Boolean(initialHomeCache?.songOfTheDay?.track),
    friendsActivity: Boolean(initialHomeCache?.friendsActivity?.length),
    madeForYou: Boolean(initialHomeFeed?.madeForYou?.length),
    trending: Boolean(initialHomeFeed?.trendingIndia?.length),
    featuredPicks: initialFeaturedPicks.length > 0,
    jamRooms: initialJamRooms.length > 0,
  }),
  achievements: null,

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
    const ownerKey = get().user?.id || 'guest';
    const cachedBucket = loadHomeCache(ownerKey)?.trendingByIndustry[clean];
    set((s) => ({
      trendingIndustry: clean,
      homeFeed: cachedBucket
        ? {
            ...(s.homeFeed ?? {
              madeForYou: [],
              trendingIndia: [],
              trendingIndustry: clean,
              trendingCachedAt: cachedBucket.cachedAt,
              topArtists: [],
              tasteProfile: EMPTY_TASTE_PROFILE,
              hasHistory: false,
              youtubeConfigured: s.youtubeConfigured,
            }),
            trendingIndia: cachedBucket.tracks,
            trendingIndustry: clean,
            trendingCachedAt: cachedBucket.cachedAt,
            quotaLimited: Boolean(cachedBucket.quotaLimited),
            notice: cachedBucket.notice ?? null,
          }
        : s.homeFeed,
    }));
    void get().fetchTrendingSection(true, clean);
  },

  setRebelwoodSort: (sort) => {
    const clean: RebelwoodSortMode = sort === 'popular' ? 'popular' : 'latest';
    set({ rebelwoodSort: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(REBELWOOD_SORT_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
    }
  },

  setRebelwoodView: (view) => {
    const clean: RebelwoodViewMode = view === 'by-movie' ? 'by-movie' : 'list';
    set({ rebelwoodView: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(REBELWOOD_VIEW_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
    }
  },

  setRebelwoodIncludeBgm: (includeBgm) => {
    const clean = Boolean(includeBgm);
    set({ rebelwoodIncludeBgm: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(REBELWOOD_BGM_STORAGE_KEY, clean ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    }
    if (get().trendingIndustry === 'rebelwood') {
      void get().fetchTrendingSection(true, 'rebelwood');
    }
  },

  setBhaaiSort: (sort) => {
    const clean: BhaaiSortMode = sort === 'popular' ? 'popular' : 'latest';
    set({ bhaaiSort: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(BHAAI_SORT_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
    }
  },

  setBhaaiView: (view) => {
    const clean: BhaaiViewMode = view === 'by-movie' ? 'by-movie' : 'list';
    set({ bhaaiView: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(BHAAI_VIEW_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
    }
  },

  setBhaaiIncludeBgm: (includeBgm) => {
    const clean = Boolean(includeBgm);
    set({ bhaaiIncludeBgm: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(BHAAI_BGM_STORAGE_KEY, clean ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    }
    if (get().trendingIndustry === 'bhaai') {
      void get().fetchTrendingSection(true, 'bhaai');
    }
  },

  setBobSort: (sort) => {
    const clean: BobSortMode = sort === 'popular' ? 'popular' : 'latest';
    set({ bobSort: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(BOB_SORT_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
    }
  },

  setBobView: (view) => {
    const clean: BobViewMode = view === 'by-movie' ? 'by-movie' : 'list';
    set({ bobView: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(BOB_VIEW_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
    }
  },

  setBobIncludeBgm: (includeBgm) => {
    const clean = Boolean(includeBgm);
    set({ bobIncludeBgm: clean });
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(BOB_BGM_STORAGE_KEY, clean ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    }
    if (get().trendingIndustry === 'bob') {
      void get().fetchTrendingSection(true, 'bob');
    }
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

  startServerWakeWatch: () => {
    ensureWakeTracker().beginWait();
  },

  markServerAwake: () => {
    ensureWakeTracker().markAwake();
  },

  bootstrap: async () => {
    get().startServerWakeWatch();
    const hasTracks = get().tracks.length > 0;
    const hasHomeData = Boolean(get().homeFeed || get().songOfTheDay);
    if (!hasTracks && !hasHomeData) {
      set({ loading: true, error: null });
    } else {
      set({ error: null });
    }

    let restoredUser: UserProfile | null | undefined = undefined;
    let restoredPanel: ConsolePanelDescriptor | null | undefined = undefined;
    let sessionCheckFinished = false;

    const resolveSessionInBackground = async () => {
      const retryDelaysMs = [600, 1500, 3000, 5000];
      try {
        for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
          try {
            const me = await aurixApi.fetchMe();
            get().markServerAwake();
            restoredUser = me.user;
            restoredPanel = me.panel ?? null;
            if (me.expiresAt) {
              syncEmbeddedTokenExpiry(me.expiresAt);
            }

            const mismatchedOwner =
              Boolean(initialHomeCache?.ownerKey) && initialHomeCache!.ownerKey !== me.user.id;
            set((s) => ({
              user: me.user,
              authStatus: 'authenticated',
              consolePanel: restoredPanel,
              ...(mismatchedOwner
                ? {
                    playlists: [],
                    selectedPlaylistId: null,
                    friends: [],
                    favourites: [],
                    likedPlaylists: [],
                    follows: [],
                    listeningHistory: [],
                    notifications: [],
                    friendRequests: [],
                    songOfTheDay: null,
                    friendsActivity: [],
                    homeFeed: s.homeFeed
                      ? { ...s.homeFeed, madeForYou: [], topArtists: [] }
                      : null,
                  }
                : {}),
            }));
            void Promise.all([
              get().fetchSuggestionsSection(true),
              get().fetchSongOfTheDay(true),
              get().refreshFriendsActivity(true),
              get().syncAchievements({ silent: true }),
            ]);
            return;
          } catch (err) {
            if (err instanceof ApiError && shouldClearSessionOnStatus(err.status)) {
              setAuthToken(null);
              liveSyncService.disconnect();
              jamSyncService.leaveRoom();
              void clearAllUserLocalCaches();
              restoredUser = null;
              restoredPanel = null;
              set((s) => ({
                user: null,
                authStatus: 'guest',
                consolePanel: null,
                consoleOpen: false,
                selectedPlaylistId: null,
                playlists: [],
                friends: [],
                favourites: [],
                likedPlaylists: [],
                follows: [],
                listeningHistory: [],
                notifications: [],
                friendRequests: [],
                friendsActivity: [],
                songOfTheDay: null,
                achievements: null,
                homeFeed: s.homeFeed
                  ? { ...s.homeFeed, madeForYou: [], topArtists: [] }
                  : null,
              }));
              return;
            }
            if (attempt < retryDelaysMs.length) {
              await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
            } else {
              const staleForeignCache =
                !get().user &&
                Boolean(initialHomeCache?.ownerKey) &&
                initialHomeCache!.ownerKey !== 'guest';
              set((state) => ({
                authStatus: state.user ? 'authenticated' : 'guest',
                ...(staleForeignCache
                  ? {
                      friendsActivity: [],
                      songOfTheDay: null,
                      homeFeed: state.homeFeed
                        ? { ...state.homeFeed, madeForYou: [], topArtists: [] }
                        : null,
                    }
                  : {}),
              }));
            }
          }
        }
      } finally {
        sessionCheckFinished = true;
      }
    };

    const loadCatalogSection = async () => {
      set((s) => ({
        sectionStatus: {
          ...s.sectionStatus,
          featuredPicks: { status: 'loading', error: null },
          jamRooms: { status: 'loading', error: null },
        },
      }));
      try {
        const data = await runWithTimeout(
          (signal) => aurixApi.fetchCatalog(signal),
          SECTION_TIMEOUT_MS
        );
        get().markServerAwake();
        const validTracks = Array.isArray(data.tracks)
          ? data.tracks.filter((t) => isPlayableYouTubeTrack(t))
          : [];
        const dedupeById = <T extends { id: string }>(items: T[]): T[] => {
          const seen = new Set<string>();
          return items.filter((item) => {
            if (!item?.id || seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          });
        };

        set((state) => {
          const nextUser =
            restoredUser !== undefined
              ? restoredUser
              : data.currentUser !== undefined && data.currentUser !== null
                ? data.currentUser
                : state.user;
          const nextAuthStatus = nextUser
            ? 'authenticated'
            : sessionCheckFinished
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
          const nextPanel = nextUser
            ? restoredPanel !== undefined
              ? restoredPanel
              : (data.panel ?? state.consolePanel ?? null)
            : null;
          const nextFeatured = Array.isArray(data.featuredPicks)
            ? dedupeById(data.featuredPicks.filter((t) => isResolvableCatalogTrack(t)))
            : [];
          const nextJamRooms = Array.isArray(data.jamRooms) ? dedupeById(data.jamRooms) : [];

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
            jamRooms: nextJamRooms,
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
            sectionStatus: {
              ...state.sectionStatus,
              featuredPicks: { status: 'ready', error: null },
              jamRooms: { status: 'ready', error: null },
            },
          };
        });

        const ownerKey = get().user?.id || 'guest';
        saveHomeCache(
          {
            featuredPicks: get().featuredPicks,
            jamRooms: get().jamRooms,
          },
          ownerKey
        );
        jamSyncService.setTrackLookup((trackId) => get().tracks.find((t) => t.id === trackId));
      } catch (err) {
        const isTimeout = err instanceof SectionTimeoutError;
        set((state) => ({
          loading: false,
          error:
            hasTracks || hasHomeData
              ? null
              : err instanceof Error
                ? err.message
                : 'Unable to load AURIX catalog.',
          sectionStatus: {
            ...state.sectionStatus,
            featuredPicks: {
              status: isTimeout ? 'timeout' : 'error',
              error: err instanceof Error ? err.message : 'Unable to load Featured picks.',
            },
            jamRooms: {
              status: isTimeout ? 'timeout' : 'error',
              error: err instanceof Error ? err.message : 'Unable to load Jam rooms.',
            },
          },
        }));
      }
    };

    await Promise.all([
      resolveSessionInBackground(),
      loadCatalogSection(),
      get().fetchTrendingSection(true),
      get().fetchSuggestionsSection(true),
      get().fetchSongOfTheDay(true),
    ]);
  },

  fetchTrendingSection: async (force = false, industryOverride) => {
    const state = get();
    if (trendingInFlight && !force) return trendingInFlight;

    const run = (async () => {
      set((s) => ({
        homeFeedLoading: s.sectionStatus.madeForYou.status === 'loading',
        sectionStatus: {
          ...s.sectionStatus,
          trending: { status: 'loading', error: null },
        },
      }));
      try {
        const s = get();
        const activeIndustry = industryOverride ?? s.trendingIndustry;
        const activeIncludeBgm =
          activeIndustry === 'rebelwood'
            ? s.rebelwoodIncludeBgm
            : activeIndustry === 'bhaai'
              ? s.bhaaiIncludeBgm
              : activeIndustry === 'bob'
                ? s.bobIncludeBgm
                : undefined;
        const activeSort =
          activeIndustry === 'rebelwood'
            ? s.rebelwoodSort
            : activeIndustry === 'bhaai'
              ? s.bhaaiSort
              : activeIndustry === 'bob'
                ? s.bobSort
                : undefined;
        const res = await runWithTimeout(
          (signal) =>
            aurixApi.fetchHomeTrending(
              {
                industry: activeIndustry,
                includeBgm: activeIncludeBgm,
                sort: activeSort,
                notInterestedTrackIds: s.notInterestedTrackIds,
                notInterestedArtists: s.notInterestedArtists,
              },
              signal
            ),
          SECTION_TIMEOUT_MS
        );

        const latestNotTracks = get().notInterestedTrackIds;
        const latestNotArtists = get().notInterestedArtists;
        const filteredTrending = (res.tracks ?? res.trendingIndia ?? []).filter(
          (t) =>
            isResolvableCatalogTrack(t) &&
            !matchesNotInterested(t, latestNotTracks, latestNotArtists)
        );
        get().mergeCatalogTracks(filteredTrending);

        const ownerKey = get().user?.id || 'guest';
        saveHomeCache(
          {
            trending: {
              industry: res.industry ?? activeIndustry,
              bucket: {
                tracks: filteredTrending,
                cachedAt: res.cachedAt ?? new Date().toISOString(),
                quotaLimited: res.quotaLimited,
                notice: res.notice,
                includeBgm: activeIncludeBgm,
              },
            },
          },
          ownerKey
        );

        set((cur) => ({
          homeFeedLoading: cur.sectionStatus.madeForYou.status === 'loading',
          homeFeed: {
            madeForYou: cur.homeFeed?.madeForYou ?? [],
            topArtists: cur.homeFeed?.topArtists ?? [],
            tasteProfile: cur.homeFeed?.tasteProfile ?? EMPTY_TASTE_PROFILE,
            hasHistory: Boolean(cur.homeFeed?.hasHistory),
            trendingIndia: filteredTrending,
            trendingIndustry: res.industry ?? activeIndustry,
            trendingCachedAt: res.cachedAt ?? new Date().toISOString(),
            youtubeConfigured: res.youtubeConfigured ?? cur.youtubeConfigured,
            quotaLimited: Boolean(res.quotaLimited || cur.homeFeed?.quotaLimited),
            notice: res.notice ?? cur.homeFeed?.notice ?? null,
          },
          sectionStatus: {
            ...cur.sectionStatus,
            trending: { status: 'ready', error: null },
          },
        }));
      } catch (err) {
        const isTimeout = err instanceof SectionTimeoutError;
        set((cur) => ({
          homeFeedLoading: cur.sectionStatus.madeForYou.status === 'loading',
          sectionStatus: {
            ...cur.sectionStatus,
            trending: {
              status: isTimeout ? 'timeout' : 'error',
              error:
                err instanceof Error
                  ? err.message
                  : 'Trending songs took too long to load.',
            },
          },
        }));
      } finally {
        trendingInFlight = null;
      }
    })();

    trendingInFlight = run;
    return run;
  },

  fetchSuggestionsSection: async (force = false) => {
    const state = get();
    if (suggestionsInFlight && !force) return suggestionsInFlight;

    const run = (async () => {
      set((s) => ({
        homeFeedLoading: true,
        sectionStatus: {
          ...s.sectionStatus,
          madeForYou: { status: 'loading', error: null },
        },
      }));
      try {
        const s = get();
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

        const res = await runWithTimeout(
          (signal) =>
            aurixApi.fetchHomeSuggestions(
              {
                artists,
                notInterestedTrackIds: s.notInterestedTrackIds,
                notInterestedArtists: s.notInterestedArtists,
              },
              signal
            ),
          SECTION_TIMEOUT_MS
        );

        const latestNotTracks = get().notInterestedTrackIds;
        const latestNotArtists = get().notInterestedArtists;
        const filteredMadeForYou = (res.madeForYou ?? []).filter(
          (m) =>
            isResolvableCatalogTrack(m.track) &&
            !matchesNotInterested(m.track, latestNotTracks, latestNotArtists)
        );
        get().mergeCatalogTracks(filteredMadeForYou.map((m) => m.track));

        const blendedTopArtists =
          !get().user && guestTaste && guestTaste.topArtistsByPlays.length > 0
            ? guestTaste.topArtistsByPlays.slice(0, 8)
            : res.topArtists ?? [];
        const blendedTasteProfile =
          !get().user && guestTaste?.hasHistory ? guestTaste : res.tasteProfile;
        const blendedHasHistory = Boolean(
          (!get().user && guestTaste?.hasHistory) || res.hasHistory
        );

        const ownerKey = get().user?.id || 'guest';
        saveHomeCache(
          {
            suggestions: {
              madeForYou: filteredMadeForYou,
              topArtists: blendedTopArtists,
              tasteProfile: blendedTasteProfile,
              hasHistory: blendedHasHistory,
              quotaLimited: res.quotaLimited,
              notice: res.notice,
            },
          },
          ownerKey
        );

        set((cur) => ({
          homeFeedLoading: false,
          homeFeed: {
            trendingIndia: cur.homeFeed?.trendingIndia ?? [],
            trendingIndustry: cur.homeFeed?.trendingIndustry ?? cur.trendingIndustry,
            trendingCachedAt: cur.homeFeed?.trendingCachedAt ?? res.cachedAt,
            madeForYou: filteredMadeForYou,
            topArtists: blendedTopArtists,
            tasteProfile: blendedTasteProfile,
            hasHistory: blendedHasHistory,
            youtubeConfigured: res.youtubeConfigured ?? cur.youtubeConfigured,
            quotaLimited: Boolean(cur.homeFeed?.quotaLimited || res.quotaLimited),
            notice: cur.homeFeed?.notice ?? res.notice ?? null,
          },
          sectionStatus: {
            ...cur.sectionStatus,
            madeForYou: { status: 'ready', error: null },
          },
        }));
      } catch (err) {
        const isTimeout = err instanceof SectionTimeoutError;
        set((cur) => ({
          homeFeedLoading: false,
          sectionStatus: {
            ...cur.sectionStatus,
            madeForYou: {
              status: isTimeout ? 'timeout' : 'error',
              error:
                err instanceof Error
                  ? err.message
                  : 'Made for you took too long to load.',
            },
          },
        }));
      } finally {
        suggestionsInFlight = null;
      }
    })();

    suggestionsInFlight = run;
    return run;
  },

  fetchHomeFeed: async (force = false, industryOverride) => {
    await Promise.all([
      get().fetchTrendingSection(force, industryOverride),
      get().fetchSuggestionsSection(force),
    ]);
  },

  retryHomeSection: async (section) => {
    switch (section) {
      case 'trending':
        await get().fetchTrendingSection(true);
        return;
      case 'madeForYou':
        await get().fetchSuggestionsSection(true);
        return;
      case 'songOfTheDay':
        await get().fetchSongOfTheDay(true);
        return;
      case 'friendsActivity':
        await get().refreshFriendsActivity(true);
        return;
      case 'featuredPicks':
      case 'jamRooms':
        await get().bootstrap();
        return;
    }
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
    if (prevUserId !== res.user.id) {
      liveSyncService.disconnect();
      jamSyncService.leaveRoom();
      await clearAllUserLocalCaches();
      set({
        selectedPlaylistId: null,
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
        achievements: null,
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
    if (prevUserId !== res.user.id) {
      liveSyncService.disconnect();
      jamSyncService.leaveRoom();
      await clearAllUserLocalCaches();
    }
    await configureSessionAfterAuth(res.token, res.expiresAt);
    set({
      user: res.user,
      authStatus: 'authenticated',
      authModalOpen: false,
      consolePanel: res.panel ?? null,
      selectedPlaylistId: null,
      playlists: [],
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
      achievements: null,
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
    liveSyncService.disconnect();
    jamSyncService.leaveRoom();
    await clearAllUserLocalCaches();
    set({
      activeNav: 'home',
      selectedPlaylistId: null,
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
      achievements: null,
    });
    await get().bootstrap();
    get().pushToast('Signed out');
  },

  clearExpiredSession: () => {
    if (!get().user) return;
    setAuthToken(null);
    liveSyncService.disconnect();
    jamSyncService.leaveRoom();
    void clearAllUserLocalCaches();
    set({
      activeNav: 'home',
      selectedPlaylistId: null,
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
      achievements: null,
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

  toggleFollowArtist: async (artistId, meta) => {
    if (!get().user) {
      set({ authModalOpen: true });
      get().pushToast('Sign in to follow artists');
      return;
    }
    try {
      const existing = get().artists.find((a) => a.id === artistId);
      const res = await aurixApi.toggleFollowArtist(artistId, {
        artistName: meta?.artistName || existing?.name,
        avatarUrl: meta?.avatarUrl || existing?.avatarUrl,
        region: meta?.region || existing?.region,
        genres: meta?.genres || existing?.genres,
      });
      set((s) => {
        const hasArtist = s.artists.some((a) => a.id === artistId);
        const nextArtists = hasArtist
          ? s.artists.map((a) =>
              a.id === artistId
                ? {
                    ...a,
                    ...(res.artist ?? {}),
                    followerCount: res.followerCount,
                  }
                : a
            )
          : res.artist
            ? [...s.artists, { ...res.artist, followerCount: res.followerCount }]
            : s.artists;
        return {
          follows: res.follows,
          artists: nextArtists,
        };
      });
      get().pushToast(res.following ? 'Following artist' : 'Unfollowed artist');
    } catch (err) {
      get().pushToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  },

  setAchievements: (summary) => set({ achievements: summary }),

  syncAchievements: async (opts) => {
    if (!get().user) return null;
    try {
      const timeZone =
        typeof Intl !== 'undefined'
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : undefined;
      const tzOffsetMinutes = new Date().getTimezoneOffset();
      const res = await aurixApi.syncAchievements({ timeZone, tzOffsetMinutes });
      set({ achievements: res.summary });
      if (!opts?.silent && Array.isArray(res.newlyUnlocked) && res.newlyUnlocked.length > 0) {
        for (const badge of res.newlyUnlocked) {
          get().pushToast(`Badge unlocked: ${badge.title}`);
        }
      }
      return res.summary;
    } catch {
      return null;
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
    const res = await aurixApi.createPlaylist({
      ...payload,
      isPublic: false,
      isCollaborative: false,
    });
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

  refreshFriendsActivity: async (force = false) => {
    if (!get().user) {
      set({
        friendsActivity: [],
        sectionStatus: {
          ...get().sectionStatus,
          friendsActivity: { status: 'ready', error: null },
        },
      });
      return;
    }
    if (friendsActivityInFlight && !force) return friendsActivityInFlight;

    const run = (async () => {
      set((s) => ({
        sectionStatus: {
          ...s.sectionStatus,
          friendsActivity: { status: 'loading', error: null },
        },
      }));
      try {
        const res = await runWithTimeout(
          (signal) => aurixApi.fetchFriendsActivity(signal),
          SECTION_TIMEOUT_MS
        );
        const ownerKey = get().user?.id || 'guest';
        saveHomeCache({ friendsActivity: res.items }, ownerKey);
        set((s) => ({
          friendsActivity: res.items,
          sectionStatus: {
            ...s.sectionStatus,
            friendsActivity: { status: 'ready', error: null },
          },
        }));
      } catch (err) {
        const isTimeout = err instanceof SectionTimeoutError;
        set((s) => ({
          sectionStatus: {
            ...s.sectionStatus,
            friendsActivity: {
              status: isTimeout ? 'timeout' : 'error',
              error:
                err instanceof Error ? err.message : 'Unable to load friends activity.',
            },
          },
        }));
      } finally {
        friendsActivityInFlight = null;
      }
    })();

    friendsActivityInFlight = run;
    return run;
  },

  removeFriend: async (friendId) => {
    await aurixApi.removeFriend(friendId);
    set((s) => ({
      friends: s.friends.filter((f) => f.id !== friendId),
      friendsActivity: s.friendsActivity.filter((a) => a.userId !== friendId),
    }));
    get().pushToast('Removed from friends');
  },

  fetchSongOfTheDay: async (force = false) => {
    if (songOfTheDayInFlight && !force) return songOfTheDayInFlight;

    const run = (async () => {
      set((s) => ({
        sectionStatus: {
          ...s.sectionStatus,
          songOfTheDay: { status: 'loading', error: null },
        },
      }));
      try {
        const res = await runWithTimeout(
          (signal) => aurixApi.fetchSongOfTheDay(signal),
          SECTION_TIMEOUT_MS
        );
        if (res.songOfTheDay?.track) {
          get().mergeCatalogTracks([res.songOfTheDay.track]);
        }
        const ownerKey = get().user?.id || 'guest';
        saveHomeCache({ songOfTheDay: res.songOfTheDay ?? null }, ownerKey);
        set((s) => ({
          songOfTheDay: res.songOfTheDay ?? null,
          sectionStatus: {
            ...s.sectionStatus,
            songOfTheDay: { status: 'ready', error: null },
          },
        }));
      } catch (err) {
        const isTimeout = err instanceof SectionTimeoutError;
        set((s) => ({
          sectionStatus: {
            ...s.sectionStatus,
            songOfTheDay: {
              status: isTimeout ? 'timeout' : 'error',
              error:
                err instanceof Error ? err.message : 'Unable to load Song of the day.',
            },
          },
        }));
      } finally {
        songOfTheDayInFlight = null;
      }
    })();

    songOfTheDayInFlight = run;
    return run;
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
  setServerResponseHandler(() => {
    useAurixStore.getState().markServerAwake();
  });
}

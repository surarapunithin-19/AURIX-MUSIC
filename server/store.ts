import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AdminAuditLog,
  Album,
  Artist,
  ArtistReleaseAlertRecord,
  FriendRequest,
  JamRoom,
  ListeningHistoryEntry,
  ModerationReport,
  NotificationItem,
  Playlist,
  PlaylistImportUsageRecord,
  PushDeliveryLogEntry,
  SongOfTheDayRecord,
  StoredPushSubscription,
  Track,
  TrackLyrics,
  TransliterationCacheRecord,
  UserAchievementsRecord,
  UserFeedbackEntry,
  UserPreferences,
  UserProfile,
} from '../src/types/aurix.ts';
import type { LivePresenceRecord } from './socialAndCollab.ts';
import type { TransliterationPersistence } from './transliteration.ts';
import { isPlayableYouTubeTrack } from '../src/utils/audioSync.ts';
import { normalizeSongCacheKey } from '../src/utils/audioMatching.ts';
import {
  isExcludedRegionText,
  isExcludedTrendingCandidate,
} from '../src/utils/industryTrending.ts';
import {
  formatBuiltInAvatarUrl,
  isValidBuiltInAvatarId,
} from '../src/data/builtInAvatars.ts';
import { getCachedSignedAvatarUrlSync } from './avatarService.ts';
import { hashPasswordBcrypt, verifyPasswordHash } from './authSecurity.ts';
import { resolveServerMode } from './security.ts';
import {
  checkUserConflictInSupabase,
  deleteAllSearchQueryCacheFromSupabase,
  deleteBlockedContentFromSupabase,
  deletePushSubscriptionFromSupabase,
  deleteShareLinkFromSupabase,
  deleteTrackVideoCacheEntryFromSupabase,
  deleteUserFeedbackFromSupabase,
  deleteUserFromSupabase,
  findUserByIdentifierFromSupabase,
  getMissingSupabaseEnvVars,
  incrementShareLinkOpenCountInSupabase,
  insertAdminAuditLogToSupabase,
  isSupabaseConfigured,
  deleteArtistFollowFromSupabase,
  loadAdminSettingsFromSupabase,
  loadAllShareLinksFromSupabase,
  loadAppCacheStateFromSupabase,
  loadAppStateFromSupabaseDetailed,
  loadBlockedContentFromSupabase,
  loadDailyMetricsFromSupabase,
  loadSearchQueryCacheFromSupabase,
  loadShareLinkByCodeFromSupabase,
  loadShareLinkBySongKeyFromSupabase,
  loadSingleTrackVideoCacheFromSupabase,
  loadTrackVideoCacheFromSupabase,
  loadTransliterationFromSupabase,
  loadUserByIdFromSupabaseDetailed,
  loadUserFeedbackFromSupabase,
  loadUserQueueFromSupabase,
  loadUserShareLinksFromSupabase,
  loadUsersFromSupabaseDetailed,
  loadYouTubeDailyQuotaFromSupabase,
  saveAdminSettingsToSupabase,
  saveAppCacheStateToSupabase,
  saveAppStateToSupabase,
  touchUserLastSeenInSupabase,
  updateUserFeedbackStatusInSupabase,
  upsertArtistFollowToSupabase,
  upsertArtistReleaseAlertToSupabase,
  upsertBlockedContentToSupabase,
  upsertDailyMetricToSupabase,
  upsertFriendActivityToSupabase,
  upsertFriendBlendToSupabase,
  upsertPlaylistImportUsageToSupabase,
  upsertPushSubscriptionToSupabase,
  upsertSearchQueryCacheToSupabase,
  upsertShareLinkToSupabase,
  upsertSongOfTheDayToSupabase,
  upsertTrackVideoCacheToSupabase,
  upsertTransliterationToSupabase,
  upsertUserAchievementsToSupabase,
  upsertUserFeedbackToSupabase,
  upsertUserQueueToSupabase,
  upsertUserToSupabaseDetailed,
  upsertYouTubeDailyQuotaToSupabase,
  type PersistedAdminSettings,
  type PersistedFriendBlendRow,
  type PersistedUserQueueRow,
  type SupabaseLookupResult,
  type SupabaseUserWriteResult,
} from './supabaseSync.ts';
import type { HomeSuggestionsPayload, SwrCacheEntry } from './homeCache.ts';
import {
  clearIndustryTrendingCacheForTest,
  hydrateIndustryTrendingCache,
  setIndustryTrendingPersistHandler,
  type PersistedIndustryCacheSnapshot,
} from './industryTrending.ts';
import {
  buildBlockedTargetKey,
  dailyMetrics,
  type BlockedContentItem,
  type DailyMetricPoint,
} from './adminMetrics.ts';
import { clearYouTubeSearchCaches } from './youtube.ts';
import type {
  ShareLinkPersistenceAdapter,
  StoredSongShareLink,
} from './shareLinks.ts';
import {
  getYouTubeQuotaDateKey,
  sharedSearchCache,
  youtubeQuota,
  type CachedSearchPayload,
  type PersistedSearchCacheEntry,
  type PersistedYouTubeQuotaState,
} from './youtubeQuota.ts';

export interface PersistenceStatus {
  mode: 'supabase' | 'local-dev' | 'memory-ephemeral';
  supabaseConfigured: boolean;
  accountsPersist: boolean;
  storageBlocked: boolean;
  isProduction: boolean;
  missingEnvVars: string[];
  warning: string | null;
}

export function evaluatePersistenceStatus(params: {
  isProduction: boolean;
  supabaseConfigured: boolean;
  missingEnvVars?: string[];
}): PersistenceStatus {
  const missing =
    params.missingEnvVars ??
    (params.supabaseConfigured ? [] : ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  if (params.supabaseConfigured) {
    return {
      mode: 'supabase',
      supabaseConfigured: true,
      accountsPersist: true,
      storageBlocked: false,
      isProduction: params.isProduction,
      missingEnvVars: [],
      warning: null,
    };
  }
  if (params.isProduction) {
    return {
      mode: 'memory-ephemeral',
      supabaseConfigured: false,
      accountsPersist: false,
      storageBlocked: true,
      isProduction: true,
      missingEnvVars: missing,
      warning:
        `Supabase is not connected in production (missing ${missing.join(', ')}). New sign-ups are refused and accounts will not persist until Supabase is configured.`,
    };
  }
  return {
    mode: 'local-dev',
    supabaseConfigured: false,
    accountsPersist: true,
    storageBlocked: false,
    isProduction: false,
    missingEnvVars: missing,
    warning: null,
  };
}

export interface StoredUser extends UserProfile {
  passwordHash: string;
  previousAvatarId?: string | null;
  avatarStoragePath?: string | null;
}

export interface DatabaseSchema {
  users: StoredUser[];
  artists: Artist[];
  albums: Album[];
  tracks: Track[];
  lyrics: Record<string, TrackLyrics>;
  playlists: Playlist[];
  favourites: Record<string, string[]>; // userId -> trackIds[]
  likedPlaylists: Record<string, string[]>; // userId -> playlistIds[]
  follows: Record<string, string[]>; // userId -> artistIds[]
  listeningHistory: ListeningHistoryEntry[];
  friendRequests: FriendRequest[];
  friendships: Array<{ userA: string; userB: string; createdAt: string }>;
  jamRooms: JamRoom[];
  notifications: NotificationItem[];
  reports: ModerationReport[];
  adminAuditLogs: AdminAuditLog[];
  adminPasscodeHash: string | null;
  adminSettings?: PersistedAdminSettings;
  blockedContent?: BlockedContentItem[];
  dailyMetricsHistory?: DailyMetricPoint[];
  matchedVideoCache: Record<string, Track>;
  searchQueryCache: Record<string, PersistedSearchCacheEntry>;
  youtubeDailyQuota: PersistedYouTubeQuotaState | null;
  songShareLinks?: Record<string, StoredSongShareLink>;
  livePresence?: Record<string, LivePresenceRecord>;
  lyricTransliterations?: Record<string, TransliterationCacheRecord>;
  pushSubscriptions?: StoredPushSubscription[];
  pushDeliveryLog?: PushDeliveryLogEntry[];
  songOfTheDayHistory?: SongOfTheDayRecord[];
  userFeedback?: UserFeedbackEntry[];
  industryTrendingCache?: PersistedIndustryCacheSnapshot;
  homeSuggestionsCache?: Record<string, SwrCacheEntry<HomeSuggestionsPayload>>;
  friendBlends?: Record<string, PersistedFriendBlendRow>;
  userQueues?: Record<string, PersistedUserQueueRow>;
  playlistImportUsage?: PlaylistImportUsageRecord[];
  userAchievements?: Record<string, UserAchievementsRecord>;
  artistReleaseAlerts?: ArtistReleaseAlertRecord[];
}

let activeDataDir = process.env.AURIX_DATA_DIR
  ? path.resolve(process.env.AURIX_DATA_DIR)
  : path.resolve('.aurix-data');
const getDbPath = () => path.join(activeDataDir, 'aurix-db.json');
export const getLocalSessionsFilePath = () => path.join(activeDataDir, 'aurix-sessions.json');
const { isProduction: IS_PRODUCTION_STORE } = resolveServerMode({
  nodeEnv: process.env.NODE_ENV,
  importMetaUrl: import.meta.url,
});

const DEMO_USER_IDS = new Set(['usr-kaito', 'usr-elena', 'usr-sora']);
const DEMO_PLAYLIST_IDS = new Set([
  'pl-india-monsoon',
  'pl-midnight',
  'pl-kinetic',
  'pl-nordic',
]);
const DEMO_JAM_ROOM_IDS = new Set(['jam-obsidian']);
const DEMO_TRACK_TITLES = new Set([
  'monsoon raga',
  'monsoon raga (yaman)',
  'midnight mumbai',
  'deccan echoes',
  'shyam velvet',
  'jaipur dusk',
  'charminar rain',
  'backwater stillness',
  'chandigarh midnight',
  'nocturne in glass',
  'monolith drift',
  'basalt mist',
  'silver frequency',
  'velvet static',
  'still water etude',
  'obsidian horizon',
  'kinetic silence',
]);

export function hashSecret(password: string): string {
  return hashPasswordBcrypt(password);
}

export function verifySecret(password: string, stored: string): boolean {
  return verifyPasswordHash(password, stored);
}

export function defaultPreferences(): UserPreferences {
  return {
    showListeningActivity: 'friends',
    privateSession: false,
    keepScreenOn: false,
    allowFriendRequests: 'everyone',
    allowJamInvites: 'friends',
    publicPlaylistsDefault: false,
    appearOnline: true,
    pushEnabled: false,
    notifyFriendRequests: true,
    notifyJamInvites: true,
    notifyJamStarted: true,
    notifyPlaylistInvite: true,
    notifyArtistReleases: true,
    hideBadgesFromFriends: false,
    quietHoursEnabled: false,
    quietHoursStart: '23:00',
    quietHoursEnd: '07:00',
  };
}

export function defaultAdminSettings(): PersistedAdminSettings {
  return {
    enforceAdminIpRule: true,
    adminClaimedAt: null,
    adminClaimedBy: null,
    verifiedAdminUserIds: [],
    allowSignups: true,
    requireInviteCode: false,
    inviteCode: '',
    quotaGuardPercent: 80,
    maintenanceMode: false,
    maintenanceMessage: 'AURIX is getting a quick tune-up. Back soon!',
    announcement: null,
    pinnedTrackIds: [],
    pinnedTracks: [],
  };
}

export function createEmptyDatabase(): DatabaseSchema {
  return {
    users: [],
    artists: [],
    albums: [],
    tracks: [],
    lyrics: {},
    playlists: [],
    favourites: {},
    likedPlaylists: {},
    follows: {},
    listeningHistory: [],
    friendRequests: [],
    friendships: [],
    jamRooms: [],
    notifications: [],
    reports: [],
    adminAuditLogs: [],
    adminPasscodeHash: null,
    adminSettings: defaultAdminSettings(),
    blockedContent: [],
    dailyMetricsHistory: [],
    matchedVideoCache: {},
    searchQueryCache: {},
    youtubeDailyQuota: null,
    songShareLinks: {},
    livePresence: {},
    lyricTransliterations: {},
    pushSubscriptions: [],
    pushDeliveryLog: [],
    songOfTheDayHistory: [],
    userFeedback: [],
    industryTrendingCache: {},
    homeSuggestionsCache: {},
    friendBlends: {},
    userQueues: {},
    playlistImportUsage: [],
    userAchievements: {},
    artistReleaseAlerts: [],
  };
}

function isLegacyDemoImageUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.includes('/src/assets/images/album_') ||
    url.includes('/src/assets/images/artist_portrait_')
  );
}

/**
 * Strips all legacy demo users, fake tracks, non-YouTube local MP3s, fake albums/artists,
 * demo playlists, demo Jam rooms, and stale references while keeping all real registered users
 * and real playable YouTube tracks/playlists intact.
 */
export function sanitizePersistedCatalog(schema: DatabaseSchema): {
  cleaned: DatabaseSchema;
  changed: boolean;
} {
  let changed = false;

  const users = (schema.users ?? []).filter((u) => {
    if (!u || DEMO_USER_IDS.has(u.id)) {
      changed = true;
      return false;
    }
    return true;
  });

  for (const u of users) {
    if (isLegacyDemoImageUrl(u.avatarUrl)) {
      u.avatarUrl = '';
      changed = true;
    }
    if (u.avatarId && !isValidBuiltInAvatarId(u.avatarId)) {
      u.avatarId = null;
      if (u.avatarUrl?.startsWith('aurix-avatar:')) {
        u.avatarUrl = '';
      }
      changed = true;
    }
    const rawUser = u as unknown as Record<string, unknown>;
    if ('preferredLanguages' in rawUser) {
      delete rawUser.preferredLanguages;
      changed = true;
    }
  }

  const validUserIds = new Set(users.map((u) => u.id));

  const tracks = (schema.tracks ?? []).filter((t) => {
    if (!t || !isPlayableYouTubeTrack(t)) {
      changed = true;
      return false;
    }
    const regionAndSpamMeta = [
      t.title,
      t.artistName,
      t.albumTitle,
      t.genre,
      t.rights?.rightsHolder,
    ]
      .filter(Boolean)
      .join(' ');
    if (
      t.id.startsWith('trk-in-') ||
      /^trk-\d+$/.test(t.id) ||
      DEMO_TRACK_TITLES.has((t.title || '').trim().toLowerCase()) ||
      isExcludedRegionText(regionAndSpamMeta) ||
      /\b(?:playlist|vlogs?|mashup|bass\s*boosted|non[-\s]?stop)\b/i.test(regionAndSpamMeta)
    ) {
      changed = true;
      return false;
    }
    const rawTrack = t as unknown as Record<string, unknown>;
    if ('language' in rawTrack) {
      delete rawTrack.language;
      changed = true;
    }
    return true;
  });

  const validTrackIds = new Set(tracks.map((t) => t.id));
  const validTrackAlbumIds = new Set(tracks.map((t) => t.albumId));
  const validTrackArtistIds = new Set(tracks.map((t) => t.artistId));

  const albums = (schema.albums ?? []).filter((a) => {
    if (!a || !validTrackAlbumIds.has(a.id) || isLegacyDemoImageUrl(a.coverUrl)) {
      changed = true;
      return false;
    }
    return true;
  });

  const artists = (schema.artists ?? []).filter((a) => {
    if (!a) {
      changed = true;
      return false;
    }
    const isRealOwnerArtist = Boolean(a.ownerUserId && validUserIds.has(a.ownerUserId));
    const hasPlayableTracks = validTrackArtistIds.has(a.id);
    if (!isRealOwnerArtist && !hasPlayableTracks) {
      changed = true;
      return false;
    }
    if (isLegacyDemoImageUrl(a.avatarUrl)) {
      a.avatarUrl = '';
      changed = true;
    }
    const rawArtist = a as unknown as Record<string, unknown>;
    if ('languages' in rawArtist) {
      delete rawArtist.languages;
      changed = true;
    }
    return true;
  });

  const playlists = (schema.playlists ?? [])
    .filter((p) => {
      if (!p || DEMO_PLAYLIST_IDS.has(p.id) || DEMO_USER_IDS.has(p.ownerId)) {
        changed = true;
        return false;
      }
      return true;
    })
    .map((p) => {
      const nextTrackIds = (p.trackIds ?? []).filter((tid) => validTrackIds.has(tid));
      const nextCover = isLegacyDemoImageUrl(p.coverUrl) ? '' : p.coverUrl;
      if (
        nextTrackIds.length !== (p.trackIds ?? []).length ||
        nextCover !== p.coverUrl ||
        p.isPublic ||
        p.isCollaborative ||
        p.inviteCode
      ) {
        changed = true;
      }
      return {
        ...p,
        isPublic: false,
        isCollaborative: false,
        inviteCode: null,
        coverUrl: nextCover,
        trackIds: nextTrackIds,
      };
    });

  const validPlaylistIds = new Set(playlists.map((p) => p.id));

  const favourites: Record<string, string[]> = {};
  for (const [uid, list] of Object.entries(schema.favourites ?? {})) {
    if (DEMO_USER_IDS.has(uid)) {
      changed = true;
      continue;
    }
    const clean = (list ?? []).filter((tid) => validTrackIds.has(tid));
    if (clean.length !== (list ?? []).length) changed = true;
    favourites[uid] = clean;
  }

  const likedPlaylists: Record<string, string[]> = {};
  for (const [uid, list] of Object.entries(schema.likedPlaylists ?? {})) {
    if (DEMO_USER_IDS.has(uid)) {
      changed = true;
      continue;
    }
    const clean = (list ?? []).filter((pid) => validPlaylistIds.has(pid));
    if (clean.length !== (list ?? []).length) changed = true;
    likedPlaylists[uid] = clean;
  }

  const follows: Record<string, string[]> = {};
  for (const [uid, list] of Object.entries(schema.follows ?? {})) {
    if (DEMO_USER_IDS.has(uid)) {
      changed = true;
      continue;
    }
    const clean = (list ?? []).filter((aid) => !aid.startsWith('art-kaito') && !aid.startsWith('art-aarav'));
    if (clean.length !== (list ?? []).length) changed = true;
    follows[uid] = clean;
  }

  const listeningHistory = (schema.listeningHistory ?? []).filter((h) => {
    if (!h || DEMO_USER_IDS.has(h.userId)) {
      changed = true;
      return false;
    }
    const track = h.trackSnapshot || tracks.find((t) => t.id === h.trackId);
    if (track && !isPlayableYouTubeTrack(track)) {
      changed = true;
      return false;
    }
    if (!track && !validTrackIds.has(h.trackId) && !h.trackId.startsWith('yt-')) {
      changed = true;
      return false;
    }
    return true;
  });

  const jamRooms = (schema.jamRooms ?? [])
    .filter((r) => {
      if (!r || DEMO_JAM_ROOM_IDS.has(r.id) || DEMO_USER_IDS.has(r.hostId)) {
        changed = true;
        return false;
      }
      return true;
    })
    .map((r) => {
      const cleanQueue = (r.queue ?? []).filter((item) => {
        const t = item.track || tracks.find((tr) => tr.id === item.trackId);
        return isPlayableYouTubeTrack(t);
      });
      const currentValid =
        r.playback?.currentTrackId &&
        (validTrackIds.has(r.playback.currentTrackId) || isPlayableYouTubeTrack(r.activeTrack));
      if (cleanQueue.length !== (r.queue ?? []).length || (!currentValid && r.playback?.currentTrackId)) {
        changed = true;
      }
      return {
        ...r,
        activeTrack: currentValid ? r.activeTrack : null,
        playback: currentValid
          ? r.playback
          : {
              ...r.playback,
              currentTrackId: null,
              isPlaying: false,
            },
        queue: cleanQueue,
      };
    });

  const friendships = (schema.friendships ?? []).filter(
    (f) => !DEMO_USER_IDS.has(f.userA) && !DEMO_USER_IDS.has(f.userB)
  );
  if (friendships.length !== (schema.friendships ?? []).length) changed = true;

  const friendRequests = (schema.friendRequests ?? []).filter(
    (fr) => !DEMO_USER_IDS.has(fr.senderId) && !DEMO_USER_IDS.has(fr.receiverId)
  );
  if (friendRequests.length !== (schema.friendRequests ?? []).length) changed = true;

  const notifications = (schema.notifications ?? []).filter((n) => !DEMO_USER_IDS.has(n.userId));
  if (notifications.length !== (schema.notifications ?? []).length) changed = true;

  const lyrics: Record<string, TrackLyrics> = {};
  for (const [tid, lrc] of Object.entries(schema.lyrics ?? {})) {
    if (validTrackIds.has(tid) || tid.startsWith('yt-')) {
      lyrics[tid] = lrc;
    } else {
      changed = true;
    }
  }

  for (const u of users) {
    if (u.currentTrackId && !validTrackIds.has(u.currentTrackId) && !u.currentTrackId.startsWith('yt-')) {
      u.currentTrackId = null;
      changed = true;
    }
  }

  const matchedVideoCache: Record<string, Track> = {};
  for (const [key, cachedTrack] of Object.entries(schema.matchedVideoCache ?? {})) {
    const check = cachedTrack
      ? isExcludedTrendingCandidate({
          title: cachedTrack.title,
          artistName: cachedTrack.artistName,
          albumTitle: cachedTrack.albumTitle,
          rightsHolder: cachedTrack.rights?.rightsHolder,
          durationSeconds: cachedTrack.durationSeconds,
          youtubeVideoId: cachedTrack.youtubeVideoId,
          genre: cachedTrack.genre,
          allowVideoFallback: Boolean(cachedTrack.isAudioFallback),
        })
      : { excluded: true };

    if (cachedTrack && isPlayableYouTubeTrack(cachedTrack) && !check.excluded) {
      const raw = cachedTrack as unknown as Record<string, unknown>;
      if ('language' in raw) {
        delete raw.language;
        changed = true;
      }
      matchedVideoCache[key] = cachedTrack;
    } else {
      changed = true;
    }
  }

  return {
    cleaned: {
      users,
      artists,
      albums,
      tracks,
      lyrics,
      playlists,
      favourites,
      likedPlaylists,
      follows,
      listeningHistory,
      friendRequests,
      friendships,
      jamRooms,
      notifications,
      reports: schema.reports ?? [],
      adminAuditLogs: schema.adminAuditLogs ?? [],
      adminPasscodeHash: schema.adminPasscodeHash ?? null,
      adminSettings: {
        ...defaultAdminSettings(),
        ...(schema.adminSettings ?? {}),
        enforceAdminIpRule: schema.adminSettings?.enforceAdminIpRule !== false,
      },
      blockedContent: Array.isArray(schema.blockedContent) ? schema.blockedContent : [],
      dailyMetricsHistory: Array.isArray(schema.dailyMetricsHistory)
        ? schema.dailyMetricsHistory
        : [],
      matchedVideoCache,
      searchQueryCache: schema.searchQueryCache ?? {},
      youtubeDailyQuota: schema.youtubeDailyQuota ?? null,
      songShareLinks: schema.songShareLinks ?? {},
      livePresence: schema.livePresence ?? {},
      lyricTransliterations: schema.lyricTransliterations ?? {},
      pushSubscriptions: Array.isArray(schema.pushSubscriptions) ? schema.pushSubscriptions : [],
      pushDeliveryLog: Array.isArray(schema.pushDeliveryLog) ? schema.pushDeliveryLog : [],
      songOfTheDayHistory: Array.isArray(schema.songOfTheDayHistory) ? schema.songOfTheDayHistory : [],
      userFeedback: Array.isArray(schema.userFeedback) ? schema.userFeedback : [],
      industryTrendingCache:
        schema.industryTrendingCache && typeof schema.industryTrendingCache === 'object'
          ? schema.industryTrendingCache
          : {},
      homeSuggestionsCache:
        schema.homeSuggestionsCache && typeof schema.homeSuggestionsCache === 'object'
          ? schema.homeSuggestionsCache
          : {},
      friendBlends:
        schema.friendBlends && typeof schema.friendBlends === 'object'
          ? schema.friendBlends
          : {},
      userQueues:
        schema.userQueues && typeof schema.userQueues === 'object'
          ? schema.userQueues
          : {},
      playlistImportUsage: Array.isArray(schema.playlistImportUsage)
        ? schema.playlistImportUsage
        : [],
      userAchievements:
        schema.userAchievements && typeof schema.userAchievements === 'object'
          ? schema.userAchievements
          : {},
      artistReleaseAlerts: Array.isArray(schema.artistReleaseAlerts)
        ? schema.artistReleaseAlerts
        : [],
    },
    changed,
  };
}

class AurixDatabase {
  private data: DatabaseSchema;
  private supabaseSyncTimer: NodeJS.Timeout | null = null;
  private supabaseHydrated = false;
  private supabaseHydrationPromise: Promise<boolean> | null = null;

  constructor() {
    this.data = this.load();
    const { cleaned, changed } = sanitizePersistedCatalog(this.data);
    this.data = cleaned;
    // Hydrate shared daily quota counter & 24h normalized search cache from local store
    if (this.data.youtubeDailyQuota) {
      youtubeQuota.hydrate(this.data.youtubeDailyQuota);
    }
    if (this.data.adminSettings?.quotaGuardPercent) {
      youtubeQuota.setQuotaGuardPercent(this.data.adminSettings.quotaGuardPercent);
    }
    if (this.data.dailyMetricsHistory) {
      dailyMetrics.hydrate(this.data.dailyMetricsHistory);
    }
    if (this.data.searchQueryCache) {
      sharedSearchCache.hydrate(this.data.searchQueryCache);
    }
    if (this.data.industryTrendingCache) {
      hydrateIndustryTrendingCache(this.data.industryTrendingCache);
    }
    setIndustryTrendingPersistHandler((snapshot) => {
      this.persistIndustryTrendingCache(snapshot);
    });
    youtubeQuota.setOnChange((quotaState) => {
      this.data.youtubeDailyQuota = quotaState;
      this.save();
      if (isSupabaseConfigured()) {
        void upsertYouTubeDailyQuotaToSupabase(quotaState).catch(() => {});
      }
    });
    if (changed) {
      this.save();
    }
  }

  public getPersistenceStatus(isProduction = IS_PRODUCTION_STORE): PersistenceStatus {
    const missing = getMissingSupabaseEnvVars();
    return evaluatePersistenceStatus({
      isProduction,
      supabaseConfigured: missing.length === 0,
      missingEnvVars: missing,
    });
  }

  public getAdminSettings(): PersistedAdminSettings {
    if (!this.data.adminSettings) {
      this.data.adminSettings = defaultAdminSettings();
    }
    return {
      ...defaultAdminSettings(),
      ...this.data.adminSettings,
      enforceAdminIpRule: this.data.adminSettings.enforceAdminIpRule !== false,
    };
  }

  public async updateAdminSettings(
    patch: Partial<PersistedAdminSettings>
  ): Promise<PersistedAdminSettings> {
    const next: PersistedAdminSettings = {
      ...this.getAdminSettings(),
      ...patch,
    };
    if (typeof next.quotaGuardPercent === 'number') {
      next.quotaGuardPercent = youtubeQuota.setQuotaGuardPercent(next.quotaGuardPercent);
    }
    this.data.adminSettings = next;
    if (isSupabaseConfigured()) {
      await saveAdminSettingsToSupabase(next).catch(() => false);
    }
    this.save();
    return next;
  }

  public getEnforceAdminIpRule(): boolean {
    return this.getAdminSettings().enforceAdminIpRule !== false;
  }

  public async setEnforceAdminIpRule(enabled: boolean): Promise<boolean> {
    const updated = await this.updateAdminSettings({ enforceAdminIpRule: Boolean(enabled) });
    return updated.enforceAdminIpRule;
  }

  public isAdminClaimed(): boolean {
    return Boolean(this.getAdminSettings().adminClaimedAt);
  }

  public getVerifiedAdminUserIds(): ReadonlySet<string> {
    return new Set(this.getAdminSettings().verifiedAdminUserIds ?? []);
  }

  public async claimFirstAdmin(userId: string): Promise<boolean> {
    const current = this.getAdminSettings();
    if (current.adminClaimedAt) return false;
    const user = this.data.users.find((u) => u.id === userId);
    if (!user) return false;
    const nextIds = Array.from(new Set([...(current.verifiedAdminUserIds ?? []), userId]));
    if (!user.roles.includes('admin')) {
      user.roles = [...user.roles, 'admin'];
    }
    await this.updateAdminSettings({
      adminClaimedAt: new Date().toISOString(),
      adminClaimedBy: userId,
      verifiedAdminUserIds: nextIds,
    });
    await this.persistUser(user);
    return true;
  }

  public async setUserAdminRole(userId: string, grant: boolean): Promise<boolean> {
    const user = this.data.users.find((u) => u.id === userId);
    if (!user) return false;
    const current = this.getAdminSettings();
    const idSet = new Set(current.verifiedAdminUserIds ?? []);
    if (grant) {
      idSet.add(userId);
      if (!user.roles.includes('admin')) {
        user.roles = [...user.roles, 'admin'];
      }
    } else {
      idSet.delete(userId);
      user.roles = user.roles.filter((r) => r !== 'admin');
      if (user.roles.length === 0) user.roles = ['listener'];
    }
    await this.updateAdminSettings({
      verifiedAdminUserIds: Array.from(idSet),
    });
    await this.persistUser(user);
    return true;
  }

  public touchUserLastSeen(userId: string, nowIso = new Date().toISOString()): void {
    const user = this.data.users.find((u) => u.id === userId);
    if (!user) return;
    const prevMs = user.lastSeenAt ? Date.parse(user.lastSeenAt) : 0;
    const nextMs = Date.parse(nowIso);
    user.lastSeenAt = nowIso;
    if (!Number.isFinite(prevMs) || nextMs - prevMs >= 60_000) {
      if (isSupabaseConfigured()) {
        void touchUserLastSeenInSupabase(userId, nowIso).catch(() => {});
      } else {
        this.save();
      }
    }
  }

  public getBlockedContent(): BlockedContentItem[] {
    if (!Array.isArray(this.data.blockedContent)) {
      this.data.blockedContent = [];
    }
    return this.data.blockedContent;
  }

  public async addBlockedContent(input: {
    kind: 'song' | 'artist';
    trackId?: string | null;
    youtubeVideoId?: string | null;
    title?: string | null;
    artistName?: string | null;
    reason?: string;
    blockedBy?: string | null;
  }): Promise<BlockedContentItem | null> {
    const targetKey = buildBlockedTargetKey(input);
    if (!targetKey) return null;
    const list = this.getBlockedContent();
    const existing = list.find((b) => b.targetKey === targetKey);
    if (existing) return existing;
    const item: BlockedContentItem = {
      id: `blk-${crypto.randomUUID().slice(0, 8)}`,
      kind: input.kind,
      targetKey,
      trackId: input.trackId ?? null,
      youtubeVideoId: input.youtubeVideoId ?? null,
      title: input.title ?? null,
      artistName: input.artistName ?? null,
      reason: String(input.reason || '').slice(0, 200),
      blockedBy: input.blockedBy ?? null,
      createdAt: new Date().toISOString(),
    };
    list.unshift(item);
    if (isSupabaseConfigured()) {
      await upsertBlockedContentToSupabase(item).catch(() => false);
    }
    this.save();
    return item;
  }

  public async removeBlockedContent(id: string): Promise<BlockedContentItem | null> {
    const list = this.getBlockedContent();
    const idx = list.findIndex((b) => b.id === id);
    if (idx < 0) return null;
    const [removed] = list.splice(idx, 1);
    if (isSupabaseConfigured()) {
      await deleteBlockedContentFromSupabase(id).catch(() => false);
    }
    this.save();
    return removed;
  }

  public getPinnedTracks(): Track[] {
    const settings = this.getAdminSettings();
    const pinned = Array.isArray(settings.pinnedTracks) ? settings.pinnedTracks : [];
    return pinned.slice(0, 5);
  }

  public async pinTrack(track: Track): Promise<Track[]> {
    const existing = this.getPinnedTracks().filter((t) => t.id !== track.id);
    const next = [track, ...existing].slice(0, 5);
    await this.updateAdminSettings({
      pinnedTracks: next,
      pinnedTrackIds: next.map((t) => t.id),
    });
    return next;
  }

  public async unpinTrack(trackId: string): Promise<Track[]> {
    const next = this.getPinnedTracks().filter((t) => t.id !== trackId);
    await this.updateAdminSettings({
      pinnedTracks: next,
      pinnedTrackIds: next.map((t) => t.id),
    });
    return next;
  }

  public async clearTrackVideoCacheEntry(query: string): Promise<number> {
    const raw = String(query || '').trim().toLowerCase();
    if (!raw) return 0;
    const removedKeys: string[] = [];
    for (const [key, track] of Object.entries(this.data.matchedVideoCache)) {
      if (
        key.toLowerCase() === raw ||
        key.toLowerCase().includes(raw) ||
        track.id.toLowerCase() === raw ||
        String(track.youtubeVideoId || '').toLowerCase() === raw ||
        track.title.toLowerCase().includes(raw)
      ) {
        removedKeys.push(key);
        delete this.data.matchedVideoCache[key];
      }
    }
    if (removedKeys.length > 0) {
      if (isSupabaseConfigured()) {
        await Promise.all(
          removedKeys.map((k) => deleteTrackVideoCacheEntryFromSupabase(k).catch(() => false))
        );
      }
      this.save();
    }
    return removedKeys.length;
  }

  public async clearAllSearchCaches(): Promise<void> {
    sharedSearchCache.clear();
    clearYouTubeSearchCaches();
    this.data.searchQueryCache = {};
    if (isSupabaseConfigured()) {
      await deleteAllSearchQueryCacheFromSupabase().catch(() => false);
    }
    this.save();
  }

  public getPersistedHomeSuggestionsCache(): Record<
    string,
    SwrCacheEntry<HomeSuggestionsPayload>
  > {
    return this.data.homeSuggestionsCache ?? {};
  }

  public persistIndustryTrendingCache(snapshot: PersistedIndustryCacheSnapshot): void {
    this.data.industryTrendingCache = snapshot;
    if (isSupabaseConfigured()) {
      void saveAppCacheStateToSupabase('home_trending_cache_v1', snapshot).catch(() => false);
    }
    this.save();
  }

  public persistHomeSuggestionsCache(
    snapshot: Record<string, SwrCacheEntry<HomeSuggestionsPayload>>
  ): void {
    this.data.homeSuggestionsCache = snapshot;
    if (isSupabaseConfigured()) {
      void saveAppCacheStateToSupabase('home_suggestions_cache_v1', snapshot).catch(() => false);
    }
    this.save();
  }

  public async clearTrendingCachesPersisted(): Promise<void> {
    clearIndustryTrendingCacheForTest();
    this.data.industryTrendingCache = {};
    if (isSupabaseConfigured()) {
      await saveAppCacheStateToSupabase('home_trending_cache_v1', {}).catch(() => false);
    }
    this.save();
  }

  public async updateFeedbackStatus(
    id: string,
    status: 'new' | 'done'
  ): Promise<UserFeedbackEntry | null> {
    if (!Array.isArray(this.data.userFeedback)) return null;
    const item = this.data.userFeedback.find((f) => f.id === id);
    if (!item) return null;
    item.status = status;
    item.resolvedAt = status === 'done' ? new Date().toISOString() : null;
    if (isSupabaseConfigured()) {
      await updateUserFeedbackStatusInSupabase(id, status, item.resolvedAt).catch(() => false);
    }
    this.save();
    return item;
  }

  public async deleteFeedback(id: string): Promise<boolean> {
    if (!Array.isArray(this.data.userFeedback)) return false;
    const before = this.data.userFeedback.length;
    this.data.userFeedback = this.data.userFeedback.filter((f) => f.id !== id);
    if (this.data.userFeedback.length === before) return false;
    if (isSupabaseConfigured()) {
      await deleteUserFeedbackFromSupabase(id).catch(() => false);
    }
    this.save();
    return true;
  }

  public async listAllShareLinks(): Promise<StoredSongShareLink[]> {
    if (isSupabaseConfigured()) {
      const remote = await loadAllShareLinksFromSupabase(500);
      if (Array.isArray(remote)) {
        if (!this.data.songShareLinks) this.data.songShareLinks = {};
        for (const r of remote) {
          this.data.songShareLinks[r.code] = r;
        }
        return remote;
      }
    }
    return Object.values(this.data.songShareLinks ?? {}).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
  }

  public async deleteShareLink(code: string): Promise<boolean> {
    const clean = String(code || '').trim();
    if (!clean) return false;
    const existed = Boolean(this.data.songShareLinks?.[clean]);
    if (this.data.songShareLinks && clean in this.data.songShareLinks) {
      delete this.data.songShareLinks[clean];
    }
    let remoteDeleted = false;
    if (isSupabaseConfigured()) {
      remoteDeleted = await deleteShareLinkFromSupabase(clean).catch(() => false);
    }
    if (existed || remoteDeleted) {
      this.save();
      return true;
    }
    return false;
  }

  public async deleteUserCascade(userId: string): Promise<boolean> {
    const idx = this.data.users.findIndex((u) => u.id === userId);
    if (idx < 0) return false;
    this.data.users.splice(idx, 1);
    delete this.data.favourites[userId];
    delete this.data.likedPlaylists[userId];
    delete this.data.follows[userId];
    if (this.data.livePresence) delete this.data.livePresence[userId];
    this.data.playlists = this.data.playlists.filter((p) => p.ownerId !== userId);
    for (const pl of this.data.playlists) {
      if (Array.isArray(pl.collaborators)) {
        pl.collaborators = pl.collaborators.filter((c) => c.userId !== userId);
      }
    }
    this.data.listeningHistory = this.data.listeningHistory.filter((h) => h.userId !== userId);
    this.data.friendRequests = this.data.friendRequests.filter(
      (fr) => fr.senderId !== userId && fr.receiverId !== userId
    );
    this.data.friendships = this.data.friendships.filter(
      (f) => f.userA !== userId && f.userB !== userId
    );
    this.data.notifications = this.data.notifications.filter((n) => n.userId !== userId);
    if (Array.isArray(this.data.pushSubscriptions)) {
      this.data.pushSubscriptions = this.data.pushSubscriptions.filter((s) => s.userId !== userId);
    }
    if (Array.isArray(this.data.songOfTheDayHistory)) {
      this.data.songOfTheDayHistory = this.data.songOfTheDayHistory.filter((s) => s.userId !== userId);
    }
    if (this.data.userQueues) delete this.data.userQueues[userId];
    if (this.data.userAchievements) delete this.data.userAchievements[userId];
    if (Array.isArray(this.data.playlistImportUsage)) {
      this.data.playlistImportUsage = this.data.playlistImportUsage.filter((r) => r.userId !== userId);
    }
    if (Array.isArray(this.data.artistReleaseAlerts)) {
      this.data.artistReleaseAlerts = this.data.artistReleaseAlerts.filter((r) => r.userId !== userId);
    }
    if (this.data.friendBlends) {
      for (const [k, b] of Object.entries(this.data.friendBlends)) {
        if (b.userA === userId || b.userB === userId) {
          delete this.data.friendBlends[k];
        }
      }
    }
    for (const room of this.data.jamRooms) {
      room.participants = room.participants.filter((p) => p.userId !== userId);
      if (room.hostId === userId) {
        room.isActive = false;
      }
    }
    const settings = this.getAdminSettings();
    if (settings.verifiedAdminUserIds?.includes(userId)) {
      await this.updateAdminSettings({
        verifiedAdminUserIds: settings.verifiedAdminUserIds.filter((id) => id !== userId),
      });
    }
    await this.removeUser(userId);
    return true;
  }

  public syncTodayDailyMetrics(): void {
    const today = dailyMetrics.getToday();
    this.data.dailyMetricsHistory = dailyMetrics.exportAll();
    if (isSupabaseConfigured()) {
      void upsertDailyMetricToSupabase(today).catch(() => {});
    }
  }

  public isSupabaseHydrated(): boolean {
    return this.supabaseHydrated;
  }

  public async ensureHydratedFromSupabase(): Promise<boolean> {
    if (!isSupabaseConfigured()) return false;
    if (this.supabaseHydrated) return true;
    if (this.supabaseHydrationPromise) {
      return this.supabaseHydrationPromise;
    }
    this.supabaseHydrationPromise = this.hydrateFromSupabase().finally(() => {
      this.supabaseHydrationPromise = null;
    });
    return this.supabaseHydrationPromise;
  }

  public async hydrateFromSupabase(): Promise<boolean> {
    if (!isSupabaseConfigured()) return false;
    try {
      const todayKey = getYouTubeQuotaDateKey();
      const [
        remoteUsersResult,
        remoteStateResult,
        remoteVideoCache,
        remoteQuota,
        remoteAdminSettings,
        remoteBlocked,
        remoteDailyMetrics,
        remoteFeedback,
        remoteTrendingCache,
        remoteHomeSuggestionsCache,
      ] = await Promise.all([
        loadUsersFromSupabaseDetailed(),
        loadAppStateFromSupabaseDetailed(),
        loadTrackVideoCacheFromSupabase(),
        loadYouTubeDailyQuotaFromSupabase(todayKey),
        loadAdminSettingsFromSupabase(),
        loadBlockedContentFromSupabase(),
        loadDailyMetricsFromSupabase(30),
        loadUserFeedbackFromSupabase(),
        loadAppCacheStateFromSupabase<PersistedIndustryCacheSnapshot>('home_trending_cache_v1'),
        loadAppCacheStateFromSupabase<Record<string, SwrCacheEntry<HomeSuggestionsPayload>>>(
          'home_suggestions_cache_v1'
        ),
      ]);

      // CRITICAL: If either public.users or aurix_app_state 'primary' failed transiently,
      // abort full hydration so we NEVER overwrite persisted cloud state with partial/empty data.
      if (!remoteUsersResult.ok || !remoteStateResult.ok) {
        if (remoteUsersResult.ok && Array.isArray(remoteUsersResult.data)) {
          for (const ru of remoteUsersResult.data) {
            if (!this.data.users.some((u) => u.id === ru.id)) {
              this.data.users.push(ru);
            }
          }
        }
        console.warn(
          `[AURIX] Supabase hydration deferred (usersOk=${remoteUsersResult.ok}: ${remoteUsersResult.error ?? 'ok'}, stateOk=${remoteStateResult.ok}: ${remoteStateResult.error ?? 'ok'}). Remote state preserved; will retry.`
        );
        return false;
      }

      const remoteUsers = remoteUsersResult.data ?? [];
      const remoteState = remoteStateResult.data;

      const mergedAdminSettings: PersistedAdminSettings = {
        ...defaultAdminSettings(),
        ...((remoteState as Partial<DatabaseSchema> | null)?.adminSettings ?? {}),
        ...(remoteAdminSettings ?? {}),
      };
      mergedAdminSettings.enforceAdminIpRule = mergedAdminSettings.enforceAdminIpRule !== false;

      const merged: DatabaseSchema = {
        ...createEmptyDatabase(),
        ...(IS_PRODUCTION_STORE ? {} : this.data),
        ...(remoteState ?? {}),
        adminSettings: mergedAdminSettings,
        blockedContent:
          remoteBlocked.length > 0
            ? remoteBlocked
            : Array.isArray((remoteState as Partial<DatabaseSchema> | null)?.blockedContent)
              ? ((remoteState as Partial<DatabaseSchema>).blockedContent as BlockedContentItem[])
              : [],
        dailyMetricsHistory:
          remoteDailyMetrics.length > 0
            ? remoteDailyMetrics
            : Array.isArray((remoteState as Partial<DatabaseSchema> | null)?.dailyMetricsHistory)
              ? ((remoteState as Partial<DatabaseSchema>).dailyMetricsHistory as DailyMetricPoint[])
              : [],
        userFeedback:
          remoteFeedback.length > 0
            ? remoteFeedback
            : Array.isArray((remoteState as Partial<DatabaseSchema> | null)?.userFeedback)
              ? ((remoteState as Partial<DatabaseSchema>).userFeedback as UserFeedbackEntry[])
              : [],
        matchedVideoCache: {
          ...(remoteState?.matchedVideoCache ?? {}),
          ...remoteVideoCache,
        },
        searchQueryCache: remoteState?.searchQueryCache ?? {},
        youtubeDailyQuota: remoteQuota ?? remoteState?.youtubeDailyQuota ?? null,
        likedPlaylists: remoteState?.likedPlaylists ?? {},
        favourites: remoteState?.favourites ?? {},
        follows: remoteState?.follows ?? {},
        listeningHistory: Array.isArray(remoteState?.listeningHistory)
          ? remoteState.listeningHistory
          : [],
        friendRequests: Array.isArray(remoteState?.friendRequests)
          ? remoteState.friendRequests
          : [],
        friendships: Array.isArray(remoteState?.friendships) ? remoteState.friendships : [],
        jamRooms: Array.isArray(remoteState?.jamRooms) ? remoteState.jamRooms : [],
        notifications: Array.isArray(remoteState?.notifications) ? remoteState.notifications : [],
        reports: Array.isArray(remoteState?.reports) ? remoteState.reports : [],
        adminAuditLogs: Array.isArray(remoteState?.adminAuditLogs)
          ? remoteState.adminAuditLogs
          : [],
        industryTrendingCache:
          remoteTrendingCache ?? remoteState?.industryTrendingCache ?? {},
        homeSuggestionsCache:
          remoteHomeSuggestionsCache ?? remoteState?.homeSuggestionsCache ?? {},
      };

      // Merge users safely across public.users (authoritative), aurix_app_state.users (legacy backfill),
      // and any in-memory registrations created during boot. Never drop accounts.
      const mergedUserMap = new Map<string, StoredUser>();
      for (const localUser of this.data.users) {
        if (localUser?.id) mergedUserMap.set(localUser.id, localUser);
      }
      const remoteUserIds = new Set(remoteUsers.map((u) => u.id));
      for (const legacyUser of remoteState?.users ?? []) {
        if (!legacyUser?.id) continue;
        mergedUserMap.set(legacyUser.id, legacyUser);
        if (!remoteUserIds.has(legacyUser.id)) {
          void upsertUserToSupabaseDetailed(legacyUser).catch(() => {});
        }
      }
      for (const authoritativeUser of remoteUsers) {
        if (authoritativeUser?.id) {
          mergedUserMap.set(authoritativeUser.id, authoritativeUser);
        }
      }
      merged.users = Array.from(mergedUserMap.values());

      const { cleaned, changed } = sanitizePersistedCatalog(merged);
      this.data = cleaned;
      youtubeQuota.hydrate(cleaned.youtubeDailyQuota);
      if (cleaned.adminSettings?.quotaGuardPercent) {
        youtubeQuota.setQuotaGuardPercent(cleaned.adminSettings.quotaGuardPercent);
      }
      dailyMetrics.hydrate(cleaned.dailyMetricsHistory);
      sharedSearchCache.hydrate(cleaned.searchQueryCache);
      hydrateIndustryTrendingCache(cleaned.industryTrendingCache);
      this.supabaseHydrated = true;
      if (changed || !remoteState) {
        await saveAppStateToSupabase(this.data);
      }
      return true;
    } catch (err) {
      console.warn(
        IS_PRODUCTION_STORE
          ? '[AURIX] Supabase hydration failed in production; will retry and preserve remote state:'
          : '[AURIX] Supabase hydration failed; continuing with local .aurix-data store:',
        err
      );
      return false;
    }
  }

  public async ensureUserLoadedDetailed(userId: string): Promise<SupabaseLookupResult<StoredUser>> {
    const existing = this.data.users.find((u) => u.id === userId);
    if (existing) return { ok: true, data: existing };
    if (!isSupabaseConfigured()) return { ok: true, data: null };
    const remote = await loadUserByIdFromSupabaseDetailed(userId);
    if (!remote.ok) return remote;
    if (!remote.data) return { ok: true, data: null };
    if (!this.data.users.some((u) => u.id === remote.data!.id)) {
      this.data.users.push(remote.data);
    }
    return { ok: true, data: remote.data };
  }

  public async ensureUserLoaded(userId: string): Promise<StoredUser | null> {
    const res = await this.ensureUserLoadedDetailed(userId);
    return res.ok ? res.data : null;
  }

  public async findOrLoadUserByIdentifier(
    identifier: string
  ): Promise<SupabaseLookupResult<StoredUser>> {
    const normalizedId = identifier.trim().toLowerCase();
    const localMatch = this.data.users.find(
      (u) =>
        u.email.trim().toLowerCase() === normalizedId ||
        u.username.trim().toLowerCase() === normalizedId
    );
    if (localMatch) {
      return { ok: true, data: localMatch };
    }
    if (!isSupabaseConfigured()) {
      return { ok: true, data: null };
    }
    const remoteRes = await findUserByIdentifierFromSupabase(normalizedId);
    if (!remoteRes.ok) {
      return remoteRes;
    }
    if (!remoteRes.data) {
      return { ok: true, data: null };
    }
    const idx = this.data.users.findIndex((u) => u.id === remoteRes.data!.id);
    if (idx >= 0) {
      this.data.users[idx] = remoteRes.data;
    } else {
      this.data.users.push(remoteRes.data);
    }
    return { ok: true, data: remoteRes.data };
  }

  public async checkUserAvailability(
    email: string,
    username: string
  ): Promise<{
    ok: boolean;
    conflict?: 'email' | 'username';
    transient?: boolean;
    error?: string;
  }> {
    const normEmail = email.trim().toLowerCase();
    const normUsername = username.trim().toLowerCase();
    if (this.data.users.some((u) => u.email.trim().toLowerCase() === normEmail)) {
      return { ok: true, conflict: 'email' };
    }
    if (this.data.users.some((u) => u.username.trim().toLowerCase() === normUsername)) {
      return { ok: true, conflict: 'username' };
    }
    if (!isSupabaseConfigured()) {
      return { ok: true };
    }
    return checkUserConflictInSupabase(normEmail, normUsername);
  }

  public async persistUserStrict(user: StoredUser): Promise<SupabaseUserWriteResult> {
    if (isSupabaseConfigured()) {
      const writeRes = await upsertUserToSupabaseDetailed(user);
      if (!writeRes.ok) {
        return writeRes;
      }
    }
    this.save();
    return { ok: true };
  }

  public rollbackUnpersistedUser(userId: string): void {
    this.data.users = this.data.users.filter((u) => u.id !== userId);
    this.data.artists = this.data.artists.filter((a) => a.ownerUserId !== userId);
    this.data.notifications = this.data.notifications.filter((n) => n.userId !== userId);
  }

  public async persistUser(user: StoredUser): Promise<void> {
    await this.persistUserStrict(user);
  }

  public async removeUser(userId: string): Promise<void> {
    if (isSupabaseConfigured()) {
      await deleteUserFromSupabase(userId);
    }
    this.save();
  }

  private scheduleSupabaseSync(): void {
    if (!isSupabaseConfigured() || !this.supabaseHydrated) return;
    if (this.supabaseSyncTimer) {
      clearTimeout(this.supabaseSyncTimer);
    }
    this.supabaseSyncTimer = setTimeout(() => {
      this.supabaseSyncTimer = null;
      void saveAppStateToSupabase(this.data).catch((err) => {
        console.warn('[AURIX] Background Supabase state sync failed:', err);
      });
    }, 350);
  }

  public getCachedVideoMatch(title: string, artist: string): Track | null {
    const key = normalizeSongCacheKey(title, artist);
    if (!key || key === '::') return null;
    const direct = this.data.matchedVideoCache[key];
    if (direct && isPlayableYouTubeTrack(direct)) {
      return direct;
    }
    const found = this.data.tracks.find(
      (t) =>
        isPlayableYouTubeTrack(t) &&
        normalizeSongCacheKey(t.title, t.artistName) === key
    );
    return found ?? null;
  }

  public async getCachedVideoMatchAsync(title: string, artist: string): Promise<Track | null> {
    const localHit = this.getCachedVideoMatch(title, artist);
    if (localHit) return localHit;
    const key = normalizeSongCacheKey(title, artist);
    if (!key || key === '::' || !isSupabaseConfigured()) return null;
    const remoteHit = await loadSingleTrackVideoCacheFromSupabase(key);
    if (remoteHit && isPlayableYouTubeTrack(remoteHit)) {
      this.data.matchedVideoCache[key] = remoteHit;
      return remoteHit;
    }
    return null;
  }

  public saveCachedVideoMatch(
    title: string,
    artist: string,
    track: Track,
    options?: { forceReplace?: boolean }
  ): boolean {
    if (!isPlayableYouTubeTrack(track)) return false;
    const key = normalizeSongCacheKey(title, artist);
    if (!key || key === '::') return false;
    const existing = this.data.matchedVideoCache[key];
    // Never replace a verified non-fallback audio match with a fallback video upload unless explicitly replacing a broken match
    if (!options?.forceReplace && existing && !existing.isAudioFallback && track.isAudioFallback) {
      return false;
    }
    if (existing && existing.youtubeVideoId === track.youtubeVideoId && existing.coverUrl === track.coverUrl) {
      return false;
    }
    this.data.matchedVideoCache[key] = track;
    // Keep track -> YouTube video ID mappings permanently (high safety ceiling of 10,000 entries)
    const keys = Object.keys(this.data.matchedVideoCache);
    if (keys.length > 10000) {
      for (const oldKey of keys.slice(0, keys.length - 9500)) {
        delete this.data.matchedVideoCache[oldKey];
      }
    }
    if (isSupabaseConfigured()) {
      void upsertTrackVideoCacheToSupabase(key, track).catch(() => {});
    }
    return true;
  }

  public async getSharedSearchCache(queryKey: string): Promise<CachedSearchPayload | null> {
    if (!queryKey) return null;
    const localHit = sharedSearchCache.get(queryKey);
    if (localHit) return localHit;
    if (isSupabaseConfigured()) {
      const remoteHit = await loadSearchQueryCacheFromSupabase(queryKey);
      if (remoteHit) {
        sharedSearchCache.hydrate([remoteHit]);
        return remoteHit.payload;
      }
    }
    return null;
  }

  public saveSharedSearchCache(queryKey: string, payload: CachedSearchPayload): void {
    if (!queryKey) return;
    const entry = sharedSearchCache.set(queryKey, payload);
    if (!entry) return;
    this.data.searchQueryCache = sharedSearchCache.exportPersisted();
    this.save();
    if (isSupabaseConfigured()) {
      void upsertSearchQueryCacheToSupabase(entry).catch(() => {});
    }
  }

  public ensureTracksCached(candidates: Track[], maxCacheSize = 240): number {
    let added = 0;
    const byId = new Map(this.data.tracks.map((t) => [t.id, t]));
    for (const track of candidates) {
      if (!isPlayableYouTubeTrack(track)) continue;
      if (isExcludedRegionText(`${track.title} ${track.artistName} ${track.genre}`)) continue;
      this.saveCachedVideoMatch(track.title, track.artistName, track);
      if (!byId.has(track.id)) {
        this.data.tracks.unshift({
          ...track,
          approvalStatus: 'approved',
        });
        byId.set(track.id, track);
        added += 1;
      }
    }
    if (this.data.tracks.length > maxCacheSize) {
      const protectedIds = new Set<string>();
      for (const favList of Object.values(this.data.favourites)) {
        for (const id of favList) protectedIds.add(id);
      }
      for (const pl of this.data.playlists) {
        for (const id of pl.trackIds) protectedIds.add(id);
      }
      for (const hist of this.data.listeningHistory.slice(0, 120)) {
        protectedIds.add(hist.trackId);
      }
      const keptProtected = this.data.tracks.filter((t) => protectedIds.has(t.id));
      const remaining = this.data.tracks
        .filter((t) => !protectedIds.has(t.id))
        .slice(0, Math.max(40, maxCacheSize - keptProtected.length));
      this.data.tracks = [...keptProtected, ...remaining];
    }
    return added;
  }

  private load(): DatabaseSchema {
    // Never load local account files in production or when Supabase is configured.
    if (IS_PRODUCTION_STORE || isSupabaseConfigured()) {
      return createEmptyDatabase();
    }
    try {
      const dbPath = getDbPath();
      if (fs.existsSync(dbPath)) {
        const raw = fs.readFileSync(dbPath, 'utf-8');
        const parsed = JSON.parse(raw) as DatabaseSchema;
        if (parsed && Array.isArray(parsed.users)) {
          return {
            ...createEmptyDatabase(),
            ...parsed,
          };
        }
      }
    } catch (err) {
      console.error('Failed to read existing AURIX database, initializing clean state:', err);
    }
    const empty = createEmptyDatabase();
    this.data = empty;
    this.save();
    return empty;
  }

  public get state(): DatabaseSchema {
    return this.data;
  }

  public save(): void {
    // Do not write local files for accounts/state in production or when Supabase is configured.
    if (!IS_PRODUCTION_STORE && !isSupabaseConfigured()) {
      const tryWrite = (dir: string) => {
        fs.mkdirSync(dir, { recursive: true });
        const target = path.join(dir, 'aurix-db.json');
        const tmp = `${target}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf-8');
        fs.renameSync(tmp, target);
      };

      try {
        tryWrite(activeDataDir);
      } catch {
        const fallbackDir = path.join(os.tmpdir(), 'aurix-data');
        activeDataDir = fallbackDir;
        try {
          tryWrite(fallbackDir);
        } catch (err) {
          console.warn('Unable to persist AURIX database to disk; continuing in memory:', err);
        }
      }
    }

    this.scheduleSupabaseSync();
  }

  public sanitizeUser(
    u: StoredUser,
    options?: { isOwnerAdmin?: boolean }
  ): UserProfile {
    const {
      passwordHash: _ignoredPw,
      previousAvatarId: _ignoredPrevAvatar,
      avatarStoragePath,
      ...profile
    } = u;

    let resolvedAvatarUrl = profile.avatarUrl || '';
    if (avatarStoragePath) {
      const cachedSigned = getCachedSignedAvatarUrlSync(u.id);
      if (cachedSigned) {
        resolvedAvatarUrl = cachedSigned;
      }
    } else if (u.avatarId && isValidBuiltInAvatarId(u.avatarId)) {
      resolvedAvatarUrl = formatBuiltInAvatarUrl(u.avatarId);
    }

    // Never trust a DB/stored 'admin' role flag: only the server-side owner allowlist grants isAdmin.
    const safeRoles: UserProfile['roles'] = (profile.roles ?? ['listener']).filter((r) => r !== 'admin');
    if (options?.isOwnerAdmin) {
      safeRoles.push('admin');
    }

    return {
      ...profile,
      roles: safeRoles.length > 0 ? safeRoles : ['listener'],
      emailVerified: u.emailVerified !== false,
      isAdmin: Boolean(options?.isOwnerAdmin),
      avatarUrl: resolvedAvatarUrl,
      avatarId: u.avatarId ?? null,
    };
  }

  public syncUserAvatarReferences(user: StoredUser): void {
    const resolvedUrl = this.sanitizeUser(user).avatarUrl;
    for (const artist of this.data.artists) {
      if (artist.ownerUserId === user.id) {
        artist.avatarUrl = resolvedUrl;
      }
    }
    for (const req of this.data.friendRequests) {
      if (req.senderId === user.id) {
        req.senderAvatar = resolvedUrl;
      }
    }
    for (const room of this.data.jamRooms) {
      for (const participant of room.participants) {
        if (participant.userId === user.id) {
          participant.avatarUrl = resolvedUrl;
          participant.avatarId = user.avatarId ?? null;
        }
      }
      for (const msg of room.messages) {
        if (msg.userId === user.id) {
          msg.userAvatar = resolvedUrl;
        }
      }
    }
  }

  public addAuditLog(
    admin: UserProfile,
    action: string,
    targetType: string,
    targetId: string,
    details: string,
    extra?: { ipAddress?: string | null; outcome?: 'allowed' | 'blocked' }
  ): AdminAuditLog {
    const log: AdminAuditLog = {
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      adminId: admin.id,
      adminName: admin.displayName,
      action,
      targetType,
      targetId,
      details,
      ipAddress: extra?.ipAddress ?? null,
      outcome: extra?.outcome ?? 'allowed',
      createdAt: new Date().toISOString(),
    };
    this.data.adminAuditLogs.unshift(log);
    if (this.data.adminAuditLogs.length > 200) {
      this.data.adminAuditLogs.length = 200;
    }
    if (isSupabaseConfigured()) {
      void insertAdminAuditLogToSupabase(log).catch(() => {});
    }
    this.save();
    return log;
  }

  public addBlockedAdminAuditLog(params: {
    user?: StoredUser | null;
    clientIp: string;
    path: string;
    reason: string;
  }): AdminAuditLog {
    const actorLabel = params.user ? `@${params.user.username}` : 'Anonymous';
    const safePath = String(params.path || '/api/admin').slice(0, 120);
    const safeIp = params.clientIp || 'unknown';
    const log: AdminAuditLog = {
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      adminId: params.user?.id ?? 'anonymous',
      adminName: actorLabel,
      action: 'ADMIN_ACCESS_BLOCKED',
      targetType: 'admin_route',
      targetId: safePath,
      details: `Blocked ${actorLabel} from IP ${safeIp} (${params.reason})`,
      ipAddress: safeIp,
      outcome: 'blocked',
      createdAt: new Date().toISOString(),
    };
    this.data.adminAuditLogs.unshift(log);
    if (this.data.adminAuditLogs.length > 200) {
      this.data.adminAuditLogs.length = 200;
    }
    if (isSupabaseConfigured()) {
      void insertAdminAuditLogToSupabase(log).catch(() => {});
    }
    this.save();
    return log;
  }

  public addNotification(
    userId: string,
    category: NotificationItem['category'],
    title: string,
    body: string
  ): NotificationItem {
    const item: NotificationItem = {
      id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
      userId,
      category,
      title,
      body,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    this.data.notifications.unshift(item);
    this.save();
    return item;
  }

  public getShareLinkPersistenceAdapter(): ShareLinkPersistenceAdapter {
    const ensureMap = (): Record<string, StoredSongShareLink> => {
      if (!this.data.songShareLinks || typeof this.data.songShareLinks !== 'object') {
        this.data.songShareLinks = {};
      }
      return this.data.songShareLinks;
    };

    return {
      findByCode: async (code: string): Promise<StoredSongShareLink | null> => {
        if (isSupabaseConfigured()) {
          const remote = await loadShareLinkByCodeFromSupabase(code);
          if (remote) {
            ensureMap()[remote.code] = remote;
            return remote;
          }
        }
        return ensureMap()[code] ?? null;
      },
      findBySongKey: async (songKey: string): Promise<StoredSongShareLink | null> => {
        if (isSupabaseConfigured()) {
          const remote = await loadShareLinkBySongKeyFromSupabase(songKey);
          if (remote) {
            ensureMap()[remote.code] = remote;
            return remote;
          }
        }
        const local = Object.values(ensureMap()).find((item) => item.songKey === songKey);
        return local ?? null;
      },
      save: async (record: StoredSongShareLink): Promise<void> => {
        ensureMap()[record.code] = record;
        if (isSupabaseConfigured()) {
          await upsertShareLinkToSupabase(record);
        }
        this.save();
      },
      incrementOpenCount: async (code: string): Promise<number | null> => {
        if (isSupabaseConfigured()) {
          const next = await incrementShareLinkOpenCountInSupabase(code);
          if (typeof next === 'number') {
            const existing = ensureMap()[code];
            if (existing) {
              existing.openCount = next;
            }
            return next;
          }
        }
        const local = ensureMap()[code];
        if (!local) return null;
        local.openCount = Math.max(0, Math.floor(Number(local.openCount) || 0)) + 1;
        this.save();
        return local.openCount;
      },
      listByCreator: async (userId: string): Promise<StoredSongShareLink[]> => {
        if (isSupabaseConfigured()) {
          const remote = await loadUserShareLinksFromSupabase(userId);
          if (Array.isArray(remote)) {
            for (const r of remote) {
              ensureMap()[r.code] = r;
            }
            return remote;
          }
        }
        return Object.values(ensureMap())
          .filter((item) => item.createdBy === userId)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .slice(0, 50);
      },
    };
  }

  public getTransliterationPersistence(): TransliterationPersistence {
    const ensureMap = (): Record<string, TransliterationCacheRecord> => {
      if (!this.data.lyricTransliterations || typeof this.data.lyricTransliterations !== 'object') {
        this.data.lyricTransliterations = {};
      }
      return this.data.lyricTransliterations;
    };

    return {
      getCached: async (trackId: string) => {
        const local = ensureMap()[trackId];
        if (local) return local;
        if (isSupabaseConfigured()) {
          const remote = await loadTransliterationFromSupabase(trackId);
          if (remote) {
            ensureMap()[trackId] = remote;
            return remote;
          }
        }
        return null;
      },
      saveCached: async (record: TransliterationCacheRecord) => {
        ensureMap()[record.trackId] = record;
        if (isSupabaseConfigured()) {
          void upsertTransliterationToSupabase(record).catch(() => {});
        }
        this.save();
      },
    };
  }

  public updateUserLivePresence(params: {
    userId: string;
    trackId: string | null;
    trackSnapshot?: Track | null;
    isPlaying: boolean;
    jamRoomId?: string | null;
    jamRoomCode?: string | null;
  }): void {
    if (!this.data.livePresence) this.data.livePresence = {};
    const nowIso = new Date().toISOString();
    this.data.livePresence[params.userId] = {
      userId: params.userId,
      trackId: params.trackId,
      trackSnapshot: params.trackSnapshot ?? null,
      isPlaying: params.isPlaying,
      updatedAt: nowIso,
    };
    const user = this.data.users.find((u) => u.id === params.userId);
    if (user) {
      if (params.trackId) user.currentTrackId = params.trackId;
      if (isSupabaseConfigured()) {
        void upsertFriendActivityToSupabase({
          userId: params.userId,
          trackId: params.trackId,
          trackSnapshot: params.trackSnapshot ?? null,
          jamRoomId: params.jamRoomId ?? null,
          jamRoomCode: params.jamRoomCode ?? null,
          isPlaying: params.isPlaying,
          shareEnabled: user.preferences.showListeningActivity !== 'nobody',
          privateSession: Boolean(user.preferences.privateSession),
          updatedAt: nowIso,
        }).catch(() => {});
      }
    }
  }

  public upsertPushSubscription(sub: StoredPushSubscription): void {
    if (!Array.isArray(this.data.pushSubscriptions)) this.data.pushSubscriptions = [];
    const idx = this.data.pushSubscriptions.findIndex((s) => s.endpoint === sub.endpoint);
    if (idx >= 0) {
      this.data.pushSubscriptions[idx] = sub;
    } else {
      this.data.pushSubscriptions.push(sub);
    }
    if (isSupabaseConfigured()) {
      void upsertPushSubscriptionToSupabase(sub).catch(() => {});
    }
    this.save();
  }

  public removePushSubscription(endpoint: string, userId?: string): void {
    if (!Array.isArray(this.data.pushSubscriptions)) return;
    this.data.pushSubscriptions = this.data.pushSubscriptions.filter((s) => {
      if (s.endpoint !== endpoint) return true;
      if (userId && s.userId !== userId) return true;
      return false;
    });
    if (isSupabaseConfigured()) {
      void deletePushSubscriptionFromSupabase(endpoint).catch(() => {});
    }
    this.save();
  }

  public recordPushDelivery(entry: PushDeliveryLogEntry): void {
    if (!Array.isArray(this.data.pushDeliveryLog)) this.data.pushDeliveryLog = [];
    this.data.pushDeliveryLog.unshift(entry);
    if (this.data.pushDeliveryLog.length > 500) {
      this.data.pushDeliveryLog.length = 500;
    }
    this.save();
  }

  public saveSongOfTheDay(record: SongOfTheDayRecord): void {
    if (!Array.isArray(this.data.songOfTheDayHistory)) this.data.songOfTheDayHistory = [];
    const filtered = this.data.songOfTheDayHistory.filter(
      (r) => !(r.userId === record.userId && r.dateKey === record.dateKey)
    );
    filtered.unshift(record);
    this.data.songOfTheDayHistory = filtered.slice(0, 600);
    if (isSupabaseConfigured()) {
      void upsertSongOfTheDayToSupabase(record).catch(() => {});
    }
    this.save();
  }

  public saveUserFeedback(entry: UserFeedbackEntry): void {
    if (!Array.isArray(this.data.userFeedback)) this.data.userFeedback = [];
    this.data.userFeedback.unshift(entry);
    if (this.data.userFeedback.length > 300) {
      this.data.userFeedback.length = 300;
    }
    if (isSupabaseConfigured()) {
      void upsertUserFeedbackToSupabase(entry).catch(() => {});
    }
    this.save();
  }

  public getFriendBlendRecord(pairKey: string): PersistedFriendBlendRow | null {
    return this.data.friendBlends?.[pairKey] ?? null;
  }

  public saveFriendBlendRecord(row: PersistedFriendBlendRow): void {
    if (!this.data.friendBlends) this.data.friendBlends = {};
    this.data.friendBlends[row.pairKey] = row;
    if (isSupabaseConfigured()) {
      void upsertFriendBlendToSupabase(row).catch(() => {});
    }
    this.save();
  }

  public async getUserQueue(userId: string): Promise<PersistedUserQueueRow> {
    if (!this.data.userQueues) this.data.userQueues = {};
    const local = this.data.userQueues[userId];
    if (local) return local;
    if (isSupabaseConfigured()) {
      const remote = await loadUserQueueFromSupabase(userId);
      if (remote) {
        this.data.userQueues[userId] = remote;
        return remote;
      }
    }
    return {
      userId,
      queueTracks: [],
      currentIndex: -1,
      updatedAt: new Date().toISOString(),
    };
  }

  public saveUserQueue(userId: string, queueTracks: Track[], currentIndex: number): PersistedUserQueueRow {
    if (!this.data.userQueues) this.data.userQueues = {};
    const cleaned = queueTracks.filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100);
    const boundedIndex =
      cleaned.length === 0 ? -1 : Math.max(-1, Math.min(currentIndex, cleaned.length - 1));
    const record: PersistedUserQueueRow = {
      userId,
      queueTracks: cleaned,
      currentIndex: boundedIndex,
      updatedAt: new Date().toISOString(),
    };
    this.data.userQueues[userId] = record;
    if (isSupabaseConfigured()) {
      void upsertUserQueueToSupabase(record).catch(() => {});
    }
    this.save();
    return record;
  }

  public getImportUsageRecords(): PlaylistImportUsageRecord[] {
    if (!Array.isArray(this.data.playlistImportUsage)) this.data.playlistImportUsage = [];
    return this.data.playlistImportUsage;
  }

  public incrementImportUsage(userId: string, dateKey: string): PlaylistImportUsageRecord {
    const list = this.getImportUsageRecords();
    const nowIso = new Date().toISOString();
    const existing = list.find((r) => r.userId === userId && r.dateKey === dateKey);
    if (existing) {
      existing.count += 1;
      existing.updatedAt = nowIso;
      if (isSupabaseConfigured()) {
        void upsertPlaylistImportUsageToSupabase(existing).catch(() => {});
      }
      this.save();
      return existing;
    }
    const created: PlaylistImportUsageRecord = {
      userId,
      dateKey,
      count: 1,
      updatedAt: nowIso,
    };
    list.unshift(created);
    if (list.length > 500) list.length = 500;
    if (isSupabaseConfigured()) {
      void upsertPlaylistImportUsageToSupabase(created).catch(() => {});
    }
    this.save();
    return created;
  }

  public getUserAchievementsRecord(userId: string): UserAchievementsRecord | null {
    return this.data.userAchievements?.[userId] ?? null;
  }

  public saveUserAchievementsRecord(record: UserAchievementsRecord): void {
    if (!this.data.userAchievements) this.data.userAchievements = {};
    this.data.userAchievements[record.userId] = record;
    if (isSupabaseConfigured()) {
      void upsertUserAchievementsToSupabase(record).catch(() => {});
    }
    this.save();
  }

  public recordUserJamParticipation(userId: string): void {
    if (!userId || userId.startsWith('guest-')) return;
    const isRegistered = this.data.users.some((u) => u.id === userId);
    if (!isRegistered) return;
    if (!this.data.userAchievements) this.data.userAchievements = {};
    const nowIso = new Date().toISOString();
    const prev = this.data.userAchievements[userId] ?? {
      userId,
      unlockedBadges: {},
      firstJamAt: null,
      updatedAt: nowIso,
    };
    if (prev.firstJamAt && prev.unlockedBadges.first_jam) return;
    const next: UserAchievementsRecord = {
      userId,
      unlockedBadges: {
        ...prev.unlockedBadges,
        first_jam: prev.unlockedBadges.first_jam || nowIso,
      },
      firstJamAt: prev.firstJamAt || nowIso,
      updatedAt: nowIso,
    };
    this.saveUserAchievementsRecord(next);
  }

  public syncArtistFollowSupabase(params: {
    userId: string;
    artistId: string;
    artistName: string;
    avatarUrl: string;
    following: boolean;
  }): void {
    if (!isSupabaseConfigured()) return;
    if (params.following) {
      void upsertArtistFollowToSupabase({
        userId: params.userId,
        artistId: params.artistId,
        artistName: params.artistName,
        avatarUrl: params.avatarUrl,
      }).catch(() => {});
    } else {
      void deleteArtistFollowFromSupabase(params.userId, params.artistId).catch(() => {});
    }
  }

  public getArtistReleaseAlerts(): ArtistReleaseAlertRecord[] {
    if (!Array.isArray(this.data.artistReleaseAlerts)) this.data.artistReleaseAlerts = [];
    return this.data.artistReleaseAlerts;
  }

  public addArtistReleaseAlert(record: ArtistReleaseAlertRecord): void {
    const list = this.getArtistReleaseAlerts();
    list.unshift(record);
    if (list.length > 2000) list.length = 2000;
    if (isSupabaseConfigured()) {
      void upsertArtistReleaseAlertToSupabase(record).catch(() => {});
    }
    this.save();
  }
}

export const aurixDb = new AurixDatabase();

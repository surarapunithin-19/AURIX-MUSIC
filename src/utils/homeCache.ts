import type {
  FriendActivityItem,
  HomeFeedResponse,
  IndustryFilter,
  JamRoom,
  SongOfTheDayRecord,
  TasteProfile,
  Track,
} from '../types/aurix';
import { isResolvableCatalogTrack } from './audioSync';
import type { StorageLike } from './embeddedSession';

export const EMPTY_TASTE_PROFILE: TasteProfile = {
  topArtists: [],
  topIndustries: [],
  topGenres: [],
  topMoods: [],
  topArtistsByPlays: [],
  recentlyPlayedIds24h: [],
  repeatedlySkippedIds: [],
  qualifiedPlays: 0,
  hasHistory: false,
};

export const HOME_CACHE_STORAGE_KEY = 'aurix_home_cache_v1';
export const SECTION_TIMEOUT_MS = 8000;
export const SERVER_WAKE_DELAY_MS = 5000;
export const SERVER_WAKE_MESSAGE = 'Waking up the server, one moment...';

export type HomeSectionKey =
  | 'songOfTheDay'
  | 'friendsActivity'
  | 'madeForYou'
  | 'trending'
  | 'featuredPicks'
  | 'jamRooms';

export type HomeSectionLoadState = 'idle' | 'loading' | 'ready' | 'timeout' | 'error';

export interface HomeSectionStatus {
  status: HomeSectionLoadState;
  error: string | null;
}

export type HomeSectionStatusMap = Record<HomeSectionKey, HomeSectionStatus>;

export function createInitialSectionStatuses(hasInitialData?: {
  songOfTheDay?: boolean;
  friendsActivity?: boolean;
  madeForYou?: boolean;
  trending?: boolean;
  featuredPicks?: boolean;
  jamRooms?: boolean;
}): HomeSectionStatusMap {
  return {
    songOfTheDay: { status: hasInitialData?.songOfTheDay ? 'ready' : 'idle', error: null },
    friendsActivity: { status: hasInitialData?.friendsActivity ? 'ready' : 'idle', error: null },
    madeForYou: { status: hasInitialData?.madeForYou ? 'ready' : 'idle', error: null },
    trending: { status: hasInitialData?.trending ? 'ready' : 'idle', error: null },
    featuredPicks: { status: hasInitialData?.featuredPicks ? 'ready' : 'idle', error: null },
    jamRooms: { status: hasInitialData?.jamRooms ? 'ready' : 'idle', error: null },
  };
}

export interface CachedTrendingBucket {
  tracks: Track[];
  cachedAt: string;
  quotaLimited?: boolean;
  notice?: string | null;
  includeBgm?: boolean;
}

export interface CachedHomeSuggestions {
  madeForYou: HomeFeedResponse['madeForYou'];
  topArtists: HomeFeedResponse['topArtists'];
  tasteProfile?: HomeFeedResponse['tasteProfile'];
  hasHistory: boolean;
  quotaLimited?: boolean;
  notice?: string | null;
}

export interface PersistedHomeCacheSnapshot {
  version: 1;
  ownerKey: string;
  updatedAtMs: number;
  trendingByIndustry: Partial<Record<IndustryFilter, CachedTrendingBucket>>;
  featuredPicks: Track[];
  jamRooms?: JamRoom[];
  suggestions: CachedHomeSuggestions | null;
  songOfTheDay: SongOfTheDayRecord | null;
  friendsActivity: FriendActivityItem[];
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeTrackList(raw: unknown): Track[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Track;
    if (!t.id || seen.has(t.id)) continue;
    if (!isResolvableCatalogTrack(t)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

export function loadHomeCache(
  ownerKey = 'guest',
  storage: StorageLike | null = getDefaultStorage()
): PersistedHomeCacheSnapshot | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(HOME_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedHomeCacheSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;

    const trendingByIndustry: PersistedHomeCacheSnapshot['trendingByIndustry'] = {};
    if (parsed.trendingByIndustry && typeof parsed.trendingByIndustry === 'object') {
      for (const ind of [
        'all',
        'tollywood',
        'bollywood',
        'kollywood',
        'sandalwood',
        'rebelwood',
        'bhaai',
        'bob',
      ] as const) {
        const bucket = parsed.trendingByIndustry[ind];
        if (!bucket || typeof bucket !== 'object') continue;
        const cap =
          ind === 'rebelwood' || ind === 'bhaai' || ind === 'bob' ? 250 : 20;
        const cleanTracks = sanitizeTrackList(bucket.tracks).slice(0, cap);
        if (cleanTracks.length > 0) {
          trendingByIndustry[ind] = {
            tracks: cleanTracks,
            cachedAt: typeof bucket.cachedAt === 'string' ? bucket.cachedAt : new Date().toISOString(),
            quotaLimited: Boolean(bucket.quotaLimited),
            notice: typeof bucket.notice === 'string' ? bucket.notice : null,
            includeBgm: typeof bucket.includeBgm === 'boolean' ? bucket.includeBgm : undefined,
          };
        }
      }
    }

    const featuredPicks = sanitizeTrackList(parsed.featuredPicks).slice(0, 10);
    const sameOwner = parsed.ownerKey === ownerKey;

    const suggestions: CachedHomeSuggestions | null =
      sameOwner && parsed.suggestions && typeof parsed.suggestions === 'object'
        ? {
            madeForYou: Array.isArray(parsed.suggestions.madeForYou)
              ? parsed.suggestions.madeForYou.filter(
                  (m) => m?.track && isResolvableCatalogTrack(m.track)
                )
              : [],
            topArtists: Array.isArray(parsed.suggestions.topArtists)
              ? parsed.suggestions.topArtists
              : [],
            tasteProfile: parsed.suggestions.tasteProfile,
            hasHistory: Boolean(parsed.suggestions.hasHistory),
            quotaLimited: Boolean(parsed.suggestions.quotaLimited),
            notice:
              typeof parsed.suggestions.notice === 'string' ? parsed.suggestions.notice : null,
          }
        : null;

    const songOfTheDay: SongOfTheDayRecord | null =
      sameOwner &&
      parsed.songOfTheDay?.track &&
      isResolvableCatalogTrack(parsed.songOfTheDay.track)
        ? parsed.songOfTheDay
        : null;

    const friendsActivity: FriendActivityItem[] =
      sameOwner && ownerKey !== 'guest' && Array.isArray(parsed.friendsActivity)
        ? parsed.friendsActivity
        : [];

    const jamRooms = Array.isArray(parsed.jamRooms) ? parsed.jamRooms.slice(0, 6) : [];

    return {
      version: 1,
      ownerKey: sameOwner ? ownerKey : 'guest',
      updatedAtMs: Number.isFinite(parsed.updatedAtMs) ? Number(parsed.updatedAtMs) : Date.now(),
      trendingByIndustry,
      featuredPicks,
      jamRooms,
      suggestions,
      songOfTheDay,
      friendsActivity,
    };
  } catch {
    return null;
  }
}

/**
 * Reads the persisted Home cache on initial app boot before /api/auth/me completes.
 * Because clearAllUserLocalCaches() removes HOME_CACHE_STORAGE_KEY on sign-out,
 * account switch, or genuine 401, any remaining snapshot belongs to the active
 * device session and is reconciled as soon as /api/auth/me resolves.
 */
export function loadStartupHomeCache(
  storage: StorageLike | null = getDefaultStorage()
): PersistedHomeCacheSnapshot | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(HOME_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedHomeCacheSnapshot>;
    const storedOwner =
      parsed && typeof parsed.ownerKey === 'string' && parsed.ownerKey.trim()
        ? parsed.ownerKey.trim()
        : 'guest';
    return loadHomeCache(storedOwner, storage);
  } catch {
    return null;
  }
}

export function saveHomeCache(
  patch: {
    trending?: { industry: IndustryFilter; bucket: CachedTrendingBucket };
    featuredPicks?: Track[];
    jamRooms?: JamRoom[];
    suggestions?: CachedHomeSuggestions | null;
    songOfTheDay?: SongOfTheDayRecord | null;
    friendsActivity?: FriendActivityItem[];
  },
  ownerKey = 'guest',
  storage: StorageLike | null = getDefaultStorage()
): PersistedHomeCacheSnapshot | null {
  if (!storage) return null;
  try {
    const existing = loadHomeCache(ownerKey, storage);
    const nextTrending = { ...(existing?.trendingByIndustry ?? {}) };
    if (patch.trending) {
      const cap =
        patch.trending.industry === 'rebelwood' ||
        patch.trending.industry === 'bhaai' ||
        patch.trending.industry === 'bob'
          ? 250
          : 20;
      const cleanTracks = sanitizeTrackList(patch.trending.bucket.tracks).slice(0, cap);
      if (cleanTracks.length > 0) {
        nextTrending[patch.trending.industry] = {
          ...patch.trending.bucket,
          tracks: cleanTracks,
        };
      }
    }

    const next: PersistedHomeCacheSnapshot = {
      version: 1,
      ownerKey,
      updatedAtMs: Date.now(),
      trendingByIndustry: nextTrending,
      featuredPicks:
        patch.featuredPicks !== undefined
          ? sanitizeTrackList(patch.featuredPicks).slice(0, 10)
          : existing?.featuredPicks ?? [],
      jamRooms:
        patch.jamRooms !== undefined ? patch.jamRooms.slice(0, 6) : existing?.jamRooms ?? [],
      suggestions:
        patch.suggestions !== undefined ? patch.suggestions : existing?.suggestions ?? null,
      songOfTheDay:
        patch.songOfTheDay !== undefined ? patch.songOfTheDay : existing?.songOfTheDay ?? null,
      friendsActivity:
        patch.friendsActivity !== undefined
          ? ownerKey === 'guest'
            ? []
            : patch.friendsActivity.slice(0, 20)
          : existing?.friendsActivity ?? [],
    };

    storage.setItem(HOME_CACHE_STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

export function buildHomeFeedFromCache(
  snapshot: PersistedHomeCacheSnapshot | null,
  industry: IndustryFilter = 'all'
): HomeFeedResponse | null {
  if (!snapshot) return null;
  const trendingBucket = snapshot.trendingByIndustry[industry] ?? snapshot.trendingByIndustry.all;
  const suggestions = snapshot.suggestions;
  if (!trendingBucket && !suggestions) return null;

  return {
    madeForYou: suggestions?.madeForYou ?? [],
    trendingIndia: trendingBucket?.tracks ?? [],
    trendingIndustry: snapshot.trendingByIndustry[industry] ? industry : 'all',
    trendingCachedAt: trendingBucket?.cachedAt ?? new Date(snapshot.updatedAtMs).toISOString(),
    topArtists: suggestions?.topArtists ?? [],
    tasteProfile: suggestions?.tasteProfile ?? EMPTY_TASTE_PROFILE,
    hasHistory: Boolean(suggestions?.hasHistory),
    youtubeConfigured: true,
    quotaLimited: Boolean(trendingBucket?.quotaLimited || suggestions?.quotaLimited),
    notice: trendingBucket?.notice || suggestions?.notice || null,
  };
}

export class SectionTimeoutError extends Error {
  public readonly isTimeout = true;
  constructor(message = 'Section loading timed out.') {
    super(message);
    this.name = 'SectionTimeoutError';
  }
}

export async function runWithTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs = SECTION_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new SectionTimeoutError());
    }, Math.max(1, timeoutMs));
  });

  try {
    const result = await Promise.race([task(controller.signal), timeoutPromise]);
    return result;
  } catch (err) {
    if (timedOut) {
      throw new SectionTimeoutError();
    }
    throw err;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export interface ServerWakeTracker {
  beginWait: () => void;
  markAwake: () => void;
  isWaking: () => boolean;
  dispose: () => void;
}

export function createServerWakeTracker(options: {
  onChange: (waking: boolean) => void;
  delayMs?: number;
}): ServerWakeTracker {
  const delayMs = options.delayMs ?? SERVER_WAKE_DELAY_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolvedOnce = false;
  let waking = false;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return {
    beginWait() {
      if (resolvedOnce || timer !== null || waking) return;
      timer = setTimeout(() => {
        timer = null;
        if (!resolvedOnce && !waking) {
          waking = true;
          options.onChange(true);
        }
      }, delayMs);
    },
    markAwake() {
      resolvedOnce = true;
      clearTimer();
      if (waking) {
        waking = false;
        options.onChange(false);
      }
    },
    isWaking() {
      return waking;
    },
    dispose() {
      clearTimer();
    },
  };
}

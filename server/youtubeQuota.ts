import type { Album, Artist, Track } from '../src/types/aurix.ts';

export const SEARCH_LIST_COST = 100;
export const VIDEOS_LIST_COST = 1;
export const PLAYLIST_ITEMS_LIST_COST = 1;

export const DAILY_SEARCH_SOFT_LIMIT = 8000;
export const DAILY_HARD_LIMIT = 9800;
export const DAILY_YOUTUBE_QUOTA_TOTAL = 10000;

export const SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const QUOTA_LIMITED_USER_MESSAGE =
  'Search is limited right now, showing saved results.';
export const PLAYBACK_QUOTA_EXCEEDED_MESSAGE =
  'Search limit reached for today, try again after 1:30 PM IST';
export const PLAYBACK_UNEMBEDDABLE_MESSAGE = "This song can't be played here";

/**
 * Parses comma-separated YouTube API keys from YOUTUBE_API_KEYS (and merges
 * single YOUTUBE_API_KEY if present), deduplicated while preserving order.
 */
export function parseYouTubeApiKeys(
  env: Record<string, string | undefined> = process.env
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushFromRaw = (raw?: string) => {
    if (!raw) return;
    for (const part of raw.split(/[,;\n\r]+/)) {
      const cleaned = part.trim().replace(/^['"]|['"]$/g, '').trim();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    }
  };
  pushFromRaw(env.YOUTUBE_API_KEYS);
  pushFromRaw(env.YOUTUBE_API_KEY);
  return out;
}

/**
 * Tracks per-key daily quota exhaustion (resetting automatically at midnight Pacific Time)
 * so AURIX seamlessly rotates to the next configured key in YOUTUBE_API_KEYS whenever one
 * key hits YouTube quota.
 */
export class YouTubeApiKeyPool {
  private dateKey: string;
  private exhaustedKeys = new Set<string>();
  private unitsByKey = new Map<string, number>();

  constructor(nowMs = Date.now()) {
    this.dateKey = getYouTubeQuotaDateKey(nowMs);
  }

  private ensureCurrentDate(nowMs = Date.now()): void {
    const today = getYouTubeQuotaDateKey(nowMs);
    if (this.dateKey !== today) {
      this.dateKey = today;
      this.exhaustedKeys.clear();
      this.unitsByKey.clear();
    }
  }

  public getNextAvailableKey(
    keys: readonly string[],
    nowMs = Date.now()
  ): { key: string; index: number } | null {
    this.ensureCurrentDate(nowMs);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (k && !this.exhaustedKeys.has(k)) {
        return { key: k, index: i };
      }
    }
    return null;
  }

  public recordKeyUsage(key: string, units: number, nowMs = Date.now()): void {
    this.ensureCurrentDate(nowMs);
    if (!key) return;
    const prev = this.unitsByKey.get(key) ?? 0;
    this.unitsByKey.set(key, prev + Math.max(0, Math.round(units)));
  }

  public getKeyStatuses(
    keys: readonly string[],
    nowMs = Date.now()
  ): Array<{
    label: string;
    index: number;
    unitsUsed: number;
    dailyLimit: number;
    percentUsed: number;
    exhausted: boolean;
    active: boolean;
  }> {
    this.ensureCurrentDate(nowMs);
    const activeEntry = this.getNextAvailableKey(keys, nowMs);
    return keys.map((k, idx) => {
      const exhausted = this.exhaustedKeys.has(k);
      const used = this.unitsByKey.get(k) ?? 0;
      const unitsUsed = exhausted ? Math.max(used, DAILY_YOUTUBE_QUOTA_TOTAL) : used;
      return {
        label: `Key ${idx + 1}`,
        index: idx,
        unitsUsed,
        dailyLimit: DAILY_YOUTUBE_QUOTA_TOTAL,
        percentUsed: Math.min(100, Math.round((unitsUsed / DAILY_YOUTUBE_QUOTA_TOTAL) * 1000) / 10),
        exhausted,
        active: activeEntry?.index === idx,
      };
    });
  }

  public markKeyExhausted(key: string, nowMs = Date.now()): void {
    this.ensureCurrentDate(nowMs);
    if (key) {
      this.exhaustedKeys.add(key);
    }
  }

  public isKeyExhausted(key: string, nowMs = Date.now()): boolean {
    this.ensureCurrentDate(nowMs);
    return this.exhaustedKeys.has(key);
  }

  public hasAnyAvailableKey(keys: readonly string[], nowMs = Date.now()): boolean {
    return this.getNextAvailableKey(keys, nowMs) !== null;
  }

  public getExhaustedCount(keys: readonly string[], nowMs = Date.now()): number {
    this.ensureCurrentDate(nowMs);
    let count = 0;
    for (const k of keys) {
      if (this.exhaustedKeys.has(k)) count += 1;
    }
    return count;
  }

  public resetForTest(nowMs = Date.now()): void {
    this.dateKey = getYouTubeQuotaDateKey(nowMs);
    this.exhaustedKeys.clear();
    this.unitsByKey.clear();
  }
}

export type YouTubeEndpointType =
  | 'search.list'
  | 'videos.list'
  | 'playlistItems.list'
  | 'playlists.list';

export interface PersistedYouTubeQuotaState {
  dateKey: string;
  unitsUsed: number;
  searchCalls: number;
  videosCalls: number;
  playlistCalls: number;
  exhaustedByApi: boolean;
  updatedAt: string;
}

export interface YouTubeQuotaStatus {
  dateKey: string;
  unitsUsed: number;
  softLimit: number;
  dailyLimit: number;
  quotaGuardPercent: number;
  remainingSearchUnits: number;
  searchCalls: number;
  videosCalls: number;
  playlistCalls: number;
  quotaLimited: boolean;
  exhaustedByApi: boolean;
  message: string | null;
}

export interface CachedSearchPayload {
  songs: Track[];
  artists: Artist[];
  albums: Album[];
}

export interface PersistedSearchCacheEntry {
  queryKey: string;
  payload: CachedSearchPayload;
  expiresAt: number;
  updatedAt: number;
}

/**
 * Returns the YYYY-MM-DD quota date key in America/Los_Angeles (YouTube Data API v3
 * resets daily quotas at midnight Pacific Time).
 */
export function getYouTubeQuotaDateKey(nowMs = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(nowMs));
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC YYYY-MM-DD if ICU timezone data is unavailable
  }
  return new Date(nowMs).toISOString().slice(0, 10);
}

/**
 * Normalizes any user search query into a deterministic cache key so queries like
 * "  Anirudh   Ravichander! " and "anirudh ravichander" hit the same shared 24h entry.
 */
export function normalizeSearchCacheKey(query: string, scope = 'global'): string {
  const normalized = String(query || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u0d7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return '';
  return `${scope}:${normalized}`;
}

export class YouTubeQuotaManager {
  private state: PersistedYouTubeQuotaState;
  private softLimit: number;
  private quotaGuardPercent: number;
  private readonly hardLimit: number;
  private onChange?: (state: PersistedYouTubeQuotaState) => void;

  constructor(options?: {
    softLimit?: number;
    hardLimit?: number;
    nowMs?: number;
    onChange?: (state: PersistedYouTubeQuotaState) => void;
  }) {
    this.softLimit = options?.softLimit ?? DAILY_SEARCH_SOFT_LIMIT;
    this.quotaGuardPercent = Math.round((this.softLimit / DAILY_YOUTUBE_QUOTA_TOTAL) * 100);
    this.hardLimit = options?.hardLimit ?? DAILY_HARD_LIMIT;
    this.onChange = options?.onChange;
    const nowMs = options?.nowMs ?? Date.now();
    this.state = {
      dateKey: getYouTubeQuotaDateKey(nowMs),
      unitsUsed: 0,
      searchCalls: 0,
      videosCalls: 0,
      playlistCalls: 0,
      exhaustedByApi: false,
      updatedAt: new Date(nowMs).toISOString(),
    };
  }

  public setQuotaGuardPercent(percent: number): number {
    const clamped = Math.max(10, Math.min(95, Math.round(Number(percent) || 80)));
    this.quotaGuardPercent = clamped;
    this.softLimit = Math.round((DAILY_YOUTUBE_QUOTA_TOTAL * clamped) / 100);
    return clamped;
  }

  public getQuotaGuardPercent(): number {
    return this.quotaGuardPercent;
  }

  public setOnChange(cb: (state: PersistedYouTubeQuotaState) => void): void {
    this.onChange = cb;
  }

  private ensureCurrentDate(nowMs = Date.now()): void {
    const todayKey = getYouTubeQuotaDateKey(nowMs);
    if (this.state.dateKey !== todayKey) {
      this.state = {
        dateKey: todayKey,
        unitsUsed: 0,
        searchCalls: 0,
        videosCalls: 0,
        playlistCalls: 0,
        exhaustedByApi: false,
        updatedAt: new Date(nowMs).toISOString(),
      };
      this.onChange?.({ ...this.state });
    }
  }

  public hydrate(persisted?: PersistedYouTubeQuotaState | null, nowMs = Date.now()): void {
    this.ensureCurrentDate(nowMs);
    if (!persisted || persisted.dateKey !== this.state.dateKey) return;
    this.state = {
      dateKey: this.state.dateKey,
      unitsUsed: Math.max(this.state.unitsUsed, Number(persisted.unitsUsed) || 0),
      searchCalls: Math.max(this.state.searchCalls, Number(persisted.searchCalls) || 0),
      videosCalls: Math.max(this.state.videosCalls, Number(persisted.videosCalls) || 0),
      playlistCalls: Math.max(this.state.playlistCalls, Number(persisted.playlistCalls) || 0),
      exhaustedByApi: Boolean(this.state.exhaustedByApi || persisted.exhaustedByApi),
      updatedAt: persisted.updatedAt || new Date(nowMs).toISOString(),
    };
  }

  public canCallSearch(nowMs = Date.now(), keyCount = 1): boolean {
    this.ensureCurrentDate(nowMs);
    if (this.state.exhaustedByApi) return false;
    const effectiveSoftLimit = this.softLimit * Math.max(1, keyCount);
    return this.state.unitsUsed + SEARCH_LIST_COST <= effectiveSoftLimit;
  }

  public canCallLowCost(cost = VIDEOS_LIST_COST, nowMs = Date.now(), keyCount = 1): boolean {
    this.ensureCurrentDate(nowMs);
    if (this.state.exhaustedByApi) return false;
    const effectiveHardLimit = this.hardLimit * Math.max(1, keyCount);
    return this.state.unitsUsed + cost <= effectiveHardLimit;
  }

  public recordUsage(
    endpoint: YouTubeEndpointType,
    customUnits?: number,
    nowMs = Date.now()
  ): YouTubeQuotaStatus {
    this.ensureCurrentDate(nowMs);
    const defaultCost =
      endpoint === 'search.list'
        ? SEARCH_LIST_COST
        : endpoint === 'playlistItems.list' || endpoint === 'playlists.list'
          ? PLAYLIST_ITEMS_LIST_COST
          : VIDEOS_LIST_COST;
    const units = Math.max(0, Math.round(customUnits ?? defaultCost));

    this.state.unitsUsed += units;
    if (endpoint === 'search.list') {
      this.state.searchCalls += 1;
    } else if (endpoint === 'playlistItems.list' || endpoint === 'playlists.list') {
      this.state.playlistCalls += 1;
    } else {
      this.state.videosCalls += 1;
    }
    this.state.updatedAt = new Date(nowMs).toISOString();
    this.onChange?.({ ...this.state });
    return this.getStatus(nowMs);
  }

  public markApiQuotaExhausted(nowMs = Date.now()): YouTubeQuotaStatus {
    this.ensureCurrentDate(nowMs);
    this.state.exhaustedByApi = true;
    this.state.unitsUsed = Math.max(this.state.unitsUsed, this.softLimit);
    this.state.updatedAt = new Date(nowMs).toISOString();
    this.onChange?.({ ...this.state });
    return this.getStatus(nowMs);
  }

  public getStatus(nowMs = Date.now(), keyCount = 1): YouTubeQuotaStatus {
    this.ensureCurrentDate(nowMs);
    const effectiveDailyLimit = DAILY_YOUTUBE_QUOTA_TOTAL * Math.max(1, keyCount);
    const effectiveSoftLimit = this.softLimit * Math.max(1, keyCount);
    const quotaLimited =
      this.state.exhaustedByApi || this.state.unitsUsed >= effectiveSoftLimit;
    return {
      dateKey: this.state.dateKey,
      unitsUsed: this.state.unitsUsed,
      softLimit: effectiveSoftLimit,
      dailyLimit: effectiveDailyLimit,
      quotaGuardPercent: this.quotaGuardPercent,
      remainingSearchUnits: quotaLimited
        ? 0
        : Math.max(0, effectiveSoftLimit - this.state.unitsUsed),
      searchCalls: this.state.searchCalls,
      videosCalls: this.state.videosCalls,
      playlistCalls: this.state.playlistCalls,
      quotaLimited,
      exhaustedByApi: this.state.exhaustedByApi,
      message: quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
    };
  }

  public toPersisted(nowMs = Date.now()): PersistedYouTubeQuotaState {
    this.ensureCurrentDate(nowMs);
    return { ...this.state };
  }

  public resetForTest(nowMs = Date.now()): void {
    this.state = {
      dateKey: getYouTubeQuotaDateKey(nowMs),
      unitsUsed: 0,
      searchCalls: 0,
      videosCalls: 0,
      playlistCalls: 0,
      exhaustedByApi: false,
      updatedAt: new Date(nowMs).toISOString(),
    };
  }
}

export class SharedSearchQueryCache {
  private entries = new Map<string, PersistedSearchCacheEntry>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(options?: { ttlMs?: number; maxEntries?: number }) {
    this.ttlMs = options?.ttlMs ?? SEARCH_CACHE_TTL_MS;
    this.maxEntries = options?.maxEntries ?? 600;
  }

  public get(queryKey: string, nowMs = Date.now()): CachedSearchPayload | null {
    if (!queryKey) return null;
    const entry = this.entries.get(queryKey);
    if (!entry) return null;
    if (entry.expiresAt <= nowMs) {
      this.entries.delete(queryKey);
      return null;
    }
    return entry.payload;
  }

  public set(
    queryKey: string,
    payload: CachedSearchPayload,
    nowMs = Date.now(),
    customTtlMs?: number
  ): PersistedSearchCacheEntry | null {
    if (!queryKey) return null;
    const entry: PersistedSearchCacheEntry = {
      queryKey,
      payload,
      updatedAt: nowMs,
      expiresAt: nowMs + (customTtlMs ?? this.ttlMs),
    };
    this.entries.set(queryKey, entry);

    if (this.entries.size > this.maxEntries) {
      const sorted = Array.from(this.entries.entries()).sort(
        (a, b) => a[1].updatedAt - b[1].updatedAt
      );
      const excess = this.entries.size - this.maxEntries;
      for (let i = 0; i < excess; i++) {
        this.entries.delete(sorted[i][0]);
      }
    }
    return entry;
  }

  public hydrate(
    records?: Record<string, PersistedSearchCacheEntry> | PersistedSearchCacheEntry[] | null,
    nowMs = Date.now()
  ): void {
    if (!records) return;
    const list = Array.isArray(records) ? records : Object.values(records);
    for (const item of list) {
      if (!item?.queryKey || !item.payload || item.expiresAt <= nowMs) continue;
      const existing = this.entries.get(item.queryKey);
      if (!existing || item.updatedAt > existing.updatedAt) {
        this.entries.set(item.queryKey, item);
      }
    }
  }

  public exportPersisted(nowMs = Date.now()): Record<string, PersistedSearchCacheEntry> {
    const out: Record<string, PersistedSearchCacheEntry> = {};
    for (const [k, entry] of this.entries.entries()) {
      if (entry.expiresAt > nowMs) {
        out[k] = entry;
      } else {
        this.entries.delete(k);
      }
    }
    return out;
  }

  public size(): number {
    return this.entries.size;
  }

  public clear(): void {
    this.entries.clear();
  }
}

export const youtubeQuota = new YouTubeQuotaManager();
export const youtubeKeyPool = new YouTubeApiKeyPool();
export const sharedSearchCache = new SharedSearchQueryCache();

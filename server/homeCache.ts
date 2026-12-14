import type { HomeFeedResponse } from '../src/types/aurix.ts';

export interface HomeSuggestionsPayload {
  madeForYou: HomeFeedResponse['madeForYou'];
  topArtists: HomeFeedResponse['topArtists'];
  tasteProfile: HomeFeedResponse['tasteProfile'];
  hasHistory: boolean;
  cachedAt: string;
  youtubeConfigured: boolean;
  quotaLimited: boolean;
  notice: string | null;
}

export interface SwrCacheEntry<T> {
  value: T;
  cachedAtMs: number;
  expiresAtMs: number;
}

export interface SwrResult<T> {
  value: T;
  fromCache: boolean;
  stale: boolean;
  revalidating: boolean;
}

/**
 * Stale-while-revalidate in-memory cache with optional persistence snapshot export.
 * Serves any cached value immediately (even if stale/expired) while revalidating
 * once in the background, keeping cold-restart and repeat reads well under 300 ms.
 */
export class StaleWhileRevalidateCache<T> {
  private readonly store = new Map<string, SwrCacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<T>>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;
  private onPersist?: (snapshot: Record<string, SwrCacheEntry<T>>) => void;

  constructor(options?: {
    defaultTtlMs?: number;
    maxEntries?: number;
    onPersist?: (snapshot: Record<string, SwrCacheEntry<T>>) => void;
  }) {
    this.defaultTtlMs = options?.defaultTtlMs ?? 30 * 60 * 1000;
    this.maxEntries = options?.maxEntries ?? 60;
    this.onPersist = options?.onPersist;
  }

  public setPersistHandler(
    handler: (snapshot: Record<string, SwrCacheEntry<T>>) => void
  ): void {
    this.onPersist = handler;
  }

  public hydrate(entries?: Record<string, SwrCacheEntry<T>> | null): void {
    if (!entries || typeof entries !== 'object') return;
    for (const [key, entry] of Object.entries(entries)) {
      if (!key || !entry || entry.value === undefined) continue;
      if (!Number.isFinite(entry.cachedAtMs) || !Number.isFinite(entry.expiresAtMs)) continue;
      this.store.set(key, entry);
    }
    this.trimToMax();
  }

  public exportAll(): Record<string, SwrCacheEntry<T>> {
    const out: Record<string, SwrCacheEntry<T>> = {};
    for (const [key, entry] of this.store.entries()) {
      out[key] = entry;
    }
    return out;
  }

  public peek(key: string): SwrCacheEntry<T> | null {
    return this.store.get(key) ?? null;
  }

  public set(key: string, value: T, nowMs = Date.now(), ttlMs = this.defaultTtlMs): void {
    this.store.set(key, {
      value,
      cachedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
    });
    this.trimToMax();
    this.onPersist?.(this.exportAll());
  }

  public deleteByPrefix(prefix: string): number {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (!prefix || key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.onPersist?.(this.exportAll());
    }
    return removed;
  }

  public clear(): void {
    this.store.clear();
    this.onPersist?.({});
  }

  private trimToMax(): void {
    if (this.store.size <= this.maxEntries) return;
    const sorted = Array.from(this.store.entries()).sort(
      (a, b) => a[1].cachedAtMs - b[1].cachedAtMs
    );
    const toRemove = sorted.length - this.maxEntries;
    for (let i = 0; i < toRemove; i += 1) {
      this.store.delete(sorted[i][0]);
    }
  }

  private runDeduplicatedRefresh(
    key: string,
    buildFn: () => Promise<T>,
    nowMs: number,
    ttlMs: number
  ): Promise<T> {
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const promise = (async () => {
      const value = await buildFn();
      this.set(key, value, nowMs, ttlMs);
      return value;
    })().finally(() => {
      if (this.inFlight.get(key) === promise) {
        this.inFlight.delete(key);
      }
    });

    this.inFlight.set(key, promise);
    return promise;
  }

  public async getOrRefresh(
    key: string,
    buildFn: () => Promise<T>,
    options: { nowMs?: number; forceRefresh?: boolean; ttlMs?: number } = {}
  ): Promise<SwrResult<T>> {
    const nowMs = options.nowMs ?? Date.now();
    const ttlMs = options.ttlMs ?? this.defaultTtlMs;
    const cached = this.store.get(key);

    if (cached && !options.forceRefresh) {
      if (cached.expiresAtMs > nowMs) {
        return {
          value: cached.value,
          fromCache: true,
          stale: false,
          revalidating: false,
        };
      }

      // Stale hit: return cached data immediately and refresh once in background
      queueMicrotask(() => {
        void this.runDeduplicatedRefresh(key, buildFn, Date.now(), ttlMs).catch(() => {});
      });
      return {
        value: cached.value,
        fromCache: true,
        stale: true,
        revalidating: true,
      };
    }

    const fresh = await this.runDeduplicatedRefresh(key, buildFn, nowMs, ttlMs);
    return {
      value: fresh,
      fromCache: false,
      stale: false,
      revalidating: false,
    };
  }
}

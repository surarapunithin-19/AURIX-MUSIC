import type { Album, Artist, FilmIndustry, Track } from '../src/types/aurix.ts';
import {
  buildYouTubeFallbackUrl,
  normalizeSongCacheKey,
  rankAndFilterAudioFirstTracks,
  rankYouTubeAudioCandidates,
} from '../src/utils/audioMatching.ts';
import { isPlayableYouTubeTrack, isValidYouTubeVideoId } from '../src/utils/audioSync.ts';
import {
  cleanYouTubeSongTitle,
  isExcludedRegionText,
  isExcludedTrendingCandidate,
} from '../src/utils/industryTrending.ts';
import {
  mapYouTubeVideoToTrack,
  parseIso8601Duration,
  parseYouTubeTitleAndArtist,
} from '../src/utils/youtubeParsing.ts';
import {
  PLAYBACK_QUOTA_EXCEEDED_MESSAGE,
  PLAYBACK_UNEMBEDDABLE_MESSAGE,
  PLAYLIST_ITEMS_LIST_COST,
  QUOTA_LIMITED_USER_MESSAGE,
  SEARCH_CACHE_TTL_MS,
  SEARCH_LIST_COST,
  VIDEOS_LIST_COST,
  normalizeSearchCacheKey,
  parseYouTubeApiKeys,
  youtubeKeyPool,
  youtubeQuota,
  type YouTubeApiKeyPool,
  type YouTubeEndpointType,
  type YouTubeQuotaManager,
} from './youtubeQuota.ts';
import { searchItunesCatalog } from './itunesSearch.ts';
import { dailyMetrics, serverErrorLog } from './adminMetrics.ts';

export interface YouTubeApiError {
  status?: number;
  reason?: string;
  message: string;
}

export interface YouTubeSearchResult {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  quotaLimited?: boolean;
  notice?: string | null;
  error?: YouTubeApiError;
}

export interface YouTubeDiagnostic {
  configured: boolean;
  keyCount?: number;
  ok: boolean | null;
  status?: number;
  reason?: string;
  message?: string;
}

export type TrackResolutionReason = 'ok' | 'quota_exceeded' | 'no_embeddable' | 'error';

export interface ResolveTrackResult {
  track: Track | null;
  candidates: Track[];
  fromCache: boolean;
  quotaLimited: boolean;
  reason: TrackResolutionReason;
  notice: string | null;
  youtubeUrl: string;
}

export interface YouTubeVideoItemDetails {
  id: string;
  title: string;
  channelTitle: string;
  description?: string;
  publishedAt?: string;
  durationSeconds: number;
  thumbnailUrl?: string;
  viewCount: number;
  embeddable: boolean;
}

export const REGIONAL_INDIA_TAGS = [
  { id: 'indian', label: 'All Industries' },
  { id: 'tollywood', label: 'Tollywood' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'kollywood', label: 'Kollywood' },
  { id: 'sandalwood', label: 'Sandalwood' },
  { id: 'classical', label: 'Classical' },
  { id: 'lofi', label: 'Lo-Fi' },
] as const;

export const DISCOVER_GENRES = [
  'trending',
  'tollywood',
  'bollywood',
  'kollywood',
  'sandalwood',
  'classical',
  'lofi',
  'indie',
  'cinematic',
] as const;

/**
 * Official Indian music label uploads playlists (`UU...` derived deterministically from
 * each label's verified `UC...` channel ID). Fetching recent label releases via
 * `playlistItems.list` (1 unit) + `videos.list` (1 unit) uses 98% less quota than `search.list` (100 units).
 */
export const OFFICIAL_LABEL_UPLOAD_PLAYLISTS: Record<
  FilmIndustry,
  ReadonlyArray<{ label: string; uploadsPlaylistId: string }>
> = {
  tollywood: [
    { label: 'Aditya Music India', uploadsPlaylistId: 'UUNApqoVYJbYSrni4YsbXzyQ' },
    { label: 'Lahari Music', uploadsPlaylistId: 'UUnSqxrSfo1sK4WZ7nBpYW1Q' },
    { label: 'T-Series Telugu', uploadsPlaylistId: 'UUnJjcn5FrgrOEp5_N45ZLEQ' },
  ],
  bollywood: [
    { label: 'T-Series', uploadsPlaylistId: 'UUq-Fj5jknLsUf-MWSy4_brA' },
    { label: 'Zee Music Company', uploadsPlaylistId: 'UUFFbwnve3yF62-tVXkTyHqg' },
    { label: 'Sony Music India', uploadsPlaylistId: 'UU56gTxNs4f9xZ7Pa2i5xNzg' },
    { label: 'YRF', uploadsPlaylistId: 'UUbTLwN10NoCU4WDzLf1JMOA' },
    { label: 'Tips Official', uploadsPlaylistId: 'UUJrDMFOdv1I2k8n9oK_V21w' },
  ],
  kollywood: [
    { label: 'Sony Music South', uploadsPlaylistId: 'UUn4rEMqKtwBQ6-oEwbd4PcA' },
    { label: 'Think Music India', uploadsPlaylistId: 'UULbdVvreihwZRL6kwuEUYsA' },
    { label: 'T-Series Tamil', uploadsPlaylistId: 'UUAEv0ANkT221wXsTnxFnBsQ' },
  ],
  sandalwood: [
    { label: 'Anand Audio', uploadsPlaylistId: 'UULtCejNl8eAg4PO_9lf2TIg' },
    { label: 'Lahari Music', uploadsPlaylistId: 'UUnSqxrSfo1sK4WZ7nBpYW1Q' },
    { label: 'Saregama Kannada', uploadsPlaylistId: 'UUKFnbjBQDzzh002TMJcyuZA' },
  ],
};

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const youtubeSearchCache = new Map<
  string,
  CacheEntry<{ tracks: Track[]; artists: Artist[]; albums: Album[] }>
>();

const labelUploadsCache = new Map<string, CacheEntry<YouTubeVideoItemDetails[]>>();
const LABEL_UPLOADS_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

let lastYouTubeDiagnostic: YouTubeDiagnostic = {
  configured: false,
  ok: null,
};

export function clearYouTubeSearchCaches(): void {
  youtubeSearchCache.clear();
  labelUploadsCache.clear();
}

export function getYouTubeApiKeys(): string[] {
  return parseYouTubeApiKeys(process.env);
}

function resolveYouTubeKeyList(options: {
  apiKey?: string | null;
  apiKeys?: string[];
}): string[] {
  if (Array.isArray(options.apiKeys)) {
    return parseYouTubeApiKeys({ YOUTUBE_API_KEYS: options.apiKeys.join(',') });
  }
  if (options.apiKey !== undefined) {
    return options.apiKey ? parseYouTubeApiKeys({ YOUTUBE_API_KEYS: options.apiKey }) : [];
  }
  return getYouTubeApiKeys();
}

export function isYouTubeConfigured(): boolean {
  return getYouTubeApiKeys().length > 0;
}

export function getYouTubeDiagnostic(): YouTubeDiagnostic {
  const keys = getYouTubeApiKeys();
  return {
    ...lastYouTubeDiagnostic,
    configured: keys.length > 0,
    keyCount: keys.length,
  };
}

/**
 * Strips any API key query parameter or Google key token before logging or diagnostics.
 */
export function sanitizeYouTubeErrorMessage(raw: string): string {
  return raw
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .trim()
    .slice(0, 260);
}

function isQuotaErrorReason(status?: number, reason?: string, message?: string): boolean {
  if (status === 429) return true;
  const r = String(reason || '').toLowerCase();
  const m = String(message || '').toLowerCase();
  if (
    r === 'quotaexceeded' ||
    r === 'dailylimitexceeded' ||
    r === 'ratelimitexceeded' ||
    r === 'userratelimitexceeded'
  ) {
    return true;
  }
  return status === 403 && /quota|daily\s*limit|rate\s*limit/i.test(m);
}

function isInvalidKeyErrorReason(status?: number, reason?: string): boolean {
  const r = String(reason || '').toLowerCase();
  return (
    (status === 400 || status === 403) &&
    (r === 'keyinvalid' || r === 'accessnotconfigured' || r === 'iprefererblocked')
  );
}

interface YouTubeRotatedFetchSuccess {
  ok: true;
  response: Response;
  keyIndex: number;
}

interface YouTubeRotatedFetchFailure {
  ok: false;
  quotaLimited: boolean;
  error?: YouTubeApiError;
  networkError?: boolean;
}

/**
 * Executes a YouTube Data API v3 request using the configured key pool.
 * Whenever a key hits quota (403 quotaExceeded / dailyLimitExceeded / 429), marks that key
 * exhausted for the current Pacific day, logs the real sanitized error on the server ONLY,
 * and rotates automatically to the next key in YOUTUBE_API_KEYS.
 */
async function fetchYouTubeWithKeyRotation(params: {
  endpoint: YouTubeEndpointType;
  unitCost: number;
  buildUrl: (apiKey: string) => string;
  keys: string[];
  keyPool: YouTubeApiKeyPool;
  quota: YouTubeQuotaManager;
  fetchFn: typeof fetch;
  nowMs: number;
  timeoutMs?: number;
}): Promise<YouTubeRotatedFetchSuccess | YouTubeRotatedFetchFailure> {
  const { endpoint, unitCost, buildUrl, keys, keyPool, quota, fetchFn, nowMs } = params;
  const timeoutMs = params.timeoutMs ?? 6500;

  if (keys.length === 0) {
    return { ok: false, quotaLimited: false };
  }

  if (!keyPool.hasAnyAvailableKey(keys, nowMs)) {
    quota.markApiQuotaExhausted(nowMs);
    return { ok: false, quotaLimited: true };
  }

  let attempts = 0;
  let sawQuotaError = false;
  let lastError: YouTubeApiError | undefined;

  while (attempts < keys.length) {
    const active = keyPool.getNextAvailableKey(keys, nowMs);
    if (!active) {
      if (sawQuotaError) {
        quota.markApiQuotaExhausted(nowMs);
      }
      return { ok: false, quotaLimited: true, error: lastError };
    }
    attempts += 1;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      quota.recordUsage(endpoint, unitCost, nowMs);
      keyPool.recordKeyUsage(active.key, unitCost, nowMs);
      dailyMetrics.recordQuotaUnits(unitCost, nowMs);
      const resp = await fetchFn(buildUrl(active.key), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (resp.ok) {
        lastYouTubeDiagnostic = {
          configured: true,
          keyCount: keys.length,
          ok: true,
          status: 200,
        };
        return { ok: true, response: resp, keyIndex: active.index };
      }

      const error = await extractGoogleApiError(resp);
      lastError = error;
      const isQuota = isQuotaErrorReason(error.status, error.reason, error.message);
      const isBadKey = isInvalidKeyErrorReason(error.status, error.reason);
      const isPlaylistNotFound =
        endpoint === 'playlistItems.list' &&
        (error.status === 404 || String(error.reason || '').toLowerCase() === 'playlistnotfound');

      if (isPlaylistNotFound) {
        // Non-fatal: a missing/private playlist does not mean the YouTube API key is unhealthy.
        console.warn(
          `[AURIX] YouTube playlistItems.list skipped missing playlist: HTTP ${error.status ?? 404} [${error.reason || 'playlistNotFound'}]`
        );
        return { ok: false, quotaLimited: false, error };
      }

      // Log the real sanitized YouTube error on the server only (never expose to clients)
      const errSummary = `YouTube ${endpoint} failed (key #${active.index + 1}/${keys.length}): HTTP ${error.status ?? 'unknown'} [${error.reason || 'unknown'}] ${error.message}`;
      console.error(`[AURIX] ${errSummary}`);
      serverErrorLog.record('youtube', errSummary, nowMs);

      if (isQuota || isBadKey) {
        if (isQuota) sawQuotaError = true;
        keyPool.markKeyExhausted(active.key, nowMs);
        const nextAvailable = keyPool.getNextAvailableKey(keys, nowMs);
        if (nextAvailable) {
          console.warn(
            `[AURIX] Rotating YouTube API key from #${active.index + 1} to #${nextAvailable.index + 1} after ${isQuota ? 'quota limit' : 'key error'}`
          );
          continue;
        }
        if (sawQuotaError) {
          quota.markApiQuotaExhausted(nowMs);
        }
        lastYouTubeDiagnostic = {
          configured: true,
          keyCount: keys.length,
          ok: false,
          status: error.status,
          reason: error.reason,
          message: sawQuotaError
            ? PLAYBACK_QUOTA_EXCEEDED_MESSAGE
            : 'YouTube API lookup unavailable.',
        };
        return { ok: false, quotaLimited: sawQuotaError, error };
      }

      lastYouTubeDiagnostic = {
        configured: true,
        keyCount: keys.length,
        ok: false,
        status: error.status,
        reason: error.reason,
        message: 'YouTube API lookup temporarily unavailable.',
      };
      return { ok: false, quotaLimited: false, error };
    } catch (err) {
      const sanitized = sanitizeYouTubeErrorMessage(
        err instanceof Error ? err.message : String(err)
      );
      console.error(
        `[AURIX] YouTube ${endpoint} network error (key #${active.index + 1}/${keys.length}):`,
        sanitized
      );
      serverErrorLog.record('youtube', `${endpoint} network error: ${sanitized}`, nowMs);
      return { ok: false, quotaLimited: false, networkError: true };
    } finally {
      clearTimeout(timer);
    }
  }

  if (sawQuotaError) {
    quota.markApiQuotaExhausted(nowMs);
  }
  return { ok: false, quotaLimited: sawQuotaError, error: lastError };
}

function expandIndianArtistSpelling(query: string): string {
  const trimmed = query.trim();
  if (/anirudh\s+ravichandran/i.test(trimmed)) {
    return trimmed.replace(/anirudh\s+ravichandran/gi, 'Anirudh Ravichander');
  }
  return trimmed;
}

interface RawSearchItem {
  id?: { videoId?: string };
}

interface RawPlaylistItem {
  contentDetails?: { videoId?: string };
  snippet?: { resourceId?: { videoId?: string } };
}

interface RawVideoDetailItem {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    publishedAt?: string;
    thumbnails?: {
      maxres?: { url?: string };
      high?: { url?: string };
      medium?: { url?: string };
    };
  };
  contentDetails?: {
    duration?: string;
  };
  status?: {
    embeddable?: boolean;
  };
  statistics?: {
    viewCount?: string;
  };
}

async function extractGoogleApiError(resp: Response): Promise<YouTubeApiError> {
  let reason: string | undefined;
  let message = `YouTube Data API v3 request failed with HTTP ${resp.status}`;
  try {
    const errJson = (await resp.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string; message?: string }> };
    };
    reason = errJson?.error?.errors?.[0]?.reason;
    const rawMessage = errJson?.error?.message || errJson?.error?.errors?.[0]?.message;
    if (rawMessage) {
      message = sanitizeYouTubeErrorMessage(rawMessage);
    }
  } catch {
    if (resp.statusText) {
      message = `YouTube Data API v3 HTTP ${resp.status}: ${resp.statusText}`;
    }
  }
  return { status: resp.status, reason, message };
}

const ITUNES_ART_CACHE_TTL_MS = 1000 * 60 * 60 * 24;
const itunesAlbumArtCache = new Map<string, { expiresAt: number; coverUrl: string | null }>();

async function lookupItunesSquareCover(
  title: string,
  artist: string,
  fetchFn: typeof fetch = fetch
): Promise<string | null> {
  const cleanTitle = cleanYouTubeSongTitle(title);
  const key = normalizeSongCacheKey(cleanTitle, artist);
  if (!key || key === '::') return null;

  const cached = itunesAlbumArtCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.coverUrl;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', `${cleanTitle} ${artist}`.trim());
    url.searchParams.set('country', 'in');
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', '2');

    const resp = await fetchFn(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return null;
    const payload = (await resp.json()) as {
      results?: Array<{ artworkUrl100?: string; artworkUrl60?: string }>;
    };
    const rawArt = payload.results?.[0]?.artworkUrl100 || payload.results?.[0]?.artworkUrl60 || '';
    const squareArt = rawArt
      ? rawArt.replace(/\/\d+x\d+bb\./, '/600x600bb.').replace(/^http:\/\//i, 'https://')
      : null;
    itunesAlbumArtCache.set(key, {
      expiresAt: Date.now() + ITUNES_ART_CACHE_TTL_MS,
      coverUrl: squareArt,
    });
    return squareArt;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function enrichTracksWithItunesAlbumArt(
  tracks: Track[],
  maxLookups = 10,
  fetchFn: typeof fetch = fetch
): Promise<Track[]> {
  let remainingLookups = maxLookups;
  return Promise.all(
    tracks.map(async (track) => {
      if (!track.coverUrl || /i\.ytimg\.com/i.test(track.coverUrl)) {
        const key = normalizeSongCacheKey(cleanYouTubeSongTitle(track.title), track.artistName);
        const cached = itunesAlbumArtCache.get(key);
        if (cached && cached.expiresAt > Date.now()) {
          return cached.coverUrl ? { ...track, coverUrl: cached.coverUrl } : track;
        }
        if (remainingLookups > 0) {
          remainingLookups -= 1;
          const squareCover = await lookupItunesSquareCover(track.title, track.artistName, fetchFn);
          if (squareCover) {
            return { ...track, coverUrl: squareCover };
          }
        }
      }
      return track;
    })
  );
}

/**
 * Fetches rich video metadata (including `status.embeddable`) for up to 50 known video IDs
 * using `videos.list` (1 unit per call) with automatic YOUTUBE_API_KEYS rotation.
 */
export async function fetchYouTubeVideosByIds(
  videoIds: string[],
  options: {
    apiKey?: string | null;
    apiKeys?: string[];
    keyPool?: YouTubeApiKeyPool;
    fetchFn?: typeof fetch;
    quotaManager?: YouTubeQuotaManager;
    nowMs?: number;
  } = {}
): Promise<{ videos: YouTubeVideoItemDetails[]; quotaLimited: boolean }> {
  const uniqueIds = Array.from(
    new Set(videoIds.map((id) => String(id || '').trim()).filter((id) => isValidYouTubeVideoId(id)))
  ).slice(0, 50);

  if (uniqueIds.length === 0) {
    return { videos: [], quotaLimited: false };
  }

  const keys = resolveYouTubeKeyList(options);
  const quota = options.quotaManager ?? youtubeQuota;
  const keyPool = options.keyPool ?? youtubeKeyPool;
  const fetchFn = options.fetchFn ?? fetch;
  const nowMs = options.nowMs ?? Date.now();

  if (keys.length === 0) {
    return { videos: [], quotaLimited: false };
  }

  if (!keyPool.hasAnyAvailableKey(keys, nowMs) || !quota.canCallLowCost(VIDEOS_LIST_COST, nowMs, keys.length)) {
    return { videos: [], quotaLimited: true };
  }

  const result = await fetchYouTubeWithKeyRotation({
    endpoint: 'videos.list',
    unitCost: VIDEOS_LIST_COST,
    keys,
    keyPool,
    quota,
    fetchFn,
    nowMs,
    timeoutMs: 6500,
    buildUrl: (apiKey) => {
      const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
      videosUrl.searchParams.set('key', apiKey);
      videosUrl.searchParams.set('part', 'contentDetails,snippet,statistics,status');
      videosUrl.searchParams.set('id', uniqueIds.join(','));
      return videosUrl.toString();
    },
  });

  if (!result.ok) {
    return { videos: [], quotaLimited: result.quotaLimited };
  }

  try {
    const payload = (await result.response.json()) as { items?: RawVideoDetailItem[] };
    const videos: YouTubeVideoItemDetails[] = [];
    for (const item of payload.items ?? []) {
      const id = String(item.id || '').trim();
      if (!id) continue;
      videos.push({
        id,
        title: String(item.snippet?.title || ''),
        channelTitle: String(item.snippet?.channelTitle || ''),
        description: String(item.snippet?.description || '').slice(0, 400),
        publishedAt: item.snippet?.publishedAt,
        durationSeconds: parseIso8601Duration(item.contentDetails?.duration),
        thumbnailUrl:
          item.snippet?.thumbnails?.maxres?.url ||
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url,
        viewCount: Number(item.statistics?.viewCount || 0),
        embeddable: item.status?.embeddable !== false,
      });
    }
    return { videos, quotaLimited: false };
  } catch (err) {
    console.error(
      '[AURIX] YouTube videos.list JSON parse error:',
      sanitizeYouTubeErrorMessage(err instanceof Error ? err.message : String(err))
    );
    return { videos: [], quotaLimited: false };
  }
}

/**
 * Fetches recent uploads from a known official label playlist using `playlistItems.list` (1 unit)
 * followed by `videos.list` (1 unit) — total 2 units for up to 30 official tracks!
 * Results are cached for 6 hours.
 */
export async function fetchYouTubePlaylistVideos(
  playlistId: string,
  options: {
    maxResults?: number;
    apiKey?: string | null;
    apiKeys?: string[];
    keyPool?: YouTubeApiKeyPool;
    fetchFn?: typeof fetch;
    quotaManager?: YouTubeQuotaManager;
    nowMs?: number;
  } = {}
): Promise<{ videos: YouTubeVideoItemDetails[]; quotaLimited: boolean }> {
  const cleanId = String(playlistId || '').trim();
  if (!cleanId) return { videos: [], quotaLimited: false };

  const nowMs = options.nowMs ?? Date.now();
  const cached = labelUploadsCache.get(cleanId);
  if (cached && cached.expiresAt > nowMs) {
    return { videos: cached.data, quotaLimited: false };
  }

  const keys = resolveYouTubeKeyList(options);
  const quota = options.quotaManager ?? youtubeQuota;
  const keyPool = options.keyPool ?? youtubeKeyPool;
  const fetchFn = options.fetchFn ?? fetch;

  if (keys.length === 0) {
    return { videos: [], quotaLimited: false };
  }

  if (
    !keyPool.hasAnyAvailableKey(keys, nowMs) ||
    !quota.canCallLowCost(PLAYLIST_ITEMS_LIST_COST + VIDEOS_LIST_COST, nowMs, keys.length)
  ) {
    return { videos: [], quotaLimited: true };
  }

  const maxResults = Math.max(5, Math.min(options.maxResults ?? 25, 50));
  const result = await fetchYouTubeWithKeyRotation({
    endpoint: 'playlistItems.list',
    unitCost: PLAYLIST_ITEMS_LIST_COST,
    keys,
    keyPool,
    quota,
    fetchFn,
    nowMs,
    timeoutMs: 6500,
    buildUrl: (apiKey) => {
      const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
      plUrl.searchParams.set('key', apiKey);
      plUrl.searchParams.set('part', 'contentDetails,snippet');
      plUrl.searchParams.set('playlistId', cleanId);
      plUrl.searchParams.set('maxResults', String(maxResults));
      return plUrl.toString();
    },
  });

  if (!result.ok) {
    if (result.error?.status === 404) {
      labelUploadsCache.set(cleanId, {
        expiresAt: nowMs + LABEL_UPLOADS_CACHE_TTL_MS,
        data: [],
      });
    }
    return { videos: [], quotaLimited: result.quotaLimited };
  }

  try {
    const payload = (await result.response.json()) as { items?: RawPlaylistItem[] };
    const videoIds = (payload.items ?? [])
      .map((i) => i.contentDetails?.videoId || i.snippet?.resourceId?.videoId || '')
      .filter((id) => isValidYouTubeVideoId(id));

    if (videoIds.length === 0) {
      labelUploadsCache.set(cleanId, {
        expiresAt: nowMs + LABEL_UPLOADS_CACHE_TTL_MS,
        data: [],
      });
      return { videos: [], quotaLimited: false };
    }

    const detailRes = await fetchYouTubeVideosByIds(videoIds, {
      apiKeys: keys,
      keyPool,
      fetchFn,
      quotaManager: quota,
      nowMs,
    });
    if (detailRes.videos.length > 0) {
      labelUploadsCache.set(cleanId, {
        expiresAt: nowMs + LABEL_UPLOADS_CACHE_TTL_MS,
        data: detailRes.videos,
      });
    }
    return detailRes;
  } catch (err) {
    console.error(
      '[AURIX] YouTube playlistItems.list JSON parse error:',
      sanitizeYouTubeErrorMessage(err instanceof Error ? err.message : String(err))
    );
    return { videos: [], quotaLimited: false };
  }
}

export interface ImportedYouTubePlaylistEntry {
  videoId: string;
  title: string;
  artistName: string;
  albumTitle: string;
  durationSeconds: number;
  coverUrl: string;
  embeddable: boolean;
  track: Track | null;
}

/**
 * Fetches up to `maxItems` (default 100) songs from a public/unlisted YouTube playlist
 * using ONLY `playlistItems.list` (1 unit per 50-item page) and `videos.list` (1 unit per 50 IDs).
 * NEVER calls `search.list`.
 */
export async function fetchYouTubePlaylistImportItems(
  playlistId: string,
  options: {
    maxItems?: number;
    apiKey?: string | null;
    apiKeys?: string[];
    keyPool?: YouTubeApiKeyPool;
    fetchFn?: typeof fetch;
    quotaManager?: YouTubeQuotaManager;
    nowMs?: number;
  } = {}
): Promise<{
  ok: boolean;
  playlistTitle: string;
  items: ImportedYouTubePlaylistEntry[];
  errorReason?: 'private_or_unavailable' | 'empty' | 'quota_limited' | 'error';
  message?: string;
}> {
  const cleanId = String(playlistId || '').trim();
  if (!cleanId) {
    return {
      ok: false,
      playlistTitle: '',
      items: [],
      errorReason: 'private_or_unavailable',
      message: 'Invalid YouTube playlist ID.',
    };
  }

  const maxItems = Math.max(1, Math.min(options.maxItems ?? 100, 100));
  const keys = resolveYouTubeKeyList(options);
  const quota = options.quotaManager ?? youtubeQuota;
  const keyPool = options.keyPool ?? youtubeKeyPool;
  const fetchFn = options.fetchFn ?? fetch;
  const nowMs = options.nowMs ?? Date.now();

  if (keys.length === 0) {
    return {
      ok: false,
      playlistTitle: '',
      items: [],
      errorReason: 'error',
      message: 'YouTube playlist import requires a configured YouTube API key on the server.',
    };
  }

  if (
    !keyPool.hasAnyAvailableKey(keys, nowMs) ||
    !quota.canCallLowCost(PLAYLIST_ITEMS_LIST_COST * 2, nowMs, keys.length)
  ) {
    return {
      ok: false,
      playlistTitle: '',
      items: [],
      errorReason: 'quota_limited',
      message: QUOTA_LIMITED_USER_MESSAGE,
    };
  }

  interface RawSnippetPlaylistItem extends RawPlaylistItem {
    snippet?: {
      title?: string;
      channelTitle?: string;
      videoOwnerChannelTitle?: string;
      thumbnails?: {
        maxres?: { url?: string };
        high?: { url?: string };
        medium?: { url?: string };
      };
      resourceId?: { videoId?: string };
    };
  }

  const rawEntries: Array<{
    videoId: string;
    rawTitle: string;
    ownerChannel: string;
    coverUrl: string;
  }> = [];
  const seenVideoIds = new Set<string>();
  let pageToken = '';
  let pages = 0;

  while (rawEntries.length < maxItems && pages < 2) {
    pages += 1;
    const perPage = Math.min(50, maxItems - rawEntries.length);
    const tokenForPage = pageToken;
    const result = await fetchYouTubeWithKeyRotation({
      endpoint: 'playlistItems.list',
      unitCost: PLAYLIST_ITEMS_LIST_COST,
      keys,
      keyPool,
      quota,
      fetchFn,
      nowMs,
      timeoutMs: 7000,
      buildUrl: (apiKey) => {
        const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
        plUrl.searchParams.set('key', apiKey);
        plUrl.searchParams.set('part', 'contentDetails,snippet');
        plUrl.searchParams.set('playlistId', cleanId);
        plUrl.searchParams.set('maxResults', String(perPage));
        if (tokenForPage) {
          plUrl.searchParams.set('pageToken', tokenForPage);
        }
        return plUrl.toString();
      },
    });

    if (!result.ok) {
      if (result.quotaLimited) {
        return {
          ok: false,
          playlistTitle: '',
          items: [],
          errorReason: 'quota_limited',
          message: QUOTA_LIMITED_USER_MESSAGE,
        };
      }
      if (result.error?.status === 404 || result.error?.status === 403) {
        return {
          ok: false,
          playlistTitle: '',
          items: [],
          errorReason: 'private_or_unavailable',
          message:
            'This playlist is private, deleted, or unavailable. Change its YouTube visibility to Public or Unlisted and try again.',
        };
      }
      return {
        ok: false,
        playlistTitle: '',
        items: [],
        errorReason: 'error',
        message: 'Could not load that YouTube playlist right now. Please try again.',
      };
    }

    const payload = (await result.response.json()) as {
      nextPageToken?: string;
      items?: RawSnippetPlaylistItem[];
    };

    for (const item of payload.items ?? []) {
      const vid = String(item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '').trim();
      const rawTitle = String(item.snippet?.title || '').trim();
      if (!isValidYouTubeVideoId(vid) || seenVideoIds.has(vid)) continue;
      if (/^private video$|^deleted video$/i.test(rawTitle)) continue;
      seenVideoIds.add(vid);
      const ownerChannel = String(
        item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle || 'YouTube Artist'
      ).trim();
      const coverUrl =
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
      rawEntries.push({
        videoId: vid,
        rawTitle: rawTitle || 'Untitled Track',
        ownerChannel,
        coverUrl,
      });
    }

    pageToken = payload.nextPageToken || '';
    if (!pageToken) break;
  }

  if (rawEntries.length === 0) {
    return {
      ok: false,
      playlistTitle: '',
      items: [],
      errorReason: 'empty',
      message: 'This playlist is empty or has no available videos to import.',
    };
  }

  // Optional playlist metadata lookup (1 quota unit) for clean playlist title
  let playlistTitle = 'Imported YouTube Playlist';
  if (quota.canCallLowCost(1, nowMs, keys.length)) {
    const metaRes = await fetchYouTubeWithKeyRotation({
      endpoint: 'playlists.list',
      unitCost: 1,
      keys,
      keyPool,
      quota,
      fetchFn,
      nowMs,
      timeoutMs: 4500,
      buildUrl: (apiKey) => {
        const metaUrl = new URL('https://www.googleapis.com/youtube/v3/playlists');
        metaUrl.searchParams.set('key', apiKey);
        metaUrl.searchParams.set('part', 'snippet');
        metaUrl.searchParams.set('id', cleanId);
        return metaUrl.toString();
      },
    });
    if (metaRes.ok) {
      try {
        const metaPayload = (await metaRes.response.json()) as {
          items?: Array<{ snippet?: { title?: string } }>;
        };
        const t = metaPayload.items?.[0]?.snippet?.title?.trim();
        if (t) playlistTitle = t.slice(0, 80);
      } catch {
        // Ignore title lookup error
      }
    }
  }

  // Batch fetch embeddability & duration details via videos.list (1 unit per 50 IDs)
  const detailsById = new Map<string, YouTubeVideoItemDetails>();
  for (let i = 0; i < rawEntries.length; i += 50) {
    const chunkIds = rawEntries.slice(i, i + 50).map((e) => e.videoId);
    const detailRes = await fetchYouTubeVideosByIds(chunkIds, {
      apiKeys: keys,
      keyPool,
      fetchFn,
      quotaManager: quota,
      nowMs,
    });
    for (const vid of detailRes.videos) {
      detailsById.set(vid.id, vid);
    }
  }

  const items: ImportedYouTubePlaylistEntry[] = rawEntries.map((entry) => {
    const detail = detailsById.get(entry.videoId);
    const parsedMeta = parseYouTubeTitleAndArtist(
      detail?.title || entry.rawTitle,
      detail?.channelTitle || entry.ownerChannel
    );
    const mapped = detail
      ? mapYouTubeVideoToTrack(
          {
            id: detail.id,
            title: detail.title,
            channelTitle: detail.channelTitle,
            publishedAt: detail.publishedAt,
            durationIso: `PT${Math.max(0, detail.durationSeconds)}S`,
            thumbnailUrl: detail.thumbnailUrl || entry.coverUrl,
            viewCount: detail.viewCount,
            embeddable: detail.embeddable,
          },
          { region: 'Global' }
        )
      : null;

    return {
      videoId: entry.videoId,
      title: mapped?.title || parsedMeta.title || entry.rawTitle,
      artistName: mapped?.artistName || parsedMeta.artistName || entry.ownerChannel,
      albumTitle: mapped?.albumTitle || playlistTitle,
      durationSeconds: mapped?.durationSeconds || detail?.durationSeconds || 210,
      coverUrl: mapped?.coverUrl || detail?.thumbnailUrl || entry.coverUrl,
      embeddable: detail ? detail.embeddable : true,
      track: mapped,
    };
  });

  return {
    ok: true,
    playlistTitle,
    items,
  };
}

/**
 * Resolves a single tapped track to up to 3 ranked embeddable YouTube audio candidates.
 * - Checks permanent shared cache FIRST (0 quota).
 * - Verifies `status.embeddable` via `videos.list` (1 unit) and skips non-embeddable videos automatically.
 * - Prioritizes audio & official uploads (`Topic` > `Official Audio` > label audio) and returns up to 3
 *   embeddable candidates so runtime IFrame errors can automatically fall through to #2 and #3.
 * - Rotates across `YOUTUBE_API_KEYS` whenever one key hits quota.
 * - Saves matched video ID permanently via `onCacheSave` so future taps by ANY user cost 0 quota.
 * - Logs real errors on the server only; returns clear user-friendly notices + an "Open in YouTube" URL.
 */
export async function resolveSingleTrackYouTubeVideo(
  params: {
    title: string;
    artistName: string;
    albumTitle?: string;
    durationSeconds?: number;
    coverUrl?: string;
    genre?: string;
    industry?: FilmIndustry;
    youtubeVideoId?: string;
    excludeVideoIds?: string[];
  },
  deps: {
    apiKey?: string | null;
    apiKeys?: string[];
    keyPool?: YouTubeApiKeyPool;
    fetchFn?: typeof fetch;
    quotaManager?: YouTubeQuotaManager;
    getCachedMatch?: (title: string, artist: string) => Track | null;
    onCacheSave?: (title: string, artist: string, track: Track) => void;
    nowMs?: number;
  } = {}
): Promise<ResolveTrackResult> {
  const cleanTitle =
    cleanYouTubeSongTitle(params.title || '').trim() || String(params.title || '').trim();
  const cleanArtist = String(params.artistName || '').trim();
  const defaultYoutubeUrl = buildYouTubeFallbackUrl({
    title: cleanTitle || params.title,
    artistName: cleanArtist || params.artistName,
    youtubeVideoId: params.youtubeVideoId,
    preferSearch: !params.youtubeVideoId,
  });

  if (!cleanTitle || !cleanArtist) {
    return {
      track: null,
      candidates: [],
      fromCache: false,
      quotaLimited: false,
      reason: 'no_embeddable',
      notice: PLAYBACK_UNEMBEDDABLE_MESSAGE,
      youtubeUrl: defaultYoutubeUrl,
    };
  }

  const excludeSet = new Set(
    (params.excludeVideoIds ?? [])
      .map((id) => String(id || '').trim())
      .filter((id) => isValidYouTubeVideoId(id))
  );

  // 1. Permanent shared cache lookup (0 YouTube quota)
  const cached = deps.getCachedMatch?.(cleanTitle, cleanArtist) ?? null;
  if (
    cached &&
    isPlayableYouTubeTrack(cached) &&
    (!cached.youtubeVideoId || !excludeSet.has(cached.youtubeVideoId))
  ) {
    const merged: Track = {
      ...cached,
      title: cleanTitle,
      artistName: cleanArtist,
      albumTitle: params.albumTitle || cached.albumTitle,
      coverUrl: params.coverUrl || cached.coverUrl,
      industry: params.industry || cached.industry,
      needsVideoResolution: false,
    };
    return {
      track: merged,
      candidates: [merged],
      fromCache: true,
      quotaLimited: false,
      reason: 'ok',
      notice: null,
      youtubeUrl: buildYouTubeFallbackUrl({
        title: cleanTitle,
        artistName: cleanArtist,
        youtubeVideoId: merged.youtubeVideoId,
      }),
    };
  }

  const keys = resolveYouTubeKeyList(deps);
  const quota = deps.quotaManager ?? youtubeQuota;
  const keyPool = deps.keyPool ?? youtubeKeyPool;
  const fetchFn = deps.fetchFn ?? fetch;
  const nowMs = deps.nowMs ?? Date.now();

  let unembeddableFallbackVideoId: string | undefined;

  // 2. If video ID is already known (and not excluded), verify embeddability via `videos.list` (1 unit)
  if (
    params.youtubeVideoId &&
    isValidYouTubeVideoId(params.youtubeVideoId) &&
    !excludeSet.has(params.youtubeVideoId)
  ) {
    const detail = await fetchYouTubeVideosByIds([params.youtubeVideoId], {
      apiKeys: keys,
      keyPool,
      fetchFn,
      quotaManager: quota,
      nowMs,
    });
    if (detail.quotaLimited) {
      return {
        track: null,
        candidates: [],
        fromCache: false,
        quotaLimited: true,
        reason: 'quota_exceeded',
        notice: PLAYBACK_QUOTA_EXCEEDED_MESSAGE,
        youtubeUrl: buildYouTubeFallbackUrl({
          title: cleanTitle,
          artistName: cleanArtist,
          youtubeVideoId: params.youtubeVideoId,
        }),
      };
    }
    const vid = detail.videos[0];
    if (vid && vid.embeddable) {
      const mapped = mapYouTubeVideoToTrack(
        {
          id: vid.id,
          title: vid.title,
          channelTitle: vid.channelTitle,
          publishedAt: vid.publishedAt,
          durationIso: `PT${Math.max(45, vid.durationSeconds)}S`,
          thumbnailUrl: params.coverUrl || vid.thumbnailUrl,
          viewCount: vid.viewCount,
          embeddable: vid.embeddable,
        },
        {
          region: params.industry ? 'India' : 'Global',
          industry: params.industry,
          genre: params.genre,
          fallbackArtist: cleanArtist,
          itunesTitle: cleanTitle,
          itunesArtist: cleanArtist,
          itunesAlbum: params.albumTitle,
          itunesArtwork: params.coverUrl,
        }
      );
      if (mapped) {
        const finalTrack: Track = {
          ...mapped,
          title: cleanTitle,
          artistName: cleanArtist,
          albumTitle: params.albumTitle || mapped.albumTitle,
          coverUrl: params.coverUrl || mapped.coverUrl,
          needsVideoResolution: false,
        };
        deps.onCacheSave?.(cleanTitle, cleanArtist, finalTrack);
        return {
          track: finalTrack,
          candidates: [finalTrack],
          fromCache: false,
          quotaLimited: false,
          reason: 'ok',
          notice: null,
          youtubeUrl: buildYouTubeFallbackUrl({
            title: cleanTitle,
            artistName: cleanArtist,
            youtubeVideoId: finalTrack.youtubeVideoId,
          }),
        };
      }
    } else if (vid && !vid.embeddable) {
      console.warn(
        `[AURIX] Known video ${vid.id} for "${cleanTitle}" is not embeddable; searching for embeddable alternatives.`
      );
      unembeddableFallbackVideoId = vid.id;
      excludeSet.add(vid.id);
    }
  }

  // 3. Guard API keys and daily soft limit BEFORE calling `search.list`
  if (keys.length === 0) {
    console.warn('[AURIX] Track resolution skipped: no YOUTUBE_API_KEY / YOUTUBE_API_KEYS configured.');
    return {
      track: null,
      candidates: [],
      fromCache: false,
      quotaLimited: false,
      reason: 'no_embeddable',
      notice: PLAYBACK_UNEMBEDDABLE_MESSAGE,
      youtubeUrl: buildYouTubeFallbackUrl({
        title: cleanTitle,
        artistName: cleanArtist,
        youtubeVideoId: unembeddableFallbackVideoId,
        preferSearch: !unembeddableFallbackVideoId,
      }),
    };
  }

  if (
    !keyPool.hasAnyAvailableKey(keys, nowMs) ||
    !quota.canCallSearch(nowMs, keys.length)
  ) {
    return {
      track: null,
      candidates: [],
      fromCache: false,
      quotaLimited: true,
      reason: 'quota_exceeded',
      notice: PLAYBACK_QUOTA_EXCEEDED_MESSAGE,
      youtubeUrl: buildYouTubeFallbackUrl({
        title: cleanTitle,
        artistName: cleanArtist,
        youtubeVideoId: unembeddableFallbackVideoId,
        preferSearch: !unembeddableFallbackVideoId,
      }),
    };
  }

  const queryTerm = expandIndianArtistSpelling(
    `${cleanTitle.replace(/\(From[^)]+\)/gi, '').trim()} ${cleanArtist} official audio`
  ).slice(0, 90);

  const searchRes = await fetchYouTubeWithKeyRotation({
    endpoint: 'search.list',
    unitCost: SEARCH_LIST_COST,
    keys,
    keyPool,
    quota,
    fetchFn,
    nowMs,
    timeoutMs: 7000,
    buildUrl: (apiKey) => {
      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('key', apiKey);
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('videoCategoryId', '10');
      searchUrl.searchParams.set('videoEmbeddable', 'true');
      searchUrl.searchParams.set('safeSearch', 'moderate');
      searchUrl.searchParams.set('regionCode', 'IN');
      searchUrl.searchParams.set('maxResults', '10');
      searchUrl.searchParams.set('q', queryTerm);
      return searchUrl.toString();
    },
  });

  if (!searchRes.ok) {
    if (searchRes.quotaLimited) {
      return {
        track: null,
        candidates: [],
        fromCache: false,
        quotaLimited: true,
        reason: 'quota_exceeded',
        notice: PLAYBACK_QUOTA_EXCEEDED_MESSAGE,
        youtubeUrl: buildYouTubeFallbackUrl({
          title: cleanTitle,
          artistName: cleanArtist,
          youtubeVideoId: unembeddableFallbackVideoId,
          preferSearch: !unembeddableFallbackVideoId,
        }),
      };
    }
    return {
      track: null,
      candidates: [],
      fromCache: false,
      quotaLimited: false,
      reason: 'error',
      notice: PLAYBACK_UNEMBEDDABLE_MESSAGE,
      youtubeUrl: buildYouTubeFallbackUrl({
        title: cleanTitle,
        artistName: cleanArtist,
        youtubeVideoId: unembeddableFallbackVideoId,
        preferSearch: !unembeddableFallbackVideoId,
      }),
    };
  }

  try {
    const searchPayload = (await searchRes.response.json()) as { items?: RawSearchItem[] };
    const rawVideoIds = (searchPayload.items ?? [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => Boolean(id && isValidYouTubeVideoId(id)));
    const videoIds = rawVideoIds.filter((id) => !excludeSet.has(id));

    if (videoIds.length === 0) {
      const fallbackId = unembeddableFallbackVideoId || rawVideoIds[0];
      return {
        track: null,
        candidates: [],
        fromCache: false,
        quotaLimited: false,
        reason: 'no_embeddable',
        notice: PLAYBACK_UNEMBEDDABLE_MESSAGE,
        youtubeUrl: buildYouTubeFallbackUrl({
          title: cleanTitle,
          artistName: cleanArtist,
          youtubeVideoId: fallbackId,
          preferSearch: !fallbackId,
        }),
      };
    }

    // Verify status.embeddable for all returned candidates in a single 1-unit videos.list call
    const detailRes = await fetchYouTubeVideosByIds(videoIds, {
      apiKeys: keys,
      keyPool,
      fetchFn,
      quotaManager: quota,
      nowMs,
    });
    if (detailRes.quotaLimited) {
      return {
        track: null,
        candidates: [],
        fromCache: false,
        quotaLimited: true,
        reason: 'quota_exceeded',
        notice: PLAYBACK_QUOTA_EXCEEDED_MESSAGE,
        youtubeUrl: buildYouTubeFallbackUrl({
          title: cleanTitle,
          artistName: cleanArtist,
          youtubeVideoId: videoIds[0],
        }),
      };
    }

    // Rank embeddable candidates (audio & official uploads first), skipping every embeddable === false video
    const rankedEmbeddable = rankYouTubeAudioCandidates(detailRes.videos, {
      targetTitle: cleanTitle,
      targetArtist: cleanArtist,
      targetDurationSeconds: params.durationSeconds,
      minDurationSeconds: 45,
      maxDurationSeconds: 1800,
      excludeVideoIds: excludeSet,
    });

    const topCandidates: Track[] = [];
    for (const scored of rankedEmbeddable) {
      if (topCandidates.length >= 3) break;
      const vid = scored.candidate;
      const mapped = mapYouTubeVideoToTrack(
        {
          id: vid.id,
          title: vid.title,
          channelTitle: vid.channelTitle,
          publishedAt: vid.publishedAt,
          durationIso: `PT${Math.max(45, vid.durationSeconds)}S`,
          thumbnailUrl: params.coverUrl || vid.thumbnailUrl,
          viewCount: vid.viewCount,
          embeddable: vid.embeddable,
        },
        {
          region: params.industry ? 'India' : 'Global',
          industry: params.industry,
          genre: params.genre,
          fallbackArtist: cleanArtist,
          itunesTitle: cleanTitle,
          itunesArtist: cleanArtist,
          itunesAlbum: params.albumTitle,
          itunesArtwork: params.coverUrl,
        }
      );
      if (!mapped) continue;
      topCandidates.push({
        ...mapped,
        title: cleanTitle,
        artistName: cleanArtist,
        albumTitle: params.albumTitle || mapped.albumTitle,
        coverUrl: params.coverUrl || mapped.coverUrl,
        audioMatchTier: scored.classification.tier,
        isAudioFallback: scored.classification.isAudioFallback,
        needsVideoResolution: false,
      });
    }

    if (topCandidates.length === 0) {
      const blockedId =
        unembeddableFallbackVideoId ||
        detailRes.videos.find((v) => !v.embeddable)?.id ||
        videoIds[0];
      console.warn(
        `[AURIX] No embeddable YouTube audio candidates found for "${cleanTitle}" by "${cleanArtist}" (checked ${detailRes.videos.length} videos).`
      );
      return {
        track: null,
        candidates: [],
        fromCache: false,
        quotaLimited: false,
        reason: 'no_embeddable',
        notice: PLAYBACK_UNEMBEDDABLE_MESSAGE,
        youtubeUrl: buildYouTubeFallbackUrl({
          title: cleanTitle,
          artistName: cleanArtist,
          youtubeVideoId: blockedId,
          preferSearch: !blockedId,
        }),
      };
    }

    const primaryTrack = topCandidates[0];
    deps.onCacheSave?.(cleanTitle, cleanArtist, primaryTrack);
    return {
      track: primaryTrack,
      candidates: topCandidates,
      fromCache: false,
      quotaLimited: false,
      reason: 'ok',
      notice: null,
      youtubeUrl: buildYouTubeFallbackUrl({
        title: cleanTitle,
        artistName: cleanArtist,
        youtubeVideoId: primaryTrack.youtubeVideoId,
      }),
    };
  } catch (err) {
    console.error(
      '[AURIX] On-tap YouTube resolution parse error:',
      sanitizeYouTubeErrorMessage(err instanceof Error ? err.message : String(err))
    );
    return {
      track: null,
      candidates: [],
      fromCache: false,
      quotaLimited: false,
      reason: 'error',
      notice: PLAYBACK_UNEMBEDDABLE_MESSAGE,
      youtubeUrl: defaultYoutubeUrl,
    };
  }
}

/**
 * Quota-guarded YouTube Data API v3 search (`search.list` + `videos.list`).
 * Used only when explicitly invoked under the daily quota cap, with 24h normalized caching
 * and automatic YOUTUBE_API_KEYS rotation. Never returns raw Google API error messages for user display.
 */
export async function searchYouTubeMusic(
  query: string,
  options: {
    regionCode?: string;
    regionLabel?: string;
    industry?: FilmIndustry;
    genre?: string;
    limit?: number;
    targetDurationSeconds?: number;
    quotaManager?: YouTubeQuotaManager;
    apiKeys?: string[];
    keyPool?: YouTubeApiKeyPool;
    fetchFn?: typeof fetch;
    nowMs?: number;
  } = {}
): Promise<YouTubeSearchResult> {
  const keys = resolveYouTubeKeyList(options);
  const quota = options.quotaManager ?? youtubeQuota;
  const keyPool = options.keyPool ?? youtubeKeyPool;
  const fetchFn = options.fetchFn ?? fetch;
  const nowMs = options.nowMs ?? Date.now();
  const cleanRaw = query.trim().slice(0, 90);
  if (!cleanRaw) {
    return { tracks: [], artists: [], albums: [] };
  }
  if (keys.length === 0) {
    lastYouTubeDiagnostic = {
      configured: false,
      keyCount: 0,
      ok: false,
      status: 503,
      reason: 'missingApiKey',
      message: 'YouTube API key not configured.',
    };
    return {
      tracks: [],
      artists: [],
      albums: [],
      quotaLimited: false,
      notice: null,
    };
  }

  const effectiveQuery = expandIndianArtistSpelling(cleanRaw);
  const limit = Math.max(4, Math.min(options.limit ?? 16, 25));
  const regionCode = options.regionCode || 'IN';
  const normKey = normalizeSearchCacheKey(effectiveQuery, `yt:${regionCode}:${options.industry || ''}`);

  const cached = youtubeSearchCache.get(normKey);
  if (cached && cached.expiresAt > nowMs) {
    return cached.data;
  }

  if (!keyPool.hasAnyAvailableKey(keys, nowMs) || !quota.canCallSearch(nowMs, keys.length)) {
    return {
      tracks: [],
      artists: [],
      albums: [],
      quotaLimited: true,
      notice: QUOTA_LIMITED_USER_MESSAGE,
    };
  }

  const searchRes = await fetchYouTubeWithKeyRotation({
    endpoint: 'search.list',
    unitCost: SEARCH_LIST_COST,
    keys,
    keyPool,
    quota,
    fetchFn,
    nowMs,
    timeoutMs: 7000,
    buildUrl: (apiKey) => {
      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('key', apiKey);
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('videoCategoryId', '10');
      searchUrl.searchParams.set('videoEmbeddable', 'true');
      searchUrl.searchParams.set('safeSearch', 'moderate');
      searchUrl.searchParams.set('regionCode', regionCode);
      searchUrl.searchParams.set('maxResults', String(Math.min(25, limit + 10)));
      searchUrl.searchParams.set('q', effectiveQuery);
      return searchUrl.toString();
    },
  });

  if (!searchRes.ok) {
    return {
      tracks: [],
      artists: [],
      albums: [],
      quotaLimited: searchRes.quotaLimited,
      notice: searchRes.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
    };
  }

  try {
    const searchPayload = (await searchRes.response.json()) as { items?: RawSearchItem[] };
    const videoIds = (searchPayload.items ?? [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => Boolean(id));

    if (videoIds.length === 0) {
      const empty = { tracks: [], artists: [], albums: [] };
      youtubeSearchCache.set(normKey, { expiresAt: nowMs + SEARCH_CACHE_TTL_MS, data: empty });
      return empty;
    }

    const detailRes = await fetchYouTubeVideosByIds(videoIds, {
      apiKeys: keys,
      keyPool,
      fetchFn,
      quotaManager: quota,
      nowMs,
    });
    if (detailRes.quotaLimited) {
      return {
        tracks: [],
        artists: [],
        albums: [],
        quotaLimited: true,
        notice: QUOTA_LIMITED_USER_MESSAGE,
      };
    }

    const rawTracks: Track[] = [];
    for (const item of detailRes.videos) {
      if (
        isExcludedRegionText(`${item.title} ${item.channelTitle} ${item.description || ''}`) ||
        /\b(?:playlist|vlogs?|mashup|bass\s*boosted|non[-\s]?stop)\b/i.test(
          `${item.title} ${item.channelTitle}`
        )
      ) {
        continue;
      }

      const mapped = mapYouTubeVideoToTrack(
        {
          id: item.id,
          title: item.title,
          channelTitle: item.channelTitle,
          publishedAt: item.publishedAt,
          durationIso: `PT${Math.max(45, item.durationSeconds)}S`,
          thumbnailUrl: item.thumbnailUrl,
          viewCount: item.viewCount,
          embeddable: item.embeddable,
        },
        {
          region: options.regionLabel || 'India',
          industry: options.industry,
          genre: options.genre,
        }
      );

      if (!mapped) continue;
      if (
        isExcludedRegionText(
          `${mapped.title} ${mapped.artistName} ${mapped.albumTitle} ${mapped.genre}`
        ) ||
        /\b(?:playlist|vlogs?|mashup|creations?|djs?)\b/i.test(
          `${mapped.title} ${mapped.artistName} ${mapped.albumTitle}`
        )
      ) {
        continue;
      }
      rawTracks.push(mapped);
    }

    const audioRanked = rankAndFilterAudioFirstTracks(rawTracks, {
      targetDurationSeconds: options.targetDurationSeconds,
    }).slice(0, limit);

    const tracks = await enrichTracksWithItunesAlbumArt(audioRanked, Math.min(8, limit));
    const artistMap = new Map<string, Artist>();
    const albumMap = new Map<string, Album>();

    for (const mapped of tracks) {
      if (!artistMap.has(mapped.artistId)) {
        artistMap.set(mapped.artistId, {
          id: mapped.artistId,
          name: mapped.artistName,
          slug: mapped.artistId.replace(/^yt-art-/, ''),
          avatarUrl: mapped.coverUrl,
          bio: `Official releases by ${mapped.artistName} on AURIX.`,
          verified: true,
          region: mapped.region,
          industries: mapped.industry ? [mapped.industry] : undefined,
          genres: [mapped.genre],
          followerCount: Math.max(1200, Math.round(mapped.playCount / 80)),
          monthlyListeners: Math.max(4500, Math.round(mapped.playCount / 20)),
        });
      }

      if (!albumMap.has(mapped.albumId)) {
        albumMap.set(mapped.albumId, {
          id: mapped.albumId,
          artistId: mapped.artistId,
          artistName: mapped.artistName,
          title: mapped.albumTitle,
          coverUrl: mapped.coverUrl,
          releaseYear: Number.parseInt(mapped.createdAt.slice(0, 4), 10) || new Date().getFullYear(),
          releaseType: 'single',
          genre: mapped.genre,
        });
      }
    }

    const result = {
      tracks,
      artists: Array.from(artistMap.values()),
      albums: Array.from(albumMap.values()),
    };
    youtubeSearchCache.set(normKey, { expiresAt: nowMs + SEARCH_CACHE_TTL_MS, data: result });
    return result;
  } catch (err) {
    console.error(
      '[AURIX] YouTube search parse error:',
      sanitizeYouTubeErrorMessage(err instanceof Error ? err.message : String(err))
    );
    lastYouTubeDiagnostic = {
      configured: true,
      keyCount: keys.length,
      ok: false,
      status: 502,
      reason: 'networkError',
      message: 'Unable to reach YouTube right now.',
    };
    return { tracks: [], artists: [], albums: [], quotaLimited: false, notice: null };
  }
}

export function filterCleanAudioDiscoveryTracks(tracks: Track[], requireIndustry: boolean): Track[] {
  const candidates = tracks.filter((t) => {
    if (t.source === 'itunes') {
      if (isExcludedRegionText(`${t.title} ${t.artistName} ${t.albumTitle} ${t.genre}`)) {
        return false;
      }
      if (requireIndustry && !t.industry) return false;
      return true;
    }
    const check = isExcludedTrendingCandidate({
      title: t.title,
      artistName: t.artistName,
      albumTitle: t.albumTitle,
      rightsHolder: t.rights?.rightsHolder,
      durationSeconds: t.durationSeconds,
      youtubeVideoId: t.youtubeVideoId,
      genre: t.genre,
      allowVideoFallback: true,
    });
    if (check.excluded) return false;
    if (requireIndustry && !t.industry) return false;
    return true;
  });

  const playable = candidates.filter((t) => isPlayableYouTubeTrack(t));
  const itunesOnly = candidates.filter((t) => t.source === 'itunes');
  const rankedPlayable = rankAndFilterAudioFirstTracks(playable);
  return [...rankedPlayable, ...itunesOnly];
}

/**
 * Zero-search.list regional India discovery:
 * Uses iTunes Search API (0 YouTube quota) hydrated with permanently cached YouTube video IDs.
 */
export async function fetchYouTubeIndiaRegional(options: {
  tag?: string;
  limit?: number;
  getCachedVideoMatch?: (title: string, artist: string) => Track | null;
} = {}): Promise<{ tracks: Track[]; quotaLimited?: boolean; notice?: string | null }> {
  const tag = (options.tag || 'indian').trim().toLowerCase();

  const tagSpecMap: Record<
    string,
    { q: string; genre: string; industry?: FilmIndustry; requireIndustry: boolean }
  > = {
    indian: {
      q: 'Anirudh Arijit Singh A R Rahman',
      genre: 'Indian Film',
      requireIndustry: true,
    },
    tollywood: {
      q: 'Telugu film hits Anirudh Devi Sri Prasad S Thaman',
      genre: 'Tollywood',
      industry: 'tollywood',
      requireIndustry: true,
    },
    bollywood: {
      q: 'Bollywood hits Arijit Singh Pritam Shreya Ghoshal',
      genre: 'Bollywood',
      industry: 'bollywood',
      requireIndustry: true,
    },
    kollywood: {
      q: 'Tamil film hits A R Rahman Anirudh Yuvan',
      genre: 'Kollywood',
      industry: 'kollywood',
      requireIndustry: true,
    },
    sandalwood: {
      q: 'Kannada film hits Arjun Janya Ravi Basrur Vijay Prakash',
      genre: 'Sandalwood',
      industry: 'sandalwood',
      requireIndustry: true,
    },
    classical: {
      q: 'Carnatic Hindustani Indian classical raga',
      genre: 'Indian Classical',
      requireIndustry: false,
    },
    lofi: {
      q: 'Bollywood chill lofi Arijit Singh Pritam',
      genre: 'Indian Lo-Fi',
      industry: 'bollywood',
      requireIndustry: false,
    },
  };

  const spec = tagSpecMap[tag] || tagSpecMap.indian;
  const itunesRes = await searchItunesCatalog(spec.q, {
    country: 'in',
    limit: Math.max(options.limit ?? 14, 18),
    hintIndustry: spec.industry,
    filterExcludedRegions: true,
    getCachedVideoMatch: options.getCachedVideoMatch,
  });

  const cleanTracks = filterCleanAudioDiscoveryTracks(itunesRes.songs, spec.requireIndustry).slice(
    0,
    options.limit ?? 14
  );

  const qStatus = youtubeQuota.getStatus();
  return {
    tracks: cleanTracks,
    quotaLimited: qStatus.quotaLimited,
    notice: qStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
  };
}

/**
 * Zero-search.list genre/explore discovery:
 * Uses iTunes Search API (0 YouTube quota) hydrated with permanently cached YouTube video IDs.
 */
export async function fetchYouTubeDiscover(options: {
  mode?: 'trending' | 'genre';
  genre?: string;
  limit?: number;
  getCachedVideoMatch?: (title: string, artist: string) => Track | null;
} = {}): Promise<{ tracks: Track[]; quotaLimited?: boolean; notice?: string | null }> {
  const genreKey = (options.genre || 'trending').trim().toLowerCase();
  const queryMap: Record<
    string,
    { q: string; genre: string; industry?: FilmIndustry; requireIndustry: boolean }
  > = {
    trending: {
      q: 'Anirudh Arijit Singh A R Rahman',
      genre: 'Indian Film',
      requireIndustry: true,
    },
    indian: {
      q: 'Anirudh Arijit Singh A R Rahman',
      genre: 'Indian Film',
      requireIndustry: true,
    },
    tollywood: {
      q: 'Anirudh Devi Sri Prasad S Thaman Sid Sriram Telugu',
      genre: 'Tollywood',
      industry: 'tollywood',
      requireIndustry: true,
    },
    telugu: {
      q: 'Anirudh Devi Sri Prasad S Thaman Sid Sriram Telugu',
      genre: 'Tollywood',
      industry: 'tollywood',
      requireIndustry: true,
    },
    bollywood: {
      q: 'Arijit Singh Pritam Shreya Ghoshal Bollywood Hindi',
      genre: 'Bollywood',
      industry: 'bollywood',
      requireIndustry: true,
    },
    kollywood: {
      q: 'A R Rahman Anirudh Yuvan Shankar Raja Tamil',
      genre: 'Kollywood',
      industry: 'kollywood',
      requireIndustry: true,
    },
    tamil: {
      q: 'A R Rahman Anirudh Yuvan Shankar Raja Tamil',
      genre: 'Kollywood',
      industry: 'kollywood',
      requireIndustry: true,
    },
    sandalwood: {
      q: 'Arjun Janya Ravi Basrur Vijay Prakash Kannada',
      genre: 'Sandalwood',
      industry: 'sandalwood',
      requireIndustry: true,
    },
    kannada: {
      q: 'Arjun Janya Ravi Basrur Vijay Prakash Kannada',
      genre: 'Sandalwood',
      industry: 'sandalwood',
      requireIndustry: true,
    },
    classical: {
      q: 'Indian classical Hindustani Carnatic raga',
      genre: 'Indian Classical',
      requireIndustry: false,
    },
    lofi: {
      q: 'Bollywood chill lofi Arijit Singh',
      genre: 'Indian Lo-Fi',
      industry: 'bollywood',
      requireIndustry: false,
    },
    indie: {
      q: 'Indian indie Hindi Telugu Tamil',
      genre: 'Indian Indie',
      requireIndustry: false,
    },
    cinematic: {
      q: 'A R Rahman Ravi Basrur Indian orchestral film score',
      genre: 'Cinematic',
      requireIndustry: false,
    },
  };

  const spec =
    options.mode === 'genre' && queryMap[genreKey] ? queryMap[genreKey] : queryMap.trending;

  const itunesRes = await searchItunesCatalog(spec.q, {
    country: 'in',
    limit: Math.max(options.limit ?? 12, 18),
    hintIndustry: spec.industry,
    filterExcludedRegions: true,
    getCachedVideoMatch: options.getCachedVideoMatch,
  });

  const cleanTracks = filterCleanAudioDiscoveryTracks(itunesRes.songs, spec.requireIndustry).slice(
    0,
    options.limit ?? 12
  );

  const qStatus = youtubeQuota.getStatus();
  return {
    tracks: cleanTracks,
    quotaLimited: qStatus.quotaLimited,
    notice: qStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
  };
}

export const INDIAN_DIRECTORY_ARTISTS: Artist[] = [
  {
    id: 'yt-art-anirudh-ravichander',
    name: 'Anirudh Ravichander',
    slug: 'anirudh-ravichander',
    avatarUrl: '',
    bio: 'Film composer and playback singer behind chart-topping Kollywood and Tollywood soundtracks.',
    verified: true,
    region: 'India',
    industries: ['kollywood', 'tollywood'],
    genres: ['Kollywood', 'Tollywood', 'Indian Pop'],
    followerCount: 9420000,
    monthlyListeners: 24800000,
  },
  {
    id: 'yt-art-ar-rahman',
    name: 'A. R. Rahman',
    slug: 'a-r-rahman',
    avatarUrl: '',
    bio: 'Academy and Grammy Award-winning composer uniting Carnatic & Hindustani traditions across Kollywood and Bollywood.',
    verified: true,
    region: 'India',
    industries: ['kollywood', 'bollywood', 'tollywood'],
    genres: ['Kollywood', 'Bollywood', 'Classical Fusion'],
    followerCount: 14200000,
    monthlyListeners: 31500000,
  },
  {
    id: 'yt-art-arijit-singh',
    name: 'Arijit Singh',
    slug: 'arijit-singh',
    avatarUrl: '',
    bio: 'Leading Bollywood playback vocalist celebrated for romantic ballads and contemporary Hindi film anthems.',
    verified: true,
    region: 'India',
    industries: ['bollywood'],
    genres: ['Bollywood', 'Romantic', 'Indian Indie'],
    followerCount: 28600000,
    monthlyListeners: 42400000,
  },
  {
    id: 'yt-art-shreya-ghoshal',
    name: 'Shreya Ghoshal',
    slug: 'shreya-ghoshal',
    avatarUrl: '',
    bio: 'National Award-winning vocalist performing across Bollywood, Tollywood, Kollywood, and Sandalwood cinema.',
    verified: true,
    region: 'India',
    industries: ['bollywood', 'tollywood', 'kollywood', 'sandalwood'],
    genres: ['Bollywood', 'Melody', 'Indian Classical'],
    followerCount: 16800000,
    monthlyListeners: 29200000,
  },
  {
    id: 'yt-art-sid-sriram',
    name: 'Sid Sriram',
    slug: 'sid-sriram',
    avatarUrl: '',
    bio: 'Carnatic vocalist and contemporary playback singer performing across Tollywood and Kollywood.',
    verified: true,
    region: 'India',
    industries: ['tollywood', 'kollywood'],
    genres: ['Tollywood', 'Kollywood', 'Carnatic Soul'],
    followerCount: 6850000,
    monthlyListeners: 16900000,
  },
  {
    id: 'yt-art-devi-sri-prasad',
    name: 'Devi Sri Prasad',
    slug: 'devi-sri-prasad',
    avatarUrl: '',
    bio: 'Tollywood and Kollywood music director renowned for energetic dance scores and cinema anthems.',
    verified: true,
    region: 'India',
    industries: ['tollywood', 'kollywood'],
    genres: ['Tollywood', 'Kollywood', 'Dance'],
    followerCount: 5940000,
    monthlyListeners: 15600000,
  },
  {
    id: 'yt-art-s-thaman',
    name: 'S. Thaman',
    slug: 's-thaman',
    avatarUrl: '',
    bio: 'Chart-topping Tollywood and Kollywood composer blending percussion-driven cinema anthems and melody.',
    verified: true,
    region: 'India',
    industries: ['tollywood', 'kollywood'],
    genres: ['Tollywood', 'Kollywood', 'Cinematic'],
    followerCount: 5400000,
    monthlyListeners: 14900000,
  },
  {
    id: 'yt-art-pritam',
    name: 'Pritam',
    slug: 'pritam',
    avatarUrl: '',
    bio: 'Bollywood composer crafting romantic pop, folk fusion, rock, and timeless Hindi film soundtracks.',
    verified: true,
    region: 'India',
    industries: ['bollywood'],
    genres: ['Bollywood', 'Indian Pop', 'Rock'],
    followerCount: 15100000,
    monthlyListeners: 36400000,
  },
  {
    id: 'yt-art-yuvan-shankar-raja',
    name: 'Yuvan Shankar Raja',
    slug: 'yuvan-shankar-raja',
    avatarUrl: '',
    bio: 'Kollywood composer celebrated for electronic-infused film themes and cult Tamil soundtracks.',
    verified: true,
    region: 'India',
    industries: ['kollywood', 'tollywood'],
    genres: ['Kollywood', 'Tollywood', 'Electronic'],
    followerCount: 7200000,
    monthlyListeners: 16200000,
  },
  {
    id: 'yt-art-arjun-janya',
    name: 'Arjun Janya',
    slug: 'arjun-janya',
    avatarUrl: '',
    bio: 'Sandalwood music director delivering memorable Kannada cinema melodies and upbeat mass tracks.',
    verified: true,
    region: 'India',
    industries: ['sandalwood'],
    genres: ['Sandalwood', 'Kannada Film', 'Melody'],
    followerCount: 4100000,
    monthlyListeners: 9800000,
  },
  {
    id: 'yt-art-ravi-basrur',
    name: 'Ravi Basrur',
    slug: 'ravi-basrur',
    avatarUrl: '',
    bio: 'Sandalwood composer known for monumental orchestral film scores and Kannada cinema themes.',
    verified: true,
    region: 'India',
    industries: ['sandalwood', 'tollywood'],
    genres: ['Sandalwood', 'Cinematic', 'Kannada Film'],
    followerCount: 4600000,
    monthlyListeners: 11200000,
  },
  {
    id: 'yt-art-vijay-prakash',
    name: 'Vijay Prakash',
    slug: 'vijay-prakash',
    avatarUrl: '',
    bio: 'National Award-winning playback vocalist prominent in Sandalwood, Bollywood, Kollywood, and Tollywood.',
    verified: true,
    region: 'India',
    industries: ['sandalwood', 'bollywood', 'kollywood', 'tollywood'],
    genres: ['Sandalwood', 'Bollywood', 'Classical'],
    followerCount: 4900000,
    monthlyListeners: 12100000,
  },
];

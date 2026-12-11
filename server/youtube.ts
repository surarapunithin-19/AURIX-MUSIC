import type { Album, Artist, FilmIndustry, Track } from '../src/types/aurix.ts';
import {
  normalizeSongCacheKey,
  rankAndFilterAudioFirstTracks,
  selectBestYouTubeAudioCandidate,
} from '../src/utils/audioMatching.ts';
import { isPlayableYouTubeTrack, isValidYouTubeVideoId } from '../src/utils/audioSync.ts';
import {
  cleanYouTubeSongTitle,
  isExcludedRegionText,
  isExcludedTrendingCandidate,
} from '../src/utils/industryTrending.ts';
import { mapYouTubeVideoToTrack, parseIso8601Duration } from '../src/utils/youtubeParsing.ts';
import {
  PLAYLIST_ITEMS_LIST_COST,
  QUOTA_LIMITED_USER_MESSAGE,
  SEARCH_CACHE_TTL_MS,
  SEARCH_LIST_COST,
  VIDEOS_LIST_COST,
  normalizeSearchCacheKey,
  youtubeQuota,
  type YouTubeQuotaManager,
} from './youtubeQuota.ts';
import { searchItunesCatalog } from './itunesSearch.ts';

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
  ok: boolean | null;
  status?: number;
  reason?: string;
  message?: string;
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
    { label: 'Lahari Music', uploadsPlaylistId: 'UUnJjcn5FrgrOEp5_N45ZLEQ' },
    { label: 'T-Series Telugu', uploadsPlaylistId: 'UU3jMepkLKF8y4iiwWmAB3RA' },
  ],
  bollywood: [
    { label: 'T-Series', uploadsPlaylistId: 'UUq-Fj5jknLsUf-MWSy4_brA' },
    { label: 'Zee Music Company', uploadsPlaylistId: 'UUFFbwnve3yF62-tVXkTyHqg' },
    { label: 'Sony Music India', uploadsPlaylistId: 'UU56gTxNs4f9xZ7Pa2i5xNzg' },
    { label: 'YRF', uploadsPlaylistId: 'UUbTLwN10NoCU4WDzLf1JMOA' },
    { label: 'Tips Official', uploadsPlaylistId: 'UUJrDMFOdv1I2k8n9oK_V21w' },
  ],
  kollywood: [
    { label: 'Sony Music South', uploadsPlaylistId: 'UUn4rEMqKtwBQ6-oEwbd4T-g' },
    { label: 'Think Music India', uploadsPlaylistId: 'UULbdVNUqF5pS02z2x1V6H0g' },
  ],
  sandalwood: [
    { label: 'Lahari Music', uploadsPlaylistId: 'UUnJjcn5FrgrOEp5_N45ZLEQ' },
    { label: 'Anand Audio', uploadsPlaylistId: 'UUe4_3_vD_3tJ9hC3zH1vR2g' },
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

function getYouTubeApiKey(): string | null {
  const key = process.env.YOUTUBE_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

export function isYouTubeConfigured(): boolean {
  return Boolean(getYouTubeApiKey());
}

export function getYouTubeDiagnostic(): YouTubeDiagnostic {
  return {
    ...lastYouTubeDiagnostic,
    configured: isYouTubeConfigured(),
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
 * Fetches rich video metadata for up to 50 known video IDs using `videos.list` (1 unit per call!).
 */
export async function fetchYouTubeVideosByIds(
  videoIds: string[],
  options: {
    apiKey?: string | null;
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

  const apiKey = options.apiKey !== undefined ? options.apiKey : getYouTubeApiKey();
  const quota = options.quotaManager ?? youtubeQuota;
  const fetchFn = options.fetchFn ?? fetch;
  const nowMs = options.nowMs ?? Date.now();

  if (!apiKey) {
    return { videos: [], quotaLimited: false };
  }

  if (!quota.canCallLowCost(VIDEOS_LIST_COST, nowMs)) {
    return { videos: [], quotaLimited: true };
  }

  const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
  videosUrl.searchParams.set('key', apiKey);
  videosUrl.searchParams.set('part', 'contentDetails,snippet,statistics,status');
  videosUrl.searchParams.set('id', uniqueIds.join(','));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    quota.recordUsage('videos.list', VIDEOS_LIST_COST, nowMs);
    const resp = await fetchFn(videosUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      const error = await extractGoogleApiError(resp);
      console.warn('[AURIX] YouTube videos.list failed:', error.status, error.reason);
      if (isQuotaErrorReason(error.status, error.reason, error.message)) {
        quota.markApiQuotaExhausted(nowMs);
        lastYouTubeDiagnostic = {
          configured: true,
          ok: false,
          status: error.status,
          reason: error.reason,
          message: QUOTA_LIMITED_USER_MESSAGE,
        };
        return { videos: [], quotaLimited: true };
      }
      return { videos: [], quotaLimited: false };
    }

    lastYouTubeDiagnostic = { configured: true, ok: true, status: 200 };
    const payload = (await resp.json()) as { items?: RawVideoDetailItem[] };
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
    console.warn('[AURIX] YouTube videos.list network error:', err instanceof Error ? err.message : err);
    return { videos: [], quotaLimited: false };
  } finally {
    clearTimeout(timer);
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

  const apiKey = options.apiKey !== undefined ? options.apiKey : getYouTubeApiKey();
  const quota = options.quotaManager ?? youtubeQuota;
  const fetchFn = options.fetchFn ?? fetch;

  if (!apiKey) {
    return { videos: [], quotaLimited: false };
  }

  if (!quota.canCallLowCost(PLAYLIST_ITEMS_LIST_COST + VIDEOS_LIST_COST, nowMs)) {
    return { videos: [], quotaLimited: true };
  }

  const maxResults = Math.max(5, Math.min(options.maxResults ?? 25, 50));
  const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
  plUrl.searchParams.set('key', apiKey);
  plUrl.searchParams.set('part', 'contentDetails,snippet');
  plUrl.searchParams.set('playlistId', cleanId);
  plUrl.searchParams.set('maxResults', String(maxResults));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    quota.recordUsage('playlistItems.list', PLAYLIST_ITEMS_LIST_COST, nowMs);
    const resp = await fetchFn(plUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      const error = await extractGoogleApiError(resp);
      if (isQuotaErrorReason(error.status, error.reason, error.message)) {
        quota.markApiQuotaExhausted(nowMs);
        return { videos: [], quotaLimited: true };
      }
      // Cache empty result briefly for 404/unavailable playlists so we don't retry them
      if (resp.status === 404) {
        labelUploadsCache.set(cleanId, {
          expiresAt: nowMs + LABEL_UPLOADS_CACHE_TTL_MS,
          data: [],
        });
      }
      return { videos: [], quotaLimited: false };
    }

    const payload = (await resp.json()) as { items?: RawPlaylistItem[] };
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
      apiKey,
      fetchFn,
      quotaManager: quota,
    });
    if (detailRes.videos.length > 0) {
      labelUploadsCache.set(cleanId, {
        expiresAt: nowMs + LABEL_UPLOADS_CACHE_TTL_MS,
        data: detailRes.videos,
      });
    }
    return detailRes;
  } catch (err) {
    console.warn(
      '[AURIX] YouTube playlistItems.list network error:',
      err instanceof Error ? err.message : err
    );
    return { videos: [], quotaLimited: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves a single tapped track to its best audio-first YouTube video ID.
 * - Checks permanent shared cache FIRST (0 quota).
 * - If already has a valid `youtubeVideoId`, returns immediately (0 quota).
 * - Checks daily quota soft limit (8,000 units) BEFORE calling `search.list` (100 units).
 * - Saves matched video ID permanently via `onCacheSave` so future taps by ANY user cost 0 quota.
 * - Never exposes raw Google/YouTube error text to callers.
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
  },
  deps: {
    apiKey?: string | null;
    fetchFn?: typeof fetch;
    quotaManager?: YouTubeQuotaManager;
    getCachedMatch?: (title: string, artist: string) => Track | null;
    onCacheSave?: (title: string, artist: string, track: Track) => void;
    nowMs?: number;
  } = {}
): Promise<{
  track: Track | null;
  fromCache: boolean;
  quotaLimited: boolean;
  notice: string | null;
}> {
  const cleanTitle = cleanYouTubeSongTitle(params.title || '').trim() || String(params.title || '').trim();
  const cleanArtist = String(params.artistName || '').trim();
  if (!cleanTitle || !cleanArtist) {
    return { track: null, fromCache: false, quotaLimited: false, notice: null };
  }

  // 1. Permanent shared cache lookup (0 YouTube quota)
  const cached = deps.getCachedMatch?.(cleanTitle, cleanArtist) ?? null;
  if (cached && isPlayableYouTubeTrack(cached)) {
    const merged: Track = {
      ...cached,
      title: cleanTitle,
      artistName: cleanArtist,
      albumTitle: params.albumTitle || cached.albumTitle,
      coverUrl: params.coverUrl || cached.coverUrl,
      industry: params.industry || cached.industry,
      needsVideoResolution: false,
    };
    return { track: merged, fromCache: true, quotaLimited: false, notice: null };
  }

  const apiKey = deps.apiKey !== undefined ? deps.apiKey : getYouTubeApiKey();
  const quota = deps.quotaManager ?? youtubeQuota;
  const fetchFn = deps.fetchFn ?? fetch;
  const nowMs = deps.nowMs ?? Date.now();

  // 2. If video ID is already known, hydrate with `videos.list` (1 unit) instead of `search.list`
  if (params.youtubeVideoId && isValidYouTubeVideoId(params.youtubeVideoId)) {
    const detail = await fetchYouTubeVideosByIds([params.youtubeVideoId], {
      apiKey,
      fetchFn,
      quotaManager: quota,
      nowMs,
    });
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
        return { track: finalTrack, fromCache: false, quotaLimited: false, notice: null };
      }
    }
  }

  // 3. Guard with 8,000-unit daily soft limit BEFORE calling `search.list`
  if (!apiKey) {
    return {
      track: null,
      fromCache: false,
      quotaLimited: false,
      notice: 'Playback is temporarily unavailable for this song.',
    };
  }

  if (!quota.canCallSearch(nowMs)) {
    return {
      track: null,
      fromCache: false,
      quotaLimited: true,
      notice: QUOTA_LIMITED_USER_MESSAGE,
    };
  }

  const queryTerm = expandIndianArtistSpelling(
    `${cleanTitle.replace(/\(From[^)]+\)/gi, '').trim()} ${cleanArtist} official audio`
  ).slice(0, 90);

  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('key', apiKey);
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoCategoryId', '10');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('safeSearch', 'moderate');
  searchUrl.searchParams.set('regionCode', 'IN');
  searchUrl.searchParams.set('maxResults', '8');
  searchUrl.searchParams.set('q', queryTerm);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    quota.recordUsage('search.list', SEARCH_LIST_COST, nowMs);
    const searchResp = await fetchFn(searchUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!searchResp.ok) {
      const error = await extractGoogleApiError(searchResp);
      console.warn('[AURIX] On-tap YouTube search.list failed:', error.status, error.reason);
      if (isQuotaErrorReason(error.status, error.reason, error.message)) {
        quota.markApiQuotaExhausted(nowMs);
        lastYouTubeDiagnostic = {
          configured: true,
          ok: false,
          status: error.status,
          reason: error.reason,
          message: QUOTA_LIMITED_USER_MESSAGE,
        };
        return {
          track: null,
          fromCache: false,
          quotaLimited: true,
          notice: QUOTA_LIMITED_USER_MESSAGE,
        };
      }
      lastYouTubeDiagnostic = {
        configured: true,
        ok: false,
        status: error.status,
        reason: error.reason,
        message: 'YouTube playback lookup temporarily unavailable.',
      };
      return {
        track: null,
        fromCache: false,
        quotaLimited: false,
        notice: 'Unable to start streaming this track right now.',
      };
    }

    const searchPayload = (await searchResp.json()) as { items?: RawSearchItem[] };
    const videoIds = (searchPayload.items ?? [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => Boolean(id && isValidYouTubeVideoId(id)));

    if (videoIds.length === 0) {
      return { track: null, fromCache: false, quotaLimited: false, notice: null };
    }

    const detailRes = await fetchYouTubeVideosByIds(videoIds, {
      apiKey,
      fetchFn,
      quotaManager: quota,
      nowMs,
    });
    if (detailRes.quotaLimited) {
      return {
        track: null,
        fromCache: false,
        quotaLimited: true,
        notice: QUOTA_LIMITED_USER_MESSAGE,
      };
    }

    const best = selectBestYouTubeAudioCandidate(detailRes.videos, {
      targetTitle: cleanTitle,
      targetArtist: cleanArtist,
      targetDurationSeconds: params.durationSeconds,
      minDurationSeconds: 45,
      maxDurationSeconds: 1800,
    });

    if (!best) {
      return { track: null, fromCache: false, quotaLimited: false, notice: null };
    }

    const vid = best.candidate;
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
      }
    );

    if (!mapped) {
      return { track: null, fromCache: false, quotaLimited: false, notice: null };
    }

    const finalTrack: Track = {
      ...mapped,
      title: cleanTitle,
      artistName: cleanArtist,
      albumTitle: params.albumTitle || mapped.albumTitle,
      coverUrl: params.coverUrl || mapped.coverUrl,
      audioMatchTier: best.classification.tier,
      isAudioFallback: best.classification.isAudioFallback,
      needsVideoResolution: false,
    };

    deps.onCacheSave?.(cleanTitle, cleanArtist, finalTrack);
    return { track: finalTrack, fromCache: false, quotaLimited: false, notice: null };
  } catch (err) {
    console.warn(
      '[AURIX] On-tap YouTube resolution error:',
      err instanceof Error ? err.message : err
    );
    return {
      track: null,
      fromCache: false,
      quotaLimited: false,
      notice: 'Unable to start streaming this track right now.',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Quota-guarded YouTube Data API v3 search (`search.list` + `videos.list`).
 * Used only when explicitly invoked under the daily quota cap (8,000 units), with 24h normalized caching.
 * Never returns raw Google API error messages for user display.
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
  } = {}
): Promise<YouTubeSearchResult> {
  const apiKey = getYouTubeApiKey();
  const quota = options.quotaManager ?? youtubeQuota;
  const cleanRaw = query.trim().slice(0, 90);
  if (!cleanRaw) {
    return { tracks: [], artists: [], albums: [] };
  }
  if (!apiKey) {
    lastYouTubeDiagnostic = {
      configured: false,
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
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (!quota.canCallSearch()) {
    return {
      tracks: [],
      artists: [],
      albums: [],
      quotaLimited: true,
      notice: QUOTA_LIMITED_USER_MESSAGE,
    };
  }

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    quota.recordUsage('search.list', SEARCH_LIST_COST);
    const searchResp = await fetch(searchUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!searchResp.ok) {
      const error = await extractGoogleApiError(searchResp);
      console.warn('[AURIX] YouTube search.list failed:', error.status, error.reason);
      const isQuota = isQuotaErrorReason(error.status, error.reason, error.message);
      if (isQuota) {
        quota.markApiQuotaExhausted();
      }
      lastYouTubeDiagnostic = {
        configured: true,
        ok: false,
        status: error.status,
        reason: error.reason,
        message: isQuota ? QUOTA_LIMITED_USER_MESSAGE : 'YouTube search temporarily unavailable.',
      };
      return {
        tracks: [],
        artists: [],
        albums: [],
        quotaLimited: isQuota,
        notice: isQuota ? QUOTA_LIMITED_USER_MESSAGE : null,
      };
    }

    const searchPayload = (await searchResp.json()) as { items?: RawSearchItem[] };
    const videoIds = (searchPayload.items ?? [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => Boolean(id));

    if (videoIds.length === 0) {
      lastYouTubeDiagnostic = { configured: true, ok: true, status: 200 };
      const empty = { tracks: [], artists: [], albums: [] };
      youtubeSearchCache.set(normKey, { expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, data: empty });
      return empty;
    }

    const detailRes = await fetchYouTubeVideosByIds(videoIds, {
      apiKey,
      quotaManager: quota,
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
    youtubeSearchCache.set(normKey, { expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, data: result });
    return result;
  } catch (err) {
    console.warn('[AURIX] YouTube search network error:', err instanceof Error ? err.message : err);
    lastYouTubeDiagnostic = {
      configured: true,
      ok: false,
      status: 502,
      reason: 'networkError',
      message: 'Unable to reach YouTube right now.',
    };
    return { tracks: [], artists: [], albums: [], quotaLimited: false, notice: null };
  } finally {
    clearTimeout(timer);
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

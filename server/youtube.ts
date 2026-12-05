import type { Album, Artist, Track } from '../src/types/aurix.ts';
import { mapYouTubeVideoToTrack } from '../src/utils/youtubeParsing.ts';

export interface YouTubeApiError {
  status?: number;
  reason?: string;
  message: string;
}

export interface YouTubeSearchResult {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  error?: YouTubeApiError;
}

export interface YouTubeDiagnostic {
  configured: boolean;
  ok: boolean | null;
  status?: number;
  reason?: string;
  message?: string;
}

export const REGIONAL_INDIA_TAGS = [
  { id: 'indian', label: 'Indian' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'classical', label: 'Classical' },
  { id: 'devotional', label: 'Devotional' },
  { id: 'sitar', label: 'Sitar' },
  { id: 'tabla', label: 'Tabla' },
  { id: 'lofi', label: 'Lo-Fi' },
] as const;

export const REGIONAL_INDIA_LANGUAGES = [
  { id: 'all', label: 'All Languages' },
  { id: 'hindi', label: 'Hindi' },
  { id: 'telugu', label: 'Telugu' },
  { id: 'tamil', label: 'Tamil' },
  { id: 'malayalam', label: 'Malayalam' },
  { id: 'punjabi', label: 'Punjabi' },
] as const;

export const DISCOVER_GENRES = [
  'trending',
  'indian',
  'bollywood',
  'tamil',
  'telugu',
  'punjabi',
  'classical',
  'lofi',
  'indie',
  'cinematic',
] as const;

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const YT_CACHE_TTL_MS = 1000 * 60 * 5;
const youtubeSearchCache = new Map<
  string,
  CacheEntry<{ tracks: Track[]; artists: Artist[]; albums: Album[] }>
>();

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
 * Strips any API key query parameter or Google key token before exposing an error message to UI.
 */
export function sanitizeYouTubeErrorMessage(raw: string): string {
  return raw
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .trim()
    .slice(0, 260);
}

/**
 * Normalizes common Indian composer spelling variants for more accurate YouTube search matching
 * while preserving the user's exact query intent.
 */
function expandIndianArtistSpelling(query: string): string {
  const trimmed = query.trim();
  if (/anirudh\s+ravichandran/i.test(trimmed)) {
    return trimmed.replace(/anirudh\s+ravichandran/gi, 'Anirudh Ravichander');
  }
  return trimmed;
}

interface RawSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    publishedAt?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
    };
  };
}

interface RawVideoDetailItem {
  id?: string;
  snippet?: {
    title?: string;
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
    // Fallback to HTTP status text
    if (resp.statusText) {
      message = `YouTube Data API v3 HTTP ${resp.status}: ${resp.statusText}`;
    }
  }
  return { status: resp.status, reason, message };
}

/**
 * Queries YouTube Data API v3 (`type=video`, `videoCategoryId=10`, `videoEmbeddable=true`, `regionCode=IN`)
 * strictly on the server and returns full-length embeddable tracks (>= 60s, <= 40m) or the actual API error.
 */
export async function searchYouTubeMusic(
  query: string,
  options: {
    regionCode?: string;
    regionLabel?: string;
    language?: string;
    genre?: string;
    limit?: number;
  } = {}
): Promise<YouTubeSearchResult> {
  const apiKey = getYouTubeApiKey();
  const cleanRaw = query.trim().slice(0, 90);
  if (!cleanRaw) {
    return { tracks: [], artists: [], albums: [] };
  }
  if (!apiKey) {
    const error: YouTubeApiError = {
      status: 503,
      reason: 'missingApiKey',
      message: 'YOUTUBE_API_KEY is not configured in environment Secrets.',
    };
    lastYouTubeDiagnostic = {
      configured: false,
      ok: false,
      status: error.status,
      reason: error.reason,
      message: error.message,
    };
    return { tracks: [], artists: [], albums: [], error };
  }

  const effectiveQuery = expandIndianArtistSpelling(cleanRaw);
  const limit = Math.max(4, Math.min(options.limit ?? 16, 25));
  const regionCode = options.regionCode || 'IN';
  const cacheKey = `yt:${effectiveQuery.toLowerCase()}:${regionCode}:${options.language || ''}:${limit}`;

  const cached = youtubeSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
  searchUrl.searchParams.set('key', apiKey);
  searchUrl.searchParams.set('part', 'snippet');
  searchUrl.searchParams.set('type', 'video');
  searchUrl.searchParams.set('videoCategoryId', '10');
  searchUrl.searchParams.set('videoEmbeddable', 'true');
  searchUrl.searchParams.set('safeSearch', 'moderate');
  searchUrl.searchParams.set('regionCode', regionCode);
  searchUrl.searchParams.set('maxResults', String(Math.min(25, limit + 5)));
  searchUrl.searchParams.set('q', effectiveQuery);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const searchResp = await fetch(searchUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!searchResp.ok) {
      const error = await extractGoogleApiError(searchResp);
      lastYouTubeDiagnostic = {
        configured: true,
        ok: false,
        status: error.status,
        reason: error.reason,
        message: error.message,
      };
      return { tracks: [], artists: [], albums: [], error };
    }

    const searchPayload = (await searchResp.json()) as { items?: RawSearchItem[] };
    const videoIds = (searchPayload.items ?? [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => Boolean(id));

    if (videoIds.length === 0) {
      lastYouTubeDiagnostic = { configured: true, ok: true, status: 200 };
      const empty = { tracks: [], artists: [], albums: [] };
      youtubeSearchCache.set(cacheKey, { expiresAt: Date.now() + YT_CACHE_TTL_MS, data: empty });
      return empty;
    }

    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('key', apiKey);
    videosUrl.searchParams.set('part', 'contentDetails,snippet,statistics,status');
    videosUrl.searchParams.set('id', videoIds.join(','));

    const videosResp = await fetch(videosUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!videosResp.ok) {
      const error = await extractGoogleApiError(videosResp);
      lastYouTubeDiagnostic = {
        configured: true,
        ok: false,
        status: error.status,
        reason: error.reason,
        message: error.message,
      };
      return { tracks: [], artists: [], albums: [], error };
    }

    lastYouTubeDiagnostic = { configured: true, ok: true, status: 200 };

    const videosPayload = (await videosResp.json()) as { items?: RawVideoDetailItem[] };
    const tracks: Track[] = [];
    const artistMap = new Map<string, Artist>();
    const albumMap = new Map<string, Album>();

    for (const item of videosPayload.items ?? []) {
      const thumb =
        item.snippet?.thumbnails?.maxres?.url ||
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url;

      const mapped = mapYouTubeVideoToTrack(
        {
          id: String(item.id || ''),
          title: String(item.snippet?.title || ''),
          channelTitle: String(item.snippet?.channelTitle || ''),
          publishedAt: item.snippet?.publishedAt,
          durationIso: item.contentDetails?.duration,
          thumbnailUrl: thumb,
          viewCount: Number(item.statistics?.viewCount || 0),
          embeddable: item.status?.embeddable !== false,
        },
        {
          region: options.regionLabel || 'India',
          language: options.language,
          genre: options.genre,
        }
      );

      if (!mapped) continue;
      tracks.push(mapped);

      if (!artistMap.has(mapped.artistId)) {
        artistMap.set(mapped.artistId, {
          id: mapped.artistId,
          name: mapped.artistName,
          slug: mapped.artistId.replace(/^yt-art-/, ''),
          avatarUrl: mapped.coverUrl,
          bio: 'Official full-length music streaming on AURIX via YouTube IFrame Player.',
          verified: true,
          region: mapped.region,
          languages: mapped.language ? [mapped.language] : undefined,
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

      if (tracks.length >= limit) break;
    }

    const result = {
      tracks,
      artists: Array.from(artistMap.values()),
      albums: Array.from(albumMap.values()),
    };
    youtubeSearchCache.set(cacheKey, { expiresAt: Date.now() + YT_CACHE_TTL_MS, data: result });
    return result;
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'YouTube Data API v3 request timed out.'
          : err.message
        : 'Unable to reach YouTube Data API v3.';
    const error: YouTubeApiError = {
      status: 502,
      reason: 'networkError',
      message: sanitizeYouTubeErrorMessage(rawMsg),
    };
    lastYouTubeDiagnostic = {
      configured: true,
      ok: false,
      status: error.status,
      reason: error.reason,
      message: error.message,
    };
    return { tracks: [], artists: [], albums: [], error };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchYouTubeIndiaRegional(options: {
  tag?: string;
  language?: string;
  limit?: number;
} = {}): Promise<{ tracks: Track[]; error?: YouTubeApiError }> {
  const tag = (options.tag || 'indian').trim().toLowerCase();
  const language = (options.language || 'all').trim().toLowerCase();

  const tagTermMap: Record<string, string> = {
    indian: 'Indian hit songs official audio',
    bollywood: 'Bollywood official full song',
    classical: 'Indian classical music raga full',
    devotional: 'Indian devotional bhajan song',
    sitar: 'Indian sitar classical music',
    tabla: 'Indian tabla solo classical',
    lofi: 'Indian lofi beats hindi chill',
  };

  const langLabelMap: Record<string, string> = {
    hindi: 'Hindi',
    telugu: 'Telugu',
    tamil: 'Tamil',
    malayalam: 'Malayalam',
    punjabi: 'Punjabi',
  };

  const baseTerm = tagTermMap[tag] || `${tag} Indian music`;
  const langLabel = langLabelMap[language];
  const query = langLabel ? `${langLabel} ${baseTerm}` : baseTerm;

  const res = await searchYouTubeMusic(query, {
    regionCode: 'IN',
    regionLabel: 'India',
    language: langLabel,
    genre: langLabel ? `${langLabel} Music` : 'Indian Music',
    limit: options.limit ?? 14,
  });

  return { tracks: res.tracks, error: res.error };
}

export async function fetchYouTubeDiscover(options: {
  mode?: 'trending' | 'genre';
  genre?: string;
  limit?: number;
} = {}): Promise<{ tracks: Track[]; error?: YouTubeApiError }> {
  const genreKey = (options.genre || 'trending').trim().toLowerCase();
  const queryMap: Record<string, { q: string; genre: string; language?: string }> = {
    trending: { q: 'Top trending Indian songs official audio', genre: 'Trending India' },
    indian: { q: 'Best Indian songs official full audio', genre: 'Indian Music' },
    bollywood: { q: 'Bollywood hit songs official audio', genre: 'Bollywood', language: 'Hindi' },
    tamil: { q: 'Anirudh A R Rahman Tamil hit songs official audio', genre: 'Tamil Film', language: 'Tamil' },
    telugu: { q: 'Telugu hit songs official audio Devi Sri Prasad Sid Sriram', genre: 'Telugu Film', language: 'Telugu' },
    punjabi: { q: 'Punjabi hit songs official audio Diljit Dosanjh', genre: 'Punjabi Pop', language: 'Punjabi' },
    classical: { q: 'Indian classical Hindustani Carnatic full raga', genre: 'Indian Classical' },
    lofi: { q: 'Indian lofi chill beats Bollywood lofi', genre: 'Indian Lo-Fi' },
    indie: { q: 'Indian indie music official audio', genre: 'Indian Indie' },
    cinematic: { q: 'Indian orchestral film score official audio', genre: 'Cinematic' },
  };

  const spec =
    options.mode === 'genre' && queryMap[genreKey]
      ? queryMap[genreKey]
      : queryMap.trending;

  const res = await searchYouTubeMusic(spec.q, {
    regionCode: 'IN',
    regionLabel: 'India',
    language: spec.language,
    genre: spec.genre,
    limit: options.limit ?? 12,
  });

  return { tracks: res.tracks, error: res.error };
}

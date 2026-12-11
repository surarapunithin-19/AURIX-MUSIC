import type { Album, Artist, FilmIndustry, Track } from '../src/types/aurix.ts';
import {
  normalizeSongCacheKey,
  rankAndFilterAudioFirstTracks,
} from '../src/utils/audioMatching.ts';
import {
  cleanYouTubeSongTitle,
  isExcludedRegionText,
  isExcludedTrendingCandidate,
} from '../src/utils/industryTrending.ts';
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

const ITUNES_ART_CACHE_TTL_MS = 1000 * 60 * 60 * 6;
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
    if (!resp.ok) {
      return null;
    }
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

/**
 * Replaces 16:9 YouTube frame thumbnails with crisp square iTunes album cover art (cached, bounded latency)
 * so search, mini players, Jam rooms, and Now Playing stay visually audio-first.
 */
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
 * Queries YouTube Data API v3 (`type=video`, `videoCategoryId=10`, `videoEmbeddable=true`, `regionCode=IN`)
 * strictly on the server and returns full-length embeddable tracks ranked audio-first.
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
  const cacheKey = `yt:${effectiveQuery.toLowerCase()}:${regionCode}:${options.industry || ''}:${options.targetDurationSeconds || 0}:${limit}`;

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
  searchUrl.searchParams.set('maxResults', String(Math.min(25, limit + 10)));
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
    const rawTracks: Track[] = [];

    for (const item of videosPayload.items ?? []) {
      const rawTitle = String(item.snippet?.title || '');
      const rawChannel = String(item.snippet?.channelTitle || '');
      const rawDesc = String(item.snippet?.description || '').slice(0, 400);
      const thumb =
        item.snippet?.thumbnails?.maxres?.url ||
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url;

      if (
        isExcludedRegionText(`${rawTitle} ${rawChannel} ${rawDesc}`) ||
        /\b(?:playlist|vlogs?|mashup|bass\s*boosted|non[-\s]?stop)\b/i.test(`${rawTitle} ${rawChannel}`)
      ) {
        continue;
      }

      const mapped = mapYouTubeVideoToTrack(
        {
          id: String(item.id || ''),
          title: rawTitle,
          channelTitle: rawChannel,
          publishedAt: item.snippet?.publishedAt,
          durationIso: item.contentDetails?.duration,
          thumbnailUrl: thumb,
          viewCount: Number(item.statistics?.viewCount || 0),
          embeddable: item.status?.embeddable !== false,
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
          bio: 'Official full-length music streaming on AURIX via YouTube Audio Engine.',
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

function filterCleanAudioDiscoveryTracks(tracks: Track[], requireIndustry: boolean): Track[] {
  const candidates = tracks.filter((t) => {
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

  const ranked = rankAndFilterAudioFirstTracks(candidates);
  const audioOnly = ranked.filter((t) => !t.isAudioFallback && t.audioMatchTier !== 'video-fallback');
  return audioOnly.length > 0 ? audioOnly : ranked;
}

export async function fetchYouTubeIndiaRegional(options: {
  tag?: string;
  limit?: number;
} = {}): Promise<{ tracks: Track[]; error?: YouTubeApiError }> {
  const tag = (options.tag || 'indian').trim().toLowerCase();

  const tagSpecMap: Record<string, { q: string; genre: string; industry?: FilmIndustry; requireIndustry: boolean }> = {
    indian: {
      q: 'Anirudh Arijit Singh A R Rahman official audio',
      genre: 'Indian Film',
      requireIndustry: true,
    },
    tollywood: {
      q: 'Anirudh Devi Sri Prasad S Thaman Telugu official audio',
      genre: 'Tollywood',
      industry: 'tollywood',
      requireIndustry: true,
    },
    bollywood: {
      q: 'Arijit Singh Pritam Shreya Ghoshal Bollywood official audio',
      genre: 'Bollywood',
      industry: 'bollywood',
      requireIndustry: true,
    },
    kollywood: {
      q: 'A R Rahman Anirudh Yuvan Tamil official audio',
      genre: 'Kollywood',
      industry: 'kollywood',
      requireIndustry: true,
    },
    sandalwood: {
      q: 'Arjun Janya Ravi Basrur Vijay Prakash Kannada official audio',
      genre: 'Sandalwood',
      industry: 'sandalwood',
      requireIndustry: true,
    },
    classical: {
      q: 'Carnatic Hindustani Indian classical raga official audio',
      genre: 'Indian Classical',
      requireIndustry: false,
    },
    lofi: {
      q: 'Arijit Singh Pritam Bollywood chill lofi official audio',
      genre: 'Indian Lo-Fi',
      industry: 'bollywood',
      requireIndustry: false,
    },
  };

  const spec = tagSpecMap[tag] || tagSpecMap.indian;
  const res = await searchYouTubeMusic(spec.q, {
    regionCode: 'IN',
    regionLabel: 'India',
    industry: spec.industry,
    genre: spec.genre,
    limit: Math.max(options.limit ?? 14, 18),
  });

  const cleanTracks = filterCleanAudioDiscoveryTracks(res.tracks, spec.requireIndustry).slice(
    0,
    options.limit ?? 14
  );

  return { tracks: cleanTracks, error: res.error };
}

export async function fetchYouTubeDiscover(options: {
  mode?: 'trending' | 'genre';
  genre?: string;
  limit?: number;
} = {}): Promise<{ tracks: Track[]; error?: YouTubeApiError }> {
  const genreKey = (options.genre || 'trending').trim().toLowerCase();
  const queryMap: Record<string, { q: string; genre: string; industry?: FilmIndustry; requireIndustry: boolean }> = {
    trending: {
      q: 'Anirudh Arijit Singh A R Rahman official audio',
      genre: 'Indian Film',
      requireIndustry: true,
    },
    indian: {
      q: 'Anirudh Arijit Singh A R Rahman official audio',
      genre: 'Indian Film',
      requireIndustry: true,
    },
    tollywood: {
      q: 'Anirudh Devi Sri Prasad S Thaman Sid Sriram Telugu official audio',
      genre: 'Tollywood',
      industry: 'tollywood',
      requireIndustry: true,
    },
    telugu: {
      q: 'Anirudh Devi Sri Prasad S Thaman Sid Sriram Telugu official audio',
      genre: 'Tollywood',
      industry: 'tollywood',
      requireIndustry: true,
    },
    bollywood: {
      q: 'Arijit Singh Pritam Shreya Ghoshal Bollywood official audio',
      genre: 'Bollywood',
      industry: 'bollywood',
      requireIndustry: true,
    },
    kollywood: {
      q: 'A R Rahman Anirudh Yuvan Shankar Raja Tamil official audio',
      genre: 'Kollywood',
      industry: 'kollywood',
      requireIndustry: true,
    },
    tamil: {
      q: 'A R Rahman Anirudh Yuvan Shankar Raja Tamil official audio',
      genre: 'Kollywood',
      industry: 'kollywood',
      requireIndustry: true,
    },
    sandalwood: {
      q: 'Arjun Janya Ravi Basrur Vijay Prakash Kannada official audio',
      genre: 'Sandalwood',
      industry: 'sandalwood',
      requireIndustry: true,
    },
    kannada: {
      q: 'Arjun Janya Ravi Basrur Vijay Prakash Kannada official audio',
      genre: 'Sandalwood',
      industry: 'sandalwood',
      requireIndustry: true,
    },
    classical: {
      q: 'Indian classical Hindustani Carnatic full raga',
      genre: 'Indian Classical',
      requireIndustry: false,
    },
    lofi: {
      q: 'Arijit Singh Pritam Bollywood chill lofi official audio',
      genre: 'Indian Lo-Fi',
      industry: 'bollywood',
      requireIndustry: false,
    },
    indie: {
      q: 'Indian indie Hindi Telugu Tamil official audio',
      genre: 'Indian Indie',
      requireIndustry: false,
    },
    cinematic: {
      q: 'A R Rahman Ravi Basrur Indian orchestral film score official audio',
      genre: 'Cinematic',
      requireIndustry: false,
    },
  };

  const spec =
    options.mode === 'genre' && queryMap[genreKey]
      ? queryMap[genreKey]
      : queryMap.trending;

  const res = await searchYouTubeMusic(spec.q, {
    regionCode: 'IN',
    regionLabel: 'India',
    industry: spec.industry,
    genre: spec.genre,
    limit: Math.max(options.limit ?? 12, 18),
  });

  const cleanTracks = filterCleanAudioDiscoveryTracks(res.tracks, spec.requireIndustry).slice(
    0,
    options.limit ?? 12
  );

  return { tracks: cleanTracks, error: res.error };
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



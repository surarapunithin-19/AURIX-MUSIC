import type { Track } from '../src/types/aurix.ts';
import { cleanShareTitle, extractReleaseYear } from '../src/utils/songTitleClean.ts';
import { searchItunesCatalog } from './itunesSearch.ts';

const TRACK_ID_REGEX = /^[a-zA-Z0-9_-]{2,80}$/;

const EXACT_ALLOWED_IMAGE_HOSTS = new Set<string>([
  'i.ytimg.com',
  'i1.ytimg.com',
  'i2.ytimg.com',
  'i3.ytimg.com',
  'i4.ytimg.com',
  'img.youtube.com',
  'yt3.ggpht.com',
  'lh3.googleusercontent.com',
]);

const ITUNES_MZSTATIC_HOST_REGEX = /^[a-z0-9-]{1,32}\.mzstatic\.com$/i;

const ALLOWED_IMAGE_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

export const MAX_PROXIED_IMAGE_BYTES = 3 * 1024 * 1024; // 3 MB
export const IMAGE_PROXY_TIMEOUT_MS = 5000;

export interface ImageProxyValidationResult {
  ok: boolean;
  url?: string;
  error?: string;
}

export interface ProxiedImageResult {
  ok: boolean;
  status: number;
  buffer?: Buffer;
  contentType?: string;
  error?: string;
}

export interface TrackCreditsInfo {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  releaseYear: string;
  label: string;
  genre: string;
  durationSeconds: number;
}

export function validateTrackId(rawId: unknown): string | null {
  const id = String(rawId ?? '').trim();
  if (!id || !TRACK_ID_REGEX.test(id)) return null;
  return id;
}

/**
 * Strictly validates an artwork URL for the server-side image proxy.
 * Allows ONLY https:// URLs on iTunes (*.mzstatic.com) and YouTube thumbnail hosts.
 * Blocks http:, credentials, custom ports, loopback/private IPs, and all other hosts.
 */
export function validateImageProxyUrl(rawUrl: unknown): ImageProxyValidationResult {
  const input = String(rawUrl ?? '').trim();
  if (!input || input.length > 1000) {
    return { ok: false, error: 'Missing or invalid image URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, error: 'Malformed image URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS image URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Credentials in image URL are not allowed.' };
  }

  if (parsed.port && parsed.port !== '443') {
    return { ok: false, error: 'Non-standard ports are not allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
    host.includes(':')
  ) {
    return { ok: false, error: 'Host is not allowed.' };
  }

  const isAllowed =
    EXACT_ALLOWED_IMAGE_HOSTS.has(host) || ITUNES_MZSTATIC_HOST_REGEX.test(host);

  if (!isAllowed) {
    return { ok: false, error: 'Image host is not in the allow-list.' };
  }

  return { ok: true, url: parsed.toString() };
}

export async function fetchProxiedArtwork(
  rawUrl: string,
  options: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    maxBytes?: number;
  } = {}
): Promise<ProxiedImageResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? IMAGE_PROXY_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_PROXIED_IMAGE_BYTES;

  const firstCheck = validateImageProxyUrl(rawUrl);
  if (!firstCheck.ok || !firstCheck.url) {
    return { ok: false, status: 400, error: firstCheck.error || 'Invalid image URL.' };
  }

  let targetUrl = firstCheck.url;

  for (let hop = 0; hop <= 1; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetchFn(targetUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'image/webp,image/avif,image/png,image/jpeg,*/*;q=0.5',
          'User-Agent': 'AURIX-ArtworkProxy/1.0',
        },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location || hop >= 1) {
          return { ok: false, status: 400, error: 'Blocked redirect.' };
        }
        const resolvedRedirect = new URL(location, targetUrl).toString();
        const redirectCheck = validateImageProxyUrl(resolvedRedirect);
        if (!redirectCheck.ok || !redirectCheck.url) {
          return { ok: false, status: 400, error: 'Redirect target is not allowed.' };
        }
        targetUrl = redirectCheck.url;
        continue;
      }

      if (!resp.ok) {
        return { ok: false, status: 502, error: 'Upstream artwork unavailable.' };
      }

      const rawMime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_IMAGE_MIME_TYPES.has(rawMime)) {
        return { ok: false, status: 415, error: 'Unsupported artwork content type.' };
      }

      const contentLengthHeader = Number(resp.headers.get('content-length') || 0);
      if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxBytes) {
        return { ok: false, status: 413, error: 'Artwork exceeds size limit.' };
      }

      const chunks: Uint8Array[] = [];
      let total = 0;

      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            return { ok: false, status: 413, error: 'Artwork exceeds size limit.' };
          }
          chunks.push(value);
        }
      } else {
        const arr = new Uint8Array(await resp.arrayBuffer());
        if (arr.byteLength > maxBytes) {
          return { ok: false, status: 413, error: 'Artwork exceeds size limit.' };
        }
        chunks.push(arr);
        total = arr.byteLength;
      }

      if (total === 0) {
        return { ok: false, status: 502, error: 'Empty artwork response.' };
      }

      return {
        ok: true,
        status: 200,
        buffer: Buffer.concat(chunks),
        contentType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { ok: false, status: 504, error: 'Artwork request timed out.' };
      }
      return { ok: false, status: 502, error: 'Failed to load artwork.' };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, status: 502, error: 'Failed to load artwork.' };
}

export function escapeHtmlAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function injectTrackOpenGraphMeta(
  html: string,
  meta: {
    title: string;
    artistName: string;
    albumTitle?: string;
    imageUrl?: string;
    pageUrl: string;
  }
): string {
  const cleanTitle = cleanShareTitle(meta.title, meta.artistName) || meta.title;
  const ogTitle = `${cleanTitle} — ${meta.artistName} | AURIX`;
  const ogDesc = meta.albumTitle
    ? `Listen to ${cleanTitle} by ${meta.artistName} (${meta.albumTitle}) on AURIX.`
    : `Listen to ${cleanTitle} by ${meta.artistName} on AURIX.`;

  const safeTitle = escapeHtmlAttr(ogTitle);
  const safeDesc = escapeHtmlAttr(ogDesc);
  const safeUrl = escapeHtmlAttr(meta.pageUrl);
  const safeImage =
    meta.imageUrl && /^https:\/\//i.test(meta.imageUrl) ? escapeHtmlAttr(meta.imageUrl) : '';

  const ogTags = [
    `<title>${safeTitle}</title>`,
    `<meta name="description" content="${safeDesc}" />`,
    `<meta property="og:title" content="${safeTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:type" content="music.song" />`,
    `<meta property="og:url" content="${safeUrl}" />`,
    ...(safeImage ? [`<meta property="og:image" content="${safeImage}" />`] : []),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    ...(safeImage ? [`<meta name="twitter:image" content="${safeImage}" />`] : []),
  ].join('\n    ');

  let updated = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+[^>]*property=["']og:(?:title|description|type|url|image)["'][^>]*>/gi, '')
    .replace(/<meta\s+[^>]*name=["'](?:description|twitter:card|twitter:title|twitter:description|twitter:image)["'][^>]*>/gi, '');

  if (/<\/head>/i.test(updated)) {
    updated = updated.replace(/<\/head>/i, `    ${ogTags}\n  </head>`);
  }
  return updated;
}

const creditsCache = new Map<string, { expiresAt: number; data: TrackCreditsInfo }>();
const CREDITS_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

interface ItunesLookupRow {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  releaseDate?: string;
  copyright?: string;
  primaryGenreName?: string;
  trackTimeMillis?: number;
}

export async function fetchTrackCreditsFromItunes(
  track: Pick<
    Track,
    'id' | 'title' | 'artistName' | 'albumTitle' | 'genre' | 'durationSeconds' | 'createdAt' | 'itunesTrackId' | 'rights'
  >,
  options: { fetchFn?: typeof fetch } = {}
): Promise<TrackCreditsInfo> {
  const cleanTitle = cleanShareTitle(track.title, track.artistName) || track.title;
  const cacheKey = `${track.id}::${cleanTitle.toLowerCase()}::${track.artistName.toLowerCase()}`;
  const cached = creditsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const baseInfo: TrackCreditsInfo = {
    trackId: track.id,
    title: cleanTitle,
    artist: track.artistName || 'Unknown Artist',
    album: track.albumTitle || `${cleanTitle} — Single`,
    releaseYear: extractReleaseYear(track.createdAt) || '—',
    label: track.rights?.rightsHolder && track.rights.rightsHolder !== track.artistName
      ? track.rights.rightsHolder
      : 'Independent / Official Release',
    genre: track.genre || 'Music',
    durationSeconds: track.durationSeconds || 210,
  };

  const fetchFn = options.fetchFn ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    let url: URL;
    const numericId =
      track.itunesTrackId || (track.id.startsWith('it-') && /^\d+$/.test(track.id.slice(3)) ? track.id.slice(3) : '');

    if (numericId) {
      url = new URL('https://itunes.apple.com/lookup');
      url.searchParams.set('id', numericId);
      url.searchParams.set('entity', 'album');
    } else {
      url = new URL('https://itunes.apple.com/search');
      url.searchParams.set('term', `${cleanTitle} ${track.artistName}`.slice(0, 90));
      url.searchParams.set('country', 'in');
      url.searchParams.set('media', 'music');
      url.searchParams.set('entity', 'song');
      url.searchParams.set('limit', '5');
    }

    const resp = await fetchFn(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (resp.ok) {
      const json = (await resp.json()) as { results?: ItunesLookupRow[] };
      const rows = Array.isArray(json.results) ? json.results : [];
      const songRow = rows.find((r) => r.trackName) || rows[0];
      const albumRow = rows.find((r) => r.copyright) || songRow;

      if (songRow || albumRow) {
        const enriched: TrackCreditsInfo = {
          trackId: track.id,
          title: cleanShareTitle(songRow?.trackName || cleanTitle, songRow?.artistName || track.artistName),
          artist: songRow?.artistName || baseInfo.artist,
          album: songRow?.collectionName || albumRow?.collectionName || baseInfo.album,
          releaseYear:
            extractReleaseYear(songRow?.releaseDate || albumRow?.releaseDate) || baseInfo.releaseYear,
          label:
            (albumRow?.copyright || '').replace(/^[℗©]\s*\d{4}\s*/i, '').trim() || baseInfo.label,
          genre: songRow?.primaryGenreName || baseInfo.genre,
          durationSeconds: songRow?.trackTimeMillis
            ? Math.round(songRow.trackTimeMillis / 1000)
            : baseInfo.durationSeconds,
        };
        creditsCache.set(cacheKey, { expiresAt: Date.now() + CREDITS_CACHE_TTL_MS, data: enriched });
        return enriched;
      }
    }
  } catch {
    // Graceful fallback to already-loaded track metadata
  } finally {
    clearTimeout(timer);
  }

  creditsCache.set(cacheKey, { expiresAt: Date.now() + CREDITS_CACHE_TTL_MS, data: baseInfo });
  return baseInfo;
}

/**
 * Builds a similar-songs radio station using ONLY the cached catalog and iTunes Search API.
 * NEVER calls YouTube Data API search.list (0 YouTube quota).
 */
export async function buildSongStationFromCacheAndItunes(
  seed: Pick<Track, 'id' | 'title' | 'artistName' | 'albumTitle' | 'genre' | 'industry'>,
  cachedPool: Track[],
  options: {
    getCachedVideoMatch?: (title: string, artist: string) => Track | null;
    fetchFn?: typeof fetch;
    limit?: number;
  } = {}
): Promise<Track[]> {
  const limit = Math.max(6, Math.min(options.limit ?? 15, 24));
  const seedKey = `${cleanShareTitle(seed.title, seed.artistName).toLowerCase()}::${seed.artistName.toLowerCase()}`;
  const seen = new Set<string>([seedKey]);
  const results: Track[] = [];

  const pushUnique = (t: Track) => {
    if (!t || t.id === seed.id) return;
    const key = `${cleanShareTitle(t.title, t.artistName).toLowerCase()}::${t.artistName.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(t);
  };

  const normArtist = seed.artistName.trim().toLowerCase();
  const normGenre = (seed.genre || '').trim().toLowerCase();

  // 1. Prioritize already-cached songs matching artist, industry, or genre (0 network cost)
  const scoredLocal = cachedPool
    .filter((t) => t.id !== seed.id && t.approvalStatus !== 'rejected')
    .map((t) => {
      let score = 0;
      if (t.artistName.toLowerCase().includes(normArtist) || normArtist.includes(t.artistName.toLowerCase())) {
        score += 50;
      }
      if (seed.industry && t.industry === seed.industry) score += 30;
      if (normGenre && (t.genre || '').toLowerCase() === normGenre) score += 20;
      if (t.youtubeVideoId) score += 10;
      return { track: t, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  for (const item of scoredLocal) {
    if (results.length >= Math.ceil(limit * 0.6)) break;
    pushUnique(item.track);
  }

  // 2. Top up with iTunes Search API (0 YouTube quota; hydrates any cached YouTube IDs)
  if (results.length < limit) {
    const primaryQuery = seed.artistName || seed.genre || seed.title;
    const secondaryQuery =
      seed.industry
        ? `${seed.industry} hits`
        : seed.genre && seed.genre.toLowerCase() !== 'music'
          ? `${seed.genre} songs`
          : '';

    const queries = [primaryQuery, secondaryQuery].filter(Boolean);
    for (const q of queries) {
      if (results.length >= limit) break;
      const itunes = await searchItunesCatalog(q, {
        limit: 12,
        hintIndustry: seed.industry,
        filterExcludedRegions: true,
        getCachedVideoMatch: options.getCachedVideoMatch,
        fetchFn: options.fetchFn,
      });
      for (const song of itunes.songs) {
        if (results.length >= limit) break;
        pushUnique(song);
      }
    }
  }

  return results.slice(0, limit);
}

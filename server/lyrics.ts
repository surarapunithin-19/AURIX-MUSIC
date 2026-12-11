import type { TrackLyrics } from '../src/types/aurix.ts';
import { parseLrcLyrics } from '../src/utils/audioSync.ts';
import { normalizeSongMatchKey } from '../src/utils/playerHelpers.ts';

export interface LyricsLookupResponse {
  available: boolean;
  lyrics?: TrackLyrics;
  message?: string;
}

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

const MAX_LYRICS_CACHE = 500;
const LYRICS_CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours
const lyricsCache = new Map<string, { expiresAt: number; payload: LyricsLookupResponse }>();

function setLyricsCache(key: string, payload: LyricsLookupResponse): void {
  if (lyricsCache.size >= MAX_LYRICS_CACHE) {
    const firstKey = lyricsCache.keys().next().value;
    if (firstKey) lyricsCache.delete(firstKey);
  }
  lyricsCache.set(key, {
    expiresAt: Date.now() + LYRICS_CACHE_TTL_MS,
    payload,
  });
}

function getLyricsCache(key: string): LyricsLookupResponse | null {
  const hit = lyricsCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    lyricsCache.delete(key);
    return null;
  }
  return hit.payload;
}

export function clearLyricsCacheForTest(): void {
  lyricsCache.clear();
}

export function buildTrackLyricsFromLrclibRecord(
  trackId: string,
  record: LrclibRecord
): TrackLyrics | null {
  if (record.syncedLyrics && record.syncedLyrics.trim()) {
    const lines = parseLrcLyrics(record.syncedLyrics);
    if (lines.length > 0) {
      return {
        trackId,
        provider: 'LRCLIB Synced Lyrics',
        isSynced: true,
        lrcContent: record.syncedLyrics,
        lines,
      };
    }
  }
  if (record.plainLyrics && record.plainLyrics.trim()) {
    const plainLines = record.plainLyrics
      .split(/\r?\n/)
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text, idx) => ({ timeSeconds: idx, text }));
    if (plainLines.length > 0) {
      return {
        trackId,
        provider: 'LRCLIB Plain Lyrics',
        isSynced: false,
        lrcContent: record.plainLyrics,
        lines: plainLines,
      };
    }
  }
  return null;
}

export function pickBestLrclibSearchMatch(
  records: LrclibRecord[],
  targetTitle: string,
  targetArtist: string
): LrclibRecord | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  const cleanTitle = normalizeSongMatchKey(targetTitle);
  const cleanArtist = normalizeSongMatchKey(targetArtist);

  let bestRecord: LrclibRecord | null = null;
  let bestScore = -1;

  for (const rec of records) {
    const hasSynced = Boolean(rec.syncedLyrics && parseLrcLyrics(rec.syncedLyrics).length > 0);
    const hasPlain = Boolean(rec.plainLyrics && rec.plainLyrics.trim().length > 0);
    if (!hasSynced && !hasPlain) continue;

    let score = hasSynced ? 20 : 5;
    const recTitle = normalizeSongMatchKey(rec.trackName || '');
    const recArtist = normalizeSongMatchKey(rec.artistName || '');

    if (cleanTitle && recTitle) {
      if (recTitle === cleanTitle) score += 16;
      else if (recTitle.includes(cleanTitle) || cleanTitle.includes(recTitle)) score += 9;
    }
    if (cleanArtist && recArtist) {
      if (recArtist === cleanArtist) score += 14;
      else if (recArtist.includes(cleanArtist) || cleanArtist.includes(recArtist)) score += 8;
    }

    if (score > bestScore) {
      bestScore = score;
      bestRecord = rec;
    }
  }

  return bestRecord;
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs = 3800
): Promise<{ status: number; ok: boolean; json: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchFn(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'AURIX/1.0 (https://aurix.audio)',
        Accept: 'application/json',
      },
    });
    if (!resp.ok) {
      return { status: resp.status, ok: false, json: null };
    }
    const json = await resp.json();
    return { status: resp.status, ok: true, json };
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupTrackLyrics(params: {
  trackId: string;
  title?: string;
  artist?: string;
  localLyrics?: TrackLyrics;
  fetchFn?: typeof fetch;
}): Promise<LyricsLookupResponse> {
  const { trackId, localLyrics, fetchFn = fetch } = params;
  if (localLyrics) {
    return { available: true, lyrics: localLyrics };
  }

  const rawTitle = (params.title || '').trim().slice(0, 120);
  const rawArtist = (params.artist || '').trim().slice(0, 120);
  const cleanTitle = normalizeSongMatchKey(rawTitle) || rawTitle;
  const cleanArtist = normalizeSongMatchKey(rawArtist.replace(/\s*-\s*Topic$/i, '')) || rawArtist;

  const cacheKeys = [
    `id:${trackId}`,
    rawTitle && rawArtist ? `meta:${cleanArtist}::${cleanTitle}` : '',
  ].filter(Boolean);

  for (const key of cacheKeys) {
    const cached = getLyricsCache(key);
    if (cached) {
      if (cached.available && cached.lyrics) {
        return {
          available: true,
          lyrics: { ...cached.lyrics, trackId },
        };
      }
      return cached;
    }
  }

  if (!rawTitle || !rawArtist) {
    return {
      available: false,
      message: 'No lyrics found for this track.',
    };
  }

  let providerUnavailable = false;

  try {
    // 1. Direct LRCLIB exact track + artist lookup
    const getUrl = new URL('https://lrclib.net/api/get');
    getUrl.searchParams.set('track_name', rawTitle);
    getUrl.searchParams.set('artist_name', rawArtist);
    const directRes = await fetchJsonWithTimeout(getUrl.toString(), fetchFn);

    if (directRes.ok && directRes.json && typeof directRes.json === 'object') {
      const built = buildTrackLyricsFromLrclibRecord(trackId, directRes.json as LrclibRecord);
      if (built) {
        const result: LyricsLookupResponse = { available: true, lyrics: built };
        for (const key of cacheKeys) setLyricsCache(key, result);
        return result;
      }
    } else if (directRes.status >= 500 || directRes.status === 429) {
      providerUnavailable = true;
    }

    // 2. Search fallback with track_name + artist_name (cleaned for YouTube noise)
    const searchUrl = new URL('https://lrclib.net/api/search');
    searchUrl.searchParams.set('track_name', cleanTitle);
    searchUrl.searchParams.set('artist_name', cleanArtist);
    const searchRes = await fetchJsonWithTimeout(searchUrl.toString(), fetchFn);

    if (searchRes.ok && Array.isArray(searchRes.json)) {
      const best = pickBestLrclibSearchMatch(searchRes.json as LrclibRecord[], rawTitle, rawArtist);
      if (best) {
        const built = buildTrackLyricsFromLrclibRecord(trackId, best);
        if (built) {
          const result: LyricsLookupResponse = { available: true, lyrics: built };
          for (const key of cacheKeys) setLyricsCache(key, result);
          return result;
        }
      }
    } else if (searchRes.status >= 500 || searchRes.status === 429) {
      providerUnavailable = true;
    }

    // 3. Broad query fallback (`?q=...`) in case title embeds artist (e.g. "Artist - Song")
    const broadUrl = new URL('https://lrclib.net/api/search');
    broadUrl.searchParams.set('q', `${cleanTitle} ${cleanArtist}`.trim().slice(0, 120));
    const broadRes = await fetchJsonWithTimeout(broadUrl.toString(), fetchFn);

    if (broadRes.ok && Array.isArray(broadRes.json)) {
      const best = pickBestLrclibSearchMatch(broadRes.json as LrclibRecord[], rawTitle, rawArtist);
      if (best) {
        const built = buildTrackLyricsFromLrclibRecord(trackId, best);
        if (built) {
          const result: LyricsLookupResponse = { available: true, lyrics: built };
          for (const key of cacheKeys) setLyricsCache(key, result);
          return result;
        }
      }
    } else if (broadRes.status >= 500 || broadRes.status === 429) {
      providerUnavailable = true;
    }
  } catch {
    providerUnavailable = true;
  }

  if (providerUnavailable) {
    return {
      available: false,
      message: 'Lyrics provider is temporarily unavailable. Playback continues normally.',
    };
  }

  const notFound: LyricsLookupResponse = {
    available: false,
    message: 'No lyrics found for this track.',
  };
  for (const key of cacheKeys) setLyricsCache(key, notFound);
  return notFound;
}

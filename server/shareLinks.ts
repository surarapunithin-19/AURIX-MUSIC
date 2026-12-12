import crypto from 'crypto';
import type { FilmIndustry, Track } from '../src/types/aurix.ts';
import { isValidYouTubeVideoId } from '../src/utils/audioSync.ts';
import { cleanShareTitle } from '../src/utils/songTitleClean.ts';
import { escapeHtmlAttr, validateImageProxyUrl, validateTrackId } from './mediaProxyAndOg.ts';

export const SHARE_CODE_REGEX = /^[A-Za-z0-9_-]{8}$/;
export const SHARE_LINK_HOURLY_LIMIT = 30;
const SHARE_LINK_WINDOW_MS = 60 * 60 * 1000;

export interface StoredSongShareLink {
  code: string;
  songKey: string;
  trackId: string;
  youtubeVideoId: string | null;
  title: string;
  artistName: string;
  albumTitle: string | null;
  coverUrl: string | null;
  durationSeconds: number;
  genre: string | null;
  industry: FilmIndustry | null;
  createdBy: string | null;
  createdAt: string;
  openCount: number;
}

export interface PublicSongShareLink {
  code: string;
  trackId: string;
  youtubeVideoId: string | null;
  title: string;
  artistName: string;
  albumTitle: string | null;
  coverUrl: string | null;
  durationSeconds: number;
  genre: string | null;
  industry: FilmIndustry | null;
  createdAt: string;
  openCount: number;
}

export interface CreateShareLinkInput {
  trackId: string;
  youtubeVideoId?: string | null;
  title: string;
  artistName: string;
  albumTitle?: string | null;
  coverUrl?: string | null;
  durationSeconds?: number;
  genre?: string | null;
  industry?: FilmIndustry | null;
  createdBy?: string | null;
}

export function isValidShareCode(raw: unknown): raw is string {
  return typeof raw === 'string' && SHARE_CODE_REGEX.test(raw.trim());
}

/**
 * Generates an unguessable 8-character URL-safe share code ([A-Za-z0-9_-]{8}, 48 bits of entropy).
 */
export function generateShortShareCode(randomBytesFn: (n: number) => Buffer = crypto.randomBytes): string {
  const buf = randomBytesFn(6);
  const code = buf.toString('base64url').slice(0, 8);
  if (!SHARE_CODE_REGEX.test(code)) {
    return crypto.randomBytes(6).toString('base64url').slice(0, 8);
  }
  return code;
}

/**
 * Computes a deterministic deduplication key for a song so repeated shares reuse the same short code.
 */
export function computeSongShareKey(input: {
  trackId?: string | null;
  youtubeVideoId?: string | null;
  title?: string | null;
  artistName?: string | null;
}): string {
  const yt = String(input.youtubeVideoId || '').trim();
  if (yt && isValidYouTubeVideoId(yt)) {
    return `yt:${yt}`;
  }
  const tid = String(input.trackId || '').trim();
  if (tid.startsWith('yt-') && isValidYouTubeVideoId(tid.slice(3))) {
    return `yt:${tid.slice(3)}`;
  }
  if (tid && validateTrackId(tid)) {
    return `track:${tid.toLowerCase()}`;
  }
  const cleanT = cleanShareTitle(String(input.title || ''), String(input.artistName || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const cleanA = String(input.artistName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `meta:${cleanT}::${cleanA}`;
}

/**
 * Strips internal fields (such as createdBy user ID or any email) before returning a share record publicly.
 */
export function sanitizePublicShareLink(record: StoredSongShareLink): PublicSongShareLink {
  return {
    code: record.code,
    trackId: record.trackId,
    youtubeVideoId: record.youtubeVideoId,
    title: record.title,
    artistName: record.artistName,
    albumTitle: record.albumTitle,
    coverUrl: record.coverUrl,
    durationSeconds: record.durationSeconds,
    genre: record.genre,
    industry: record.industry,
    createdAt: record.createdAt,
    openCount: Math.max(0, Math.floor(Number(record.openCount) || 0)),
  };
}

export function sanitizeCoverUrlForShare(rawUrl?: string | null): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  const check = validateImageProxyUrl(trimmed);
  return check.ok && check.url ? check.url : null;
}

export function buildTrackFromShareLink(record: StoredSongShareLink): Track {
  const ytId = record.youtubeVideoId && isValidYouTubeVideoId(record.youtubeVideoId)
    ? record.youtubeVideoId
    : record.trackId.startsWith('yt-') && isValidYouTubeVideoId(record.trackId.slice(3))
      ? record.trackId.slice(3)
      : undefined;

  const cleanTitle = cleanShareTitle(record.title, record.artistName) || record.title || 'Untitled Song';
  const artistName = record.artistName || 'AURIX Artist';
  const albumTitle = record.albumTitle || `${cleanTitle} — Single`;
  const coverUrl =
    record.coverUrl ||
    (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '');
  const slugArtist = artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'artist';
  const slugAlbum = albumTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'single';

  return {
    id: record.trackId || (ytId ? `yt-${ytId}` : `share-${record.code}`),
    externalId: ytId ? `youtube:${ytId}` : undefined,
    source: ytId ? 'youtube' : 'itunes',
    youtubeVideoId: ytId,
    albumId: `alb-${slugAlbum}`,
    albumTitle,
    artistId: `art-${slugArtist}`,
    artistName,
    title: cleanTitle,
    durationSeconds: Math.max(45, Math.min(2400, Math.round(record.durationSeconds || 210))),
    audioUrl: ytId ? `https://www.youtube.com/watch?v=${ytId}` : '',
    coverUrl,
    genre: record.genre || 'Music',
    moods: ['full-length'],
    region: 'India',
    industry: record.industry || undefined,
    playCount: 1000,
    approvalStatus: 'approved',
    isExternal: true,
    externalSource: ytId ? 'YouTube Official Embed' : 'iTunes Catalog',
    needsVideoResolution: !ytId,
    rights: {
      licenseType: ytId ? 'YouTube Official Embed' : 'Catalog Preview',
      rightsHolder: artistName,
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: record.createdAt || new Date().toISOString(),
  };
}

/**
 * Per-user (or per-IP for guests) sliding-window rate limiter for short link creation (30/hr).
 */
export class ShareLinkCreationRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit = SHARE_LINK_HOURLY_LIMIT, windowMs = SHARE_LINK_WINDOW_MS) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  public check(key: string, nowMs = Date.now()): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    const safeKey = key.trim() || 'anon';
    const existing = this.buckets.get(safeKey);
    if (!existing || existing.resetAt <= nowMs) {
      this.buckets.set(safeKey, { count: 1, resetAt: nowMs + this.windowMs });
      return { allowed: true, remaining: Math.max(0, this.limit - 1), retryAfterSeconds: 0 };
    }
    if (existing.count >= this.limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
      };
    }
    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.limit - existing.count),
      retryAfterSeconds: 0,
    };
  }

  public clear(): void {
    this.buckets.clear();
  }
}

export interface ShareLinkPersistenceAdapter {
  findByCode: (code: string) => Promise<StoredSongShareLink | null>;
  findBySongKey: (songKey: string) => Promise<StoredSongShareLink | null>;
  save: (record: StoredSongShareLink) => Promise<void>;
  incrementOpenCount: (code: string) => Promise<number | null>;
  listByCreator: (userId: string) => Promise<StoredSongShareLink[]>;
}

/**
 * Creates a new 8-character short song link or reuses the existing code for the same song.
 * Enforces the 30/hr per-user rate limit on creation requests.
 */
export async function createOrReuseSongShareLink(
  input: CreateShareLinkInput,
  deps: {
    store: ShareLinkPersistenceAdapter;
    rateLimiter?: ShareLinkCreationRateLimiter;
    rateLimitKey: string;
    nowMs?: number;
    generateCode?: () => string;
  }
): Promise<
  | { ok: true; record: StoredSongShareLink; reused: boolean }
  | { ok: false; status: number; error: string; retryAfterSeconds?: number }
> {
  const nowMs = deps.nowMs ?? Date.now();
  const trackId = validateTrackId(input.trackId);
  if (!trackId) {
    return { ok: false, status: 400, error: 'Invalid song identifier.' };
  }

  const rawTitle = String(input.title || '').trim().slice(0, 180);
  const rawArtist = String(input.artistName || '').trim().slice(0, 120);
  if (!rawTitle || !rawArtist) {
    return { ok: false, status: 400, error: 'Song title and artist are required.' };
  }

  const cleanTitle = cleanShareTitle(rawTitle, rawArtist) || rawTitle;
  const ytVideoId =
    input.youtubeVideoId && isValidYouTubeVideoId(input.youtubeVideoId)
      ? input.youtubeVideoId.trim()
      : trackId.startsWith('yt-') && isValidYouTubeVideoId(trackId.slice(3))
        ? trackId.slice(3)
        : null;

  const songKey = computeSongShareKey({
    trackId,
    youtubeVideoId: ytVideoId,
    title: cleanTitle,
    artistName: rawArtist,
  });

  // Always check for an existing link first so re-sharing the same song reuses the exact short code
  const existing = await deps.store.findBySongKey(songKey);
  if (existing) {
    // If existing record was created anonymously and a signed-in user shares it, keep the code intact
    return { ok: true, record: existing, reused: true };
  }

  if (deps.rateLimiter) {
    const verdict = deps.rateLimiter.check(deps.rateLimitKey, nowMs);
    if (!verdict.allowed) {
      return {
        ok: false,
        status: 429,
        error: 'You have created too many share links recently. Please try again in a little while.',
        retryAfterSeconds: verdict.retryAfterSeconds,
      };
    }
  }

  const gen = deps.generateCode ?? generateShortShareCode;
  let code = '';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = gen();
    if (!isValidShareCode(candidate)) continue;
    const collision = await deps.store.findByCode(candidate);
    if (!collision) {
      code = candidate;
      break;
    }
  }
  if (!code) {
    return { ok: false, status: 500, error: 'Could not generate a unique share code.' };
  }

  const coverUrl =
    sanitizeCoverUrlForShare(input.coverUrl) ||
    (ytVideoId ? `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg` : null);

  const record: StoredSongShareLink = {
    code,
    songKey,
    trackId,
    youtubeVideoId: ytVideoId,
    title: cleanTitle,
    artistName: rawArtist,
    albumTitle: input.albumTitle ? String(input.albumTitle).trim().slice(0, 160) : null,
    coverUrl,
    durationSeconds: Math.max(45, Math.min(2400, Math.round(Number(input.durationSeconds) || 210))),
    genre: input.genre ? String(input.genre).trim().slice(0, 60) : null,
    industry: input.industry ?? null,
    createdBy: input.createdBy ?? null,
    createdAt: new Date(nowMs).toISOString(),
    openCount: 0,
  };

  await deps.store.save(record);
  return { ok: true, record, reused: false };
}

/**
 * Resolves a short code (/s/<code>), increments openCount (unless skipIncrement is true),
 * and if metadata is missing, optionally enriches via YouTube `videos.list` (1 quota unit) ONLY —
 * NEVER calling YouTube `search.list`.
 */
export async function resolveSongShareCode(
  rawCode: unknown,
  deps: {
    store: ShareLinkPersistenceAdapter;
    fetchVideoById?: (
      videoId: string
    ) => Promise<{ title?: string; channelTitle?: string; thumbnailUrl?: string; durationSeconds?: number } | null>;
    skipIncrement?: boolean;
  }
): Promise<
  | { ok: true; link: PublicSongShareLink; track: Track }
  | { ok: false; status: number; error: string }
> {
  if (!isValidShareCode(rawCode)) {
    return { ok: false, status: 400, error: 'Invalid song link code.' };
  }
  const code = rawCode.trim();
  const record = await deps.store.findByCode(code);
  if (!record) {
    return { ok: false, status: 404, error: "This song link isn't available." };
  }

  let updatedRecord = record;

  // If record is missing core display fields and has a YouTube video ID, enrich via videos.list (1 unit) ONLY
  const needsMetadata =
    (!updatedRecord.title || !updatedRecord.artistName || !updatedRecord.coverUrl) &&
    Boolean(updatedRecord.youtubeVideoId) &&
    typeof deps.fetchVideoById === 'function';

  if (needsMetadata && updatedRecord.youtubeVideoId && deps.fetchVideoById) {
    try {
      const video = await deps.fetchVideoById(updatedRecord.youtubeVideoId);
      if (video) {
        const nextArtist = updatedRecord.artistName || video.channelTitle || 'AURIX Artist';
        const nextTitle =
          updatedRecord.title || cleanShareTitle(video.title || '', nextArtist) || video.title || 'Untitled Song';
        const nextCover =
          updatedRecord.coverUrl ||
          sanitizeCoverUrlForShare(video.thumbnailUrl) ||
          `https://i.ytimg.com/vi/${updatedRecord.youtubeVideoId}/hqdefault.jpg`;
        updatedRecord = {
          ...updatedRecord,
          title: nextTitle,
          artistName: nextArtist,
          coverUrl: nextCover,
          durationSeconds:
            video.durationSeconds && video.durationSeconds >= 45
              ? video.durationSeconds
              : updatedRecord.durationSeconds,
        };
        await deps.store.save(updatedRecord);
      }
    } catch {
      // Fall back to existing record fields
    }
  }

  if (!deps.skipIncrement) {
    const nextCount = await deps.store.incrementOpenCount(code);
    if (typeof nextCount === 'number' && Number.isFinite(nextCount)) {
      updatedRecord = { ...updatedRecord, openCount: nextCount };
    } else {
      updatedRecord = { ...updatedRecord, openCount: (updatedRecord.openCount || 0) + 1 };
    }
  }

  return {
    ok: true,
    link: sanitizePublicShareLink(updatedRecord),
    track: buildTrackFromShareLink(updatedRecord),
  };
}

/**
 * Injects escaped Open Graph and Twitter card meta tags specifically for `/s/<code>`:
 * - og:title = "Song title - Artist"
 * - og:description = "Listen on AURIX"
 * - og:image = album art served through `/api/image-proxy?url=...` (HTTPS)
 * - og:url = canonical `https://<domain>/s/<code>`
 */
export function injectShortLinkOpenGraphMeta(
  html: string,
  meta: {
    title: string;
    artistName: string;
    coverUrl?: string | null;
    origin: string;
    code: string;
  }
): string {
  const cleanTitle = cleanShareTitle(meta.title, meta.artistName) || meta.title;
  const ogTitle = `${cleanTitle} - ${meta.artistName}`;
  const pageTitle = `${ogTitle} | AURIX`;
  const ogDesc = 'Listen on AURIX';

  const safeOrigin = String(meta.origin || '').replace(/\/+$/, '');
  const pageUrl = `${safeOrigin}/s/${encodeURIComponent(meta.code)}`;

  let proxiedImage = '';
  const rawCover = String(meta.coverUrl || '').trim();
  if (rawCover) {
    const validRemote = validateImageProxyUrl(rawCover);
    if (validRemote.ok && validRemote.url) {
      proxiedImage = `${safeOrigin}/api/image-proxy?url=${encodeURIComponent(validRemote.url)}`;
    } else if (rawCover.startsWith('/')) {
      proxiedImage = `${safeOrigin}${rawCover}`;
    }
  }

  const safePageTitle = escapeHtmlAttr(pageTitle);
  const safeOgTitle = escapeHtmlAttr(ogTitle);
  const safeDesc = escapeHtmlAttr(ogDesc);
  const safeUrl = escapeHtmlAttr(pageUrl);
  const safeImage = proxiedImage ? escapeHtmlAttr(proxiedImage) : '';

  const ogTags = [
    `<title>${safePageTitle}</title>`,
    `<meta name="description" content="${safeDesc}" />`,
    `<meta property="og:title" content="${safeOgTitle}" />`,
    `<meta property="og:description" content="${safeDesc}" />`,
    `<meta property="og:type" content="music.song" />`,
    `<meta property="og:url" content="${safeUrl}" />`,
    ...(safeImage ? [`<meta property="og:image" content="${safeImage}" />`] : []),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${safeOgTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    ...(safeImage ? [`<meta name="twitter:image" content="${safeImage}" />`] : []),
  ].join('\n    ');

  let updated = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+[^>]*property=["']og:(?:title|description|type|url|image)["'][^>]*>/gi, '')
    .replace(
      /<meta\s+[^>]*name=["'](?:description|twitter:card|twitter:title|twitter:description|twitter:image)["'][^>]*>/gi,
      ''
    );

  if (/<\/head>/i.test(updated)) {
    updated = updated.replace(/<\/head>/i, `    ${ogTags}\n  </head>`);
  }
  return updated;
}

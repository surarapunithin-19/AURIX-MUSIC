import crypto from 'crypto';
import type { Track, UserProfile } from '../src/types/aurix.ts';

export interface BlockedContentItem {
  id: string;
  kind: 'song' | 'artist';
  targetKey: string;
  trackId?: string | null;
  youtubeVideoId?: string | null;
  title?: string | null;
  artistName?: string | null;
  reason?: string;
  blockedBy?: string | null;
  createdAt: string;
}

export interface DailyMetricPoint {
  dateKey: string;
  plays: number;
  searches: number;
  quotaUnits: number;
  cacheHits: number;
  cacheMisses: number;
}

export interface AnnouncementConfig {
  id: string | null;
  message: string;
  startsAt: string | null;
  endsAt: string | null;
}

export interface ActiveAnnouncement {
  id: string;
  message: string;
  startsAt: string | null;
  endsAt: string | null;
}

export interface SanitizedServerError {
  id: string;
  timestamp: string;
  source: string;
  message: string;
}

/**
 * Strips any potential API keys, bearer tokens, passwords, cookies, or query secrets
 * before storing or displaying server errors in the Admin Health screen.
 */
export function sanitizeServerErrorMessage(raw: unknown): string {
  let msg =
    raw instanceof Error
      ? `${raw.name}: ${raw.message}`
      : typeof raw === 'string'
        ? raw
        : String(raw ?? 'Unknown error');

  // Redact common secret formats & query parameters
  msg = msg
    .replace(/AIza[0-9A-Za-z\-_]{12,}/g, '[REDACTED_KEY]')
    .replace(/(?:sk|pk|eyJ)[0-9A-Za-z\-_.]{16,}/g, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+[0-9A-Za-z\-_.~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:key|apikey|api_key|token|secret|password|passcode|auth)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(password|passcode|secret|cookie|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();

  return msg.slice(0, 320) || 'Unknown error';
}

export class ServerErrorRingBuffer {
  private readonly limit: number;
  private entries: SanitizedServerError[] = [];

  constructor(limit = 50) {
    this.limit = Math.max(1, Math.min(limit, 200));
  }

  public record(source: string, error: unknown, nowMs = Date.now()): SanitizedServerError {
    const entry: SanitizedServerError = {
      id: `err-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date(nowMs).toISOString(),
      source: String(source || 'server').slice(0, 64),
      message: sanitizeServerErrorMessage(error),
    };
    this.entries.unshift(entry);
    if (this.entries.length > this.limit) {
      this.entries.length = this.limit;
    }
    return entry;
  }

  public list(limit = 50): SanitizedServerError[] {
    return this.entries.slice(0, Math.min(limit, this.limit));
  }

  public clear(): void {
    this.entries = [];
  }
}

export function getUtcDateKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export class DailyMetricsTracker {
  private buckets = new Map<string, DailyMetricPoint>();

  private getOrCreate(dateKey: string): DailyMetricPoint {
    let bucket = this.buckets.get(dateKey);
    if (!bucket) {
      bucket = {
        dateKey,
        plays: 0,
        searches: 0,
        quotaUnits: 0,
        cacheHits: 0,
        cacheMisses: 0,
      };
      this.buckets.set(dateKey, bucket);
      this.pruneOldBuckets();
    }
    return bucket;
  }

  private pruneOldBuckets(): void {
    if (this.buckets.size <= 30) return;
    const keys = Array.from(this.buckets.keys()).sort();
    const excess = keys.length - 30;
    for (let i = 0; i < excess; i += 1) {
      this.buckets.delete(keys[i]);
    }
  }

  public hydrate(points?: DailyMetricPoint[] | null): void {
    if (!Array.isArray(points)) return;
    for (const p of points) {
      if (!p?.dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(p.dateKey)) continue;
      const cur = this.getOrCreate(p.dateKey);
      cur.plays = Math.max(cur.plays, Math.max(0, Math.floor(Number(p.plays) || 0)));
      cur.searches = Math.max(cur.searches, Math.max(0, Math.floor(Number(p.searches) || 0)));
      cur.quotaUnits = Math.max(cur.quotaUnits, Math.max(0, Math.floor(Number(p.quotaUnits) || 0)));
      cur.cacheHits = Math.max(cur.cacheHits, Math.max(0, Math.floor(Number(p.cacheHits) || 0)));
      cur.cacheMisses = Math.max(cur.cacheMisses, Math.max(0, Math.floor(Number(p.cacheMisses) || 0)));
    }
  }

  public recordPlay(count = 1, nowMs = Date.now()): DailyMetricPoint {
    const b = this.getOrCreate(getUtcDateKey(nowMs));
    b.plays += Math.max(1, Math.floor(count));
    return { ...b };
  }

  public recordSearch(count = 1, nowMs = Date.now()): DailyMetricPoint {
    const b = this.getOrCreate(getUtcDateKey(nowMs));
    b.searches += Math.max(1, Math.floor(count));
    return { ...b };
  }

  public recordQuotaUnits(units: number, nowMs = Date.now()): DailyMetricPoint {
    const b = this.getOrCreate(getUtcDateKey(nowMs));
    b.quotaUnits += Math.max(0, Math.floor(units));
    return { ...b };
  }

  public recordCacheHit(nowMs = Date.now()): DailyMetricPoint {
    const b = this.getOrCreate(getUtcDateKey(nowMs));
    b.cacheHits += 1;
    return { ...b };
  }

  public recordCacheMiss(nowMs = Date.now()): DailyMetricPoint {
    const b = this.getOrCreate(getUtcDateKey(nowMs));
    b.cacheMisses += 1;
    return { ...b };
  }

  public getToday(nowMs = Date.now()): DailyMetricPoint {
    const key = getUtcDateKey(nowMs);
    const existing = this.buckets.get(key);
    return existing
      ? { ...existing }
      : { dateKey: key, plays: 0, searches: 0, quotaUnits: 0, cacheHits: 0, cacheMisses: 0 };
  }

  public getLastNDays(days = 7, nowMs = Date.now()): DailyMetricPoint[] {
    const out: DailyMetricPoint[] = [];
    const safeDays = Math.max(1, Math.min(days, 30));
    const dayMs = 24 * 60 * 60 * 1000;
    for (let i = safeDays - 1; i >= 0; i -= 1) {
      const key = getUtcDateKey(nowMs - i * dayMs);
      const b = this.buckets.get(key);
      out.push(
        b
          ? { ...b }
          : { dateKey: key, plays: 0, searches: 0, quotaUnits: 0, cacheHits: 0, cacheMisses: 0 }
      );
    }
    return out;
  }

  public getCacheHitRate(nowMs = Date.now()): { hits: number; misses: number; percent: number } {
    const days = this.getLastNDays(7, nowMs);
    const hits = days.reduce((sum, d) => sum + d.cacheHits, 0);
    const misses = days.reduce((sum, d) => sum + d.cacheMisses, 0);
    const total = hits + misses;
    return {
      hits,
      misses,
      percent: total === 0 ? 100 : Math.round((hits / total) * 1000) / 10,
    };
  }

  public exportAll(): DailyMetricPoint[] {
    return Array.from(this.buckets.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }

  public resetForTest(): void {
    this.buckets.clear();
  }
}

export function normalizeBlockText(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u0d7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildBlockedTargetKey(input: {
  kind: 'song' | 'artist';
  trackId?: string | null;
  youtubeVideoId?: string | null;
  title?: string | null;
  artistName?: string | null;
}): string {
  if (input.kind === 'artist') {
    const artistNorm = normalizeBlockText(input.artistName || input.title);
    return artistNorm ? `artist:${artistNorm}` : '';
  }
  const yt = String(input.youtubeVideoId || '').trim();
  if (yt) return `song:yt:${yt}`;
  const tid = String(input.trackId || '').trim();
  if (tid) return `song:id:${tid.toLowerCase()}`;
  const tNorm = normalizeBlockText(input.title);
  const aNorm = normalizeBlockText(input.artistName);
  if (!tNorm) return '';
  return aNorm ? `song:meta:${tNorm}::${aNorm}` : `song:meta:${tNorm}`;
}

export function isArtistBlocked(
  artistName: string | null | undefined,
  blockedItems: readonly BlockedContentItem[]
): boolean {
  if (!blockedItems.length) return false;
  const norm = normalizeBlockText(artistName);
  if (!norm) return false;
  for (const item of blockedItems) {
    if (item.kind !== 'artist') continue;
    const blockedArtist = normalizeBlockText(item.artistName || item.title);
    if (!blockedArtist) continue;
    if (norm === blockedArtist || norm.includes(blockedArtist)) {
      return true;
    }
  }
  return false;
}

export function isTrackBlocked(
  track: Pick<Track, 'id' | 'title' | 'artistName' | 'youtubeVideoId'>,
  blockedItems: readonly BlockedContentItem[]
): boolean {
  if (!blockedItems.length) return false;
  if (isArtistBlocked(track.artistName, blockedItems)) return true;

  const trackIdLower = String(track.id || '').trim().toLowerCase();
  const ytId = String(track.youtubeVideoId || '').trim() ||
    (trackIdLower.startsWith('yt-') ? String(track.id).slice(3).trim() : '');
  const titleNorm = normalizeBlockText(track.title);
  const artistNorm = normalizeBlockText(track.artistName);

  for (const item of blockedItems) {
    if (item.kind !== 'song') continue;
    if (item.trackId && item.trackId.trim().toLowerCase() === trackIdLower) return true;
    if (item.youtubeVideoId && ytId && item.youtubeVideoId.trim() === ytId) return true;
    if (item.title) {
      const blockedTitle = normalizeBlockText(item.title);
      const blockedArtist = normalizeBlockText(item.artistName);
      const strippedTitleNorm = titleNorm.replace(/\s*\bfrom\b\s+.*$/, '').trim();
      const titleMatched =
        Boolean(blockedTitle) &&
        (titleNorm === blockedTitle ||
          (strippedTitleNorm.length >= 2 && strippedTitleNorm === blockedTitle));
      if (titleMatched) {
        if (!blockedArtist || !artistNorm || artistNorm.includes(blockedArtist) || blockedArtist.includes(artistNorm)) {
          return true;
        }
      }
    }
  }
  return false;
}

export function filterBlockedTracks<T extends Pick<Track, 'id' | 'title' | 'artistName' | 'youtubeVideoId'>>(
  tracks: readonly T[],
  blockedItems: readonly BlockedContentItem[]
): T[] {
  if (!blockedItems.length) return [...tracks];
  return tracks.filter((t) => !isTrackBlocked(t, blockedItems));
}

/**
 * Evaluates whether a scheduled announcement banner is currently active.
 */
export function getActiveAnnouncement(
  config: AnnouncementConfig | null | undefined,
  nowMs = Date.now()
): ActiveAnnouncement | null {
  if (!config) return null;
  const msg = String(config.message || '').trim().slice(0, 200);
  if (!msg) return null;

  if (config.startsAt) {
    const startMs = Date.parse(config.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return null;
  }
  if (config.endsAt) {
    const endMs = Date.parse(config.endsAt);
    if (Number.isFinite(endMs) && nowMs > endMs) return null;
  }

  return {
    id: config.id || `ann-${crypto.createHash('sha256').update(msg).digest('hex').slice(0, 10)}`,
    message: msg,
    startsAt: config.startsAt || null,
    endsAt: config.endsAt || null,
  };
}

/**
 * Masks a Jam room code for the Admin monitor (e.g. "AURX-01" -> "AU•••01").
 */
export function maskJamRoomCode(code: string): string {
  const clean = String(code || '').trim();
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
}

/**
 * Generates a one-time cryptographically random temporary password (14 chars, mixed classes).
 */
export function generateTemporaryPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string) => pool[crypto.randomInt(0, pool.length)];

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  const targetLen = Math.max(10, Math.min(length, 32));
  while (chars.length < targetLen) {
    chars.push(pick(all));
  }
  // Fisher-Yates shuffle with crypto.randomInt
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/**
 * Escapes CSV cell values and defends against Excel formula injection (=, +, -, @).
 */
export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Builds a privacy-safe Users CSV excluding passwords and emails by default.
 */
export function buildUsersCsv(
  users: Array<{
    id: string;
    displayName: string;
    username: string;
    roleLabel: string;
    isSuspended: boolean;
    joinedAt: string;
    lastSeenAt: string;
    playsCount: number;
  }>
): string {
  const header = ['id', 'display_name', 'username', 'role', 'status', 'joined_at', 'last_seen_at', 'plays'];
  const lines = [header.join(',')];
  for (const u of users) {
    lines.push(
      [
        u.id,
        u.displayName,
        u.username,
        u.roleLabel,
        u.isSuspended ? 'disabled' : 'active',
        u.joinedAt,
        u.lastSeenAt,
        u.playsCount,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function buildDailyStatsCsv(days: readonly DailyMetricPoint[]): string {
  const header = ['date', 'plays', 'searches', 'youtube_quota_units', 'cache_hits', 'cache_misses', 'cache_hit_rate_pct'];
  const lines = [header.join(',')];
  for (const d of days) {
    const total = d.cacheHits + d.cacheMisses;
    const hitRate = total > 0 ? Math.round((d.cacheHits / total) * 1000) / 10 : 100;
    lines.push(
      [d.dateKey, d.plays, d.searches, d.quotaUnits, d.cacheHits, d.cacheMisses, hitRate]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function paginateList<T>(
  items: readonly T[],
  pageRaw = 1,
  limitRaw = 20
): {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
} {
  const limit = Math.max(1, Math.min(Math.floor(Number(limitRaw) || 20), 100));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(Math.floor(Number(pageRaw) || 1), totalPages));
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    page,
    limit,
    total,
    totalPages,
  };
}

/**
 * Returns a human-friendly description of when YouTube Data API daily quota resets (midnight Pacific / 1:30 PM IST).
 */
export function getNextYouTubeQuotaResetInfo(nowMs = Date.now()): {
  label: string;
  resetsInMinutes: number;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(nowMs));
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const minutesLeft = Math.max(1, 24 * 60 - (hour * 60 + minute));
    const h = Math.floor(minutesLeft / 60);
    const m = minutesLeft % 60;
    return {
      label: `Resets in ${h}h ${m}m (Midnight PT / 1:30 PM IST)`,
      resetsInMinutes: minutesLeft,
    };
  } catch {
    return {
      label: 'Resets daily at Midnight PT (1:30 PM IST)',
      resetsInMinutes: 0,
    };
  }
}

export const serverErrorLog = new ServerErrorRingBuffer(50);
export const dailyMetrics = new DailyMetricsTracker();

import type { Track } from '../src/types/aurix';

export interface SupabaseSyncResult {
  configured: boolean;
  syncedCount: number;
  error?: string;
}

function isValidSupabaseUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  return Boolean(url && serviceKey && isValidSupabaseUrl(url));
}

/**
 * Upserts full-length YouTube/AURIX tracks into the Supabase `tracks` table via PostgREST.
 * Uses server-side SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from environment secrets.
 */
export async function syncTracksToSupabase(tracks: Track[]): Promise<SupabaseSyncResult> {
  const baseUrl = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  if (!baseUrl || !serviceKey || !isValidSupabaseUrl(baseUrl)) {
    return { configured: false, syncedCount: 0 };
  }

  if (tracks.length === 0) {
    return { configured: true, syncedCount: 0 };
  }

  const rows = tracks
    .filter((t) => t.durationSeconds > 30 && Boolean(t.audioUrl))
    .map((t) => ({
      external_id: t.externalId || t.id,
      source: t.source || 'aurix',
      title: t.title,
      artist_name: t.artistName,
      album_title: t.albumTitle,
      duration_seconds: Math.round(t.durationSeconds),
      audio_url: t.audioUrl,
      cover_url: t.coverUrl,
      genre: t.genre,
      moods: t.moods,
      region: t.region || 'India',
      play_count: t.playCount,
      approval_status: 'approved',
      license_name: t.rights.licenseType,
      license_url: t.rights.licenseUrl || null,
      is_trending: Boolean(t.isTrending),
    }));

  if (rows.length === 0) {
    return { configured: true, syncedCount: 0 };
  }

  const endpoint = new URL('/rest/v1/tracks', baseUrl);
  endpoint.searchParams.set('on_conflict', 'external_id');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(endpoint.toString(), {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows),
    });

    if (!response.ok) {
      return {
        configured: true,
        syncedCount: 0,
        error: `Supabase tracks upsert returned HTTP ${response.status}. Ensure migration 0002 is applied.`,
      };
    }

    return { configured: true, syncedCount: rows.length };
  } catch {
    return {
      configured: true,
      syncedCount: 0,
      error: 'Unable to reach Supabase tracks table at this time.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

interface SupabaseTrackRow {
  id?: string;
  external_id?: string | null;
  source?: string | null;
  title?: string;
  artist_name?: string | null;
  album_title?: string | null;
  duration_seconds?: number;
  audio_url?: string;
  cover_url?: string | null;
  genre?: string | null;
  moods?: string[] | null;
  region?: string | null;
  play_count?: number | null;
  license_name?: string | null;
  license_url?: string | null;
  is_trending?: boolean | null;
  created_at?: string | null;
}

/**
 * Queries the Supabase `tracks` table live for case-insensitive partial matches across
 * track title, artist_name, and album_title, returning full-length approved tracks only.
 */
export async function searchSupabaseTracks(query: string, limit = 20): Promise<Track[]> {
  const baseUrl = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  if (!baseUrl || !serviceKey || !isValidSupabaseUrl(baseUrl)) {
    return [];
  }

  // Strip PostgREST filter syntax characters so the `or=(...)` expression is injection-safe
  const safeToken = query
    .trim()
    .slice(0, 80)
    .replace(/[,()*%"'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!safeToken) return [];

  const boundedLimit = Math.max(1, Math.min(limit, 30));
  const endpoint = new URL('/rest/v1/tracks', baseUrl);
  endpoint.searchParams.set(
    'select',
    'id,external_id,source,title,artist_name,album_title,duration_seconds,audio_url,cover_url,genre,moods,region,play_count,license_name,license_url,is_trending,created_at'
  );
  endpoint.searchParams.set('approval_status', 'eq.approved');
  endpoint.searchParams.set('duration_seconds', 'gt.44');
  endpoint.searchParams.set(
    'or',
    `(title.ilike.*${safeToken}*,artist_name.ilike.*${safeToken}*,album_title.ilike.*${safeToken}*)`
  );
  endpoint.searchParams.set('order', 'play_count.desc');
  endpoint.searchParams.set('limit', String(boundedLimit));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const resp = await fetch(endpoint.toString(), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as SupabaseTrackRow[];
    if (!Array.isArray(rows)) return [];

    const mapped: Track[] = [];
    for (const row of rows) {
      if (row.source === 'jamendo' || row.external_id?.startsWith('jamendo:')) continue;
      const title = String(row.title ?? '').trim();
      const artistName = String(row.artist_name ?? '').trim();
      const audioUrl = String(row.audio_url ?? '').trim();
      const durationSeconds = Number(row.duration_seconds ?? 0);
      if (!title || !artistName || !audioUrl || durationSeconds < 45) continue;

      const extId = row.external_id ? String(row.external_id) : undefined;
      const youtubeVideoId = extId?.startsWith('youtube:')
        ? extId.slice('youtube:'.length)
        : undefined;
      const trackId = youtubeVideoId
        ? `yt-${youtubeVideoId}`
        : String(row.id || `sb-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
      const albumTitle = String(row.album_title || '').trim() || `${title} — Single`;
      const artistSlug = artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const albumSlug = albumTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-');

      mapped.push({
        id: trackId,
        externalId: extId,
        source: row.source === 'youtube' || youtubeVideoId ? 'youtube' : 'aurix',
        youtubeVideoId,
        albumId: `sb-alb-${albumSlug}`,
        albumTitle,
        artistId: `sb-art-${artistSlug}`,
        artistName,
        title,
        durationSeconds: Math.round(durationSeconds),
        audioUrl,
        coverUrl:
          row.cover_url && (row.cover_url.startsWith('https://') || row.cover_url.startsWith('/'))
            ? row.cover_url
            : '/src/assets/images/album_nocturne_glass_1796450253769.jpg',
        genre: String(row.genre || 'Independent'),
        moods: Array.isArray(row.moods) ? row.moods.map(String) : ['full-length'],
        region: String(row.region || 'India'),
        playCount: Number(row.play_count ?? 0) || 1000,
        isTrending: Boolean(row.is_trending),
        approvalStatus: 'approved',
        isExternal: row.source === 'youtube' || Boolean(youtubeVideoId),
        rights: {
          licenseType: String(row.license_name || 'Licensed Full-Length'),
          licenseUrl: row.license_url || undefined,
          rightsHolder: artistName,
          territories: ['WORLDWIDE'],
          verified: true,
        },
        createdAt: row.created_at || new Date().toISOString(),
      });
    }
    return mapped;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}


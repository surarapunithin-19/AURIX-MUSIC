import crypto from 'crypto';
import type {
  Artist,
  ArtistReleaseAlertRecord,
  NotificationItem,
  Track,
  UserProfile,
} from '../src/types/aurix.ts';
import { cleanYouTubeSongTitle, isExcludedRegionText } from '../src/utils/industryTrending.ts';
import { dispatchPushToUser, type PushDispatchDeps } from './pushService.ts';
import { getUtcDateKey } from './socialAndCollab.ts';

export const MAX_RELEASE_ALERTS_PER_USER_PER_DAY = 3;
export const ARTIST_CHECK_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const NEW_RELEASE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export interface DetectedArtistRelease {
  releaseKey: string;
  artistId: string;
  artistName: string;
  title: string;
  albumTitle: string;
  releaseDate: string;
  coverUrl: string;
}

interface ArtistReleaseCacheEntry {
  fetchedAtMs: number;
  releases: DetectedArtistRelease[];
}

const artistReleaseCache = new Map<string, ArtistReleaseCacheEntry>();

export function clearArtistReleaseCacheForTest(): void {
  artistReleaseCache.clear();
}

function normalizeArtistName(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function fetchRecentItunesReleasesForArtist(params: {
  artistId: string;
  artistName: string;
  nowMs?: number;
  fetchFn?: typeof fetch;
}): Promise<DetectedArtistRelease[]> {
  const nowMs = params.nowMs ?? Date.now();
  const normKey = normalizeArtistName(params.artistName);
  if (!normKey) return [];

  const cached = artistReleaseCache.get(normKey);
  if (cached && nowMs - cached.fetchedAtMs < ARTIST_CHECK_CACHE_TTL_MS) {
    return cached.releases.map((r) => ({ ...r, artistId: params.artistId }));
  }

  const fetchFn = params.fetchFn ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', params.artistName.trim().slice(0, 80));
    url.searchParams.set('country', 'in');
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', '10');

    const resp = await fetchFn(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      return [];
    }
    const json = (await resp.json()) as {
      results?: Array<{
        trackId?: number;
        collectionId?: number;
        trackName?: string;
        collectionName?: string;
        artistName?: string;
        releaseDate?: string;
        artworkUrl100?: string;
        artworkUrl60?: string;
      }>;
    };

    const cutoffMs = nowMs - NEW_RELEASE_WINDOW_MS;
    const releases: DetectedArtistRelease[] = [];
    const seenReleaseKeys = new Set<string>();

    for (const row of json.results ?? []) {
      const rowArtist = String(row.artistName || '').trim();
      const rowTitle = cleanYouTubeSongTitle(String(row.trackName || '').trim()) || String(row.trackName || '').trim();
      if (!rowArtist || !rowTitle) continue;
      if (isExcludedRegionText(`${rowTitle} ${rowArtist} ${row.collectionName || ''}`)) continue;

      const rowArtistNorm = normalizeArtistName(rowArtist);
      if (!rowArtistNorm.includes(normKey) && !normKey.includes(rowArtistNorm)) continue;

      const releaseMs = row.releaseDate ? Date.parse(row.releaseDate) : Number.NaN;
      if (!Number.isFinite(releaseMs) || releaseMs < cutoffMs || releaseMs > nowMs + 24 * 60 * 60 * 1000) {
        continue;
      }

      const releaseKey = row.trackId
        ? `itunes-trk-${row.trackId}`
        : `rel-${normKey}::${rowTitle.toLowerCase()}`;
      if (seenReleaseKeys.has(releaseKey)) continue;
      seenReleaseKeys.add(releaseKey);

      const rawArt = row.artworkUrl100 || row.artworkUrl60 || '';
      const coverUrl = rawArt
        ? rawArt.replace(/\/\d+x\d+bb\./, '/600x600bb.').replace(/^http:\/\//i, 'https://')
        : '';

      releases.push({
        releaseKey,
        artistId: params.artistId,
        artistName: params.artistName,
        title: rowTitle,
        albumTitle: String(row.collectionName || rowTitle),
        releaseDate: new Date(releaseMs).toISOString(),
        coverUrl,
      });
    }

    releases.sort((a, b) => Date.parse(b.releaseDate) - Date.parse(a.releaseDate));
    artistReleaseCache.set(normKey, { fetchedAtMs: nowMs, releases });
    return releases;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export interface ReleaseMonitorDeps {
  users: UserProfile[];
  follows: Record<string, string[]>;
  artists: Artist[];
  tracks: Track[];
  existingAlerts: ArtistReleaseAlertRecord[];
  addAlert: (record: ArtistReleaseAlertRecord) => void;
  addNotification: (
    userId: string,
    category: NotificationItem['category'],
    title: string,
    body: string
  ) => void;
  pushDeps?: PushDispatchDeps;
  fetchFn?: typeof fetch;
  nowMs?: number;
}

export async function runArtistReleaseCheckCycle(
  deps: ReleaseMonitorDeps
): Promise<{ artistsChecked: number; alertsSent: number; usersNotified: number }> {
  const nowMs = deps.nowMs ?? Date.now();
  const dateKey = getUtcDateKey(new Date(nowMs));
  const nowIso = new Date(nowMs).toISOString();

  // Map artistId -> { artistName, followerUserIds[] }
  const artistNameById = new Map<string, string>();
  for (const a of deps.artists) {
    if (a.id && a.name) artistNameById.set(a.id, a.name);
  }
  for (const t of deps.tracks) {
    if (t.artistId && t.artistName && !artistNameById.has(t.artistId)) {
      artistNameById.set(t.artistId, t.artistName);
    }
  }

  const userById = new Map<string, UserProfile>();
  for (const u of deps.users) {
    if (!u.isSuspended) userById.set(u.id, u);
  }

  const artistFollowers = new Map<string, { artistName: string; userIds: string[] }>();
  for (const [userId, artistIds] of Object.entries(deps.follows ?? {})) {
    if (!userById.has(userId)) continue;
    for (const artistId of artistIds ?? []) {
      let artistName = artistNameById.get(artistId);
      if (!artistName && artistId.startsWith('yt-art-')) {
        artistName = artistId
          .slice('yt-art-'.length)
          .replace(/-/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
      }
      if (!artistName) continue;
      const bucket = artistFollowers.get(artistId);
      if (bucket) {
        if (!bucket.userIds.includes(userId)) bucket.userIds.push(userId);
      } else {
        artistFollowers.set(artistId, { artistName, userIds: [userId] });
      }
    }
  }

  if (artistFollowers.size === 0) {
    return { artistsChecked: 0, alertsSent: 0, usersNotified: 0 };
  }

  // Track existing sent alerts per user & daily cap
  const alertedSet = new Set<string>();
  const dailyCounts = new Map<string, number>();
  for (const al of deps.existingAlerts ?? []) {
    alertedSet.add(`${al.userId}::${al.releaseKey}`);
    if (al.dateKey === dateKey) {
      dailyCounts.set(al.userId, (dailyCounts.get(al.userId) ?? 0) + 1);
    }
  }

  let artistsChecked = 0;
  let alertsSent = 0;
  const notifiedUsers = new Set<string>();

  for (const [artistId, info] of artistFollowers.entries()) {
    artistsChecked += 1;
    const recentReleases = await fetchRecentItunesReleasesForArtist({
      artistId,
      artistName: info.artistName,
      nowMs,
      fetchFn: deps.fetchFn,
    });
    if (recentReleases.length === 0) continue;

    for (const userId of info.userIds) {
      const user = userById.get(userId);
      if (!user) continue;

      for (const release of recentReleases) {
        const currentDaily = dailyCounts.get(userId) ?? 0;
        if (currentDaily >= MAX_RELEASE_ALERTS_PER_USER_PER_DAY) break;

        const dedupeKey = `${userId}::${release.releaseKey}`;
        if (alertedSet.has(dedupeKey)) continue;

        alertedSet.add(dedupeKey);
        dailyCounts.set(userId, currentDaily + 1);
        alertsSent += 1;
        notifiedUsers.add(userId);

        deps.addAlert({
          id: `ral-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          artistId,
          artistName: info.artistName,
          releaseKey: release.releaseKey,
          dateKey,
          createdAt: nowIso,
        });

        const title = `New song from ${info.artistName}`;
        const body = `${release.title} is out now.`;
        deps.addNotification(userId, 'artist_release', title, body);

        if (deps.pushDeps && user.preferences?.notifyArtistReleases !== false) {
          void dispatchPushToUser(
            {
              userId,
              preferences: user.preferences,
              payload: {
                title,
                body,
                url: `/?artist=${encodeURIComponent(artistId)}`,
                category: 'artist_release',
                tag: `aurix-rel-${release.releaseKey}`,
              },
            },
            { ...deps.pushDeps, now: new Date(nowMs) }
          ).catch(() => {});
        }
      }
    }
  }

  return {
    artistsChecked,
    alertsSent,
    usersNotified: notifiedUsers.size,
  };
}

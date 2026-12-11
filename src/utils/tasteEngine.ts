import type {
  FilmIndustry,
  ListeningHistoryEntry,
  MadeForYouSuggestion,
  TasteProfile,
  TopArtistSummary,
  Track,
} from '../types/aurix.ts';
import { isPlayableYouTubeTrack, isResolvableCatalogTrack } from './audioSync.ts';
import {
  classifyTrackIndustry,
  isFourIndustryTrack,
  matchesNotInterested,
  TASTE_FOUR_INDUSTRY_ARTISTS,
} from './industryTrending.ts';

export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
export const RECENTLY_PLAYED_WINDOW_MS = 12 * 60 * 60 * 1000;

export const GUEST_HISTORY_STORAGE_KEY = 'aurix_guest_history_v1';
export const TASTE_PREFS_STORAGE_KEY = 'aurix_taste_prefs_v1';
export const NOT_INTERESTED_STORAGE_KEY = 'aurix_not_interested_v1';
export const TRENDING_INDUSTRY_STORAGE_KEY = 'aurix_trending_industry_v1';
export const LAST_PLAYED_STORAGE_KEY = 'aurix_last_played_track_v1';
export const REDUCE_EFFECTS_STORAGE_KEY = 'aurix_reduce_effects_v1';

export const TASTE_ARTIST_OPTIONS = TASTE_FOUR_INDUSTRY_ARTISTS;

function formatIndustryName(ind: FilmIndustry): string {
  switch (ind) {
    case 'tollywood':
      return 'Tollywood';
    case 'bollywood':
      return 'Bollywood';
    case 'kollywood':
      return 'Kollywood';
    case 'sandalwood':
      return 'Sandalwood';
  }
}

/**
 * A play counts toward taste profile ONLY after 30 seconds of listening
 * OR 50% of the song's duration (whichever comes first, for shorter tracks).
 */
export function isQualifiedPlay(progressSeconds: number, durationSeconds: number): boolean {
  if (!Number.isFinite(progressSeconds) || progressSeconds <= 0) return false;
  if (progressSeconds >= 30) return true;
  if (Number.isFinite(durationSeconds) && durationSeconds > 0) {
    return progressSeconds / durationSeconds >= 0.5;
  }
  return false;
}

/**
 * Skips within the first 10 seconds emit a negative taste signal.
 */
export function isEarlySkip(progressSeconds: number, skipped: boolean): boolean {
  return Boolean(skipped) && Number.isFinite(progressSeconds) && progressSeconds < 10;
}

/**
 * Exponential recency decay over the last 30 days. Entries older than 30 days carry zero weight.
 */
export function recencyWeight(playedAtIso: string, nowMs = Date.now()): number {
  const ts = Date.parse(playedAtIso);
  if (!Number.isFinite(ts)) return 0;
  const ageMs = nowMs - ts;
  if (ageMs < -60_000 || ageMs > THIRTY_DAYS_MS) return 0;
  const ageDays = Math.max(0, ageMs / (24 * 60 * 60 * 1000));
  return Math.exp(-ageDays / 10);
}

function addScore(map: Map<string, number>, key: string | undefined, delta: number): void {
  const clean = (key || '').trim();
  if (!clean || !Number.isFinite(delta) || delta === 0) return;
  map.set(clean, (map.get(clean) ?? 0) + delta);
}

function rankMapKeys(map: Map<string, number>, limit: number): string[] {
  return Array.from(map.entries())
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key]) => key);
}

export function normalizeArtistKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Infers which of the four film industries (Tollywood, Bollywood, Kollywood, Sandalwood)
 * a track belongs to, or undefined if outside them.
 */
export function inferTrackIndustry(
  track: Pick<Track, 'title' | 'artistName' | 'albumTitle' | 'genre' | 'industry'>
): FilmIndustry | undefined {
  return (
    classifyTrackIndustry({
      title: track.title,
      artistName: track.artistName,
      albumTitle: track.albumTitle,
      genre: track.genre,
      industry: track.industry,
    }) ?? undefined
  );
}

export interface BuildTasteProfileInput {
  history: ListeningHistoryEntry[];
  likedTrackIds?: string[];
  playlistTrackIds?: string[];
  catalogTracks?: Track[];
  preferredArtists?: string[];
  nowMs?: number;
}

export function buildTasteProfile(input: BuildTasteProfileInput): TasteProfile {
  const nowMs = input.nowMs ?? Date.now();
  const trackMap = new Map<string, Track>();
  for (const t of input.catalogTracks ?? []) {
    trackMap.set(t.id, t);
  }
  for (const h of input.history) {
    if (h.trackSnapshot && !trackMap.has(h.trackId)) {
      trackMap.set(h.trackId, h.trackSnapshot);
    }
  }

  const artistScores = new Map<string, number>();
  const industryScores = new Map<string, number>();
  const genreScores = new Map<string, number>();
  const moodScores = new Map<string, number>();
  const skipCounts = new Map<string, number>();
  const recentlyPlayedIds24h = new Set<string>();
  const artistPlayStats = new Map<
    string,
    {
      artistId: string;
      artistName: string;
      avatarUrl: string;
      playCount: number;
      qualifiedPlayCount: number;
      topIndustry?: FilmIndustry;
    }
  >();

  let qualifiedPlays = 0;

  for (const entry of input.history) {
    const track = entry.trackSnapshot || trackMap.get(entry.trackId);
    const ts = Date.parse(entry.playedAt);
    if (Number.isFinite(ts) && nowMs - ts <= TWENTY_FOUR_HOURS_MS && nowMs - ts >= -60_000) {
      recentlyPlayedIds24h.add(entry.trackId);
    }

    const decay = recencyWeight(entry.playedAt, nowMs);
    if (decay <= 0) continue;

    const duration = entry.durationSeconds || track?.durationSeconds || 0;
    const qualified =
      entry.qualified === true ||
      entry.eventType === 'repeat' ||
      entry.eventType === 'like' ||
      entry.eventType === 'playlist_add' ||
      isQualifiedPlay(entry.progressSeconds, duration);
    const earlySkip =
      entry.eventType === 'skip' || isEarlySkip(entry.progressSeconds, entry.skipped);

    let signalWeight = 0;
    if (entry.eventType === 'like') signalWeight = 2.5 * decay;
    else if (entry.eventType === 'playlist_add') signalWeight = 2.0 * decay;
    else if (entry.eventType === 'repeat') signalWeight = 1.6 * decay;
    else if (qualified) {
      signalWeight = 1.0 * decay;
      qualifiedPlays += 1;
    } else if (earlySkip) {
      signalWeight = -2.0 * decay;
      skipCounts.set(entry.trackId, (skipCounts.get(entry.trackId) ?? 0) + 1);
    }

    if (track && signalWeight !== 0) {
      addScore(artistScores, track.artistName, signalWeight);
      addScore(industryScores, inferTrackIndustry(track), signalWeight);
      addScore(genreScores, track.genre, signalWeight);
      for (const mood of track.moods || []) {
        if (mood !== 'full-length') {
          addScore(moodScores, mood, signalWeight * 0.7);
        }
      }
    }

    if (track && qualified && !earlySkip) {
      const canonicalSlug = normalizeArtistKey(track.artistName)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const canonicalId =
        (track.artistId || '').trim() ||
        (canonicalSlug ? `yt-art-${canonicalSlug}` : normalizeArtistKey(track.artistName));
      const aKey = canonicalId || normalizeArtistKey(track.artistName);
      const existing = artistPlayStats.get(aKey);
      if (existing) {
        existing.playCount += 1;
        existing.qualifiedPlayCount += 1;
        if (!existing.avatarUrl && track.coverUrl) existing.avatarUrl = track.coverUrl;
      } else {
        artistPlayStats.set(aKey, {
          artistId: canonicalId,
          artistName: track.artistName,
          avatarUrl: track.coverUrl,
          playCount: 1,
          qualifiedPlayCount: 1,
          topIndustry: inferTrackIndustry(track),
        });
      }
    }
  }

  for (const likedId of input.likedTrackIds ?? []) {
    const track = trackMap.get(likedId);
    if (!track) continue;
    addScore(artistScores, track.artistName, 2.5);
    addScore(industryScores, inferTrackIndustry(track), 2.5);
    addScore(genreScores, track.genre, 2.2);
    for (const mood of track.moods || []) {
      if (mood !== 'full-length') addScore(moodScores, mood, 1.4);
    }
  }

  for (const plTrackId of input.playlistTrackIds ?? []) {
    const track = trackMap.get(plTrackId);
    if (!track) continue;
    addScore(artistScores, track.artistName, 2.0);
    addScore(industryScores, inferTrackIndustry(track), 2.0);
    addScore(genreScores, track.genre, 1.8);
  }

  for (const art of input.preferredArtists ?? []) {
    addScore(artistScores, art, 3.0);
    const artistInd = classifyTrackIndustry({ artistName: art });
    if (artistInd) addScore(industryScores, artistInd, 2.0);
  }

  const repeatedlySkippedIds = Array.from(skipCounts.entries())
    .filter(([, count]) => count >= 2)
    .map(([id]) => id);

  const topArtistsByPlays: TopArtistSummary[] = Array.from(artistPlayStats.values())
    .sort(
      (a, b) =>
        b.qualifiedPlayCount - a.qualifiedPlayCount || a.artistName.localeCompare(b.artistName)
    )
    .slice(0, 10);

  const topArtists = rankMapKeys(artistScores, 8);
  const topIndustries = rankMapKeys(industryScores, 4) as FilmIndustry[];
  const topGenres = rankMapKeys(genreScores, 6);
  const topMoods = rankMapKeys(moodScores, 8);

  const hasHistory =
    qualifiedPlays > 0 ||
    (input.likedTrackIds?.length ?? 0) > 0 ||
    (input.playlistTrackIds?.length ?? 0) > 0 ||
    topArtistsByPlays.length > 0;

  return {
    topArtists,
    topIndustries,
    topGenres,
    topMoods,
    topArtistsByPlays,
    recentlyPlayedIds24h: Array.from(recentlyPlayedIds24h),
    repeatedlySkippedIds,
    qualifiedPlays,
    hasHistory,
  };
}

/**
 * Deduplicates recent listening history entries (newest first) within the recent window,
 * returning only real playable YouTube tracks with timestamps.
 */
export function dedupeRecentHistory(
  history: ListeningHistoryEntry[],
  trackMap: Map<string, Track>,
  options: { limit?: number; windowMs?: number; nowMs?: number } = {}
): Array<{ entry: ListeningHistoryEntry; track: Track }> {
  const limit = options.limit ?? 16;
  const windowMs = options.windowMs ?? RECENTLY_PLAYED_WINDOW_MS;
  const nowMs = options.nowMs ?? Date.now();

  const sorted = [...history].sort((a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt));
  const seen = new Set<string>();
  const result: Array<{ entry: ListeningHistoryEntry; track: Track }> = [];

  for (const entry of sorted) {
    if (entry.eventType === 'like' || entry.eventType === 'playlist_add') continue;
    const ts = Date.parse(entry.playedAt);
    if (!Number.isFinite(ts) || nowMs - ts > windowMs) continue;
    const track = entry.trackSnapshot || trackMap.get(entry.trackId);
    if (!isPlayableYouTubeTrack(track)) continue;

    const dedupeKey = track!.youtubeVideoId || track!.id;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    result.push({ entry, track: track! });
    if (result.length >= limit) break;
  }

  return result;
}

/**
 * Selects personalized "Made for you" tracks strictly within the four permitted industries
 * (Tollywood, Bollywood, Kollywood, Sandalwood):
 * - Excludes non-YouTube tracks, banned regions, last-24h plays, repeatedly skipped tracks, and Not Interested songs/artists
 * - Targets ~70% familiar taste (top artists/industries/genres) and ~30% fresh 4-industry discovery
 */
export function selectMadeForYouTracks(params: {
  candidatePool: Track[];
  tasteProfile: TasteProfile;
  excludedTrackIds?: string[];
  notInterestedArtists?: string[];
  targetCount?: number;
}): MadeForYouSuggestion[] {
  const targetCount = params.targetCount ?? 12;
  const excludedTrackIds = [
    ...(params.excludedTrackIds ?? []),
    ...params.tasteProfile.recentlyPlayedIds24h,
    ...params.tasteProfile.repeatedlySkippedIds,
  ];
  const notInterestedArtists = params.notInterestedArtists ?? [];

  const topArtistsSet = new Set(params.tasteProfile.topArtists.slice(0, 3).map(normalizeArtistKey));
  const extendedArtistsSet = new Set(params.tasteProfile.topArtists.map(normalizeArtistKey));
  const topIndustrySet = new Set(params.tasteProfile.topIndustries);
  const topGenreSet = new Set(params.tasteProfile.topGenres.map((g) => g.toLowerCase()));
  const topMoodSet = new Set(params.tasteProfile.topMoods.map((m) => m.toLowerCase()));

  const familiar: Array<{ track: Track; reason: string; score: number }> = [];
  const discovery: Array<{ track: Track; reason: string; score: number }> = [];
  const seenVideoIds = new Set<string>();

  for (const track of params.candidatePool) {
    if (track.approvalStatus !== 'approved' || !isResolvableCatalogTrack(track)) continue;
    if (!isFourIndustryTrack(track)) continue;
    if (matchesNotInterested(track, excludedTrackIds, notInterestedArtists)) continue;

    const vidKey = track.youtubeVideoId || track.id;
    if (seenVideoIds.has(vidKey)) continue;
    seenVideoIds.add(vidKey);

    const artKey = normalizeArtistKey(track.artistName);
    const industry = inferTrackIndustry(track);
    const genre = track.genre.toLowerCase();

    let score = Math.min(2, Math.log10(Math.max(100, track.playCount)) / 3);
    let reason = '';
    let isFamiliar = false;

    if (topArtistsSet.has(artKey)) {
      score += 10;
      isFamiliar = true;
      reason = `Because you listen to ${track.artistName}`;
    } else if (extendedArtistsSet.has(artKey)) {
      score += 7;
      isFamiliar = true;
      reason = `More from ${track.artistName}`;
    }

    if (industry && topIndustrySet.has(industry)) {
      score += 5;
      isFamiliar = true;
      if (!reason) reason = `Matches your ${formatIndustryName(industry)} mix`;
    }

    if (topGenreSet.has(genre)) {
      score += 3;
      isFamiliar = true;
      if (!reason) reason = `Fits your ${track.genre} mix`;
    }

    const matchedMood = track.moods.find((m) => topMoodSet.has(m.toLowerCase()));
    if (matchedMood) {
      score += 2;
      if (!reason) reason = `Curated for your ${matchedMood} vibe`;
    }

    if (isFamiliar) {
      familiar.push({
        track,
        reason: reason || 'Selected for your taste profile',
        score,
      });
    } else {
      discovery.push({
        track,
        reason: industry
          ? `Fresh ${formatIndustryName(industry)} discovery`
          : `New ${track.genre} discovery`,
        score: score + (track.isTrending ? 2 : 0),
      });
    }
  }

  familiar.sort((a, b) => b.score - a.score);
  discovery.sort((a, b) => b.score - a.score);

  const familiarQuota = Math.round(targetCount * 0.7);
  const discoveryQuota = Math.max(1, targetCount - familiarQuota);

  const selectedFamiliar = familiar.slice(0, familiarQuota);
  const selectedDiscovery = discovery.slice(0, discoveryQuota);
  const combined = [...selectedFamiliar, ...selectedDiscovery];

  if (combined.length < targetCount) {
    const used = new Set(combined.map((c) => c.track.id));
    for (const extra of [...familiar, ...discovery]) {
      if (combined.length >= targetCount) break;
      if (!used.has(extra.track.id)) {
        used.add(extra.track.id);
        combined.push(extra);
      }
    }
  }

  const out: MadeForYouSuggestion[] = [];
  const fQueue = combined.filter((c) => selectedFamiliar.includes(c));
  const dQueue = combined.filter((c) => !selectedFamiliar.includes(c));
  while (out.length < targetCount && (fQueue.length > 0 || dQueue.length > 0)) {
    for (let i = 0; i < 2 && fQueue.length > 0 && out.length < targetCount; i++) {
      const next = fQueue.shift()!;
      out.push({ track: next.track, reason: next.reason });
    }
    if (dQueue.length > 0 && out.length < targetCount) {
      const next = dQueue.shift()!;
      out.push({ track: next.track, reason: next.reason });
    }
  }

  return out;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getLocalStorage(): StorageLike | null {
  const g = globalThis as unknown as { localStorage?: StorageLike };
  return g && typeof g.localStorage === 'object' && g.localStorage ? g.localStorage : null;
}

export function loadGuestHistory(): ListeningHistoryEntry[] {
  const ls = getLocalStorage();
  if (!ls) return [];
  try {
    const raw = ls.getItem(GUEST_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ListeningHistoryEntry[];
    return Array.isArray(parsed) ? parsed.filter((h) => h && h.trackId) : [];
  } catch {
    return [];
  }
}

export function saveGuestHistory(entries: ListeningHistoryEntry[]): void {
  const ls = getLocalStorage();
  if (!ls) return;
  try {
    ls.setItem(GUEST_HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 120)));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadSavedTastePrefs(): {
  preferredArtists: string[];
  onboardingCompleted: boolean;
} {
  const ls = getLocalStorage();
  if (!ls) {
    return { preferredArtists: [], onboardingCompleted: false };
  }
  try {
    const raw = ls.getItem(TASTE_PREFS_STORAGE_KEY);
    if (!raw) {
      return { preferredArtists: [], onboardingCompleted: false };
    }
    const parsed = JSON.parse(raw) as {
      preferredArtists?: unknown;
      onboardingCompleted?: unknown;
    };
    const cleaned = {
      preferredArtists: Array.isArray(parsed.preferredArtists)
        ? parsed.preferredArtists.map(String)
        : [],
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
    };
    return cleaned;
  } catch {
    return { preferredArtists: [], onboardingCompleted: false };
  }
}

export function saveTastePrefsLocal(prefs: {
  preferredArtists: string[];
  onboardingCompleted: boolean;
}): void {
  const ls = getLocalStorage();
  if (!ls) return;
  try {
    ls.setItem(TASTE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function loadNotInterestedLocal(): {
  trackIds: string[];
  artists: string[];
} {
  const ls = getLocalStorage();
  if (!ls) return { trackIds: [], artists: [] };
  try {
    const raw = ls.getItem(NOT_INTERESTED_STORAGE_KEY);
    if (!raw) return { trackIds: [], artists: [] };
    const parsed = JSON.parse(raw) as { trackIds?: unknown; artists?: unknown };
    return {
      trackIds: Array.isArray(parsed.trackIds) ? parsed.trackIds.map(String) : [],
      artists: Array.isArray(parsed.artists) ? parsed.artists.map(String) : [],
    };
  } catch {
    return { trackIds: [], artists: [] };
  }
}

export function saveNotInterestedLocal(data: {
  trackIds: string[];
  artists: string[];
}): void {
  const ls = getLocalStorage();
  if (!ls) return;
  try {
    ls.setItem(
      NOT_INTERESTED_STORAGE_KEY,
      JSON.stringify({
        trackIds: Array.from(new Set(data.trackIds)).slice(0, 200),
        artists: Array.from(new Set(data.artists)).slice(0, 100),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

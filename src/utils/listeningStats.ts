import type { ListeningHistoryEntry, Track } from '../types/aurix.ts';
import { isQualifiedPlay } from './tasteEngine.ts';

export type StatsTimeframe = 'week' | 'month' | 'all';

export interface TopSongStat {
  trackId: string;
  title: string;
  artistName: string;
  coverUrl: string;
  playCount: number;
  minutesListened: number;
  track?: Track;
}

export interface TopArtistStat {
  artistName: string;
  coverUrl: string;
  playCount: number;
  minutesListened: number;
}

export interface ListeningStatsSummary {
  timeframe: StatsTimeframe;
  totalPlays: number;
  totalMinutes: number;
  streakDays: number;
  longestStreakDays: number;
  topSongs: TopSongStat[];
  topArtists: TopArtistStat[];
  generatedAt: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function isHistoryEntryCountedPlay(entry: ListeningHistoryEntry): boolean {
  if (!entry || entry.skipped || entry.eventType === 'skip') return false;
  if (entry.qualified === true) return true;
  const dur = entry.durationSeconds || entry.trackSnapshot?.durationSeconds || 0;
  return isQualifiedPlay(entry.progressSeconds || 0, dur);
}

export function getTimeframeStartMs(timeframe: StatsTimeframe, nowMs = Date.now()): number {
  if (timeframe === 'week') return nowMs - 7 * MS_PER_DAY;
  if (timeframe === 'month') return nowMs - 30 * MS_PER_DAY;
  return 0;
}

function toUtcDateKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Computes current consecutive-day listening streak (UTC days) and longest streak
 * from qualified plays.
 */
export function computeListeningStreak(
  qualifiedEntries: ListeningHistoryEntry[],
  nowMs = Date.now()
): { currentStreakDays: number; longestStreakDays: number } {
  const uniqueDayNums = Array.from(
    new Set(
      qualifiedEntries
        .map((e) => Date.parse(e.playedAt))
        .filter((ts) => Number.isFinite(ts))
        .map((ts) => Math.floor(Date.parse(`${toUtcDateKey(ts)}T00:00:00.000Z`) / MS_PER_DAY))
    )
  ).sort((a, b) => a - b);

  if (uniqueDayNums.length === 0) {
    return { currentStreakDays: 0, longestStreakDays: 0 };
  }

  let longest = 1;
  let running = 1;
  for (let i = 1; i < uniqueDayNums.length; i += 1) {
    if (uniqueDayNums[i] === uniqueDayNums[i - 1] + 1) {
      running += 1;
      if (running > longest) longest = running;
    } else {
      running = 1;
    }
  }

  const todayNum = Math.floor(Date.parse(`${toUtcDateKey(nowMs)}T00:00:00.000Z`) / MS_PER_DAY);
  const lastDay = uniqueDayNums[uniqueDayNums.length - 1];
  // Active streak counts if user listened today or yesterday
  if (todayNum - lastDay > 1) {
    return { currentStreakDays: 0, longestStreakDays: longest };
  }

  let current = 1;
  for (let i = uniqueDayNums.length - 2; i >= 0; i -= 1) {
    if (uniqueDayNums[i + 1] - uniqueDayNums[i] === 1) {
      current += 1;
    } else {
      break;
    }
  }

  return { currentStreakDays: current, longestStreakDays: longest };
}

export function computeListeningStats(params: {
  history: ListeningHistoryEntry[];
  catalogTracks?: Track[];
  timeframe: StatsTimeframe;
  nowMs?: number;
}): ListeningStatsSummary {
  const nowMs = params.nowMs ?? Date.now();
  const startMs = getTimeframeStartMs(params.timeframe, nowMs);
  const trackMap = new Map<string, Track>();
  for (const t of params.catalogTracks ?? []) {
    trackMap.set(t.id, t);
  }

  const allQualified = (params.history ?? []).filter(isHistoryEntryCountedPlay);
  const windowed = allQualified.filter((e) => {
    const ts = Date.parse(e.playedAt);
    return Number.isFinite(ts) && ts >= startMs && ts <= nowMs + 60_000;
  });

  const songBuckets = new Map<
    string,
    {
      trackId: string;
      title: string;
      artistName: string;
      coverUrl: string;
      playCount: number;
      seconds: number;
      track?: Track;
    }
  >();
  const artistBuckets = new Map<
    string,
    {
      artistName: string;
      coverUrl: string;
      playCount: number;
      seconds: number;
    }
  >();

  let totalSeconds = 0;

  for (const entry of windowed) {
    const track = entry.trackSnapshot || trackMap.get(entry.trackId);
    const title = track?.title || 'Unknown Track';
    const artistName = track?.artistName || 'Unknown Artist';
    const coverUrl = track?.coverUrl || '';
    const dur = Math.max(30, entry.durationSeconds || track?.durationSeconds || 180);
    const listenedSec = Math.min(dur, Math.max(30, entry.progressSeconds || dur));
    totalSeconds += listenedSec;

    const songKey = `${title.toLowerCase().trim()}::${artistName.toLowerCase().trim()}`;
    const prevSong = songBuckets.get(songKey);
    if (prevSong) {
      prevSong.playCount += 1;
      prevSong.seconds += listenedSec;
      if (!prevSong.coverUrl && coverUrl) prevSong.coverUrl = coverUrl;
      if (!prevSong.track && track) prevSong.track = track;
    } else {
      songBuckets.set(songKey, {
        trackId: entry.trackId,
        title,
        artistName,
        coverUrl,
        playCount: 1,
        seconds: listenedSec,
        track,
      });
    }

    const artistKey = artistName.toLowerCase().trim();
    const prevArtist = artistBuckets.get(artistKey);
    if (prevArtist) {
      prevArtist.playCount += 1;
      prevArtist.seconds += listenedSec;
      if (!prevArtist.coverUrl && coverUrl) prevArtist.coverUrl = coverUrl;
    } else {
      artistBuckets.set(artistKey, {
        artistName,
        coverUrl,
        playCount: 1,
        seconds: listenedSec,
      });
    }
  }

  const topSongs: TopSongStat[] = Array.from(songBuckets.values())
    .sort((a, b) => b.playCount - a.playCount || b.seconds - a.seconds)
    .slice(0, 8)
    .map((s) => ({
      trackId: s.trackId,
      title: s.title,
      artistName: s.artistName,
      coverUrl: s.coverUrl,
      playCount: s.playCount,
      minutesListened: Math.max(1, Math.round(s.seconds / 60)),
      track: s.track,
    }));

  const topArtists: TopArtistStat[] = Array.from(artistBuckets.values())
    .sort((a, b) => b.playCount - a.playCount || b.seconds - a.seconds)
    .slice(0, 6)
    .map((a) => ({
      artistName: a.artistName,
      coverUrl: a.coverUrl,
      playCount: a.playCount,
      minutesListened: Math.max(1, Math.round(a.seconds / 60)),
    }));

  // Streak is computed across the user's qualified plays overall (or within timeframe for all-time)
  const { currentStreakDays, longestStreakDays } = computeListeningStreak(allQualified, nowMs);

  return {
    timeframe: params.timeframe,
    totalPlays: windowed.length,
    totalMinutes: Math.round(totalSeconds / 60),
    streakDays: currentStreakDays,
    longestStreakDays,
    topSongs,
    topArtists,
    generatedAt: new Date(nowMs).toISOString(),
  };
}

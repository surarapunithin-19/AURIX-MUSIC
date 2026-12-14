import type {
  AchievementBadge,
  AchievementBadgeId,
  AchievementsSummary,
  FilmIndustry,
  ListeningHistoryEntry,
  Track,
  UserAchievementsRecord,
} from '../types/aurix.ts';
import {
  computeListeningStreak,
  getLocalDateKeyAndHour,
  isHistoryEntryCountedPlay,
  type TimezoneOptions,
} from './listeningStats.ts';

const ALL_INDUSTRIES: FilmIndustry[] = ['tollywood', 'bollywood', 'kollywood', 'sandalwood'];

interface BadgeDefinition {
  id: AchievementBadgeId;
  title: string;
  description: string;
  target: number;
  accentColor: string;
  glyph: AchievementBadge['glyph'];
}

export const ACHIEVEMENT_BADGES: BadgeDefinition[] = [
  {
    id: 'first_jam',
    title: 'First Jam',
    description: 'Host or join a live Jam room with friends.',
    target: 1,
    accentColor: '#FFB347',
    glyph: 'jam',
  },
  {
    id: 'streak_7',
    title: '7-Day Streak',
    description: 'Listen to qualified songs 7 days in a row.',
    target: 7,
    accentColor: '#FB923C',
    glyph: 'flame',
  },
  {
    id: 'plays_100',
    title: '100 Plays',
    description: 'Complete 100 qualified song listens on AURIX.',
    target: 100,
    accentColor: '#38BDF8',
    glyph: 'disc',
  },
  {
    id: 'night_owl',
    title: 'Night Owl',
    description: 'Play a song between midnight and 5:00 AM local time.',
    target: 1,
    accentColor: '#A78BFA',
    glyph: 'moon',
  },
  {
    id: 'explorer',
    title: 'Explorer',
    description: 'Listen across Tollywood, Bollywood, Kollywood, and Sandalwood.',
    target: 4,
    accentColor: '#34D399',
    glyph: 'compass',
  },
  {
    id: 'social_5',
    title: 'Social',
    description: 'Connect with 5 or more friends on AURIX.',
    target: 5,
    accentColor: '#F472B6',
    glyph: 'users',
  },
];

function inferIndustryFromTrack(track?: Track | null): FilmIndustry | null {
  if (!track) return null;
  if (
    track.industry === 'tollywood' ||
    track.industry === 'bollywood' ||
    track.industry === 'kollywood' ||
    track.industry === 'sandalwood'
  ) {
    return track.industry;
  }
  const hay = `${track.genre || ''} ${track.albumTitle || ''} ${track.region || ''} ${(track.moods || []).join(' ')}`.toLowerCase();
  if (/\b(tollywood|telugu)\b/.test(hay)) return 'tollywood';
  if (/\b(bollywood|hindi)\b/.test(hay)) return 'bollywood';
  if (/\b(kollywood|tamil)\b/.test(hay)) return 'kollywood';
  if (/\b(sandalwood|kannada)\b/.test(hay)) return 'sandalwood';
  return null;
}

export function evaluateAchievementsForUser(params: {
  userId: string;
  history: ListeningHistoryEntry[];
  catalogTracks?: Track[];
  acceptedFriendsCount: number;
  hasJoinedOrHostedJam: boolean;
  existingRecord?: UserAchievementsRecord | null;
  nowMs?: number;
  timeZone?: string;
  tzOffsetMinutes?: number;
}): {
  summary: AchievementsSummary;
  nextRecord: UserAchievementsRecord;
  newlyUnlocked: AchievementBadge[];
} {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const tz: TimezoneOptions | undefined =
    params.timeZone || typeof params.tzOffsetMinutes === 'number'
      ? { timeZone: params.timeZone, tzOffsetMinutes: params.tzOffsetMinutes }
      : undefined;

  const trackMap = new Map<string, Track>();
  for (const t of params.catalogTracks ?? []) {
    trackMap.set(t.id, t);
  }

  const userQualified = (params.history ?? []).filter(
    (entry) => entry.userId === params.userId && isHistoryEntryCountedPlay(entry)
  );

  const { currentStreakDays, longestStreakDays, lastActiveDateKey } = computeListeningStreak(
    userQualified,
    nowMs,
    tz
  );

  let nightOwlCount = 0;
  const seenIndustries = new Set<FilmIndustry>();
  for (const entry of userQualified) {
    const ts = Date.parse(entry.playedAt);
    if (Number.isFinite(ts)) {
      const { hour } = getLocalDateKeyAndHour(ts, tz);
      if (hour >= 0 && hour < 5) {
        nightOwlCount += 1;
      }
    }
    const track = entry.trackSnapshot || trackMap.get(entry.trackId);
    const industry = inferIndustryFromTrack(track);
    if (industry) {
      seenIndustries.add(industry);
    }
  }

  const explorerCount = ALL_INDUSTRIES.filter((ind) => seenIndustries.has(ind)).length;
  const existingUnlocked = { ...(params.existingRecord?.unlockedBadges ?? {}) };
  const firstJamAt =
    params.existingRecord?.firstJamAt || (params.hasJoinedOrHostedJam ? nowIso : null);
  const hasJam = Boolean(params.hasJoinedOrHostedJam || firstJamAt || existingUnlocked.first_jam);

  const progressMap: Record<AchievementBadgeId, number> = {
    first_jam: hasJam ? 1 : 0,
    streak_7: Math.min(7, longestStreakDays),
    plays_100: Math.min(100, userQualified.length),
    night_owl: nightOwlCount > 0 ? 1 : 0,
    explorer: explorerCount,
    social_5: Math.min(5, Math.max(0, Math.floor(params.acceptedFriendsCount))),
  };

  const newlyUnlocked: AchievementBadge[] = [];
  const nextUnlocked = { ...existingUnlocked };

  const badges: AchievementBadge[] = ACHIEVEMENT_BADGES.map((def) => {
    const current = progressMap[def.id];
    const previouslyUnlockedAt = existingUnlocked[def.id] || null;
    const isNowUnlocked = Boolean(previouslyUnlockedAt) || current >= def.target;
    let unlockedAt = previouslyUnlockedAt;
    if (isNowUnlocked && !unlockedAt) {
      unlockedAt = nowIso;
      nextUnlocked[def.id] = unlockedAt;
    }
    const badge: AchievementBadge = {
      id: def.id,
      title: def.title,
      description: def.description,
      current: isNowUnlocked ? def.target : current,
      target: def.target,
      unlocked: isNowUnlocked,
      unlockedAt,
      accentColor: def.accentColor,
      glyph: def.glyph,
    };
    if (isNowUnlocked && !previouslyUnlockedAt) {
      newlyUnlocked.push(badge);
    }
    return badge;
  });

  // Pick next locked badge with highest percentage progress toward unlock
  const locked = badges.filter((b) => !b.unlocked);
  locked.sort((a, b) => b.current / Math.max(1, b.target) - a.current / Math.max(1, a.target));
  const topLocked = locked[0] ?? null;

  const summary: AchievementsSummary = {
    userId: params.userId,
    streakDays: currentStreakDays,
    longestStreakDays,
    lastActiveDateKey,
    qualifiedPlays: userQualified.length,
    badges,
    unlockedCount: badges.filter((b) => b.unlocked).length,
    nextBadge: topLocked
      ? {
          id: topLocked.id,
          title: topLocked.title,
          description: topLocked.description,
          current: topLocked.current,
          target: topLocked.target,
          percent: Math.min(99, Math.round((topLocked.current / Math.max(1, topLocked.target)) * 100)),
        }
      : null,
  };

  const nextRecord: UserAchievementsRecord = {
    userId: params.userId,
    unlockedBadges: nextUnlocked,
    firstJamAt,
    updatedAt: nowIso,
  };

  return { summary, nextRecord, newlyUnlocked };
}

export const JAM_ALLOWED_REACTIONS = ['🔥', '❤️', '😂', '👏', '🎶'] as const;
export type JamReactionEmoji = (typeof JAM_ALLOWED_REACTIONS)[number];

export const JAM_REACTION_COOLDOWN_MS = 900;
export const SLEEP_TIMER_FADE_SECONDS = 10;

export function isAllowedJamReaction(value: unknown): value is JamReactionEmoji {
  return typeof value === 'string' && (JAM_ALLOWED_REACTIONS as readonly string[]).includes(value);
}

/**
 * Returns the strict majority (> 50%) vote count required to skip a track.
 * For 1 member -> 1; 2 members -> 2; 3 members -> 2; 4 members -> 3; 5 members -> 3.
 */
export function getJamSkipThreshold(connectedCount: number): number {
  const safeCount = Math.max(1, Math.floor(connectedCount));
  return Math.floor(safeCount / 2) + 1;
}

export function hasReachedSkipMajority(voteCount: number, connectedCount: number): boolean {
  return voteCount >= getJamSkipThreshold(connectedCount);
}

/**
 * Computes the linear-smooth audio attenuation multiplier (0..1) over the
 * final 10 seconds before sleep timer expiration.
 */
export function computeSleepTimerFadeFactor(
  remainingSeconds: number,
  fadeWindowSeconds = SLEEP_TIMER_FADE_SECONDS
): number {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return 0;
  if (fadeWindowSeconds <= 0 || remainingSeconds >= fadeWindowSeconds) return 1;
  return Math.max(0, Math.min(1, remainingSeconds / fadeWindowSeconds));
}

export function formatSleepCountdown(remainingSeconds: number): string {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) return '0:00';
  const total = Math.ceil(remainingSeconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function normalizeSongMatchKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(official|audio|video|lyric|lyrics|full\s*song|hd|4k)\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

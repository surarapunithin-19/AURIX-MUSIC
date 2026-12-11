import type { JamPlaybackState, LyricLine, RepeatMode, Track } from '../types/aurix.ts';

/**
 * Formats seconds as M:SS with tabular-ready zero padding.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Computes the expected authoritative playback position for a Jam Room
 * from server timestamps, clamped to track duration when provided.
 */
export function computeExpectedJamPosition(
  playback: JamPlaybackState,
  nowMs: number,
  clockOffsetMs = 0,
  trackDurationSeconds?: number
): number {
  const adjustedNow = nowMs + clockOffsetMs;
  if (!playback.isPlaying) {
    return Math.max(0, playback.positionSeconds);
  }
  const elapsedSec = Math.max(0, (adjustedNow - playback.startedAtMs) / 1000);
  const expected = Math.max(0, playback.positionSeconds + elapsedSec);
  if (trackDurationSeconds && trackDurationSeconds > 0) {
    return Math.min(expected, trackDurationSeconds);
  }
  return expected;
}

/**
 * Determines whether the local audio element should seek to match
 * the authoritative Jam Room clock (avoids micro-seeking chatter).
 */
export function shouldCorrectJamDrift(
  localPositionSeconds: number,
  expectedPositionSeconds: number,
  thresholdSeconds = 0.8
): boolean {
  return Math.abs(localPositionSeconds - expectedPositionSeconds) > thresholdSeconds;
}

/**
 * Parses standard LRC timestamped lyrics ([mm:ss.xx] line text)
 * into sorted LyricLine entries.
 */
export function parseLrcLyrics(lrcContent: string): LyricLine[] {
  if (!lrcContent || !lrcContent.trim()) return [];
  const lines: LyricLine[] = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrcContent.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;

    while ((match = tagRegex.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac = Number(fracRaw.padEnd(3, '0')) / 1000;
      timestamps.push(mins * 60 + secs + frac);
    }

    const text = rawLine.replace(tagRegex, '').trim();
    if (timestamps.length > 0 && text.length > 0) {
      for (const timeSeconds of timestamps) {
        lines.push({ timeSeconds, text });
      }
    }
  }

  return lines.sort((a, b) => a.timeSeconds - b.timeSeconds);
}

/**
 * Finds the active lyric line index for the current playback time using binary search.
 */
export function getActiveLyricIndex(lines: LyricLine[], currentTimeSeconds: number): number {
  if (lines.length === 0) return -1;
  if (currentTimeSeconds < lines[0].timeSeconds) return -1;

  let low = 0;
  let high = lines.length - 1;
  let active = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeSeconds <= currentTimeSeconds) {
      active = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return active;
}

/**
 * Reorders an array item cleanly without mutating the original array.
 */
export function reorderList<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Resolves the next track index in a queue given shuffle and repeat settings.
 */
export function getNextQueueIndex(
  currentIndex: number,
  queueLength: number,
  repeatMode: RepeatMode,
  shuffle: boolean,
  randomFn: () => number = Math.random
): number {
  if (queueLength <= 0) return -1;
  if (repeatMode === 'one') return Math.max(0, Math.min(currentIndex, queueLength - 1));
  if (shuffle && queueLength > 1) {
    let candidate = Math.floor(randomFn() * queueLength);
    if (candidate === currentIndex) {
      candidate = (currentIndex + 1) % queueLength;
    }
    return candidate;
  }
  if (currentIndex + 1 < queueLength) {
    return currentIndex + 1;
  }
  return repeatMode === 'all' ? 0 : -1;
}

/**
 * Metadata-based deterministic fallback recommender.
 * Strictly returns only approved tracks from the real catalog (never invents IDs).
 */
export function computeFallbackRecommendations(params: {
  catalog: Track[];
  mood?: string;
  query?: string;
  likedTrackIds?: string[];
  skippedTrackIds?: string[];
  favouriteGenres?: string[];
  limit?: number;
}): Array<{ track: Track; explanation: string; score: number }> {
  const {
    catalog,
    mood = '',
    query = '',
    likedTrackIds = [],
    skippedTrackIds = [],
    favouriteGenres = [],
    limit = 6,
  } = params;

  const approved = catalog.filter(
    (t) => t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
  );
  if (approved.length === 0) return [];

  const tokens = `${mood} ${query}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2);
  const likedSet = new Set(likedTrackIds);
  const skippedSet = new Set(skippedTrackIds);
  const favGenreSet = new Set(favouriteGenres.map((g) => g.toLowerCase()));

  const scored = approved.map((track) => {
    let score = 0;
    const reasons: string[] = [];

    const haystack = [
      track.title,
      track.artistName,
      track.albumTitle,
      track.genre,
      track.region,
      ...track.moods,
    ]
      .join(' ')
      .toLowerCase();

    for (const tok of tokens) {
      if (track.moods.some((m) => m.toLowerCase().includes(tok))) {
        score += 5;
        if (!reasons.includes(`Matches your ${tok} mood`)) {
          reasons.push(`Matches your ${tok} mood`);
        }
      } else if (track.genre.toLowerCase().includes(tok)) {
        score += 4;
        reasons.push(`Fits the ${track.genre} sonic palette`);
      } else if (haystack.includes(tok)) {
        score += 3;
      }
    }

    if (favGenreSet.has(track.genre.toLowerCase())) {
      score += 3;
      reasons.push(`Aligned with your favourite ${track.genre} taste`);
    }

    if (likedSet.has(track.id)) {
      score += 2;
      reasons.push('Inspired by tracks you saved');
    }

    if (skippedSet.has(track.id)) {
      score -= 4;
    }

    score += Math.min(2, track.playCount / 5000);

    const explanation =
      reasons[0] ||
      `Selected from ${track.genre} by ${track.artistName} for cohesive listening flow.`;

    return { track, explanation, score };
  });

  return scored
    .sort((a, b) => b.score - a.score || b.track.playCount - a.track.playCount)
    .slice(0, Math.min(limit, scored.length));
}

/**
 * Formats a Creative Commons license URL (e.g. https://creativecommons.org/licenses/by-nc-sa/3.0/)
 * into a concise human-readable badge such as "CC BY-NC-SA 3.0".
 */
export function formatCreativeCommonsLicense(licenseUrl?: string): string {
  if (!licenseUrl || !licenseUrl.trim()) {
    return 'Creative Commons';
  }
  const match = licenseUrl.match(/creativecommons\.org\/licenses\/([a-z-]+)\/([0-9.]+)/i);
  if (match) {
    const code = match[1].toUpperCase();
    const version = match[2];
    return `CC ${code} ${version}`;
  }
  if (/creativecommons\.org\/publicdomain\/zero/i.test(licenseUrl)) {
    return 'CC0 Public Domain';
  }
  return 'Creative Commons';
}

export function isValidYouTubeVideoId(videoId?: string | null): boolean {
  return Boolean(videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId.trim()));
}

/**
 * Strict playable check: only tracks backed by a real embeddable full-length
 * YouTube video ID (>= 45s and <= 40 minutes) are ever allowed in AURIX.
 */
export function isPlayableYouTubeTrack(
  track:
    | (Pick<Track, 'durationSeconds' | 'isExternal' | 'externalSource'> & {
        youtubeVideoId?: string | null;
        source?: Track['source'] | string;
        audioUrl?: string;
        rights?: { licenseType?: string };
      })
    | null
    | undefined
): boolean {
  if (!track) return false;
  if (!isValidYouTubeVideoId(track.youtubeVideoId)) return false;
  if (track.source && track.source !== 'youtube') return false;
  const url = (track.audioUrl || '').trim();
  if (url && /itunes\.apple\.com|preview/i.test(url)) return false;
  if (track.externalSource && /preview|itunes/i.test(track.externalSource)) return false;
  if (track.rights?.licenseType && /\b30s\b|preview/i.test(track.rights.licenseType)) return false;
  if (!Number.isFinite(track.durationSeconds) || track.durationSeconds < 45 || track.durationSeconds > 2400) {
    return false;
  }
  return true;
}

/**
 * Enforces AURIX's full-length YouTube-playable-only policy:
 * rejects demo MP3s, preview clips, missing YouTube IDs, and non-full-length tracks.
 */
export function isFullLengthAudioTrack(
  track: Pick<Track, 'audioUrl' | 'durationSeconds' | 'isExternal' | 'externalSource'> & {
    youtubeVideoId?: string;
    source?: Track['source'];
    rights?: { licenseType?: string };
  }
): boolean {
  return isPlayableYouTubeTrack(track);
}

/**
 * Checks whether a track can be displayed in search/discovery/trending lists:
 * either already backed by a verified full-length YouTube video ID, or a clean
 * iTunes catalog metadata track (with no 30s preview URL) that resolves to full-length
 * YouTube audio on demand when the user taps play.
 */
export function isResolvableCatalogTrack(
  track:
    | (Pick<Track, 'durationSeconds' | 'isExternal' | 'externalSource'> & {
        title?: string;
        artistName?: string;
        youtubeVideoId?: string | null;
        source?: Track['source'] | string;
        audioUrl?: string;
        needsVideoResolution?: boolean;
        rights?: { licenseType?: string };
      })
    | null
    | undefined
): boolean {
  if (!track) return false;
  if (isPlayableYouTubeTrack(track)) return true;
  if (track.source !== 'itunes') return false;
  if (!track.title?.trim() || !track.artistName?.trim()) return false;
  const url = (track.audioUrl || '').trim();
  if (url && /itunes\.apple\.com|preview/i.test(url)) return false;
  if (!Number.isFinite(track.durationSeconds) || track.durationSeconds < 45 || track.durationSeconds > 2400) {
    return false;
  }
  return true;
}

/**
 * Fast, deterministic relevance ranking for track search results:
 * exact title > title prefix > artist prefix > title/artist token match > album/genre/mood > playCount.
 */
export function rankTrackSearchMatches(tracks: Track[], query: string): Track[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...tracks];

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ track: Track; score: number }> = [];

  for (const track of tracks) {
    const title = track.title.toLowerCase();
    const artist = track.artistName.toLowerCase();
    const album = track.albumTitle.toLowerCase();
    const genre = track.genre.toLowerCase();
    const moods = (track.moods ?? []).join(' ').toLowerCase();

    let score = 0;
    if (title === q) score += 120;
    else if (title.startsWith(q)) score += 90;
    else if (title.includes(q)) score += 65;

    if (artist === q) score += 100;
    else if (artist.startsWith(q)) score += 80;
    else if (artist.includes(q)) score += 55;

    if (album.includes(q)) score += 30;
    if (genre === q || genre.startsWith(q)) score += 35;
    else if (genre.includes(q)) score += 20;
    if (moods.includes(q)) score += 20;

    let matchedTokens = 0;
    for (const tok of tokens) {
      if (title.includes(tok)) {
        score += 18;
        matchedTokens += 1;
      } else if (artist.includes(tok)) {
        score += 15;
        matchedTokens += 1;
      } else if (album.includes(tok) || genre.includes(tok) || moods.includes(tok)) {
        score += 9;
        matchedTokens += 1;
      }
    }

    if (tokens.length > 1 && matchedTokens === tokens.length) {
      score += 25;
    }

    if (score > 0) {
      score += Math.min(8, Math.log10(Math.max(10, track.playCount)));
      scored.push({ track, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || b.track.playCount - a.track.playCount)
    .map((entry) => entry.track);
}


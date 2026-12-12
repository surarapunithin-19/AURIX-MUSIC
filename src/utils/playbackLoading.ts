import type { RepeatMode, Track } from '../types/aurix.ts';
import { normalizeSongCacheKey } from './audioMatching.ts';
import {
  getNextQueueIndex,
  isPlayableYouTubeTrack,
  isResolvableCatalogTrack,
} from './audioSync.ts';

export const PLAYBACK_LOAD_SLOW_MS = 8_000;
export const PLAYBACK_LOAD_TIMEOUT_MS = 20_000;
export const QUEUE_PREFETCH_COUNT = 2;
export const MAX_CONSECUTIVE_AUTO_SKIPS = 3;

export const PLAYBACK_STILL_LOADING_MESSAGE =
  'Still loading... the server may be waking up';
export const PLAYBACK_CANT_LOAD_MESSAGE = "Can't load this song";

export type PlaybackLoadStage = 'idle' | 'loading' | 'slow' | 'timeout';

/**
 * Computes the current playback loading UX stage from elapsed milliseconds.
 * - < 8s: normal loading
 * - 8s..20s: "Still loading... the server may be waking up" + Retry
 * - >= 20s: "Can't load this song" + Retry + "Open in YouTube"
 */
export function getPlaybackLoadStage(elapsedMs: number): Exclude<PlaybackLoadStage, 'idle'> {
  if (!Number.isFinite(elapsedMs) || elapsedMs < PLAYBACK_LOAD_SLOW_MS) {
    return 'loading';
  }
  if (elapsedMs < PLAYBACK_LOAD_TIMEOUT_MS) {
    return 'slow';
  }
  return 'timeout';
}

/**
 * Returns the next up-to-`count` (default 2) songs in the queue after `currentIndex`
 * that still need YouTube video matching (`!isPlayableYouTubeTrack && isResolvableCatalogTrack`).
 * Deduplicates by normalized title+artist key and skips tracks already prefetched.
 */
export function selectNextQueuePrefetchTargets(
  queue: readonly Track[],
  currentIndex: number,
  options: {
    repeatMode?: RepeatMode;
    count?: number;
    alreadyPrefetchedKeys?: ReadonlySet<string>;
  } = {}
): Track[] {
  const count = Math.max(0, options.count ?? QUEUE_PREFETCH_COUNT);
  if (count === 0 || queue.length <= 1 || currentIndex < 0 || currentIndex >= queue.length) {
    return [];
  }

  const repeatMode = options.repeatMode ?? 'off';
  const already = options.alreadyPrefetchedKeys ?? new Set<string>();
  const seenKeys = new Set<string>();
  const targets: Track[] = [];

  for (let offset = 1; offset <= count; offset += 1) {
    let idx = currentIndex + offset;
    if (idx >= queue.length) {
      if (repeatMode === 'all') {
        idx = idx % queue.length;
      } else {
        break;
      }
    }
    if (idx === currentIndex) break;

    const candidate = queue[idx];
    if (!candidate) continue;
    if (isPlayableYouTubeTrack(candidate)) continue;
    if (!isResolvableCatalogTrack(candidate)) continue;

    const key = normalizeSongCacheKey(candidate.title, candidate.artistName);
    if (!key || key === '::' || already.has(key) || seenKeys.has(key)) continue;

    seenKeys.add(key);
    targets.push(candidate);
  }

  return targets;
}

export interface YouTubeIframeErrorInfo {
  code: number | null;
  kind: 'embed_blocked' | 'video_unavailable' | 'player_error' | 'unknown';
  shouldAutoRecover: boolean;
  label: string;
}

/**
 * Classifies YouTube IFrame Player API `onError` numeric error codes:
 * - 101 / 150: embedding disabled by rights holder / owner
 * - 100: video removed, private, or not found
 * - 2: invalid video ID parameter
 * - 5: HTML5 player error
 */
export function classifyYouTubeIframeError(errorCode?: number): YouTubeIframeErrorInfo {
  if (errorCode === 101 || errorCode === 150) {
    return {
      code: errorCode,
      kind: 'embed_blocked',
      shouldAutoRecover: true,
      label: 'Embedding blocked for this video',
    };
  }
  if (errorCode === 100) {
    return {
      code: errorCode,
      kind: 'video_unavailable',
      shouldAutoRecover: true,
      label: 'Video unavailable or removed',
    };
  }
  if (errorCode === 2 || errorCode === 5) {
    return {
      code: errorCode,
      kind: 'player_error',
      shouldAutoRecover: true,
      label: 'YouTube player playback error',
    };
  }
  return {
    code: typeof errorCode === 'number' && Number.isFinite(errorCode) ? errorCode : null,
    kind: 'unknown',
    shouldAutoRecover: true,
    label: 'Playback error',
  };
}

export type PlaybackErrorRecoveryDecision =
  | { action: 'try_local_candidate'; candidate: Track }
  | { action: 'fetch_alternative' }
  | { action: 'skip_next_song'; nextIndex: number }
  | { action: 'give_up' };

/**
 * Pure recovery decision ladder when the active YouTube iframe fires `onError`:
 * 1. Try next untried embeddable candidate for the same song (up to 3 total attempts).
 * 2. If no local backup candidate exists yet, ask the server once for alternatives excluding failed IDs.
 * 3. If no working candidate exists for this song, automatically skip to the next song in the queue
 *    (bounded by `MAX_CONSECUTIVE_AUTO_SKIPS` to prevent infinite loops on an all-broken queue).
 * 4. Otherwise give up cleanly and show the error + "Open in YouTube" action.
 */
export function decidePlaybackErrorRecovery(params: {
  triedVideoIds: ReadonlySet<string>;
  localCandidates: readonly Track[];
  serverRetried: boolean;
  queueLength: number;
  currentIndex: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  consecutiveAutoSkips: number;
  maxCandidates?: number;
  maxConsecutiveSkips?: number;
}): PlaybackErrorRecoveryDecision {
  const maxCandidates = params.maxCandidates ?? 3;
  const maxSkips = params.maxConsecutiveSkips ?? MAX_CONSECUTIVE_AUTO_SKIPS;

  if (params.triedVideoIds.size < maxCandidates) {
    const nextLocal = params.localCandidates.find(
      (c) =>
        isPlayableYouTubeTrack(c) &&
        c.youtubeVideoId &&
        !params.triedVideoIds.has(c.youtubeVideoId)
    );
    if (nextLocal) {
      return { action: 'try_local_candidate', candidate: nextLocal };
    }
    if (!params.serverRetried) {
      return { action: 'fetch_alternative' };
    }
  }

  if (params.consecutiveAutoSkips < maxSkips && params.queueLength > 1) {
    const effectiveRepeat: RepeatMode =
      params.repeatMode === 'one' ? 'off' : params.repeatMode;
    const nextIdx = getNextQueueIndex(
      params.currentIndex,
      params.queueLength,
      effectiveRepeat,
      params.shuffle
    );
    if (nextIdx >= 0 && nextIdx !== params.currentIndex) {
      return { action: 'skip_next_song', nextIndex: nextIdx };
    }
  }

  return { action: 'give_up' };
}

import type { AudioMatchTier, Track } from '../types/aurix.ts';

export interface AudioCandidateInput {
  id: string;
  title: string;
  channelTitle: string;
  durationSeconds: number;
  viewCount?: number;
  embeddable?: boolean;
}

export interface AudioCandidateClassification {
  tier: AudioMatchTier;
  isAudioFallback: boolean;
  isExcludedTitle: boolean;
  isPromoOrDerivative: boolean;
  isTopicChannel: boolean;
  isOfficialAudioTitle: boolean;
  isPreferredLabel: boolean;
  tierPriority: number;
}

/**
 * Official Indian music labels prioritized when matching "Audio" / "Jukebox" uploads.
 */
export const PREFERRED_AUDIO_LABELS: readonly RegExp[] = [
  /t-series/i,
  /aditya\s*music/i,
  /lahari/i,
  /sony\s*music\s*(south|india)/i,
  /saregama/i,
  /think\s*music/i,
  /mango\s*music/i,
  /anand\s*audio/i,
  /zee\s*music/i,
  /prk\s*audio/i,
  /tips\s*(official|music)?/i,
  /\byrf\b/i,
  /sun\s*(pictures|tv)/i,
  /junglee\s*music/i,
  /times\s*music/i,
];

/**
 * Excluded video / non-audio title patterns:
 * "Video Song", "Full Video", "Official Video", "Music Video", "Making",
 * "Behind the scenes", "Teaser", "Trailer", "Promo", "Glimpse", "Live",
 * "Reaction", "Remix", "DJ", "Reels", "Shorts", "Karaoke", "Cover", "#Video".
 */
export const EXCLUDED_AUDIO_TITLE_REGEX =
  /(?:#video\b|#shorts?\b|\bvideo\s*song\b|\bfull\s*video\b|\bofficial\s*(?:music\s*)?video\b|\bmusic\s*video\b|\bmaking\b|\bbehind\s+the\s+scenes\b|\bteaser\b|\btrailer\b|\bpromo\b|\bglimpse\b|\blive\b|\breaction\b|\bremix\b|\bdj\b|\breels?\b|\bshorts?\b|\bkaraoke\b|\bcover\b|\bmashup\b|\bplaylist\b|\bvlogs?\b|\bcompilation\b|\bnon[-\s]?stop\b|\bmixtape\b|\bbass\s*boosted\b|\bslowed\s*(?:&|and|\+)?\s*reverb\b|\b8d\s*audio\b|\bspe(?:d|ed)\s*up\b)/i;

/**
 * Non-song promotional or derivative clips that must rank even lower than full video songs
 * if a video fallback is ever evaluated.
 */
export const HARD_DERIVATIVE_OR_PROMO_REGEX =
  /(?:#shorts?\b|\bmaking\b|\bbehind\s+the\s+scenes\b|\bteaser\b|\btrailer\b|\bpromo\b|\bglimpse\b|\blive\b|\breaction\b|\bremix\b|\bdj\b|\breels?\b|\bshorts?\b|\bkaraoke\b|\bcover\b|\bmashup\b|\bplaylist\b|\bvlogs?\b|\bcompilation\b|\bnon[-\s]?stop\b|\bmixtape\b|\bbass\s*boosted\b|\bslowed\s*(?:&|and|\+)?\s*reverb\b|\b8d\s*audio\b|\bspe(?:d|ed)\s*up\b)/i;

const TOPIC_CHANNEL_REGEX = /\s-\s*Topic$/i;

const OFFICIAL_AUDIO_TITLE_REGEX =
  /\b(?:official\s*audio|audio\s*song|full\s*audio|lyric(?:al)?\s*video|lyrical)\b/i;

const LABEL_AUDIO_TITLE_REGEX = /\b(?:audio|jukebox)\b/i;

function normalizeMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeSongCacheKey(title: string, artist: string): string {
  return `${normalizeMatch(title)}::${normalizeMatch(artist)}`;
}

export function isTopicChannelTitle(channelTitle?: string | null): boolean {
  return TOPIC_CHANNEL_REGEX.test(String(channelTitle || '').trim());
}

export function isPreferredAudioLabelChannel(channelTitle?: string | null): boolean {
  const ch = String(channelTitle || '').trim();
  if (!ch) return false;
  return PREFERRED_AUDIO_LABELS.some((re) => re.test(ch));
}

export function isExcludedAudioTitle(title?: string | null): boolean {
  return EXCLUDED_AUDIO_TITLE_REGEX.test(String(title || ''));
}

/**
 * Classifies a YouTube upload into AURIX's strict audio-first hierarchy:
 * (a) Artist - Topic (tierPriority 300)
 * (b) Official Audio / Audio Song / Full Audio / Lyric Video / Lyrical (tierPriority 220)
 * (c) Audio / Jukebox on official Indian labels (tierPriority 150) or clean label upload (110)
 * Fallback: video/promo/derivative upload flagged `isAudioFallback: true` (tierPriority -100 / -400)
 */
export function classifyYouTubeAudioCandidate(
  title: string,
  channelTitle?: string | null
): AudioCandidateClassification {
  const rawTitle = String(title || '').trim();
  const rawChannel = String(channelTitle || '').trim();

  const isTopicChannel = isTopicChannelTitle(rawChannel);
  const isPreferredLabel = isPreferredAudioLabelChannel(rawChannel);
  const isExcluded = isExcludedAudioTitle(rawTitle);
  const isPromoOrDerivative = HARD_DERIVATIVE_OR_PROMO_REGEX.test(rawTitle);
  const isOfficialAudioTitle = OFFICIAL_AUDIO_TITLE_REGEX.test(rawTitle);
  const hasLabelAudioWord = LABEL_AUDIO_TITLE_REGEX.test(rawTitle);

  if (isExcluded) {
    return {
      tier: 'video-fallback',
      isAudioFallback: true,
      isExcludedTitle: true,
      isPromoOrDerivative,
      isTopicChannel,
      isOfficialAudioTitle,
      isPreferredLabel,
      tierPriority: isPromoOrDerivative ? -400 : -100,
    };
  }

  if (isTopicChannel) {
    return {
      tier: 'topic',
      isAudioFallback: false,
      isExcludedTitle: false,
      isPromoOrDerivative: false,
      isTopicChannel: true,
      isOfficialAudioTitle,
      isPreferredLabel,
      tierPriority: 300 + (isOfficialAudioTitle ? 20 : 0),
    };
  }

  if (isOfficialAudioTitle) {
    return {
      tier: 'official-audio',
      isAudioFallback: false,
      isExcludedTitle: false,
      isPromoOrDerivative: false,
      isTopicChannel: false,
      isOfficialAudioTitle: true,
      isPreferredLabel,
      tierPriority: 220 + (isPreferredLabel ? 30 : 0),
    };
  }

  if (isPreferredLabel) {
    return {
      tier: 'label-audio',
      isAudioFallback: false,
      isExcludedTitle: false,
      isPromoOrDerivative: false,
      isTopicChannel: false,
      isOfficialAudioTitle: false,
      isPreferredLabel: true,
      tierPriority: hasLabelAudioWord ? 160 : 100,
    };
  }

  return {
    tier: 'label-audio',
    isAudioFallback: false,
    isExcludedTitle: false,
    isPromoOrDerivative: false,
    isTopicChannel: false,
    isOfficialAudioTitle: false,
    isPreferredLabel: false,
    tierPriority: hasLabelAudioWord ? 80 : 40,
  };
}

/**
 * Scores how closely a YouTube video's length matches the canonical iTunes duration.
 * Rewards matches within ~5 seconds so full original songs beat short clips or extended cuts.
 */
export function scoreDurationMatch(
  candidateSeconds: number,
  targetDurationSeconds?: number | null
): number {
  if (!Number.isFinite(candidateSeconds) || candidateSeconds < 60 || candidateSeconds > 2400) {
    return -1000;
  }
  if (!targetDurationSeconds || !Number.isFinite(targetDurationSeconds) || targetDurationSeconds <= 0) {
    return 0;
  }
  const diff = Math.abs(candidateSeconds - targetDurationSeconds);
  if (diff <= 5) return 120;
  if (diff <= 10) return 60;
  if (diff <= 20) return 20;
  if (diff <= 40) return -15;
  return -90;
}

export interface ScoredAudioCandidate<T extends AudioCandidateInput> {
  candidate: T;
  classification: AudioCandidateClassification;
  score: number;
}

/**
 * Scores a single YouTube candidate for a given song/search target,
 * combining audio tier priority, iTunes ±5s duration proximity, title/artist fit, and view count.
 */
export function scoreYouTubeAudioCandidate<T extends AudioCandidateInput>(
  candidate: T,
  opts: {
    targetTitle?: string;
    targetArtist?: string;
    targetDurationSeconds?: number;
  } = {}
): ScoredAudioCandidate<T> {
  const classification = classifyYouTubeAudioCandidate(candidate.title, candidate.channelTitle);
  let score = classification.tierPriority;

  score += scoreDurationMatch(candidate.durationSeconds, opts.targetDurationSeconds);

  const candTitle = normalizeMatch(candidate.title);
  const candMeta = normalizeMatch(`${candidate.title} ${candidate.channelTitle}`);

  if (opts.targetTitle) {
    const cleanTarget = normalizeMatch(opts.targetTitle.replace(/\([^)]*\)/g, ''));
    if (cleanTarget.length >= 2) {
      if (candTitle.includes(cleanTarget)) score += 65;
      else {
        const tokens = cleanTarget.split(' ').filter((w) => w.length >= 3);
        const hits = tokens.filter((t) => candTitle.includes(t)).length;
        score += tokens.length > 0 ? Math.round((hits / tokens.length) * 45) : 0;
      }
    }
  }

  if (opts.targetArtist) {
    const cleanArtist = normalizeMatch(opts.targetArtist);
    if (cleanArtist.length >= 2) {
      if (candMeta.includes(cleanArtist)) score += 50;
      else {
        const tokens = cleanArtist.split(' ').filter((w) => w.length >= 3);
        const hits = tokens.filter((t) => candMeta.includes(t)).length;
        score += tokens.length > 0 ? Math.round((hits / tokens.length) * 35) : 0;
      }
    }
  }

  if (candidate.viewCount && candidate.viewCount > 0) {
    score += Math.min(18, Math.log10(candidate.viewCount + 10) * 2);
  }

  return { candidate, classification, score };
}

/**
 * Ranks all valid, embeddable YouTube candidates for a song target, strictly
 * placing audio/official uploads (`topic` > `official-audio` > `label-audio`)
 * ahead of video fallbacks. Skips any candidate marked `embeddable === false`
 * or listed in `excludeVideoIds`.
 */
export function rankYouTubeAudioCandidates<T extends AudioCandidateInput>(
  candidates: T[],
  opts: {
    targetTitle?: string;
    targetArtist?: string;
    targetDurationSeconds?: number;
    minDurationSeconds?: number;
    maxDurationSeconds?: number;
    excludeVideoIds?: ReadonlySet<string> | readonly string[];
  } = {}
): ScoredAudioCandidate<T>[] {
  const minDur = opts.minDurationSeconds ?? 60;
  const maxDur = opts.maxDurationSeconds ?? 2400;
  const excludeSet =
    opts.excludeVideoIds instanceof Set
      ? opts.excludeVideoIds
      : new Set(opts.excludeVideoIds ?? []);

  const seenIds = new Set<string>();
  const valid: T[] = [];
  for (const c of candidates) {
    if (!c?.id || seenIds.has(c.id)) continue;
    if (excludeSet.has(c.id)) continue;
    if (c.embeddable === false) continue;
    if (!Number.isFinite(c.durationSeconds) || c.durationSeconds < minDur || c.durationSeconds > maxDur) {
      continue;
    }
    seenIds.add(c.id);
    valid.push(c);
  }
  if (valid.length === 0) return [];

  const scored = valid.map((c) => scoreYouTubeAudioCandidate(c, opts));
  const audioOnly = scored
    .filter((s) => !s.classification.isAudioFallback)
    .sort((a, b) => b.score - a.score);
  const fallbackOnly = scored
    .filter((s) => s.classification.isAudioFallback)
    .sort((a, b) => b.score - a.score);

  return [...audioOnly, ...fallbackOnly];
}

/**
 * Picks the single best audio-only match from YouTube candidates.
 * Strictly prefers non-excluded audio candidates (`topic` > `official-audio` > `label-audio`).
 * Only falls back to an excluded/video upload if zero non-excluded audio candidates exist
 * (and still avoids short clips/promos if a full video song exists).
 */
export function selectBestYouTubeAudioCandidate<T extends AudioCandidateInput>(
  candidates: T[],
  opts: {
    targetTitle?: string;
    targetArtist?: string;
    targetDurationSeconds?: number;
    minDurationSeconds?: number;
    maxDurationSeconds?: number;
    excludeVideoIds?: ReadonlySet<string> | readonly string[];
  } = {}
): ScoredAudioCandidate<T> | null {
  return rankYouTubeAudioCandidates(candidates, opts)[0] ?? null;
}

/**
 * Builds a safe external YouTube URL ("Open in YouTube" fallback button) for a track.
 * Uses the direct watch URL when a valid video ID is available and playable on YouTube,
 * or a YouTube search query URL for the song title and artist.
 */
export function buildYouTubeFallbackUrl(params: {
  title?: string;
  artistName?: string;
  youtubeVideoId?: string | null;
  preferSearch?: boolean;
}): string {
  const id = String(params.youtubeVideoId || '').trim();
  if (!params.preferSearch && /^[A-Za-z0-9_-]{11}$/.test(id)) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  }
  const query = `${String(params.title || '').trim()} ${String(params.artistName || '').trim()}`
    .replace(/\s+/g, ' ')
    .trim();
  if (!query) {
    return 'https://www.youtube.com/';
  }
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

/**
 * Re-ranks and deduplicates YouTube search tracks so audio versions
 * ("Artist - Topic", "Official Audio", "Lyrical", label "Audio") always win over
 * video uploads, falling back to flagged video uploads only if no audio version exists.
 */
export function rankAndFilterAudioFirstTracks(
  tracks: Track[],
  options: { targetDurationSeconds?: number } = {}
): Track[] {
  const getTierWeight = (t: Track): number => {
    const fallback = t.isAudioFallback ?? t.audioMatchTier === 'video-fallback';
    if (fallback) return -200;
    if (t.audioMatchTier === 'topic') return 300;
    if (t.audioMatchTier === 'official-audio') return 220;
    if (t.audioMatchTier === 'label-audio') return 140;
    return 100;
  };

  // Deduplicate by normalized song+artist, keeping the highest audio tier (never letting a video replace audio)
  const bestBySongKey = new Map<string, Track>();
  for (const track of tracks) {
    const key = normalizeSongCacheKey(track.title, track.artistName);
    const existing = bestBySongKey.get(key);
    if (!existing) {
      bestBySongKey.set(key, track);
      continue;
    }
    const curScore =
      getTierWeight(track) + scoreDurationMatch(track.durationSeconds, options.targetDurationSeconds);
    const prevScore =
      getTierWeight(existing) +
      scoreDurationMatch(existing.durationSeconds, options.targetDurationSeconds);
    if (curScore > prevScore || (curScore === prevScore && track.playCount > existing.playCount)) {
      bestBySongKey.set(key, track);
    }
  }

  const unique = Array.from(bestBySongKey.values());
  const nonFallback = unique.filter(
    (t) => !(t.isAudioFallback || t.audioMatchTier === 'video-fallback')
  );
  const fallback = unique.filter((t) => t.isAudioFallback || t.audioMatchTier === 'video-fallback');

  const sortBucket = (list: Track[]) =>
    list.sort((a, b) => {
      const weightDiff =
        getTierWeight(b) +
        scoreDurationMatch(b.durationSeconds, options.targetDurationSeconds) -
        (getTierWeight(a) + scoreDurationMatch(a.durationSeconds, options.targetDurationSeconds));
      if (weightDiff !== 0) return weightDiff;
      return b.playCount - a.playCount;
    });

  // Always keep pure audio results first; append fallback video uploads only at the tail
  // (or as primary only when zero non-fallback tracks exist).
  return [...sortBucket(nonFallback), ...sortBucket(fallback)];
}

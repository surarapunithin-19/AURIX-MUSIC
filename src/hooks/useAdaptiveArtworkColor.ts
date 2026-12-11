import { useEffect, useState } from 'react';
import {
  extractTrackAdaptiveColor,
  getCachedTrackColor,
} from '../services/artworkColorExtractor';
import {
  getTrackColorCacheKey,
  pickFallbackVibrantColor,
  type AdaptiveTrackColor,
} from '../utils/artworkColor';

export interface ResolvedTrackBackdrop {
  trackKey: string;
  coverUrl: string;
  color: AdaptiveTrackColor;
}

const DEFAULT_FALLBACK = pickFallbackVibrantColor('aurix-default');

export function useAdaptiveArtworkColor(
  track: { id: string; title?: string; coverUrl?: string } | null | undefined
): ResolvedTrackBackdrop | null {
  const trackId = track?.id ?? '';
  const trackTitle = track?.title ?? '';
  const coverUrl = track?.coverUrl ?? '';
  const targetKey = track ? getTrackColorCacheKey(trackId, coverUrl) : '';

  const [resolved, setResolved] = useState<ResolvedTrackBackdrop | null>(() => {
    if (!track) return null;
    const cached = getCachedTrackColor(trackId, coverUrl);
    if (cached) {
      return { trackKey: targetKey, coverUrl, color: cached };
    }
    return null;
  });

  useEffect(() => {
    if (!trackId) {
      setResolved(null);
      return;
    }

    const cached = getCachedTrackColor(trackId, coverUrl);
    if (cached) {
      setResolved({ trackKey: targetKey, coverUrl, color: cached });
      return;
    }

    let cancelled = false;
    void extractTrackAdaptiveColor({ id: trackId, title: trackTitle, coverUrl }).then((color) => {
      if (cancelled) return;
      setResolved({ trackKey: targetKey, coverUrl, color });
    });

    return () => {
      cancelled = true;
    };
  }, [trackId, trackTitle, coverUrl, targetKey]);

  if (!trackId) return null;

  // On initial uncached track before extraction finishes, provide deterministic seed color;
  // when switching between tracks, keep previous resolved state until the new track color is ready
  // so the crossfade never flashes an intermediate color.
  if (!resolved) {
    return {
      trackKey: targetKey,
      coverUrl,
      color: pickFallbackVibrantColor(`${trackId}:${trackTitle}:${coverUrl}`) || DEFAULT_FALLBACK,
    };
  }

  return resolved;
}

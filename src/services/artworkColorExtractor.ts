import {
  extractVibrantColorFromPixels,
  getTrackColorCacheKey,
  pickFallbackVibrantColor,
  type AdaptiveTrackColor,
} from '../utils/artworkColor';

const MAX_COLOR_CACHE = 250;
const trackColorCache = new Map<string, AdaptiveTrackColor>();
const inflightExtraction = new Map<string, Promise<AdaptiveTrackColor>>();
let sharedCanvas: HTMLCanvasElement | null = null;
let sharedCtx: CanvasRenderingContext2D | null = null;

function getSampleContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = 24;
    sharedCanvas.height = 24;
    sharedCtx = sharedCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sharedCtx;
}

export function getCachedTrackColor(trackId: string, coverUrl?: string): AdaptiveTrackColor | undefined {
  return trackColorCache.get(getTrackColorCacheKey(trackId, coverUrl));
}

function setCachedTrackColor(key: string, color: AdaptiveTrackColor): void {
  if (trackColorCache.size >= MAX_COLOR_CACHE) {
    const oldest = trackColorCache.keys().next().value;
    if (oldest) trackColorCache.delete(oldest);
  }
  trackColorCache.set(key, color);
}

function isSameOriginUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) {
    return true;
  }
  if (typeof window === 'undefined') return false;
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

export function extractTrackAdaptiveColor(track: {
  id: string;
  title?: string;
  coverUrl?: string;
}): Promise<AdaptiveTrackColor> {
  const key = getTrackColorCacheKey(track.id, track.coverUrl);
  const cached = trackColorCache.get(key);
  if (cached) return Promise.resolve(cached);

  const existingPromise = inflightExtraction.get(key);
  if (existingPromise) return existingPromise;

  const seed = `${track.id}:${track.title || ''}:${track.coverUrl || ''}`;
  const fallback = pickFallbackVibrantColor(seed);

  if (typeof window === 'undefined' || typeof Image === 'undefined' || !track.coverUrl) {
    setCachedTrackColor(key, fallback);
    return Promise.resolve(fallback);
  }

  const promise = new Promise<AdaptiveTrackColor>((resolve) => {
    const img = new Image();
    if (!isSameOriginUrl(track.coverUrl!)) {
      img.crossOrigin = 'anonymous';
    }
    img.decoding = 'async';

    let settled = false;
    const finish = (color: AdaptiveTrackColor) => {
      if (settled) return;
      settled = true;
      setCachedTrackColor(key, color);
      inflightExtraction.delete(key);
      resolve(color);
    };

    const timeoutId = window.setTimeout(() => finish(fallback), 3500);

    img.onload = () => {
      window.clearTimeout(timeoutId);
      try {
        const ctx = getSampleContext();
        if (!ctx) {
          finish(fallback);
          return;
        }
        ctx.clearRect(0, 0, 24, 24);
        ctx.drawImage(img, 0, 0, 24, 24);
        const imageData = ctx.getImageData(0, 0, 24, 24);
        finish(extractVibrantColorFromPixels(imageData.data, seed));
      } catch {
        // SecurityError on CORS-restricted hosts -> clean deterministic vibrant fallback
        finish(fallback);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeoutId);
      finish(fallback);
    };

    img.src = track.coverUrl!;
  });

  inflightExtraction.set(key, promise);
  return promise;
}

export interface AdaptiveTrackColor {
  rgb: [number, number, number];
  hex: string;
  /** ~40% opacity top gradient stop */
  topGlow: string;
  /** ~18% opacity mid transition stop */
  midGlow: string;
  /** ~22% opacity subtle mini-player / drawer tint */
  tintBg: string;
  /** ~34% opacity luminous border highlight */
  tintBorder: string;
  isFallback: boolean;
}

const CURATED_FALLBACK_COLORS: Array<[number, number, number]> = [
  [62, 82, 184], // Deep Indigo
  [154, 46, 78], // Velvet Crimson
  [24, 122, 104], // Emerald Teal
  [162, 84, 32], // Warm Terracotta
  [104, 58, 174], // Nocturnal Violet
  [26, 106, 158], // Sapphire Blue
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return { h: (h / 6) * 360, s, l };
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s === 0) {
    const val = Math.round(clamp(l, 0, 1) * 255);
    return [val, val, val];
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(clamp(hue2rgb(p, q, hn + 1 / 3), 0, 1) * 255),
    Math.round(clamp(hue2rgb(p, q, hn), 0, 1) * 255),
    Math.round(clamp(hue2rgb(p, q, hn - 1 / 3), 0, 1) * 255),
  ];
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function relativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastWithWhite(rgb: [number, number, number]): number {
  const lum = relativeLuminance(rgb);
  return 1.05 / (lum + 0.05);
}

/**
 * Ensures the color stays vibrant (never gray or near-black) and automatically darkens
 * overly bright/pastel colors so crisp white text keeps >= 4.5:1 contrast.
 */
export function ensureVibrantReadableColor(rawRgb: [number, number, number]): [number, number, number] {
  let { h, s, l } = rgbToHsl(rawRgb[0], rawRgb[1], rawRgb[2]);

  // Boost dull hues gently so glow reads richly rather than muddy gray
  s = clamp(s < 0.45 ? Math.max(s * 1.45, 0.48) : s, 0.42, 0.88);
  // Lift near-black colors and cap bright colors before WCAG contrast refinement
  l = clamp(l, 0.26, 0.48);

  let rgb = hslToRgb(h, s, l);
  let guard = 0;
  while (contrastWithWhite(rgb) < 4.6 && l > 0.18 && guard < 16) {
    l = Math.max(0.18, l - 0.025);
    rgb = hslToRgb(h, s, l);
    guard += 1;
  }
  return rgb;
}

export function formatAdaptiveTrackColor(
  rawRgb: [number, number, number],
  isFallback = false
): AdaptiveTrackColor {
  const rgb = ensureVibrantReadableColor(rawRgb);
  const [r, g, b] = rgb;
  return {
    rgb,
    hex: rgbToHex(rgb),
    topGlow: `rgba(${r}, ${g}, ${b}, 0.42)`,
    midGlow: `rgba(${r}, ${g}, ${b}, 0.16)`,
    tintBg: `rgba(${r}, ${g}, ${b}, 0.22)`,
    tintBorder: `rgba(${r}, ${g}, ${b}, 0.34)`,
    isFallback,
  };
}

export function pickFallbackVibrantColor(seed = 'aurix-track'): AdaptiveTrackColor {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = Math.abs(hash) % CURATED_FALLBACK_COLORS.length;
  return formatAdaptiveTrackColor(CURATED_FALLBACK_COLORS[idx], true);
}

/**
 * Extracts the most vibrant dominant color from raw RGBA pixel buffer (e.g. a 24x24 canvas sample).
 * Ignores grays, near-black shadows, and blown-out highlights; falls back deterministically
 * if the image is monochrome/empty.
 */
export function extractVibrantColorFromPixels(
  pixels: Uint8ClampedArray,
  seed = 'aurix-track'
): AdaptiveTrackColor {
  const BINS = 24;
  const binWeights = new Float64Array(BINS);
  const binR = new Float64Array(BINS);
  const binG = new Float64Array(BINS);
  const binB = new Float64Array(BINS);

  let totalVibrantPixels = 0;

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 128) continue;

    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const { h, s, l } = rgbToHsl(r, g, b);

    // Filter out grays, near-black, and near-white highlights
    if (s < 0.15 || l < 0.08 || l > 0.92) continue;

    const midtoneAffinity = 1 - Math.abs(l - 0.52) * 1.1;
    const weight = (0.25 + s * 1.6) * Math.max(0.2, midtoneAffinity);
    const bin = Math.floor((h / 360) * BINS) % BINS;

    binWeights[bin] += weight;
    binR[bin] += r * weight;
    binG[bin] += g * weight;
    binB[bin] += b * weight;
    totalVibrantPixels += 1;
  }

  if (totalVibrantPixels === 0) {
    return pickFallbackVibrantColor(seed);
  }

  let bestBin = 0;
  let bestWeight = -1;
  for (let b = 0; b < BINS; b += 1) {
    if (binWeights[b] > bestWeight) {
      bestWeight = binWeights[b];
      bestBin = b;
    }
  }

  if (bestWeight <= 0) {
    return pickFallbackVibrantColor(seed);
  }

  const avgRgb: [number, number, number] = [
    Math.round(binR[bestBin] / bestWeight),
    Math.round(binG[bestBin] / bestWeight),
    Math.round(binB[bestBin] / bestWeight),
  ];

  return formatAdaptiveTrackColor(avgRgb, false);
}

export function getTrackColorCacheKey(trackId: string, coverUrl?: string): string {
  return `${trackId}::${coverUrl || ''}`;
}

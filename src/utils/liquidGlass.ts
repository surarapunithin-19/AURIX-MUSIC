import { contrastWithWhite, hslToRgb, relativeLuminance, rgbToHsl } from './artworkColor';

/**
 * Shared Liquid Glass Optical Tokens (iOS 26 inspired).
 * Reused across Song Options Menu, Share Song Sheet, Share Lyrics Picker, Credits, and Sleep Timer.
 */
export const LIQUID_GLASS_TOKENS = {
  baseBg: 'rgba(255, 255, 255, 0.08)',
  accentHex: '#ffb347',
  border: 'rgba(255, 255, 255, 0.22)',
  innerTopHighlight: 'inset 0 1px 0 rgba(255, 255, 255, 0.35)',
  pressPillBg: 'rgba(255, 255, 255, 0.12)',
  backdropFilter: 'blur(36px) saturate(1.8) brightness(1.05)',
  solidFallbackBg: 'rgba(28, 28, 30, 0.94)',
  topRadiusPx: 28,
  textShadow: '0 1px 2px rgba(0, 0, 0, 0.38)',
} as const;

export interface LiquidGlassSurfaceStyle {
  tintRgb: [number, number, number];
  tintRgba: string;
  scrimAlpha: number;
  backgroundStyle: string;
  wasDarkened: boolean;
  estimatedContrast: number;
}

/**
 * Computes an album-tinted translucent glass background that preserves transparency
 * (rgba(255,255,255,0.08) + dominant album color at ~18% opacity) while automatically
 * darkening bright/pastel album hues so white foreground text maintains >= 4.5:1 contrast.
 */
export function computeLiquidGlassTint(
  rawRgb: [number, number, number],
  options: { reduceEffects?: boolean } = {}
): LiquidGlassSurfaceStyle {
  if (options.reduceEffects) {
    return {
      tintRgb: [28, 28, 30],
      tintRgba: LIQUID_GLASS_TOKENS.solidFallbackBg,
      scrimAlpha: 0.94,
      backgroundStyle: LIQUID_GLASS_TOKENS.solidFallbackBg,
      wasDarkened: true,
      estimatedContrast: contrastWithWhite([28, 28, 30]),
    };
  }

  let [r, g, b] = rawRgb;
  const lum = relativeLuminance([r, g, b]);
  let wasDarkened = false;

  // Bright/pastel album art would wash out white text over translucent glass;
  // automatically darken the tint and raise the dark optical scrim slightly.
  let scrimAlpha = 0.28;
  if (lum > 0.22) {
    wasDarkened = true;
    const { h, s, l } = rgbToHsl(r, g, b);
    const targetL = Math.min(l, 0.26);
    const targetS = Math.min(Math.max(s, 0.38), 0.78);
    [r, g, b] = hslToRgb(h, targetS, targetL);
    scrimAlpha = lum > 0.45 ? 0.44 : 0.36;
  }

  // Blend the effective composite against a mid-bright blurred backdrop (160,160,160)
  // to verify contrast >= 4.5:1 for white text over the glass surface.
  const compositeChannel = (tintCh: number) => {
    const backdrop = 148;
    // Layer order: dark scrim -> 18% album tint -> 8% white glass veil
    const afterScrim = backdrop * (1 - scrimAlpha) + 14 * scrimAlpha;
    const afterTint = afterScrim * (1 - 0.18) + tintCh * 0.18;
    return Math.round(afterTint * (1 - 0.08) + 255 * 0.08);
  };

  let estRgb: [number, number, number] = [
    compositeChannel(r),
    compositeChannel(g),
    compositeChannel(b),
  ];
  let estContrast = contrastWithWhite(estRgb);

  while (estContrast < 4.55 && scrimAlpha < 0.64) {
    wasDarkened = true;
    scrimAlpha = Number((scrimAlpha + 0.04).toFixed(2));
    estRgb = [compositeChannel(r), compositeChannel(g), compositeChannel(b)];
    estContrast = contrastWithWhite(estRgb);
  }

  const tintRgba = `rgba(${r}, ${g}, ${b}, 0.18)`;
  const specularTop =
    'linear-gradient(180deg, rgba(255, 255, 255, 0.18) 0%, rgba(255, 255, 255, 0.03) 26%, rgba(255, 255, 255, 0) 64%)';
  const tintLayer = `linear-gradient(180deg, ${tintRgba} 0%, rgba(${r}, ${g}, ${b}, 0.14) 100%)`;
  const glassVeil = `linear-gradient(180deg, rgba(255, 255, 255, 0.08) 0%, rgba(18, 18, 22, ${scrimAlpha}) 100%)`;

  return {
    tintRgb: [r, g, b],
    tintRgba,
    scrimAlpha,
    backgroundStyle: `${specularTop}, ${tintLayer}, ${glassVeil}`,
    wasDarkened,
    estimatedContrast: Number(estContrast.toFixed(2)),
  };
}

/**
 * Triggers subtle mobile haptic tap if supported by the browser/device.
 */
export function triggerHapticTap(ms = 12): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported or blocked vibration API
  }
}

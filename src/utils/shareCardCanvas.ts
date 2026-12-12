import type { Track } from '../types/aurix';
import { cleanShareTitle } from './songTitleClean';
import { computeLiquidGlassTint } from './liquidGlass';

export type ShareCardFormat = 'sticker' | 'story';
export type ShareCardStyle = 'dark-glass' | 'light-glass' | 'minimal';

export interface ShareCardRenderOptions {
  track: Track;
  format: ShareCardFormat;
  style: ShareCardStyle;
  dominantRgb: [number, number, number];
  /** Optional selected lyric lines (1–5) for Share Lyrics mode */
  lyricLines?: string[];
  /** Optional already-loaded HTMLImageElement for album artwork */
  artworkImage?: HTMLImageElement | null;
  /** Readable short link printed under the AURIX wordmark (e.g. `aurix.app/s/Ab3xK9mQ`) */
  shortLinkLabel?: string | null;
}

export interface ShareFlowResult {
  method: 'web-share' | 'download' | 'cancelled' | 'error';
  message: string | null;
}

export const SHARE_GALLERY_FALLBACK_TIP = 'Open the app and add it from your gallery.';
export const SHARE_LINK_COPIED_TOAST = 'Link copied - paste it in your Snap or chat';
export const SNAPCHAT_LINK_HINT = 'Paste the link in your caption or a chat so friends can tap it.';

export const SHARE_CARD_STYLES: Array<{ id: ShareCardStyle; label: string }> = [
  { id: 'dark-glass', label: 'Dark glass' },
  { id: 'light-glass', label: 'Light glass' },
  { id: 'minimal', label: 'Minimal' },
];

export const STICKER_CARD_WIDTH = 720;
export const STICKER_TRANSPARENT_MARGIN = 24;
export const STICKER_CORNER_RADIUS = 28;
export const STICKER_PIXEL_RATIO = 2;
export const STORY_EXPORT_WIDTH = 1080;
export const STORY_EXPORT_HEIGHT = 1920;
export const STORY_JPEG_QUALITY = 0.92;

export function buildImageProxyUrl(rawArtworkUrl?: string): string | null {
  const url = String(rawArtworkUrl || '').trim();
  if (!url) return null;
  if (url.startsWith('/') || url.startsWith('data:image/')) return url;
  if (!/^https:\/\//i.test(url)) return null;
  return `/api/image-proxy?url=${encodeURIComponent(url)}`;
}

export function loadProxiedArtworkImage(rawArtworkUrl?: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  const proxied = buildImageProxyUrl(rawArtworkUrl);
  if (!proxied) return Promise.resolve(null);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), 5500);
    img.onload = () => {
      window.clearTimeout(timer);
      finish(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    img.src = proxied;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function wrapCanvasText(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  const truncateToFit = (str: string): string => {
    if (ctx.measureText(str).width <= maxWidth) return str;
    let trimmed = str;
    while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
      trimmed = trimmed.slice(0, -1).trimEnd();
    }
    return `${trimmed}…`;
  };

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(truncateToFit(current));
      current = words[i];
      if (lines.length >= maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        lines.push(truncateToFit(rest));
        return lines;
      }
    }
  }

  lines.push(truncateToFit(current));
  return lines.slice(0, maxLines);
}

/**
 * Shrinks long song titles progressively so they stay clean inside max 2 lines with ellipsis,
 * never overflowing the card width or colliding with the artist/footer area.
 */
export function fitTitleLines(
  ctx: CanvasRenderingContext2D,
  title: string,
  maxWidth: number,
  fontSizes: number[] = [38, 33, 29, 25]
): { fontSize: number; lineHeight: number; lines: string[] } {
  const fontFamily = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  for (let idx = 0; idx < fontSizes.length; idx += 1) {
    const size = fontSizes[idx];
    ctx.font = `700 ${size}px ${fontFamily}`;
    const lines = wrapCanvasText(ctx, title, maxWidth, 2);
    const endsWithEllipsis = lines.length > 0 && lines[lines.length - 1].endsWith('…');
    if (!endsWithEllipsis || idx === fontSizes.length - 1) {
      return {
        fontSize: size,
        lineHeight: Math.round(size * 1.22),
        lines,
      };
    }
  }
  const fallbackSize = fontSizes[fontSizes.length - 1] ?? 26;
  ctx.font = `700 ${fallbackSize}px ${fontFamily}`;
  return {
    fontSize: fallbackSize,
    lineHeight: Math.round(fallbackSize * 1.22),
    lines: wrapCanvasText(ctx, title, maxWidth, 2),
  };
}

function drawAurixWordmark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  scale = 1
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Geometric AURIX 'A' emblem
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(14, 2);
  ctx.lineTo(4, 24);
  ctx.lineTo(8.5, 24);
  ctx.lineTo(14, 12);
  ctx.lineTo(19.5, 24);
  ctx.lineTo(24, 24);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.moveTo(10.5, 18.5);
  ctx.lineTo(17.5, 18.5);
  ctx.lineTo(19, 22);
  ctx.lineTo(9, 22);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.94;
  ctx.font = '700 17px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText('A U R I X', 33, 14);
  ctx.restore();
}

/**
 * Draws the album art as a clean rounded square with NO border box around it.
 */
function drawCoverOrFallback(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  x: number,
  y: number,
  size: number,
  radius: number,
  rgb: [number, number, number],
  title: string
): void {
  ctx.save();
  drawRoundedRectPath(ctx, x, y, size, size, radius);
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    // Center-crop square so 16:9 YouTube thumbnails fill cleanly with zero black bars
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    const side = Math.min(srcW, srcH);
    const sx = (srcW - side) / 2;
    const sy = (srcH - side) / 2;
    ctx.drawImage(img, sx, sy, side, side, x, y, size, size);
  } else {
    const grad = ctx.createLinearGradient(x, y, x + size, y + size);
    grad.addColorStop(0, `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`);
    grad.addColorStop(1, '#141418');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, size, size);

    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = `700 ${Math.round(size * 0.24)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((title || 'A').slice(0, 1).toUpperCase(), x + size / 2, y + size / 2);
  }

  ctx.restore();
}

function getCardPalette(
  style: ShareCardStyle,
  tintRgb: [number, number, number],
  isSticker: boolean
) {
  const [r, g, b] = tintRgb;

  if (style === 'light-glass') {
    const lr = Math.min(255, Math.round(r * 0.35 + 175));
    const lg = Math.min(255, Math.round(g * 0.35 + 175));
    const lb = Math.min(255, Math.round(b * 0.35 + 180));
    return {
      baseFill: isSticker ? 'rgba(246, 246, 250, 0.72)' : 'rgba(248, 248, 252, 0.88)',
      tintGradTop: `rgba(${lr}, ${lg}, ${lb}, ${isSticker ? 0.38 : 0.44})`,
      tintGradBottom: `rgba(${Math.min(255, r + 140)}, ${Math.min(255, g + 140)}, ${Math.min(255, b + 145)}, ${isSticker ? 0.2 : 0.28})`,
      cardBorder: 'rgba(255, 255, 255, 0.58)',
      topHighlight: 'rgba(255, 255, 255, 0.85)',
      titleColor: '#121216',
      artistColor: 'rgba(24, 24, 30, 0.76)',
      brandColor: '#18181E',
      linkColor: 'rgba(24, 24, 30, 0.62)',
      lyricColor: '#141418',
    };
  }

  if (style === 'minimal') {
    return {
      baseFill: isSticker ? 'rgba(20, 20, 22, 0.62)' : 'rgba(20, 20, 24, 0.88)',
      tintGradTop: `rgba(${r}, ${g}, ${b}, ${isSticker ? 0.22 : 0.26})`,
      tintGradBottom: `rgba(${Math.round(r * 0.45)}, ${Math.round(g * 0.45)}, ${Math.round(b * 0.5)}, ${isSticker ? 0.08 : 0.12})`,
      cardBorder: 'rgba(255, 255, 255, 0.22)',
      topHighlight: 'rgba(255, 255, 255, 0.32)',
      titleColor: '#FFFFFF',
      artistColor: 'rgba(255, 255, 255, 0.74)',
      brandColor: 'rgba(255, 255, 255, 0.92)',
      linkColor: 'rgba(255, 255, 255, 0.62)',
      lyricColor: '#FFFFFF',
    };
  }

  // dark-glass (default): true translucent liquid glass (rgba(20,20,22,0.55) + album-color tint)
  return {
    baseFill: isSticker ? 'rgba(20, 20, 22, 0.55)' : 'rgba(20, 20, 22, 0.72)',
    tintGradTop: `rgba(${r}, ${g}, ${b}, ${isSticker ? 0.36 : 0.42})`,
    tintGradBottom: `rgba(${Math.round(r * 0.5)}, ${Math.round(g * 0.5)}, ${Math.round(b * 0.55)}, ${isSticker ? 0.14 : 0.2})`,
    cardBorder: 'rgba(255, 255, 255, 0.22)',
    topHighlight: 'rgba(255, 255, 255, 0.38)',
    titleColor: '#FFFFFF',
    artistColor: 'rgba(255, 255, 255, 0.78)',
    brandColor: '#FFB347',
    linkColor: 'rgba(255, 255, 255, 0.64)',
    lyricColor: '#FFFFFF',
  };
}

function drawStoryBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  img: HTMLImageElement | null | undefined,
  tintRgb: [number, number, number],
  style: ShareCardStyle
): void {
  const [r, g, b] = tintRgb;

  const baseGrad = ctx.createLinearGradient(0, 0, width, height);
  if (style === 'light-glass') {
    baseGrad.addColorStop(0, `rgb(${Math.min(245, r + 95)}, ${Math.min(245, g + 95)}, ${Math.min(245, b + 95)})`);
    baseGrad.addColorStop(0.5, `rgb(${Math.round(r * 0.65 + 45)}, ${Math.round(g * 0.65 + 45)}, ${Math.round(b * 0.65 + 50)})`);
    baseGrad.addColorStop(1, '#1A1A22');
  } else if (style === 'minimal') {
    baseGrad.addColorStop(0, `rgb(${Math.round(r * 0.42 + 12)}, ${Math.round(g * 0.42 + 12)}, ${Math.round(b * 0.42 + 16)})`);
    baseGrad.addColorStop(0.55, `rgb(${Math.round(r * 0.28 + 10)}, ${Math.round(g * 0.28 + 10)}, ${Math.round(b * 0.28 + 14)})`);
    baseGrad.addColorStop(1, '#0A0A0E');
  } else {
    baseGrad.addColorStop(0, `rgb(${Math.round(r * 0.92)}, ${Math.round(g * 0.92)}, ${Math.round(b * 0.92)})`);
    baseGrad.addColorStop(0.55, `rgb(${Math.round(r * 0.5)}, ${Math.round(g * 0.5)}, ${Math.round(b * 0.56)})`);
    baseGrad.addColorStop(1, '#09090D');
  }
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    ctx.save();
    ctx.globalAlpha = style === 'minimal' ? 0.3 : 0.48;
    if ('filter' in ctx) {
      ctx.filter = 'blur(56px) saturate(1.5)';
    }
    const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight) * 1.18;
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
    ctx.restore();
  }

  const vignette = ctx.createRadialGradient(
    width * 0.5,
    height * 0.46,
    width * 0.14,
    width * 0.5,
    height * 0.5,
    height * 0.68
  );
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0.04)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.54)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

function drawGlassCardFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  palette: ReturnType<typeof getCardPalette>,
  isSticker: boolean
): void {
  // Base rounded card fill — NO dark drop-shadow halo in transparent sticker export!
  ctx.save();
  if (!isSticker) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.44)';
    ctx.shadowBlur = 44;
    ctx.shadowOffsetY = 22;
  }
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = palette.baseFill;
  ctx.fill();
  ctx.restore();

  // Album-color translucent liquid-glass tint + soft specular top highlight clipped strictly inside rounded card
  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.clip();

  const tintGrad = ctx.createLinearGradient(x, y, x + w * 0.35, y + h);
  tintGrad.addColorStop(0, palette.tintGradTop);
  tintGrad.addColorStop(1, palette.tintGradBottom);
  ctx.fillStyle = tintGrad;
  ctx.fillRect(x, y, w, h);

  const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.26);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h * 0.26);
  ctx.restore();

  // Crisp 1px logical outer glass border (white at ~22% opacity) + top inner highlight
  ctx.save();
  drawRoundedRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x + r, y + 1.5);
  ctx.lineTo(x + w - r, y + 1.5);
  ctx.strokeStyle = palette.topHighlight;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function fitShortLinkText(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  linkText: string,
  maxWidth: number
): string {
  if (ctx.measureText(linkText).width <= maxWidth) return linkText;
  const slashIdx = linkText.lastIndexOf('/s/');
  if (slashIdx > 0) {
    const host = linkText.slice(0, slashIdx);
    const suffix = linkText.slice(slashIdx); // e.g. /s/Ab3xK9mQ
    let keep = Math.min(host.length, 24);
    while (keep > 4) {
      const candidate = `${host.slice(0, keep)}…${suffix}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        return candidate;
      }
      keep -= 1;
    }
    return `…${suffix}`;
  }
  return wrapCanvasText(ctx, linkText, maxWidth, 1)[0] || linkText;
}

function drawFooterBrandAndLink(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  maxWidth: number,
  palette: ReturnType<typeof getCardPalette>,
  shortLinkLabel?: string | null
): void {
  drawAurixWordmark(ctx, x, y, palette.brandColor, 1.05);

  const linkText = String(shortLinkLabel || '').trim();
  if (!linkText) return;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.linkColor;
  ctx.font = '500 19px "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  const fitted = fitShortLinkText(ctx, linkText, maxWidth);
  ctx.fillText(fitted, x + 2, y + 32);
  ctx.restore();
}

function drawSongCardContents(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  options: ShareCardRenderOptions,
  tintRgb: [number, number, number],
  palette: ReturnType<typeof getCardPalette>,
  isSticker: boolean
): void {
  const cleanTitle = cleanShareTitle(options.track.title, options.track.artistName);
  const artist = options.track.artistName || 'AURIX Artist';
  const pad = 40;
  const lyrics = (options.lyricLines ?? []).map((l) => l.trim()).filter(Boolean).slice(0, 5);
  const cardRadius = isSticker ? STICKER_CORNER_RADIUS : 36;

  drawGlassCardFrame(ctx, x, y, w, h, cardRadius, palette, isSticker);

  const footerTop = y + h - (options.shortLinkLabel ? 86 : 64);

  if (lyrics.length > 0) {
    const thumbSize = 84;
    drawCoverOrFallback(ctx, options.artworkImage, x + pad, y + pad, thumbSize, 18, tintRgb, cleanTitle);

    const textX = x + pad + thumbSize + 22;
    const textMaxW = w - pad * 2 - thumbSize - 22;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = palette.titleColor;
    ctx.font = '700 28px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    const titleLines = wrapCanvasText(ctx, cleanTitle, textMaxW, 1);
    ctx.fillText(titleLines[0] || cleanTitle, textX, y + pad + 10);

    ctx.fillStyle = palette.artistColor;
    ctx.font = '500 22px "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    const artistLines = wrapCanvasText(ctx, artist, textMaxW, 1);
    ctx.fillText(artistLines[0] || artist, textX, y + pad + 46);

    ctx.fillStyle = palette.cardBorder;
    ctx.fillRect(x + pad, y + pad + thumbSize + 24, w - pad * 2, 1);

    const lyricAreaTop = y + pad + thumbSize + 52;
    const lyricMaxW = w - pad * 2;
    const fontSize = lyrics.length <= 2 ? 40 : lyrics.length <= 3 ? 34 : 30;
    const lineHeight = Math.round(fontSize * 1.32);
    ctx.fillStyle = palette.lyricColor;
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;

    let cursorY = lyricAreaTop;
    const bottomLimit = footerTop - 22;
    for (const line of lyrics) {
      const wrapped = wrapCanvasText(ctx, line, lyricMaxW, 2);
      for (const wLine of wrapped) {
        if (cursorY + lineHeight > bottomLimit) break;
        ctx.fillText(wLine, x + pad, cursorY);
        cursorY += lineHeight;
      }
      cursorY += 10;
    }
    ctx.restore();

    drawFooterBrandAndLink(ctx, x + pad, footerTop, w - pad * 2, palette, options.shortLinkLabel);
    return;
  }

  // Standard Song Card: clean rounded square album cover (NO border box) -> auto-sized title (max 2 lines) -> artist -> AURIX + short link
  const coverSize = w - pad * 2;
  drawCoverOrFallback(
    ctx,
    options.artworkImage,
    x + pad,
    y + pad,
    coverSize,
    22,
    tintRgb,
    cleanTitle
  );

  const infoY = y + pad + coverSize + 30;
  const maxTextW = w - pad * 2;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.titleColor;
  const fittedTitle = fitTitleLines(ctx, cleanTitle, maxTextW, [38, 33, 29, 25]);
  fittedTitle.lines.forEach((line, idx) => {
    ctx.fillText(line, x + pad, infoY + idx * fittedTitle.lineHeight);
  });

  const artistY = infoY + fittedTitle.lines.length * fittedTitle.lineHeight + 8;
  ctx.fillStyle = palette.artistColor;
  ctx.font = '500 25px "DM Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  const artistLines = wrapCanvasText(ctx, artist, maxTextW, 1);
  ctx.fillText(artistLines[0] || artist, x + pad, artistY);
  ctx.restore();

  drawFooterBrandAndLink(ctx, x + pad, footerTop, w - pad * 2, palette, options.shortLinkLabel);
}

export function getShareCardDimensions(format: ShareCardFormat, hasLyrics: boolean): {
  width: number;
  height: number;
  logicalWidth: number;
  logicalHeight: number;
  pixelRatio: number;
} {
  if (format === 'story') {
    return {
      width: STORY_EXPORT_WIDTH,
      height: STORY_EXPORT_HEIGHT,
      logicalWidth: STORY_EXPORT_WIDTH,
      logicalHeight: STORY_EXPORT_HEIGHT,
      pixelRatio: 1,
    };
  }
  // Tight crop: 720px card + 24px transparent margin on all 4 sides, rendered at 2x pixel ratio (~1536px wide, 1440px card)
  const logicalWidth = STICKER_CARD_WIDTH + STICKER_TRANSPARENT_MARGIN * 2;
  const cardHeight = hasLyrics ? 780 : 972;
  const logicalHeight = cardHeight + STICKER_TRANSPARENT_MARGIN * 2;
  return {
    width: logicalWidth * STICKER_PIXEL_RATIO,
    height: logicalHeight * STICKER_PIXEL_RATIO,
    logicalWidth,
    logicalHeight,
    pixelRatio: STICKER_PIXEL_RATIO,
  };
}

/**
 * Renders either:
 * - A true transparent 2x PNG Sticker card (720px logical card + 24px transparent margin = 1536px wide, 28px radius, zero black fill, zero halo)
 * - Or a 1080x1920 Full Story card (blurred album backdrop, centered card, "Listen on AURIX" pill)
 */
export function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  options: ShareCardRenderOptions
): { width: number; height: number; logicalWidth: number; logicalHeight: number; pixelRatio: number } {
  const hasLyrics = Boolean(options.lyricLines && options.lyricLines.length > 0);
  const dims = getShareCardDimensions(options.format, hasLyrics);
  canvas.width = dims.width;
  canvas.height = dims.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return dims;

  // Always clear to fully transparent alpha=0 first; NEVER fill sticker canvas with black!
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, dims.width, dims.height);

  const glassTone = computeLiquidGlassTint(options.dominantRgb);
  const isSticker = options.format === 'sticker';
  const palette = getCardPalette(options.style, glassTone.tintRgb, isSticker);

  if (isSticker) {
    ctx.save();
    ctx.scale(dims.pixelRatio, dims.pixelRatio);
    drawSongCardContents(
      ctx,
      STICKER_TRANSPARENT_MARGIN,
      STICKER_TRANSPARENT_MARGIN,
      STICKER_CARD_WIDTH,
      dims.logicalHeight - STICKER_TRANSPARENT_MARGIN * 2,
      options,
      glassTone.tintRgb,
      palette,
      true
    );
    ctx.restore();
    return dims;
  }

  // Full Story (1080x1920 opaque JPEG export)
  drawStoryBackdrop(ctx, dims.width, dims.height, options.artworkImage, glassTone.tintRgb, options.style);

  const cardW = 740;
  const cardH = hasLyrics ? 840 : 1016;
  const cardX = Math.round((dims.width - cardW) / 2);
  const cardY = Math.round((dims.height - cardH) / 2 - 46);

  drawSongCardContents(ctx, cardX, cardY, cardW, cardH, options, glassTone.tintRgb, palette, false);

  // Small "Listen on AURIX" pill at the bottom
  const pillW = 368;
  const pillH = 74;
  const pillX = Math.round((dims.width - pillW) / 2);
  const pillY = dims.height - 196;

  ctx.save();
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 37);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 28px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Listen on AURIX', dims.width / 2, pillY + pillH / 2 + 1);
  ctx.restore();

  return dims;
}

export function getExportMimeType(format: ShareCardFormat): 'image/png' | 'image/jpeg' {
  return format === 'sticker' ? 'image/png' : 'image/jpeg';
}

export function getExportFileExtension(format: ShareCardFormat): 'png' | 'jpg' {
  return format === 'sticker' ? 'png' : 'jpg';
}

/**
 * Exports Sticker as lossless PNG with true alpha (`image/png`) and Story as JPEG quality 0.92 (`image/jpeg`).
 */
export function canvasToShareBlob(
  canvas: HTMLCanvasElement,
  format: ShareCardFormat
): Promise<Blob | null> {
  const mimeType = getExportMimeType(format);
  const quality = format === 'story' ? STORY_JPEG_QUALITY : undefined;
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Backwards-compatible PNG helper (always exports `image/png`).
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return canvasToShareBlob(canvas, 'sticker');
}

export interface ShareNavigatorLike {
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
}

/**
 * Shares a generated card (PNG for sticker, JPEG for story) alongside the short link via
 * `navigator.share({ files: [card], text: "Listen on AURIX 🎧 <link>", url: <link> })`,
 * silently ignoring cancellation (`AbortError`), and falling back to downloading the file
 * with the exact gallery tip when file sharing is unsupported.
 */
export async function shareOrDownloadCard(params: {
  blob: Blob;
  filename: string;
  mimeType?: 'image/png' | 'image/jpeg';
  title: string;
  text: string;
  url: string;
  navigatorLike?: ShareNavigatorLike;
  downloadFn?: (blob: Blob, filename: string) => void;
}): Promise<ShareFlowResult> {
  const nav = params.navigatorLike ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const resolvedMime =
    params.mimeType ||
    (params.filename.toLowerCase().endsWith('.jpg') || params.filename.toLowerCase().endsWith('.jpeg')
      ? 'image/jpeg'
      : 'image/png');

  const file =
    typeof File !== 'undefined'
      ? new File([params.blob], params.filename, { type: resolvedMime })
      : null;

  if (file && nav?.canShare && nav?.share) {
    let canShareFiles = false;
    try {
      canShareFiles = nav.canShare({ files: [file] });
    } catch {
      canShareFiles = false;
    }

    if (canShareFiles) {
      try {
        await nav.share({
          files: [file],
          title: params.title,
          text: params.text,
          url: params.url,
        });
        return { method: 'web-share', message: null };
      } catch (err) {
        if (err instanceof Error && (err.name === 'AbortError' || /abort|cancel/i.test(err.message))) {
          return { method: 'cancelled', message: null };
        }
      }
    }
  }

  const triggerDownload =
    params.downloadFn ??
    ((blob: Blob, filename: string) => {
      if (typeof document === 'undefined' || typeof URL === 'undefined') return;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    });

  try {
    triggerDownload(params.blob, params.filename);
    return {
      method: 'download',
      message: SHARE_GALLERY_FALLBACK_TIP,
    };
  } catch {
    return {
      method: 'error',
      message: 'Could not save the share card image right now.',
    };
  }
}

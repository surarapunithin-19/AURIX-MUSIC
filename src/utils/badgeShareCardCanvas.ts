import type { AchievementBadge } from '../types/aurix';
import {
  canvasToShareBlob,
  STICKER_CARD_WIDTH,
  STICKER_CORNER_RADIUS,
  STICKER_PIXEL_RATIO,
  STICKER_TRANSPARENT_MARGIN,
  STORY_EXPORT_HEIGHT,
  STORY_EXPORT_WIDTH,
  wrapCanvasText,
  type ShareCardFormat,
} from './shareCardCanvas';

export interface BadgeShareCardOptions {
  badge: AchievementBadge;
  displayName: string;
  streakDays: number;
  qualifiedPlays: number;
  format: ShareCardFormat;
}

function drawRoundedRect(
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

function drawBadgeGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: AchievementBadge['glyph'],
  cx: number,
  cy: number,
  accent: string
): void {
  ctx.save();
  ctx.strokeStyle = accent;
  ctx.fillStyle = accent;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (glyph === 'flame') {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 30);
    ctx.bezierCurveTo(cx + 22, cy - 10, cx + 24, cy + 20, cx, cy + 28);
    ctx.bezierCurveTo(cx - 24, cy + 20, cx - 22, cy - 10, cx, cy - 30);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + 10, 8, 0, Math.PI * 2);
    ctx.fill();
  } else if (glyph === 'moon') {
    ctx.beginPath();
    ctx.arc(cx - 2, cy, 24, 0.4, Math.PI * 1.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 16, cy - 14, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (glyph === 'compass') {
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx + 10, cy - 10);
    ctx.lineTo(cx + 2, cy + 4);
    ctx.lineTo(cx - 10, cy + 10);
    ctx.lineTo(cx - 2, cy - 4);
    ctx.closePath();
    ctx.fill();
  } else if (glyph === 'users' || glyph === 'jam') {
    ctx.beginPath();
    ctx.arc(cx - 8, cy - 6, 10, 0, Math.PI * 2);
    ctx.arc(cx + 12, cy - 4, 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - 8, cy + 22, 16, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  } else {
    // disc
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBadgeCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  options: BadgeShareCardOptions,
  isSticker: boolean
): void {
  const radius = isSticker ? STICKER_CORNER_RADIUS : 36;
  const pad = 42;
  const accent = options.badge.accentColor || '#FFB347';

  ctx.save();
  if (!isSticker) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 44;
    ctx.shadowOffsetY = 20;
  }
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = isSticker ? 'rgba(18, 18, 22, 0.72)' : 'rgba(18, 18, 22, 0.84)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, 'rgba(255, 179, 71, 0.24)');
  grad.addColorStop(0.55, 'rgba(139, 92, 246, 0.16)');
  grad.addColorStop(1, 'rgba(16, 16, 22, 0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  const innerW = w - pad * 2;
  let cy = y + pad;

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.font = '700 13px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillStyle = accent;
  ctx.textAlign = 'left';
  ctx.fillText('AURIX ACHIEVEMENT', x + pad, cy);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.fillText(options.badge.unlocked ? 'UNLOCKED' : 'IN PROGRESS', x + w - pad, cy);
  cy += 52;

  // Emblem medallion
  const medSize = 112;
  const medX = x + Math.round((w - medSize) / 2);
  drawRoundedRect(ctx, medX, cy, medSize, medSize, 28);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();
  drawBadgeGlyph(ctx, options.badge.glyph, medX + medSize / 2, cy + medSize / 2, accent);
  cy += medSize + 28;

  // Badge title
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 34px "Plus Jakarta Sans", -apple-system, sans-serif';
  const titleLines = wrapCanvasText(ctx, options.badge.title, innerW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, x + w / 2, cy);
    cy += 42;
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.font = '500 18px "DM Sans", -apple-system, sans-serif';
  const descLines = wrapCanvasText(ctx, options.badge.description, innerW, 2);
  cy += 6;
  for (const line of descLines) {
    ctx.fillText(line, x + w / 2, cy);
    cy += 26;
  }
  cy += 24;

  // Two mini stats tiles
  const tileW = Math.floor((innerW - 14) / 2);
  const tileH = 88;
  drawRoundedRect(ctx, x + pad, cy, tileW, tileH, 20);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.font = '600 12px "DM Sans", -apple-system, sans-serif';
  ctx.fillText('STREAK', x + pad + 18, cy + 16);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(`${options.streakDays}d`, x + pad + 18, cy + 40);

  const rx = x + pad + tileW + 14;
  drawRoundedRect(ctx, rx, cy, tileW, tileH, 20);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.font = '600 12px "DM Sans", -apple-system, sans-serif';
  ctx.fillText('PLAYS', rx + 18, cy + 16);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText(`${options.qualifiedPlays}`, rx + 18, cy + 40);

  // Footer
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFB347';
  ctx.font = '700 16px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText('AURIX', x + pad, y + h - pad - 18);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.font = '500 15px "DM Sans", -apple-system, sans-serif';
  ctx.fillText(options.displayName, x + w - pad, y + h - pad - 17);
  ctx.restore();
}

export async function renderBadgeShareCardBlob(options: BadgeShareCardOptions): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('Badge share cards can only be rendered in a browser.');
  }
  const isSticker = options.format === 'sticker';
  const cardW = isSticker ? STICKER_CARD_WIDTH : 880;
  const cardH = 560;
  const width = isSticker ? cardW + STICKER_TRANSPARENT_MARGIN * 2 : STORY_EXPORT_WIDTH;
  const height = isSticker ? cardH + STICKER_TRANSPARENT_MARGIN * 2 : STORY_EXPORT_HEIGHT;
  const scale = isSticker ? STICKER_PIXEL_RATIO : 1;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to initialize canvas.');
  ctx.scale(scale, scale);

  if (!isSticker) {
    ctx.fillStyle = '#08080A';
    ctx.fillRect(0, 0, width, height);
    const glow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.4,
      20,
      width * 0.5,
      height * 0.4,
      width * 0.72
    );
    glow.addColorStop(0, 'rgba(255, 179, 71, 0.34)');
    glow.addColorStop(0.55, 'rgba(139, 92, 246, 0.18)');
    glow.addColorStop(1, 'rgba(8, 8, 10, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  const cardX = isSticker ? STICKER_TRANSPARENT_MARGIN : Math.round((width - cardW) / 2);
  const cardY = isSticker ? STICKER_TRANSPARENT_MARGIN : Math.round((height - cardH) / 2);
  drawBadgeCard(ctx, cardX, cardY, cardW, cardH, options, isSticker);
  const blob = await canvasToShareBlob(canvas, options.format);
  if (!blob) throw new Error('Unable to export badge image.');
  return blob;
}

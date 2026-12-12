import type { ListeningStatsSummary, StatsTimeframe } from './listeningStats';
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

export interface StatsShareCardOptions {
  stats: ListeningStatsSummary;
  displayName: string;
  username?: string;
  format: ShareCardFormat;
}

const TIMEFRAME_LABELS: Record<StatsTimeframe, string> = {
  week: 'THIS WEEK',
  month: 'THIS MONTH',
  all: 'ALL TIME',
};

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

function drawAurixBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale = 1
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.fillStyle = '#FFB347';
  ctx.beginPath();
  ctx.moveTo(14, 2);
  ctx.lineTo(4, 24);
  ctx.lineTo(8.5, 24);
  ctx.lineTo(14, 12);
  ctx.lineTo(19.5, 24);
  ctx.lineTo(24, 24);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(10.5, 18.5);
  ctx.lineTo(17.5, 18.5);
  ctx.lineTo(19, 22);
  ctx.lineTo(9, 22);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.96;
  ctx.font = '700 17px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('A U R I X', 33, 14);
  ctx.restore();
}

function drawStatsCardContents(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  options: StatsShareCardOptions,
  isSticker: boolean
): void {
  const radius = isSticker ? STICKER_CORNER_RADIUS : 36;
  const pad = 42;

  // Base rounded liquid-glass card (NO outer shadow halo on transparent sticker export)
  ctx.save();
  if (!isSticker) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 46;
    ctx.shadowOffsetY = 22;
  }
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = isSticker ? 'rgba(18, 18, 22, 0.62)' : 'rgba(18, 18, 22, 0.78)';
  ctx.fill();
  ctx.restore();

  // Warm amber-violet liquid-glass tint strictly clipped inside the rounded card
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const tintGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  tintGrad.addColorStop(0, 'rgba(255, 179, 71, 0.24)');
  tintGrad.addColorStop(0.5, 'rgba(139, 92, 246, 0.16)');
  tintGrad.addColorStop(1, 'rgba(20, 20, 26, 0.18)');
  ctx.fillStyle = tintGrad;
  ctx.fillRect(x, y, w, h);

  const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.24);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h * 0.24);
  ctx.restore();

  // Crisp 1px outer glass border + inner top specular highlight
  ctx.save();
  drawRoundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x + radius, y + 1.5);
  ctx.lineTo(x + w - radius, y + 1.5);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  const innerW = w - pad * 2;
  let cursorY = y + pad;

  // Header row: Timeframe badge + WRAPPED subtitle
  ctx.save();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  const tfLabel = TIMEFRAME_LABELS[options.stats.timeframe] || 'THIS WEEK';
  ctx.font = '700 14px "Plus Jakarta Sans", -apple-system, sans-serif';
  const badgeW = Math.ceil(ctx.measureText(tfLabel).width) + 28;
  drawRoundedRect(ctx, x + pad, cursorY, badgeW, 30, 15);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#FFB347';
  ctx.fillText(tfLabel, x + pad + 14, cursorY + 8);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.font = '600 15px "DM Sans", -apple-system, sans-serif';
  ctx.fillText('AURIX WRAPPED', x + w - pad, cursorY + 7);
  cursorY += 48;

  // User Display Name
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 34px "Plus Jakarta Sans", -apple-system, sans-serif';
  const nameLine = wrapCanvasText(ctx, `${options.displayName}'s Listening`, innerW, 1)[0] || 'My Listening';
  ctx.fillText(nameLine, x + pad, cursorY);
  cursorY += 54;

  // Two glass stat tiles: Total Minutes + Listening Streak
  const tileGap = 16;
  const tileW = Math.floor((innerW - tileGap) / 2);
  const tileH = 112;

  const drawStatTile = (tx: number, label: string, value: string, sub: string) => {
    drawRoundedRect(ctx, tx, cursorY, tileW, tileH, 22);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.64)';
    ctx.font = '600 14px "DM Sans", -apple-system, sans-serif';
    ctx.fillText(label, tx + 20, cursorY + 18);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 36px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.fillText(value, tx + 20, cursorY + 42);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.font = '500 13px "DM Sans", -apple-system, sans-serif';
    ctx.fillText(sub, tx + 20, cursorY + 86);
  };

  drawStatTile(
    x + pad,
    'MINUTES LISTENED',
    `${options.stats.totalMinutes.toLocaleString()}`,
    `${options.stats.totalPlays} counted ${options.stats.totalPlays === 1 ? 'play' : 'plays'}`
  );
  drawStatTile(
    x + pad + tileW + tileGap,
    'LISTENING STREAK',
    `${options.stats.streakDays}d`,
    `Best streak: ${options.stats.longestStreakDays} ${options.stats.longestStreakDays === 1 ? 'day' : 'days'}`
  );
  cursorY += tileH + 34;

  // Top Songs section
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.font = '700 14px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText('TOP SONGS', x + pad, cursorY);
  cursorY += 28;

  const songs = options.stats.topSongs.slice(0, 3);
  if (songs.length === 0) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = '500 20px "DM Sans", -apple-system, sans-serif';
    ctx.fillText('Play a few songs to unlock your top tracks.', x + pad, cursorY);
    cursorY += 48;
  } else {
    songs.forEach((song, idx) => {
      drawRoundedRect(ctx, x + pad, cursorY, innerW, 64, 18);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fill();

      ctx.fillStyle = '#FFB347';
      ctx.font = '700 22px "Plus Jakarta Sans", -apple-system, sans-serif';
      ctx.fillText(`${idx + 1}`, x + pad + 18, cursorY + 19);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 20px "Plus Jakarta Sans", -apple-system, sans-serif';
      const songTitle = wrapCanvasText(ctx, song.title, innerW - 140, 1)[0] || song.title;
      ctx.fillText(songTitle, x + pad + 52, cursorY + 12);

      ctx.fillStyle = 'rgba(255, 255, 255, 0.66)';
      ctx.font = '500 15px "DM Sans", -apple-system, sans-serif';
      const artistStr = wrapCanvasText(ctx, song.artistName, innerW - 140, 1)[0] || song.artistName;
      ctx.fillText(artistStr, x + pad + 52, cursorY + 38);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.font = '600 15px "DM Sans", -apple-system, sans-serif';
      ctx.fillText(`${song.playCount}x`, x + w - pad - 18, cursorY + 24);
      ctx.textAlign = 'left';

      cursorY += 74;
    });
  }

  cursorY += 12;

  // Top Artists section
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.font = '700 14px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.fillText('TOP ARTISTS', x + pad, cursorY);
  cursorY += 28;

  const artists = options.stats.topArtists.slice(0, 3);
  if (artists.length === 0) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = '500 18px "DM Sans", -apple-system, sans-serif';
    ctx.fillText('Your top artists will appear here.', x + pad, cursorY);
  } else {
    let chipX = x + pad;
    let chipY = cursorY;
    for (let i = 0; i < artists.length; i += 1) {
      const a = artists[i];
      const text = `${i + 1}. ${a.artistName}`;
      ctx.font = '600 17px "DM Sans", -apple-system, sans-serif';
      const chipW = Math.min(innerW, Math.ceil(ctx.measureText(text).width) + 32);
      if (chipX + chipW > x + w - pad) {
        chipX = x + pad;
        chipY += 46;
      }
      drawRoundedRect(ctx, chipX, chipY, chipW, 38, 19);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(wrapCanvasText(ctx, text, chipW - 24, 1)[0] || text, chipX + 16, chipY + 10);
      chipX += chipW + 10;
    }
  }

  ctx.restore();

  // Footer: AURIX wordmark
  drawAurixBrandMark(ctx, x + pad, y + h - 66, 1.05);
  if (options.username) {
    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.font = '500 17px "DM Sans", -apple-system, sans-serif';
    ctx.fillText(`@${options.username}`, x + w - pad, y + h - 52);
    ctx.restore();
  }
}

export function getStatsCardDimensions(format: ShareCardFormat): {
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
  const logicalWidth = STICKER_CARD_WIDTH + STICKER_TRANSPARENT_MARGIN * 2;
  const cardHeight = 820;
  const logicalHeight = cardHeight + STICKER_TRANSPARENT_MARGIN * 2;
  return {
    width: logicalWidth * STICKER_PIXEL_RATIO,
    height: logicalHeight * STICKER_PIXEL_RATIO,
    logicalWidth,
    logicalHeight,
    pixelRatio: STICKER_PIXEL_RATIO,
  };
}

export function renderStatsShareCardToCanvas(
  canvas: HTMLCanvasElement,
  options: StatsShareCardOptions
): ReturnType<typeof getStatsCardDimensions> {
  const dims = getStatsCardDimensions(options.format);
  canvas.width = dims.width;
  canvas.height = dims.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return dims;

  // Clear to alpha = 0 first; never fill transparent sticker background
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, dims.width, dims.height);

  if (options.format === 'sticker') {
    ctx.save();
    ctx.scale(dims.pixelRatio, dims.pixelRatio);
    drawStatsCardContents(
      ctx,
      STICKER_TRANSPARENT_MARGIN,
      STICKER_TRANSPARENT_MARGIN,
      STICKER_CARD_WIDTH,
      dims.logicalHeight - STICKER_TRANSPARENT_MARGIN * 2,
      options,
      true
    );
    ctx.restore();
    return dims;
  }

  // Story 1080x1920 rich dark obsidian + liquid amber-violet ambient backdrop
  const bg = ctx.createLinearGradient(0, 0, dims.width, dims.height);
  bg.addColorStop(0, '#1B1424');
  bg.addColorStop(0.48, '#101016');
  bg.addColorStop(1, '#08080C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, dims.width, dims.height);

  // Subtle radial glass glow orbs
  const orb1 = ctx.createRadialGradient(260, 420, 40, 260, 420, 480);
  orb1.addColorStop(0, 'rgba(255, 179, 71, 0.26)');
  orb1.addColorStop(1, 'rgba(255, 179, 71, 0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, dims.width, dims.height);

  const orb2 = ctx.createRadialGradient(840, 1460, 40, 840, 1460, 520);
  orb2.addColorStop(0, 'rgba(139, 92, 246, 0.24)');
  orb2.addColorStop(1, 'rgba(139, 92, 246, 0)');
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, dims.width, dims.height);

  const cardW = 760;
  const cardH = 860;
  const cardX = Math.round((dims.width - cardW) / 2);
  const cardY = Math.round((dims.height - cardH) / 2 - 40);
  drawStatsCardContents(ctx, cardX, cardY, cardW, cardH, options, false);

  // Bottom pill
  const pillW = 368;
  const pillH = 74;
  const pillX = Math.round((dims.width - pillW) / 2);
  const pillY = dims.height - 200;
  ctx.save();
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 37);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 26px "Plus Jakarta Sans", -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Listen on AURIX', dims.width / 2, pillY + pillH / 2 + 1);
  ctx.restore();

  return dims;
}

export function exportStatsShareCardBlob(
  canvas: HTMLCanvasElement,
  format: ShareCardFormat
): Promise<Blob | null> {
  return canvasToShareBlob(canvas, format);
}

export const MAX_CLIENT_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
export const TARGET_AVATAR_DIMENSION = 256;
export const ALLOWED_CLIENT_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export interface AvatarFileCheckResult {
  ok: boolean;
  error?: string;
}

export function validateAvatarFileClient(file: {
  size: number;
  type?: string;
  name?: string;
}): AvatarFileCheckResult {
  if (file.size > MAX_CLIENT_AVATAR_BYTES) {
    return { ok: false, error: 'Photo is too big, try another one' };
  }
  const mime = (file.type || '').toLowerCase().trim();
  const name = (file.name || '').toLowerCase().trim();
  if (mime === 'image/svg+xml' || name.endsWith('.svg')) {
    return { ok: false, error: 'Please choose a JPEG, PNG, or WebP photo.' };
  }
  if (mime && !ALLOWED_CLIENT_IMAGE_MIME.has(mime)) {
    return { ok: false, error: 'Please choose a JPEG, PNG, or WebP photo.' };
  }
  return { ok: true };
}

export interface AvatarCropMathInput {
  imageWidth: number;
  imageHeight: number;
  viewportSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
  outputSize?: number;
}

export interface AvatarCropRect {
  sx: number;
  sy: number;
  sSize: number;
  dx: number;
  dy: number;
  dSize: number;
  clampedOffsetX: number;
  clampedOffsetY: number;
}

/**
 * Computes clamped pan offsets and exact source rectangle in natural image pixels
 * for rendering a square 256x256 cropped avatar canvas (matching CSS circular crop preview).
 */
export function computeAvatarCropRect(input: AvatarCropMathInput): AvatarCropRect {
  const {
    imageWidth,
    imageHeight,
    viewportSize,
    zoom,
    offsetX,
    offsetY,
    outputSize = TARGET_AVATAR_DIMENSION,
  } = input;

  const safeW = Math.max(1, imageWidth);
  const safeH = Math.max(1, imageHeight);
  const safeViewport = Math.max(1, viewportSize);
  const safeZoom = Math.max(1, Math.min(4, zoom));

  const coverScale = Math.max(safeViewport / safeW, safeViewport / safeH);
  const effectiveScale = coverScale * safeZoom;

  const renderedW = safeW * effectiveScale;
  const renderedH = safeH * effectiveScale;

  const maxOffsetX = Math.max(0, (renderedW - safeViewport) / 2);
  const maxOffsetY = Math.max(0, (renderedH - safeViewport) / 2);

  const clampedOffsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, offsetX));
  const clampedOffsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, offsetY));

  const imageLeft = (safeViewport - renderedW) / 2 + clampedOffsetX;
  const imageTop = (safeViewport - renderedH) / 2 + clampedOffsetY;

  const sxRaw = (0 - imageLeft) / effectiveScale;
  const syRaw = (0 - imageTop) / effectiveScale;
  const sSize = safeViewport / effectiveScale;

  const sx = Math.max(0, Math.min(safeW - sSize, sxRaw));
  const sy = Math.max(0, Math.min(safeH - sSize, syRaw));

  return {
    sx,
    sy,
    sSize,
    dx: 0,
    dy: 0,
    dSize: outputSize,
    clampedOffsetX,
    clampedOffsetY,
  };
}


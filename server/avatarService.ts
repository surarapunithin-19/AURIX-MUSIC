import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import {
  formatBuiltInAvatarUrl,
  isValidBuiltInAvatarId,
} from '../src/data/builtInAvatars.ts';

export const MAX_SERVER_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
export const AVATAR_OUTPUT_PX = 256;
export const AVATAR_WEBP_QUALITY = 85;
export const AVATAR_UPLOAD_LIMIT_PER_HOUR = 10;
export const AVATAR_UPLOAD_WINDOW_MS = 60 * 60 * 1000;
export const SUPABASE_AVATARS_BUCKET = 'avatars';
export const SIGNED_AVATAR_URL_TTL_SECONDS = 3600; // 1 hour short-lived signed URL

export type DetectedImageFormat = 'jpeg' | 'png' | 'webp';

const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

export function isSafeAvatarUserId(userId: string): boolean {
  return SAFE_USER_ID_RE.test(userId);
}

/**
 * Inspects file header magic bytes strictly — never trusts MIME header or filename extension.
 * Explicitly rejects SVG, XML, HTML, executables, and unknown formats.
 */
export function detectImageMagicBytes(buffer: Buffer): {
  valid: boolean;
  format?: DetectedImageFormat;
  error?: string;
} {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return { valid: false, error: 'Unsupported or corrupted image file.' };
  }

  // Reject SVG / XML / HTML / script text upfront
  const headText = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').trimStart().toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.includes('<svg')
  ) {
    return { valid: false, error: 'SVG and markup files are not allowed. Upload a JPEG, PNG, or WebP photo.' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, format: 'jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, format: 'png' };
  }

  // WebP: "RIFF" <4 bytes> "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, format: 'webp' };
  }

  return {
    valid: false,
    error: 'Only JPEG, PNG, and WebP photos are supported.',
  };
}

/**
 * Validates size (<= 2 MB) + magic bytes, then decodes and re-encodes via Sharp
 * to a clean 256x256 WebP image (strips EXIF/GPS metadata and rejects corrupted payloads).
 */
export async function processUploadedAvatarBuffer(
  buffer: Buffer
): Promise<{ webpBuffer: Buffer; detectedFormat: DetectedImageFormat }> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AvatarValidationError(400, 'Please choose a photo to upload.');
  }
  if (buffer.length > MAX_SERVER_AVATAR_BYTES) {
    throw new AvatarValidationError(413, 'Photo is too big, try another one');
  }

  const magic = detectImageMagicBytes(buffer);
  if (!magic.valid || !magic.format) {
    throw new AvatarValidationError(400, magic.error || 'Only JPEG, PNG, and WebP photos are supported.');
  }

  try {
    const webpBuffer = await sharp(buffer, {
      limitInputPixels: 25_000_000,
      failOn: 'error',
    })
      .rotate()
      .resize(AVATAR_OUTPUT_PX, AVATAR_OUTPUT_PX, {
        fit: 'cover',
        position: 'centre',
      })
      .webp({ quality: AVATAR_WEBP_QUALITY })
      .toBuffer();

    return { webpBuffer, detectedFormat: magic.format };
  } catch {
    throw new AvatarValidationError(400, 'Could not read that image. Try another JPEG, PNG, or WebP photo.');
  }
}

export class AvatarValidationError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AvatarValidationError';
    this.status = status;
  }
}

/**
 * Enforces 10 uploads per hour per authenticated user.
 */
export class AvatarUploadRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxUploads: number;
  private readonly windowMs: number;

  constructor(
    maxUploads = AVATAR_UPLOAD_LIMIT_PER_HOUR,
    windowMs = AVATAR_UPLOAD_WINDOW_MS
  ) {
    this.maxUploads = maxUploads;
    this.windowMs = windowMs;
  }

  public checkAndConsume(userId: string, nowMs = Date.now()): {
    allowed: boolean;
    retryAfterSeconds: number;
    remaining: number;
  } {
    const recent = (this.buckets.get(userId) ?? []).filter((ts) => nowMs - ts < this.windowMs);
    if (recent.length >= this.maxUploads) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      this.buckets.set(userId, recent);
      return { allowed: false, retryAfterSeconds, remaining: 0 };
    }
    recent.push(nowMs);
    this.buckets.set(userId, recent);

    if (this.buckets.size > 5000) {
      for (const [key, list] of this.buckets.entries()) {
        if (list.length === 0 || nowMs - list[list.length - 1] >= this.windowMs) {
          this.buckets.delete(key);
        }
      }
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, this.maxUploads - recent.length),
    };
  }

  public clearForTest(): void {
    this.buckets.clear();
  }
}

// ---------------------------------------------------------------------------
// STORAGE LAYER (Private Supabase Storage Bucket OR Local .aurix-data/avatars)
// ---------------------------------------------------------------------------

let activeAvatarRoot = process.env.AURIX_DATA_DIR
  ? path.resolve(process.env.AURIX_DATA_DIR, 'avatars')
  : path.resolve('.aurix-data', 'avatars');

export function getActiveAvatarRoot(): string {
  return activeAvatarRoot;
}

export function resolveLocalAvatarFilePath(userId: string): string | null {
  if (!isSafeAvatarUserId(userId)) return null;
  const baseDir = path.resolve(activeAvatarRoot);
  const resolved = path.resolve(baseDir, userId, 'avatar.webp');
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function getSupabaseStorageCreds(): { baseUrl: string; serviceKey: string } | null {
  const baseUrl = process.env.SUPABASE_URL?.trim() || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!baseUrl || !serviceKey) return null;
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:') return null;
    return { baseUrl, serviceKey };
  } catch {
    return null;
  }
}

let bucketChecked = false;
const signedUrlCache = new Map<string, { url: string; expiresAtMs: number }>();

async function ensurePrivateSupabaseAvatarsBucket(
  baseUrl: string,
  serviceKey: string,
  fetchFn: typeof fetch
): Promise<void> {
  if (bucketChecked) return;
  try {
    const checkResp = await fetchFn(new URL(`/storage/v1/bucket/${SUPABASE_AVATARS_BUCKET}`, baseUrl).toString(), {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });
    if (checkResp.ok) {
      bucketChecked = true;
      return;
    }
    await fetchFn(new URL('/storage/v1/bucket', baseUrl).toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        id: SUPABASE_AVATARS_BUCKET,
        name: SUPABASE_AVATARS_BUCKET,
        public: false,
        file_size_limit: MAX_SERVER_AVATAR_BYTES,
        allowed_mime_types: ['image/webp'],
      }),
    });
    bucketChecked = true;
  } catch {
    // Non-fatal; upload call below will report if storage is unreachable
  }
}

async function createSupabaseSignedAvatarUrl(
  baseUrl: string,
  serviceKey: string,
  userId: string,
  versionTs: number,
  fetchFn: typeof fetch
): Promise<string | null> {
  const objectPath = `${userId}/avatar.webp`;
  const endpoint = new URL(
    `/storage/v1/object/sign/${SUPABASE_AVATARS_BUCKET}/${encodeURIComponent(userId)}/avatar.webp`,
    baseUrl
  );
  const resp = await fetchFn(endpoint.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({ expiresIn: SIGNED_AVATAR_URL_TTL_SECONDS }),
  });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { signedURL?: string; signedUrl?: string };
  const rawSigned = data.signedURL || data.signedUrl;
  if (!rawSigned) return null;

  const signedFullUrl = rawSigned.startsWith('http')
    ? new URL(rawSigned)
    : new URL(
        rawSigned.startsWith('/storage/v1') ? rawSigned : `/storage/v1${rawSigned}`,
        baseUrl
      );
  signedFullUrl.searchParams.set('v', String(versionTs));
  const finalUrl = signedFullUrl.toString();

  signedUrlCache.set(objectPath, {
    url: finalUrl,
    expiresAtMs: Date.now() + (SIGNED_AVATAR_URL_TTL_SECONDS - 300) * 1000,
  });
  return finalUrl;
}

export async function saveUserAvatarPhoto(params: {
  userId: string;
  webpBuffer: Buffer;
  fetchFn?: typeof fetch;
}): Promise<{
  storagePath: string;
  avatarUrl: string;
  updatedAt: number;
  storageBackend: 'supabase' | 'local';
}> {
  const { userId, webpBuffer, fetchFn = fetch } = params;
  if (!isSafeAvatarUserId(userId)) {
    throw new AvatarValidationError(400, 'Invalid user identifier.');
  }

  const updatedAt = Date.now();
  const storagePath = `avatars/${userId}/avatar.webp`;
  const creds = getSupabaseStorageCreds();

  if (creds) {
    await ensurePrivateSupabaseAvatarsBucket(creds.baseUrl, creds.serviceKey, fetchFn);
    const uploadEndpoint = new URL(
      `/storage/v1/object/${SUPABASE_AVATARS_BUCKET}/${encodeURIComponent(userId)}/avatar.webp`,
      creds.baseUrl
    );
    const uploadResp = await fetchFn(uploadEndpoint.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'image/webp',
        'x-upsert': 'true',
        apikey: creds.serviceKey,
        Authorization: `Bearer ${creds.serviceKey}`,
      },
      body: new Uint8Array(webpBuffer),
    });

    if (!uploadResp.ok) {
      throw new AvatarValidationError(502, 'Unable to save avatar photo right now. Please try again.');
    }

    const signedUrl = await createSupabaseSignedAvatarUrl(
      creds.baseUrl,
      creds.serviceKey,
      userId,
      updatedAt,
      fetchFn
    );
    if (!signedUrl) {
      throw new AvatarValidationError(502, 'Unable to generate secure avatar link.');
    }

    return {
      storagePath,
      avatarUrl: signedUrl,
      updatedAt,
      storageBackend: 'supabase',
    };
  }

  // Local .aurix-data/avatars/{userId}/avatar.webp fallback (with os.tmpdir fallback if read-only)
  const writeLocalFile = (rootDir: string) => {
    const userDir = path.resolve(rootDir, userId);
    if (!userDir.startsWith(path.resolve(rootDir) + path.sep)) {
      throw new AvatarValidationError(400, 'Invalid avatar path.');
    }
    fs.mkdirSync(userDir, { recursive: true });
    const target = path.join(userDir, 'avatar.webp');
    const tmp = `${target}.${process.pid}.${crypto.randomUUID().slice(0, 6)}.tmp`;
    fs.writeFileSync(tmp, webpBuffer);
    fs.renameSync(tmp, target);
  };

  try {
    writeLocalFile(activeAvatarRoot);
  } catch {
    activeAvatarRoot = path.join(os.tmpdir(), 'aurix-data', 'avatars');
    writeLocalFile(activeAvatarRoot);
  }

  return {
    storagePath,
    avatarUrl: `/api/avatars/${encodeURIComponent(userId)}/avatar.webp?v=${updatedAt}`,
    updatedAt,
    storageBackend: 'local',
  };
}

export async function deleteUserAvatarPhoto(
  userId: string,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  if (!isSafeAvatarUserId(userId)) return;

  const objectKey = `${userId}/avatar.webp`;
  signedUrlCache.delete(objectKey);

  // Remove local file if present
  const localPath = resolveLocalAvatarFilePath(userId);
  if (localPath && fs.existsSync(localPath)) {
    try {
      fs.unlinkSync(localPath);
      const userDir = path.dirname(localPath);
      if (fs.existsSync(userDir) && fs.readdirSync(userDir).length === 0) {
        fs.rmdirSync(userDir);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  const creds = getSupabaseStorageCreds();
  if (creds) {
    try {
      const endpoint = new URL(
        `/storage/v1/object/${SUPABASE_AVATARS_BUCKET}/${encodeURIComponent(userId)}/avatar.webp`,
        creds.baseUrl
      );
      await fetchFn(endpoint.toString(), {
        method: 'DELETE',
        headers: {
          apikey: creds.serviceKey,
          Authorization: `Bearer ${creds.serviceKey}`,
        },
      });
    } catch {
      // Ignore remote cleanup errors
    }
  }
}

export async function ensureFreshSignedAvatarUrl(
  user: {
    id: string;
    avatarUrl: string;
    avatarId?: string | null;
    avatarStoragePath?: string | null;
    avatarUpdatedAt?: number;
  },
  fetchFn: typeof fetch = fetch
): Promise<string> {
  if (!user.avatarStoragePath) {
    if (user.avatarId && isValidBuiltInAvatarId(user.avatarId)) {
      return formatBuiltInAvatarUrl(user.avatarId);
    }
    return user.avatarUrl || '';
  }

  const creds = getSupabaseStorageCreds();
  if (!creds) {
    const localPath = resolveLocalAvatarFilePath(user.id);
    if (localPath && fs.existsSync(localPath)) {
      const ver = user.avatarUpdatedAt || 1;
      const fresh = `/api/avatars/${encodeURIComponent(user.id)}/avatar.webp?v=${ver}`;
      user.avatarUrl = fresh;
      return fresh;
    }
    return user.avatarUrl || '';
  }

  const objectKey = `${user.id}/avatar.webp`;
  const cached = signedUrlCache.get(objectKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    user.avatarUrl = cached.url;
    return cached.url;
  }

  try {
    const signed = await createSupabaseSignedAvatarUrl(
      creds.baseUrl,
      creds.serviceKey,
      user.id,
      user.avatarUpdatedAt || Date.now(),
      fetchFn
    );
    if (signed) {
      user.avatarUrl = signed;
      return signed;
    }
  } catch {
    // Fall back to existing value
  }
  return user.avatarUrl || '';
}

export function getCachedSignedAvatarUrlSync(userId: string): string | null {
  const cached = signedUrlCache.get(`${userId}/avatar.webp`);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.url;
  }
  return null;
}

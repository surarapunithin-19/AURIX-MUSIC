import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import type { Request, Response } from 'express';

const BCRYPT_ROUNDS = 12;
// Precomputed valid bcrypt hash used to equalize login timing when a user does not exist
const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO7e9J8uK8dU2z2F3L7X8O2H6T8W0W2aG';

export const SESSION_COOKIE_NAME = 'aurix_session';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 365; // 365 days rolling
export const ADMIN_UNLOCK_TTL_MS = 1000 * 60 * 30; // 30 minutes after passcode or password re-entry
export const AUTH_FAILURE_WINDOW_MS = 10 * 60_000; // 10 minutes
export const AUTH_LOCKOUT_MS = 15 * 60_000; // 15 minutes
export const AUTH_MAX_FAILURES = 5;

export function hashPasswordBcrypt(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}

/**
 * Verifies a plaintext password against either a modern bcrypt hash ($2a/$2b/$2y)
 * or a legacy scrypt hash (salt:derivedHex) so existing accounts continue working seamlessly.
 */
export function verifyPasswordHash(password: string, stored: string): boolean {
  if (!password || !stored) return false;
  if (stored.startsWith('$2a$') || stored.startsWith('$2b$') || stored.startsWith('$2y$')) {
    try {
      return bcrypt.compareSync(password, stored);
    } catch {
      return false;
    }
  }
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function performDummyPasswordCheck(password: string): void {
  try {
    bcrypt.compareSync(password || 'placeholder', DUMMY_BCRYPT_HASH);
  } catch {
    // Ignore
  }
}

export function isLegacyScryptHash(stored: string): boolean {
  return Boolean(stored && !stored.startsWith('$2') && stored.includes(':'));
}

interface FailureBucket {
  failures: number[];
  lockedUntil: number;
}

export interface LockoutCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  retryAfterMinutes: number;
  message?: string;
}

/**
 * Sliding-window failure tracker supporting per-IP and per-account lockouts:
 * 5 failed attempts within 10 minutes triggers a 15-minute lockout.
 */
export class AuthRateLimiter {
  private buckets = new Map<string, FailureBucket>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly lockoutMs: number;

  constructor(options?: { maxFailures?: number; windowMs?: number; lockoutMs?: number }) {
    this.maxFailures = options?.maxFailures ?? AUTH_MAX_FAILURES;
    this.windowMs = options?.windowMs ?? AUTH_FAILURE_WINDOW_MS;
    this.lockoutMs = options?.lockoutMs ?? AUTH_LOCKOUT_MS;
  }

  private prune(nowMs: number): void {
    if (this.buckets.size < 2000) return;
    for (const [key, bucket] of this.buckets.entries()) {
      const latest = bucket.failures[bucket.failures.length - 1] ?? 0;
      if (bucket.lockedUntil <= nowMs && nowMs - latest > this.windowMs) {
        this.buckets.delete(key);
      }
    }
  }

  public checkKeys(keys: string[], nowMs = Date.now()): LockoutCheckResult {
    this.prune(nowMs);
    let maxLockedUntil = 0;

    for (const key of keys) {
      if (!key) continue;
      const bucket = this.buckets.get(key);
      if (!bucket) continue;
      if (bucket.lockedUntil > nowMs) {
        maxLockedUntil = Math.max(maxLockedUntil, bucket.lockedUntil);
      }
    }

    if (maxLockedUntil > nowMs) {
      const remainingMs = maxLockedUntil - nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
      const retryAfterMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
      return {
        allowed: false,
        retryAfterSeconds,
        retryAfterMinutes,
        message: `Too many attempts, try again in ${retryAfterMinutes} minute${retryAfterMinutes === 1 ? '' : 's'}`,
      };
    }

    return { allowed: true, retryAfterSeconds: 0, retryAfterMinutes: 0 };
  }

  public recordFailure(keys: string[], nowMs = Date.now()): LockoutCheckResult {
    this.prune(nowMs);
    let maxLockedUntil = 0;

    for (const key of keys) {
      if (!key) continue;
      const existing = this.buckets.get(key) ?? { failures: [], lockedUntil: 0 };
      const recent = existing.failures.filter((ts) => nowMs - ts < this.windowMs);
      recent.push(nowMs);
      let lockedUntil = existing.lockedUntil > nowMs ? existing.lockedUntil : 0;
      if (recent.length >= this.maxFailures) {
        lockedUntil = nowMs + this.lockoutMs;
      }
      this.buckets.set(key, { failures: recent, lockedUntil });
      if (lockedUntil > nowMs) {
        maxLockedUntil = Math.max(maxLockedUntil, lockedUntil);
      }
    }

    if (maxLockedUntil > nowMs) {
      const remainingMs = maxLockedUntil - nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
      const retryAfterMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
      return {
        allowed: false,
        retryAfterSeconds,
        retryAfterMinutes,
        message: `Too many attempts, try again in ${retryAfterMinutes} minute${retryAfterMinutes === 1 ? '' : 's'}`,
      };
    }

    return { allowed: true, retryAfterSeconds: 0, retryAfterMinutes: 0 };
  }

  public resetKeys(keys: string[]): void {
    for (const key of keys) {
      if (key) this.buckets.delete(key);
    }
  }
}

export const SIGNUP_MAX_ACCOUNTS_PER_HOUR = 5;
export const SIGNUP_WINDOW_MS = 60 * 60_000; // 1 hour

/**
 * Sliding-window per-IP quota tracker for new account creation:
 * limits each IP to at most 5 created accounts per hour.
 */
export class SignupQuotaLimiter {
  private eventsByIp = new Map<string, number[]>();
  private readonly maxAccounts: number;
  private readonly windowMs: number;

  constructor(options?: { maxAccounts?: number; windowMs?: number }) {
    this.maxAccounts = options?.maxAccounts ?? SIGNUP_MAX_ACCOUNTS_PER_HOUR;
    this.windowMs = options?.windowMs ?? SIGNUP_WINDOW_MS;
  }

  private prune(nowMs: number): void {
    if (this.eventsByIp.size < 2000) return;
    for (const [ip, timestamps] of this.eventsByIp.entries()) {
      const recent = timestamps.filter((ts) => nowMs - ts < this.windowMs);
      if (recent.length === 0) {
        this.eventsByIp.delete(ip);
      } else {
        this.eventsByIp.set(ip, recent);
      }
    }
  }

  public checkIp(ip: string, nowMs = Date.now()): LockoutCheckResult {
    this.prune(nowMs);
    const key = ip || 'unknown';
    const recent = (this.eventsByIp.get(key) ?? []).filter((ts) => nowMs - ts < this.windowMs);
    this.eventsByIp.set(key, recent);
    if (recent.length >= this.maxAccounts) {
      const oldest = recent[0];
      const remainingMs = Math.max(1000, this.windowMs - (nowMs - oldest));
      const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
      const retryAfterMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
      return {
        allowed: false,
        retryAfterSeconds,
        retryAfterMinutes,
        message: `Too many accounts created from this network. Try again in ${retryAfterMinutes} minute${retryAfterMinutes === 1 ? '' : 's'}.`,
      };
    }
    return { allowed: true, retryAfterSeconds: 0, retryAfterMinutes: 0 };
  }

  public recordSignup(ip: string, nowMs = Date.now()): void {
    this.prune(nowMs);
    const key = ip || 'unknown';
    const recent = (this.eventsByIp.get(key) ?? []).filter((ts) => nowMs - ts < this.windowMs);
    recent.push(nowMs);
    this.eventsByIp.set(key, recent);
  }

  public resetIp(ip: string): void {
    if (ip) this.eventsByIp.delete(ip);
  }
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      cookies[name] = decodeURIComponent(rawVal);
    } catch {
      cookies[name] = rawVal;
    }
  }
  return cookies;
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto.split(',')[0].trim() === 'https';
}

export const SESSION_SLIDING_REFRESH_MS = 1000 * 60; // Throttle sliding expiry refresh to once per minute

export function buildSessionCookieHeader(params: {
  token: string;
  secure: boolean;
  maxAgeMs?: number;
  nowMs?: number;
}): string {
  const maxAgeMs = params.maxAgeMs ?? SESSION_TTL_MS;
  const maxAgeSec = Math.max(0, Math.floor(maxAgeMs / 1000));
  const expiresDate = new Date((params.nowMs ?? Date.now()) + maxAgeMs);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(params.token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    `Expires=${expiresDate.toUTCString()}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (params.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(params: { secure: boolean }): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (params.secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  options?: { forceSecure?: boolean; maxAgeMs?: number; nowMs?: number }
): void {
  const secure = Boolean(options?.forceSecure || isHttpsRequest(req));
  res.setHeader(
    'Set-Cookie',
    buildSessionCookieHeader({
      token,
      secure,
      maxAgeMs: options?.maxAgeMs,
      nowMs: options?.nowMs,
    })
  );
}

export function clearSessionCookie(
  req: Request,
  res: Response,
  options?: { forceSecure?: boolean }
): void {
  const secure = Boolean(options?.forceSecure || isHttpsRequest(req));
  res.setHeader('Set-Cookie', buildClearSessionCookieHeader({ secure }));
}

export function isSameOriginOrCustomHeader(req: Request, allowedOrigins: Set<string>): boolean {
  if (req.headers['x-requested-with'] === 'AURIX-App') {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return false;
  if (allowedOrigins.has(origin)) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const host = String(req.headers.host || '').trim().toLowerCase();
    return Boolean((forwardedHost && originHost === forwardedHost) || (host && originHost === host));
  } catch {
    return false;
  }
}

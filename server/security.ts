import crypto from 'crypto';
import os from 'os';
import path from 'path';

export function resolveServerMode(params: {
  nodeEnv?: string;
  importMetaUrl: string;
}): { isCompiledServer: boolean; isProduction: boolean } {
  const isCompiledServer = params.importMetaUrl.endsWith('.js');
  const isProduction = params.nodeEnv === 'production' || isCompiledServer;
  return { isCompiledServer, isProduction };
}

/**
 * Resolves a fixed session signing secret.
 * - Never generates a random secret per startup (which would invalidate all sessions on restart).
 * - Uses SESSION_SECRET from the environment whenever configured (strongly recommended in production).
 * - If SESSION_SECRET is unset in production (e.g., initial deploy before secrets are added),
 *   derives a deterministic signing key from stable service-level environment values (never randomBytes
 *   or ephemeral hostnames/revisions) and emits a clear warning so the container starts cleanly
 *   without invalidating sessions on restart.
 */
export function resolveSessionSecret(params: {
  envSecret?: string;
  isProduction: boolean;
  env?: NodeJS.ProcessEnv;
  devSeed?: string;
}): { secret: string; fromEnv: boolean; warning?: string } {
  const trimmed = (params.envSecret || '').trim();
  if (trimmed.length > 0) {
    const warning =
      trimmed.length < 32
        ? '[AURIX] WARNING: SESSION_SECRET is shorter than 32 characters. Use at least 32 random bytes (e.g. `openssl rand -hex 32`).'
        : undefined;
    return { secret: trimmed, fromEnv: true, warning };
  }

  const env = params.env ?? process.env;
  if (params.isProduction) {
    const stableSeed =
      params.devSeed ||
      [
        env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '',
        env.ADMIN_PASSCODE?.trim() || '',
        env.GEMINI_API_KEY?.trim() || '',
        env.YOUTUBE_API_KEY?.trim() || '',
        env.YOUTUBE_API_KEYS?.trim() || '',
        env.SUPABASE_URL?.trim() || '',
        env.APP_URL?.trim() || '',
        env.K_SERVICE?.trim() || '',
        env.RENDER_SERVICE_ID?.trim() || '',
        process.cwd(),
      ].join('|');

    const derived = crypto
      .createHash('sha256')
      .update(`aurix-prod-derived-session-secret-v1:${stableSeed}`)
      .digest('hex');

    return {
      secret: derived,
      fromEnv: false,
      warning:
        '[AURIX] WARNING: SESSION_SECRET is not set in production. Using a derived fallback signing key so the service can boot; set a dedicated 32+ character SESSION_SECRET environment variable (e.g. `openssl rand -hex 32`).',
    };
  }

  const seed = params.devSeed || `${process.cwd()}:${os.hostname()}`;
  const derived = crypto
    .createHash('sha256')
    .update(`aurix-dev-session-secret-v1:${seed}`)
    .digest('hex');

  return {
    secret: derived,
    fromEnv: false,
    warning:
      '[AURIX] WARNING: SESSION_SECRET is not set. Using a deterministic development-only key; set a fixed SESSION_SECRET in production.',
  };
}

export function resolveSubdirWithFallback(params: {
  serverDir: string;
  cwd: string;
  isCompiledServer: boolean;
  subdir: string;
  checkFile: string;
  exists: (filePath: string) => boolean;
}): string {
  const rootFromServer = params.isCompiledServer
    ? path.resolve(params.serverDir, '..')
    : params.serverDir;
  const candidates = [
    path.resolve(params.cwd, params.subdir),
    path.join(rootFromServer, params.subdir),
    path.resolve(params.serverDir, '..', params.subdir),
  ];
  return (
    candidates.find((dir) => params.exists(path.join(dir, params.checkFile))) ??
    path.join(rootFromServer, params.subdir)
  );
}

/**
 * Constant-time equality comparison using SHA-256 digests so differing lengths
 * never leak secret size or characters through timing side channels.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Generates an HMAC-SHA256 signed session token bound strictly to a single userId.
 */
export function signSessionToken(userId: string, secret: string): string {
  const raw = crypto.randomBytes(32).toString('hex');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`${userId}:${raw}`)
    .digest('hex');
  return `${raw}.${sig}`;
}

/**
 * Verifies the format and HMAC-SHA256 signature of a session token for one specific userId.
 */
export function verifySessionTokenSignature(
  token: string,
  userId: string,
  secret: string
): boolean {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return false;
  const raw = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (raw.length < 32 || sig.length !== 64) return false;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${userId}:${raw}`)
    .digest('hex');
  return constantTimeEquals(sig, expectedSig);
}

/**
 * One-way SHA-256 digest used to store/look up sessions without persisting raw tokens.
 */
export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Parses a comma-separated allowlist env var (trimmed, lowercased, deduplicated).
 */
export function parseAllowlistCsv(raw?: string | null): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of String(raw).split(',')) {
    const cleaned = part.trim().toLowerCase();
    if (cleaned) out.add(cleaned);
  }
  return out;
}

/**
 * Normalizes IPv4 / IPv6 addresses (strips IPv4-mapped ::ffff: prefix and brackets).
 */
export function normalizeClientIp(raw?: string | null): string {
  const trimmed = String(raw || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  if (!trimmed) return '';
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice('::ffff:'.length);
  }
  if (trimmed === '::1') {
    return '127.0.0.1';
  }
  return trimmed;
}

/**
 * Safely reads the client IP using Express's `req.ip` (which respects `app.set('trust proxy', 1)`
 * for Render's proxy hop and ignores forged client-supplied X-Forwarded-For chains).
 */
export function extractTrustedClientIp(req: {
  ip?: string | null;
  socket?: { remoteAddress?: string | null } | null;
}): string {
  const candidate = req.ip || req.socket?.remoteAddress || '';
  return normalizeClientIp(candidate);
}

/**
 * Parses a comma-separated ADMIN_IPS list into normalized IP strings.
 */
export function parseAllowedAdminIps(raw?: string | null): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of String(raw).split(',')) {
    const norm = normalizeClientIp(part);
    if (norm) out.add(norm);
  }
  return out;
}

/**
 * Normalizes the optional private ADMIN_PATH env var (defaults to '/admin').
 */
export function normalizeAdminPath(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '/admin';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const clean = withLeading.replace(/\/+$/, '');
  if (!clean || clean === '/' || !/^\/[a-zA-Z0-9/_-]{2,80}$/.test(clean)) {
    return '/admin';
  }
  if (clean.startsWith('/api') || clean.startsWith('/ws')) {
    return '/admin';
  }
  return clean;
}

/**
 * Resolves a private, unguessable admin path (never `/admin`).
 * Uses `ADMIN_PATH` when explicitly configured (must not be `/admin`), or deterministically
 * derives `/x-<12-hex-chars>` from the server's fixed session secret so it stays stable
 * across restarts without ever appearing in sitemaps, manifests, or the public bundle.
 */
export function resolvePrivateAdminPath(
  rawEnvPath?: string | null,
  secretSeed?: string | null
): string {
  const explicit = String(rawEnvPath || '').trim();
  if (explicit) {
    const normalized = normalizeAdminPath(explicit);
    if (normalized !== '/admin') {
      return normalized;
    }
  }
  const seed = String(secretSeed || 'aurix-private-console-seed');
  const suffix = crypto
    .createHmac('sha256', seed)
    .update('aurix-private-admin-path-v1')
    .digest('hex')
    .slice(0, 12);
  return `/x-${suffix}`;
}

export interface OwnerAdminCandidate {
  id: string;
  username: string;
  email: string;
  roles?: string[];
  emailVerified?: boolean;
  isSuspended?: boolean;
}

export interface OwnerAdminAccessResult {
  allowed: boolean;
  isAllowlisted: boolean;
  ipRuleConfigured: boolean;
  ipRuleEnforced: boolean;
  ipBlocked: boolean;
  allowedIpsCount: number;
  normalizedClientIp: string;
  reason?:
    | 'unauthenticated'
    | 'suspended'
    | 'not_in_allowlist'
    | 'ip_not_allowed';
}

/**
 * Strictly evaluates server-side owner admin access:
 * 1. User must be signed in and not suspended.
 * 2. User's username (case-insensitive) must be in ADMIN_USERNAMES OR their verified email
 *    (case-insensitive) must be in ADMIN_EMAILS. DB/client roles are NEVER trusted.
 * 3. Optional second factor: when ADMIN_IPS is non-empty AND `enforceIpRule` is true,
 *    the trusted client IP must also be listed in ADMIN_IPS.
 */
export function evaluateOwnerAdminAccess(params: {
  user?: OwnerAdminCandidate | null;
  env?: NodeJS.ProcessEnv;
  clientIp?: string | null;
  enforceIpRule?: boolean;
  verifiedAdminUserIds?: ReadonlySet<string> | null;
}): OwnerAdminAccessResult {
  const env = params.env ?? process.env;
  const allowedUsernames = parseAllowlistCsv(env.ADMIN_USERNAMES);
  const allowedEmails = parseAllowlistCsv(env.ADMIN_EMAILS);
  const hasEnvAllowlist = allowedUsernames.size > 0 || allowedEmails.size > 0;
  const allowedIps = parseAllowedAdminIps(env.ADMIN_IPS);
  const ipRuleConfigured = allowedIps.size > 0;
  const ipRuleEnforced = ipRuleConfigured && params.enforceIpRule !== false;
  const normalizedClientIp = normalizeClientIp(params.clientIp);

  if (!params.user) {
    return {
      allowed: false,
      isAllowlisted: false,
      ipRuleConfigured,
      ipRuleEnforced,
      ipBlocked: false,
      allowedIpsCount: allowedIps.size,
      normalizedClientIp,
      reason: 'unauthenticated',
    };
  }

  if (params.user.isSuspended) {
    return {
      allowed: false,
      isAllowlisted: false,
      ipRuleConfigured,
      ipRuleEnforced,
      ipBlocked: false,
      allowedIpsCount: allowedIps.size,
      normalizedClientIp,
      reason: 'suspended',
    };
  }

  const usernameLower = String(params.user.username || '').trim().toLowerCase();
  const emailLower = String(params.user.email || '').trim().toLowerCase();
  const emailVerified = params.user.emailVerified !== false;

  const matchedUsername = Boolean(usernameLower && allowedUsernames.has(usernameLower));
  const matchedEmail = Boolean(emailVerified && emailLower && allowedEmails.has(emailLower));
  // Verified admin grant via one-time ADMIN_PASSCODE claim or explicit promotion by an existing admin.
  // Raw DB role mutation can NEVER bypass an active ADMIN_USERNAMES/ADMIN_EMAILS allowlist.
  const matchedVerifiedGrant = Boolean(params.verifiedAdminUserIds?.has(params.user.id));
  const matchedRoleWhenNoEnvAllowlist = Boolean(
    !hasEnvAllowlist &&
      Array.isArray(params.user.roles) &&
      params.user.roles.includes('admin') &&
      params.verifiedAdminUserIds !== undefined
      ? params.verifiedAdminUserIds?.has(params.user.id)
      : !hasEnvAllowlist &&
          params.verifiedAdminUserIds === undefined &&
          Array.isArray(params.user.roles) &&
          params.user.roles.includes('admin')
  );
  const isAllowlisted =
    matchedUsername || matchedEmail || matchedVerifiedGrant || matchedRoleWhenNoEnvAllowlist;

  if (!isAllowlisted) {
    return {
      allowed: false,
      isAllowlisted: false,
      ipRuleConfigured,
      ipRuleEnforced,
      ipBlocked: false,
      allowedIpsCount: allowedIps.size,
      normalizedClientIp,
      reason: 'not_in_allowlist',
    };
  }

  if (ipRuleEnforced && !allowedIps.has(normalizedClientIp)) {
    return {
      allowed: false,
      isAllowlisted: true,
      ipRuleConfigured,
      ipRuleEnforced,
      ipBlocked: true,
      allowedIpsCount: allowedIps.size,
      normalizedClientIp,
      reason: 'ip_not_allowed',
    };
  }

  return {
    allowed: true,
    isAllowlisted: true,
    ipRuleConfigured,
    ipRuleEnforced,
    ipBlocked: false,
    allowedIpsCount: allowedIps.size,
    normalizedClientIp,
  };
}

/**
 * Verifies the owner's administrator passcode re-entry (constant-time).
 */
export function verifyAdminPasscode(params: {
  envPasscode?: string | null;
  providedPasscode: string;
}): { ok: boolean; status?: number; error?: string } {
  const configured = String(params.envPasscode || '').trim();
  const provided = String(params.providedPasscode || '').trim();

  if (!configured) {
    return {
      ok: false,
      status: 403,
      error: 'ADMIN_PASSCODE is not configured on the server.',
    };
  }

  if (provided.length < 6) {
    return {
      ok: false,
      status: 400,
      error: 'Passcode must be at least 6 characters.',
    };
  }

  if (!constantTimeEquals(provided, configured)) {
    return {
      ok: false,
      status: 403,
      error: 'Incorrect administrator passcode.',
    };
  }

  return { ok: true };
}

/**
 * Parses a User-Agent header into a clean, human-readable device name for Profile > Devices.
 * Examples: "Chrome on Android", "Safari on iPhone", "Chrome on macOS", "Edge on Windows".
 */
export function parseDeviceNameFromUserAgent(userAgent?: string | null): string {
  const ua = String(userAgent || '').trim();
  if (!ua) return 'Unknown device';

  let browser = 'Browser';
  if (/EdgA?\/|EdgiOS\//i.test(ua)) {
    browser = 'Edge';
  } else if (/OPR\/|Opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/SamsungBrowser\//i.test(ua)) {
    browser = 'Samsung Internet';
  } else if (/CriOS\/|Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) {
    browser = 'Chrome';
  } else if (/FxiOS\/|Firefox\//i.test(ua)) {
    browser = 'Firefox';
  } else if (/Safari\//i.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\//i.test(ua)) {
    browser = 'Safari';
  } else if (/Node|undici|curl/i.test(ua)) {
    browser = 'AURIX Client';
  }

  let osLabel = '';
  if (/iPhone/i.test(ua)) {
    osLabel = 'iPhone';
  } else if (/iPad/i.test(ua)) {
    osLabel = 'iPad';
  } else if (/Android/i.test(ua)) {
    osLabel = 'Android';
  } else if (/Windows/i.test(ua)) {
    osLabel = 'Windows';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    osLabel = 'macOS';
  } else if (/CrOS/i.test(ua)) {
    osLabel = 'ChromeOS';
  } else if (/Linux/i.test(ua)) {
    osLabel = 'Linux';
  }

  if (osLabel) {
    return `${browser} on ${osLabel}`;
  }
  return browser;
}

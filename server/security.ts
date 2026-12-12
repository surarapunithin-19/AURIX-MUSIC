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
 * - If SESSION_SECRET is unset in production (e.g., initial Cloud Run deploy before secrets are added),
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
 * Generates an HMAC-SHA256 signed bearer session token bound to userId.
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
 * Verifies the format and HMAC-SHA256 signature of a bearer session token.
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
 * Evaluates whether an admin claim attempt is permitted.
 * In production, ADMIN_PASSCODE is strictly required; if unset, admin claim is disabled.
 */
export function evaluateAdminClaim(params: {
  isProduction: boolean;
  envPasscode?: string;
  storedHash?: string | null;
  providedPasscode: string;
  verifyHash: (plain: string, stored: string) => boolean;
}): {
  allowed: boolean;
  mode?: 'env' | 'bootstrap' | 'stored';
  status?: number;
  error?: string;
} {
  const passcode = params.providedPasscode.trim();
  const envPasscode = (params.envPasscode || '').trim();

  if (params.isProduction && !envPasscode) {
    return {
      allowed: false,
      status: 403,
      error:
        'Administrator claim is disabled in production because ADMIN_PASSCODE is not configured on the server.',
    };
  }

  if (passcode.length < 6) {
    return {
      allowed: false,
      status: 400,
      error: 'Passcode must be at least 6 characters.',
    };
  }

  if (envPasscode) {
    if (!constantTimeEquals(passcode, envPasscode)) {
      return {
        allowed: false,
        status: 403,
        error: 'Invalid administrator passcode.',
      };
    }
    return { allowed: true, mode: 'env' };
  }

  if (!params.storedHash) {
    return { allowed: true, mode: 'bootstrap' };
  }

  if (!params.verifyHash(passcode, params.storedHash)) {
    return {
      allowed: false,
      status: 403,
      error: 'Invalid administrator passcode.',
    };
  }
  return { allowed: true, mode: 'stored' };
}

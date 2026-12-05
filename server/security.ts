import crypto from 'crypto';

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
 * Validates the private friends-only INVITE_CODE during registration.
 * If INVITE_CODE is configured on the server, callers must supply an exact match.
 */
export function verifyInviteCode(
  provided: string | undefined,
  configuredCode: string | undefined
): { ok: boolean; error?: string } {
  const expected = (configuredCode || '').trim();
  if (!expected) {
    return { ok: true };
  }
  const supplied = (provided || '').trim();
  if (!supplied) {
    return {
      ok: false,
      error: 'An invite code is required to register on this private AURIX instance.',
    };
  }
  if (!constantTimeEquals(supplied, expected)) {
    return {
      ok: false,
      error: 'Invalid invite code. Ask your host for the current AURIX invite code.',
    };
  }
  return { ok: true };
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

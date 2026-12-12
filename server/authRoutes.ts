import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  formatBuiltInAvatarUrl,
  isValidBuiltInAvatarId,
  pickRandomBuiltInAvatarId,
} from '../src/data/builtInAvatars.ts';
import {
  sanitizePlainText,
  validateDisplayName,
  validatePassword,
  validateRegistrationInput,
  validateSignInInput,
} from '../src/utils/authValidation.ts';
import type { UserProfile } from '../src/types/aurix.ts';
import {
  AvatarUploadRateLimiter,
  AvatarValidationError,
  deleteUserAvatarPhoto,
  ensureFreshSignedAvatarUrl,
  isSafeAvatarUserId,
  MAX_SERVER_AVATAR_BYTES,
  processUploadedAvatarBuffer,
  resolveLocalAvatarFilePath,
  saveUserAvatarPhoto,
} from './avatarService.ts';
import {
  AuthRateLimiter,
  clearSessionCookie,
  isLegacyScryptHash,
  isSameOriginOrCustomHeader,
  parseCookieHeader,
  performDummyPasswordCheck,
  SESSION_COOKIE_NAME,
  SESSION_SLIDING_REFRESH_MS,
  SESSION_TTL_MS,
  setSessionCookie,
  SignupQuotaLimiter,
} from './authSecurity.ts';
import {
  hashSessionToken,
  signSessionToken,
  verifySessionTokenSignature,
} from './security.ts';
import {
  aurixDb,
  defaultPreferences,
  getLocalSessionsFilePath,
  hashSecret,
  verifySecret,
  type StoredUser,
} from './store.ts';
import {
  deleteSessionFromSupabase,
  deleteUserSessionsFromSupabase,
  findSessionInSupabase,
  isSupabaseConfigured,
  loadUsersFromSupabase,
  saveSessionToSupabase,
  touchSessionInSupabase,
} from './supabaseSync.ts';

export interface SessionRecord {
  tokenHash: string;
  userId: string;
  authMode: 'cookie' | 'bearer';
  expiresAt: number;
  lastActiveAt: number;
}

export interface AuthedRequest extends Request {
  user?: StoredUser;
  authMethod?: 'bearer' | 'cookie';
  sessionToken?: string;
  sessionExpiresAt?: number;
}

export interface ResolvedSessionResult {
  user?: StoredUser;
  authMethod?: 'bearer' | 'cookie';
  token?: string;
  expiresAt?: number;
  shouldRefreshCookie?: boolean;
  hadInvalidCookie?: boolean;
}

export interface AuthManager {
  activeSessions: Map<string, SessionRecord>;
  isProduction: boolean;
  loginLimiter: AuthRateLimiter;
  registerLimiter: AuthRateLimiter;
  signupQuotaLimiter: SignupQuotaLimiter;
  avatarUploadLimiter: AvatarUploadRateLimiter;
  issueSessionToken: (
    userId: string,
    authMode?: 'cookie' | 'bearer'
  ) => Promise<{ token: string; expiresAt: number }>;
  revokeUserSessions: (userId: string) => Promise<void>;
  revokeToken: (token: string) => Promise<void>;
  resolveSessionFromRequest: (req: Request, nowMs?: number) => Promise<ResolvedSessionResult>;
  attachOptionalAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: AuthedRequest, res: Response, next: NextFunction) => void;
}

export function createAuthManager(params: {
  sessionSecret: string;
  allowedOrigins: Set<string>;
  isProduction?: boolean;
  sessionFilePath?: string;
}): AuthManager {
  const signingSecret = params.sessionSecret?.trim();
  if (!signingSecret) {
    throw new Error(
      '[AURIX] createAuthManager requires a fixed, non-empty sessionSecret.'
    );
  }
  const isProduction = Boolean(params.isProduction);
  const activeSessions = new Map<string, SessionRecord>();
  const loginLimiter = new AuthRateLimiter();
  const registerLimiter = new AuthRateLimiter();
  const signupQuotaLimiter = new SignupQuotaLimiter();
  const avatarUploadLimiter = new AvatarUploadRateLimiter();

  const shouldUseLocalSessionFile = (): boolean =>
    !isProduction && !isSupabaseConfigured();

  const resolveSessionFile = (): string =>
    params.sessionFilePath || getLocalSessionsFilePath();

  const loadLocalSessions = (): void => {
    if (!shouldUseLocalSessionFile()) return;
    try {
      const filePath = resolveSessionFile();
      if (!fs.existsSync(filePath)) return;
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Array<Partial<SessionRecord>>;
      if (!Array.isArray(parsed)) return;
      const now = Date.now();
      for (const item of parsed) {
        if (
          typeof item?.tokenHash === 'string' &&
          typeof item?.userId === 'string' &&
          typeof item?.expiresAt === 'number' &&
          item.expiresAt > now
        ) {
          activeSessions.set(item.tokenHash, {
            tokenHash: item.tokenHash,
            userId: item.userId,
            authMode: item.authMode === 'bearer' ? 'bearer' : 'cookie',
            expiresAt: item.expiresAt,
            lastActiveAt:
              typeof item.lastActiveAt === 'number' && Number.isFinite(item.lastActiveAt)
                ? item.lastActiveAt
                : now,
          });
        }
      }
    } catch {
      // Ignore corrupt local dev session cache
    }
  };

  const persistLocalSessions = (): void => {
    if (!shouldUseLocalSessionFile()) return;
    try {
      const filePath = resolveSessionFile();
      const now = Date.now();
      const valid = Array.from(activeSessions.values()).filter((s) => s.expiresAt > now);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(valid, null, 2), 'utf-8');
      fs.renameSync(tmp, filePath);
    } catch {
      // Ignore local dev write failures
    }
  };

  loadLocalSessions();

  const issueSessionToken = async (
    userId: string,
    authMode: 'cookie' | 'bearer' = 'cookie'
  ): Promise<{ token: string; expiresAt: number }> => {
    const token = signSessionToken(userId, signingSecret);
    const tokenHash = hashSessionToken(token);
    const now = Date.now();
    const expiresAt = now + SESSION_TTL_MS;
    activeSessions.set(tokenHash, {
      tokenHash,
      userId,
      authMode,
      expiresAt,
      lastActiveAt: now,
    });
    if (isSupabaseConfigured()) {
      await saveSessionToSupabase(tokenHash, userId, expiresAt, authMode, now);
    } else {
      persistLocalSessions();
    }
    return { token, expiresAt };
  };

  const revokeToken = async (token: string): Promise<void> => {
    if (!token) return;
    const tokenHash = hashSessionToken(token);
    activeSessions.delete(tokenHash);
    if (isSupabaseConfigured()) {
      await deleteSessionFromSupabase(tokenHash);
    } else {
      persistLocalSessions();
    }
  };

  const revokeUserSessions = async (userId: string): Promise<void> => {
    for (const [tokenHash, rec] of activeSessions.entries()) {
      if (rec.userId === userId) {
        activeSessions.delete(tokenHash);
      }
    }
    if (isSupabaseConfigured()) {
      await deleteUserSessionsFromSupabase(userId);
    } else {
      persistLocalSessions();
    }
  };

  const resolveToken = (
    req: Request
  ): { token?: string; authMethod?: 'bearer' | 'cookie' } => {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const bearer = header.slice('Bearer '.length).trim();
      if (bearer) return { token: bearer, authMethod: 'bearer' };
    }
    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      return { token: cookieToken, authMethod: 'cookie' };
    }
    return {};
  };

  const resolveSessionFromRequest = async (
    req: Request,
    nowMs = Date.now()
  ): Promise<ResolvedSessionResult> => {
    const { token, authMethod } = resolveToken(req);
    if (!token || !authMethod) return {};

    const tokenHash = hashSessionToken(token);
    let rec = activeSessions.get(tokenHash);

    if (!rec && isSupabaseConfigured()) {
      const remote = await findSessionInSupabase(tokenHash);
      if (remote && remote.expiresAt > nowMs) {
        const hydrated: SessionRecord = {
          tokenHash: remote.tokenHash,
          userId: remote.userId,
          authMode: remote.authMode,
          expiresAt: remote.expiresAt,
          lastActiveAt: remote.lastActiveAt,
        };
        rec = hydrated;
        activeSessions.set(tokenHash, hydrated);
      }
    }

    if (!rec || rec.expiresAt <= nowMs) {
      if (rec) {
        activeSessions.delete(tokenHash);
        if (isSupabaseConfigured()) {
          void deleteSessionFromSupabase(tokenHash).catch(() => {});
        } else {
          persistLocalSessions();
        }
      }
      return { hadInvalidCookie: authMethod === 'cookie' };
    }

    if (!verifySessionTokenSignature(token, rec.userId, signingSecret)) {
      activeSessions.delete(tokenHash);
      if (isSupabaseConfigured()) {
        void deleteSessionFromSupabase(tokenHash).catch(() => {});
      } else {
        persistLocalSessions();
      }
      return { hadInvalidCookie: authMethod === 'cookie' };
    }

    const user = await aurixDb.ensureUserLoaded(rec.userId);
    if (!user || user.isSuspended) {
      return { hadInvalidCookie: authMethod === 'cookie' };
    }

    // Sliding 30-day expiry extension whenever the user is active
    let shouldRefreshCookie = false;
    if (nowMs - rec.lastActiveAt >= SESSION_SLIDING_REFRESH_MS) {
      rec.expiresAt = nowMs + SESSION_TTL_MS;
      rec.lastActiveAt = nowMs;
      activeSessions.set(tokenHash, rec);
      shouldRefreshCookie = authMethod === 'cookie';
      if (isSupabaseConfigured()) {
        void touchSessionInSupabase(tokenHash, rec.expiresAt, nowMs).catch(() => {});
      } else {
        persistLocalSessions();
      }
    }

    return {
      user,
      authMethod,
      token,
      expiresAt: rec.expiresAt,
      shouldRefreshCookie,
    };
  };

  const isMutationMethod = (method: string): boolean =>
    method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

  const attachOptionalAuth = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void resolveSessionFromRequest(req)
      .then((resolved) => {
        if (resolved.hadInvalidCookie) {
          clearSessionCookie(req, res, { forceSecure: isProduction });
        } else if (resolved.shouldRefreshCookie && resolved.token) {
          setSessionCookie(req, res, resolved.token, { forceSecure: isProduction });
        }
        req.user = resolved.user;
        req.authMethod = resolved.authMethod;
        req.sessionToken = resolved.token;
        req.sessionExpiresAt = resolved.expiresAt;
        next();
      })
      .catch(next);
  };

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void resolveSessionFromRequest(req)
      .then((resolved) => {
        if (!resolved.user) {
          if (resolved.hadInvalidCookie) {
            clearSessionCookie(req, res, { forceSecure: isProduction });
          }
          res.status(401).json({
            error: 'Your session has expired. Please sign in again.',
            sessionExpired: true,
          });
          return;
        }

        if (
          resolved.authMethod === 'cookie' &&
          isMutationMethod(req.method) &&
          !isSameOriginOrCustomHeader(req, params.allowedOrigins)
        ) {
          res.status(403).json({ error: 'Request origin check failed.' });
          return;
        }

        if (resolved.shouldRefreshCookie && resolved.token) {
          setSessionCookie(req, res, resolved.token, { forceSecure: isProduction });
        }

        req.user = resolved.user;
        req.authMethod = resolved.authMethod;
        req.sessionToken = resolved.token;
        req.sessionExpiresAt = resolved.expiresAt;
        next();
      })
      .catch(next);
  };

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      if (!req.user?.roles.includes('admin')) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      next();
    });
  };

  return {
    activeSessions,
    isProduction,
    loginLimiter,
    registerLimiter,
    signupQuotaLimiter,
    avatarUploadLimiter,
    issueSessionToken,
    revokeUserSessions,
    revokeToken,
    resolveSessionFromRequest,
    attachOptionalAuth,
    requireAuth,
    requireAdmin,
  };
}

export function registerAuthRoutes(app: Express, auth: AuthManager): void {
  // POST /api/auth/register
  app.post('/api/auth/register', async (req, res) => {
    try {
      const clientIp = req.ip || 'unknown';
      const ipKey = `reg-ip:${clientIp}`;

      const lockCheck = auth.registerLimiter.checkKeys([ipKey]);
      if (!lockCheck.allowed) {
        res.setHeader('Retry-After', String(lockCheck.retryAfterSeconds));
        return res.status(429).json({
          error: lockCheck.message,
          retryAfterMinutes: lockCheck.retryAfterMinutes,
        });
      }

      const quotaCheck = auth.signupQuotaLimiter.checkIp(clientIp);
      if (!quotaCheck.allowed) {
        res.setHeader('Retry-After', String(quotaCheck.retryAfterSeconds));
        return res.status(429).json({
          error: quotaCheck.message,
          retryAfterMinutes: quotaCheck.retryAfterMinutes,
        });
      }

      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Please check your registration details.' });
      }
      const body = req.body as Record<string, unknown>;

      // Hidden honeypot check for automated bot submissions
      if (typeof body.website === 'string' && body.website.trim().length > 0) {
        console.warn(`[AURIX auth/register] Honeypot triggered from IP ${clientIp}.`);
        auth.registerLimiter.recordFailure([ipKey]);
        return res.status(400).json({
          error: 'Unable to complete registration. Please refresh and try again.',
        });
      }

      const validation = validateRegistrationInput(
        {
          displayName: String(body.displayName ?? ''),
          username: String(body.username ?? ''),
          email: String(body.email ?? ''),
          password: String(body.password ?? ''),
          confirmPassword:
            body.confirmPassword !== undefined ? String(body.confirmPassword) : undefined,
        },
        { requireConfirmMatch: body.confirmPassword !== undefined }
      );

      if (!validation.ok) {
        const firstError =
          Object.values(validation.fieldErrors)[0] || 'Please check your registration details.';
        return res.status(400).json({
          error: firstError,
          fieldErrors: validation.fieldErrors,
        });
      }

      const { displayName, username, email, password } = validation.sanitized;

      if (aurixDb.state.users.some((u) => u.email.toLowerCase() === email)) {
        return res.status(409).json({
          error: 'An account with this email already exists',
          fieldErrors: { email: 'An account with this email already exists' },
        });
      }

      if (aurixDb.state.users.some((u) => u.username.toLowerCase() === username)) {
        return res.status(409).json({
          error: 'Username is already taken',
          fieldErrors: { username: 'Username is already taken' },
        });
      }

      const accountType = body.accountType === 'artist' ? 'artist' : 'listener';
      const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
      const roles: UserProfile['roles'] =
        accountType === 'artist' ? ['listener', 'artist'] : ['listener'];
      const defaultAvatarId = pickRandomBuiltInAvatarId();

      const newUser: StoredUser = {
        id: userId,
        email,
        username,
        displayName,
        avatarUrl: formatBuiltInAvatarUrl(defaultAvatarId),
        avatarId: defaultAvatarId,
        previousAvatarId: defaultAvatarId,
        avatarStoragePath: null,
        avatarUpdatedAt: Date.now(),
        bio: '',
        favouriteGenres: ['Ambient', 'Minimal Electronic'],
        roles,
        isSuspended: false,
        isOnline: true,
        currentTrackId: null,
        preferences: defaultPreferences(),
        passwordHash: hashSecret(password),
        createdAt: new Date().toISOString(),
      };
      aurixDb.state.users.push(newUser);

      if (accountType === 'artist') {
        aurixDb.state.artists.push({
          id: `art-${crypto.randomUUID().slice(0, 8)}`,
          name: displayName,
          slug: username,
          avatarUrl: newUser.avatarUrl,
          bio: 'Independent artist on AURIX.',
          verified: false,
          region: 'Global',
          genres: ['Ambient'],
          followerCount: 0,
          monthlyListeners: 0,
          ownerUserId: userId,
        });
      }

      aurixDb.addNotification(
        userId,
        'security',
        'Welcome to AURIX',
        'Your account is active. You can update your password or privacy preferences anytime in Profile & Settings.'
      );

      // Persist user to Supabase BEFORE issuing session so public.sessions FK always succeeds
      await aurixDb.persistUser(newUser);

      auth.signupQuotaLimiter.recordSignup(clientIp);
      auth.registerLimiter.resetKeys([ipKey]);
      const { token, expiresAt } = await auth.issueSessionToken(userId, 'cookie');
      setSessionCookie(req, res, token, { forceSecure: auth.isProduction });

      return res.status(201).json({
        token,
        expiresAt,
        user: aurixDb.sanitizeUser(newUser),
      });
    } catch (err) {
      console.error('[AURIX auth/register] Account creation failed:', err);
      return res.status(500).json({
        error: 'Something went wrong while creating your account. Please try again.',
      });
    }
  });

  // POST /api/auth/login (accepts username or email)
  app.post('/api/auth/login', async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ error: 'Enter your username or email and password.' });
      }
      const body = req.body as Record<string, unknown>;
      const rawIdentifier = String(body.identifier ?? body.email ?? '');
      const rawPassword = String(body.password ?? '');

      const validation = validateSignInInput({
        identifier: rawIdentifier,
        password: rawPassword,
      });

      const ipKey = `login-ip:${req.ip || 'unknown'}`;
      const acctKey = validation.identifier ? `login-acct:${validation.identifier}` : '';
      const keys = [ipKey, acctKey].filter(Boolean);

      const lockCheck = auth.loginLimiter.checkKeys(keys);
      if (!lockCheck.allowed) {
        res.setHeader('Retry-After', String(lockCheck.retryAfterSeconds));
        return res.status(429).json({
          error: lockCheck.message,
          retryAfterMinutes: lockCheck.retryAfterMinutes,
        });
      }

      if (!validation.ok) {
        const firstError =
          Object.values(validation.fieldErrors)[0] || 'Enter your username or email and password.';
        return res.status(400).json({
          error: firstError,
          fieldErrors: validation.fieldErrors,
        });
      }

      let user = aurixDb.state.users.find(
        (u) =>
          u.email.toLowerCase() === validation.identifier ||
          u.username.toLowerCase() === validation.identifier
      );

      // If not found in memory and Supabase is configured, refresh users from Supabase once
      if (!user && isSupabaseConfigured()) {
        const remoteUsers = await loadUsersFromSupabase();
        if (remoteUsers && remoteUsers.length > 0) {
          for (const ru of remoteUsers) {
            if (!aurixDb.state.users.some((u) => u.id === ru.id)) {
              aurixDb.state.users.push(ru);
            }
          }
          user = aurixDb.state.users.find(
            (u) =>
              u.email.toLowerCase() === validation.identifier ||
              u.username.toLowerCase() === validation.identifier
          );
        }
      }

      if (!user) {
        performDummyPasswordCheck(validation.password);
        const failState = auth.loginLimiter.recordFailure(keys);
        if (!failState.allowed) {
          res.setHeader('Retry-After', String(failState.retryAfterSeconds));
          return res.status(429).json({
            error: failState.message,
            retryAfterMinutes: failState.retryAfterMinutes,
          });
        }
        return res.status(401).json({ error: 'Wrong username or password' });
      }

      const passwordMatches = verifySecret(validation.password, user.passwordHash);
      if (!passwordMatches) {
        const failState = auth.loginLimiter.recordFailure(keys);
        if (!failState.allowed) {
          res.setHeader('Retry-After', String(failState.retryAfterSeconds));
          return res.status(429).json({
            error: failState.message,
            retryAfterMinutes: failState.retryAfterMinutes,
          });
        }
        return res.status(401).json({ error: 'Wrong username or password' });
      }

      if (user.isSuspended) {
        return res.status(403).json({ error: 'This account has been suspended by moderation.' });
      }

      // Transparently upgrade legacy scrypt password hashes to bcrypt on successful login
      if (isLegacyScryptHash(user.passwordHash)) {
        user.passwordHash = hashSecret(validation.password);
      }

      auth.loginLimiter.resetKeys(keys);
      user.isOnline = true;
      await ensureFreshSignedAvatarUrl(user);
      await aurixDb.persistUser(user);

      const { token, expiresAt } = await auth.issueSessionToken(user.id, 'cookie');
      setSessionCookie(req, res, token, { forceSecure: auth.isProduction });
      return res.json({
        token,
        expiresAt,
        user: aurixDb.sanitizeUser(user),
      });
    } catch (err) {
      console.error('[AURIX auth/login] Login failed:', err);
      return res.status(500).json({
        error: 'Something went wrong while signing in. Please try again.',
      });
    }
  });

  // POST /api/auth/logout
  app.post('/api/auth/logout', auth.attachOptionalAuth, async (req: AuthedRequest, res) => {
    if (req.sessionToken) {
      await auth.revokeToken(req.sessionToken);
    }
    if (req.user) {
      req.user.isOnline = false;
      await aurixDb.persistUser(req.user);
    }
    clearSessionCookie(req, res, { forceSecure: auth.isProduction });
    return res.json({ ok: true });
  });

  // GET /api/auth/me (called on every app load before showing Sign In)
  app.get('/api/auth/me', auth.requireAuth, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    await ensureFreshSignedAvatarUrl(req.user!);
    return res.json({
      user: aurixDb.sanitizeUser(req.user!),
      authMethod: req.authMethod ?? 'cookie',
      expiresAt: req.sessionExpiresAt ?? Date.now() + SESSION_TTL_MS,
    });
  });

  // POST /api/auth/change-password
  app.post('/api/auth/change-password', auth.requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const currentPassword = String(body.currentPassword ?? '');
    const newPassword = String(body.newPassword ?? '');
    const confirmPassword =
      body.confirmPassword !== undefined ? String(body.confirmPassword) : undefined;

    const fieldErrors: Record<string, string> = {};
    if (!currentPassword) {
      fieldErrors.currentPassword = 'Enter your current password';
    }
    const newPwCheck = validatePassword(newPassword);
    if (!newPwCheck.ok) {
      fieldErrors.newPassword = newPwCheck.error;
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      fieldErrors.confirmPassword = "Passwords don't match";
    }
    if (Object.keys(fieldErrors).length > 0) {
      return res.status(400).json({
        error: Object.values(fieldErrors)[0],
        fieldErrors,
      });
    }

    const user = req.user!;
    if (!verifySecret(currentPassword, user.passwordHash)) {
      return res.status(401).json({
        error: 'Current password is incorrect',
        fieldErrors: { currentPassword: 'Current password is incorrect' },
      });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        error: 'Choose a new password different from your current one',
        fieldErrors: { newPassword: 'Choose a new password different from your current one' },
      });
    }

    user.passwordHash = hashSecret(newPassword);
    await aurixDb.persistUser(user);
    await auth.revokeUserSessions(user.id);
    const { token: freshToken, expiresAt } = await auth.issueSessionToken(user.id, req.authMethod ?? 'cookie');
    setSessionCookie(req, res, freshToken, { forceSecure: auth.isProduction });

    aurixDb.addNotification(
      user.id,
      'security',
      'Password updated',
      'Your AURIX password was changed and older sessions were signed out.'
    );
    aurixDb.save();

    return res.json({
      ok: true,
      token: freshToken,
      expiresAt,
      user: aurixDb.sanitizeUser(user),
    });
  });

  // PATCH /api/profile
  app.patch('/api/profile', auth.requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const user = req.user!;

    if (body.avatarUrl !== undefined) {
      return res.status(400).json({
        error: 'Use the avatar picker or upload endpoint to update your avatar.',
      });
    }

    if (body.avatarId !== undefined) {
      if (!isValidBuiltInAvatarId(body.avatarId)) {
        return res.status(400).json({
          error: 'Please select a valid built-in avatar.',
          fieldErrors: { avatarId: 'Invalid avatar selection.' },
        });
      }
      if (user.avatarStoragePath) {
        await deleteUserAvatarPhoto(user.id);
      }
      user.avatarId = body.avatarId;
      user.previousAvatarId = body.avatarId;
      user.avatarStoragePath = null;
      user.avatarUpdatedAt = Date.now();
      user.avatarUrl = formatBuiltInAvatarUrl(body.avatarId);
      aurixDb.syncUserAvatarReferences(user);
    }

    if (body.displayName !== undefined) {
      const check = validateDisplayName(String(body.displayName));
      if (!check.ok) {
        return res.status(400).json({
          error: check.error,
          fieldErrors: { displayName: check.error },
        });
      }
      user.displayName = check.value;
    }

    if (body.bio !== undefined) {
      const cleanBio = sanitizePlainText(String(body.bio)).slice(0, 240);
      user.bio = cleanBio;
    }

    if (Array.isArray(body.favouriteGenres)) {
      user.favouriteGenres = body.favouriteGenres
        .slice(0, 8)
        .map((g) => sanitizePlainText(String(g)).slice(0, 32))
        .filter(Boolean);
    }

    if (body.preferences && typeof body.preferences === 'object') {
      const p = body.preferences as Record<string, unknown>;
      if (p.showListeningActivity === 'everyone' || p.showListeningActivity === 'friends' || p.showListeningActivity === 'nobody') {
        user.preferences.showListeningActivity = p.showListeningActivity;
      }
      if (typeof p.privateSession === 'boolean') {
        user.preferences.privateSession = p.privateSession;
      }
      if (typeof p.keepScreenOn === 'boolean') {
        user.preferences.keepScreenOn = p.keepScreenOn;
      }
      if (p.allowFriendRequests === 'everyone' || p.allowFriendRequests === 'nobody') {
        user.preferences.allowFriendRequests = p.allowFriendRequests;
      }
      if (p.allowJamInvites === 'everyone' || p.allowJamInvites === 'friends' || p.allowJamInvites === 'nobody') {
        user.preferences.allowJamInvites = p.allowJamInvites;
      }
      if (typeof p.publicPlaylistsDefault === 'boolean') {
        user.preferences.publicPlaylistsDefault = p.publicPlaylistsDefault;
      }
      if (typeof p.appearOnline === 'boolean') {
        user.preferences.appearOnline = p.appearOnline;
      }
      if (typeof p.pushEnabled === 'boolean') {
        user.preferences.pushEnabled = p.pushEnabled;
      }
      if (typeof p.notifyFriendRequests === 'boolean') {
        user.preferences.notifyFriendRequests = p.notifyFriendRequests;
      }
      if (typeof p.notifyJamInvites === 'boolean') {
        user.preferences.notifyJamInvites = p.notifyJamInvites;
      }
      if (typeof p.notifyJamStarted === 'boolean') {
        user.preferences.notifyJamStarted = p.notifyJamStarted;
      }
      if (typeof p.notifyPlaylistInvite === 'boolean') {
        user.preferences.notifyPlaylistInvite = p.notifyPlaylistInvite;
      }
      if (typeof p.notifyArtistReleases === 'boolean') {
        user.preferences.notifyArtistReleases = p.notifyArtistReleases;
      }
      if (typeof p.quietHoursEnabled === 'boolean') {
        user.preferences.quietHoursEnabled = p.quietHoursEnabled;
      }
      const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (typeof p.quietHoursStart === 'string' && hhmmRegex.test(p.quietHoursStart.trim())) {
        user.preferences.quietHoursStart = p.quietHoursStart.trim();
      }
      if (typeof p.quietHoursEnd === 'string' && hhmmRegex.test(p.quietHoursEnd.trim())) {
        user.preferences.quietHoursEnd = p.quietHoursEnd.trim();
      }
    }

    await aurixDb.persistUser(user);
    return res.json({ user: aurixDb.sanitizeUser(user) });
  });

  // Multer memory upload handler (max 2 MB strictly enforced on server)
  const avatarUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_SERVER_AVATAR_BYTES,
      files: 1,
    },
  });

  const maybeParseAvatarMultipart = (req: AuthedRequest, res: Response, next: NextFunction) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      next();
      return;
    }
    avatarUpload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'Photo is too big, try another one' });
          return;
        }
        res.status(400).json({ error: 'Invalid photo upload payload.' });
        return;
      }
      next();
    });
  };

  const hasMismatchedUserId = (req: AuthedRequest): boolean => {
    const userId = req.user?.id;
    if (!userId) return true;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const candidates = [
      body.userId,
      body.targetUserId,
      body.ownerId,
      req.query?.userId,
      req.query?.targetUserId,
    ];
    return candidates.some((val) => typeof val === 'string' && val.trim().length > 0 && val.trim() !== userId);
  };

  // POST /api/profile/avatar (either photo upload OR built-in avatarId selection)
  app.post(
    '/api/profile/avatar',
    auth.requireAuth,
    maybeParseAvatarMultipart,
    async (req: AuthedRequest, res) => {
      try {
        const user = req.user!;
        if (hasMismatchedUserId(req)) {
          return res.status(403).json({ error: 'You can only update your own profile avatar.' });
        }

        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

        // Photo upload path
        if (req.file) {
          const quota = auth.avatarUploadLimiter.checkAndConsume(user.id);
          if (!quota.allowed) {
            res.setHeader('Retry-After', String(quota.retryAfterSeconds));
            return res.status(429).json({
              error: 'You can upload up to 10 profile photos per hour. Please try again later.',
            });
          }

          const { webpBuffer } = await processUploadedAvatarBuffer(req.file.buffer);
          const saved = await saveUserAvatarPhoto({
            userId: user.id,
            webpBuffer,
          });

          if (user.avatarId && isValidBuiltInAvatarId(user.avatarId)) {
            user.previousAvatarId = user.avatarId;
          }
          user.avatarId = null;
          user.avatarStoragePath = saved.storagePath;
          user.avatarUpdatedAt = saved.updatedAt;
          user.avatarUrl = saved.avatarUrl;
          aurixDb.syncUserAvatarReferences(user);
          await aurixDb.persistUser(user);

          return res.json({ user: aurixDb.sanitizeUser(user) });
        }

        // Built-in avatar ID selection path
        if (body.avatarId !== undefined) {
          if (!isValidBuiltInAvatarId(body.avatarId)) {
            return res.status(400).json({ error: 'Please select a valid built-in avatar.' });
          }
          if (user.avatarStoragePath) {
            await deleteUserAvatarPhoto(user.id);
          }
          user.avatarId = body.avatarId;
          user.previousAvatarId = body.avatarId;
          user.avatarStoragePath = null;
          user.avatarUpdatedAt = Date.now();
          user.avatarUrl = formatBuiltInAvatarUrl(body.avatarId);
          aurixDb.syncUserAvatarReferences(user);
          await aurixDb.persistUser(user);

          return res.json({ user: aurixDb.sanitizeUser(user) });
        }

        return res.status(400).json({ error: 'Provide a photo file or built-in avatar ID.' });
      } catch (err) {
        if (err instanceof AvatarValidationError) {
          return res.status(err.status).json({ error: err.message });
        }
        console.error('[AURIX profile/avatar] Failed:', err);
        return res.status(500).json({ error: 'Unable to update your avatar right now.' });
      }
    }
  );

  // DELETE /api/profile/avatar (cleans up stored photo, reverts to previous built-in avatar or initials)
  app.delete('/api/profile/avatar', auth.requireAuth, async (req: AuthedRequest, res) => {
    try {
      const user = req.user!;
      if (hasMismatchedUserId(req)) {
        return res.status(403).json({ error: 'You can only remove your own profile photo.' });
      }

      await deleteUserAvatarPhoto(user.id);
      user.avatarStoragePath = null;
      user.avatarUpdatedAt = Date.now();

      if (user.previousAvatarId && isValidBuiltInAvatarId(user.previousAvatarId)) {
        user.avatarId = user.previousAvatarId;
        user.avatarUrl = formatBuiltInAvatarUrl(user.previousAvatarId);
      } else {
        user.avatarId = null;
        user.avatarUrl = '';
      }

      aurixDb.syncUserAvatarReferences(user);
      await aurixDb.persistUser(user);
      return res.json({ user: aurixDb.sanitizeUser(user) });
    } catch (err) {
      console.error('[AURIX DELETE profile/avatar] Failed:', err);
      return res.status(500).json({ error: 'Unable to remove profile photo right now.' });
    }
  });

  // GET /api/avatars/:userId/avatar.webp (local .aurix-data fallback serving route)
  app.get('/api/avatars/:userId/avatar.webp', (req, res) => {
    const userId = String(req.params.userId || '').trim();
    if (!isSafeAvatarUserId(userId)) {
      return res.status(400).json({ error: 'Invalid avatar identifier.' });
    }
    const filePath = resolveLocalAvatarFilePath(userId);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Avatar photo not found.' });
    }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(fs.readFileSync(filePath));
  });

  // DELETE /api/account (requires password confirmation)
  app.delete('/api/account', auth.requireAuth, async (req: AuthedRequest, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const password = String(body.password ?? '');

    if (!password) {
      return res.status(400).json({
        error: 'Enter your password to delete your account',
        fieldErrors: { password: 'Enter your password to delete your account' },
      });
    }

    const user = req.user!;
    if (!verifySecret(password, user.passwordHash)) {
      return res.status(401).json({
        error: 'Incorrect password',
        fieldErrors: { password: 'Incorrect password' },
      });
    }

    const uid = user.id;
    await deleteUserAvatarPhoto(uid);
    await auth.revokeUserSessions(uid);
    clearSessionCookie(req, res, { forceSecure: auth.isProduction });

    aurixDb.state.users = aurixDb.state.users.filter((u) => u.id !== uid);
    aurixDb.state.playlists = aurixDb.state.playlists.filter((p) => p.ownerId !== uid);
    delete aurixDb.state.favourites[uid];
    delete aurixDb.state.likedPlaylists[uid];
    delete aurixDb.state.follows[uid];
    aurixDb.state.listeningHistory = aurixDb.state.listeningHistory.filter((h) => h.userId !== uid);
    aurixDb.state.notifications = aurixDb.state.notifications.filter((n) => n.userId !== uid);
    aurixDb.state.friendRequests = aurixDb.state.friendRequests.filter(
      (r) => r.senderId !== uid && r.receiverId !== uid
    );
    aurixDb.state.friendships = aurixDb.state.friendships.filter(
      (f) => f.userA !== uid && f.userB !== uid
    );
    await aurixDb.removeUser(uid);
    return res.json({ ok: true });
  });

  // POST /api/admin/users/:id/reset-password
  app.post('/api/admin/users/:id/reset-password', auth.requireAdmin, async (req: AuthedRequest, res) => {
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const newPassword = String(body.newPassword ?? '');
    const pwCheck = validatePassword(newPassword);
    if (!pwCheck.ok) {
      return res.status(400).json({
        error: pwCheck.error,
        fieldErrors: { newPassword: pwCheck.error },
      });
    }

    target.passwordHash = hashSecret(newPassword);
    await aurixDb.persistUser(target);
    await auth.revokeUserSessions(target.id);
    aurixDb.addNotification(
      target.id,
      'security',
      'Password reset by admin',
      'An administrator reset your password. Sign in with your new temporary password and update it in Profile.'
    );
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!),
      'USER_PASSWORD_RESET',
      'user',
      target.id,
      `Reset password for @${target.username}`
    );
    aurixDb.save();
    return res.json({ ok: true });
  });
}

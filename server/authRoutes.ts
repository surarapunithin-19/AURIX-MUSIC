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
  constantTimeEquals,
  evaluateOwnerAdminAccess,
  extractTrustedClientIp,
  hashSessionToken,
  parseDeviceNameFromUserAgent,
  resolvePrivateAdminPath,
  signSessionToken,
  verifySessionTokenSignature,
  type OwnerAdminAccessResult,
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
  findSessionInSupabaseDetailed,
  isSupabaseConfigured,
  loadUserSessionsFromSupabase,
  saveSessionToSupabase,
  touchSessionInSupabase,
  type PersistedSessionRow,
  type SupabaseLookupResult,
} from './supabaseSync.ts';
import type { DeviceSessionSummary } from '../src/types/aurix.ts';

export interface SessionRecord extends PersistedSessionRow {
  id: string;
  tokenHash: string;
  userId: string;
  authMode: 'cookie' | 'bearer';
  deviceName: string;
  userAgent: string;
  ipAddress: string | null;
  createdAt: number;
  expiresAt: number;
  lastActiveAt: number;
  adminUnlockedUntil?: number | null;
}

export interface SessionPersistenceAdapter {
  isRemoteActive: () => boolean;
  saveSession: (session: PersistedSessionRow) => Promise<boolean>;
  touchSession: (
    tokenHash: string,
    expiresAtMs: number,
    lastActiveAtMs: number,
    extra?: { adminUnlockedUntil?: number | null; ipAddress?: string | null }
  ) => Promise<boolean | void>;
  findSession: (tokenHash: string) => Promise<PersistedSessionRow | null>;
  findSessionDetailed?: (tokenHash: string) => Promise<SupabaseLookupResult<PersistedSessionRow>>;
  loadUserSessions: (userId: string) => Promise<PersistedSessionRow[] | null>;
  deleteSession: (tokenHash: string) => Promise<boolean | void>;
  deleteUserSessions: (userId: string) => Promise<boolean | void>;
}

export interface AuthedRequest extends Request {
  user?: StoredUser;
  authMethod?: 'bearer' | 'cookie';
  sessionToken?: string;
  sessionId?: string;
  sessionRecord?: SessionRecord;
  sessionExpiresAt?: number;
  adminAccess?: OwnerAdminAccessResult;
}

export interface ResolvedSessionResult {
  user?: StoredUser;
  authMethod?: 'bearer' | 'cookie';
  token?: string;
  sessionId?: string;
  sessionRecord?: SessionRecord;
  expiresAt?: number;
  shouldRefreshCookie?: boolean;
  hadInvalidCookie?: boolean;
  transientStorageError?: boolean;
}

export interface IssueSessionMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
  deviceName?: string | null;
  nowMs?: number;
}

export interface AuthManager {
  activeSessions: Map<string, SessionRecord>;
  isProduction: boolean;
  loginLimiter: AuthRateLimiter;
  registerLimiter: AuthRateLimiter;
  signupQuotaLimiter: SignupQuotaLimiter;
  avatarUploadLimiter: AvatarUploadRateLimiter;
  isStorageReady: () => boolean;
  getAdminPath: () => string;
  getEnv: () => NodeJS.ProcessEnv;
  buildPanelDescriptor: (allowed: boolean) => { path: string; scriptUrl: string; cssUrl: string; label: string } | undefined;
  getActiveUserStats: (nowMs?: number) => { activeNow: number; activeLast24h: number };
  evaluateAdminForRequest: (req: Request, user?: StoredUser | null) => OwnerAdminAccessResult;
  issueSessionToken: (
    userId: string,
    authMode?: 'cookie' | 'bearer',
    meta?: IssueSessionMeta
  ) => Promise<{ token: string; expiresAt: number; sessionId: string }>;
  markSessionAdminUnlocked: (token: string, unlockedUntilMs: number) => Promise<void>;
  listUserSessions: (userId: string, currentSessionId?: string) => Promise<DeviceSessionSummary[]>;
  revokeSessionById: (userId: string, sessionId: string) => Promise<boolean>;
  revokeUserSessions: (userId: string) => Promise<void>;
  revokeToken: (token: string) => Promise<void>;
  resolveSessionFromRequest: (
    req: Request,
    nowMs?: number,
    options?: { forceExtend?: boolean }
  ) => Promise<ResolvedSessionResult>;
  attachOptionalAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireOwnerAdmin: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: AuthedRequest, res: Response, next: NextFunction) => void;
}

export function createAuthManager(params: {
  sessionSecret: string;
  allowedOrigins: Set<string>;
  isProduction?: boolean;
  sessionFilePath?: string;
  env?: NodeJS.ProcessEnv;
  isStorageReady?: () => boolean;
  sessionStore?: SessionPersistenceAdapter;
}): AuthManager {
  const signingSecret = params.sessionSecret?.trim();
  if (!signingSecret) {
    throw new Error(
      '[AURIX] createAuthManager requires a fixed, non-empty sessionSecret.'
    );
  }
  const isProduction = Boolean(params.isProduction);
  const getEnv = (): NodeJS.ProcessEnv => params.env ?? process.env;
  const activeSessions = new Map<string, SessionRecord>();
  const loginLimiter = new AuthRateLimiter();
  const registerLimiter = new AuthRateLimiter();
  const signupQuotaLimiter = new SignupQuotaLimiter();
  const avatarUploadLimiter = new AvatarUploadRateLimiter();

  const remoteStore: SessionPersistenceAdapter = params.sessionStore ?? {
    isRemoteActive: () => isSupabaseConfigured(),
    saveSession: saveSessionToSupabase,
    touchSession: touchSessionInSupabase,
    findSession: findSessionInSupabase,
    findSessionDetailed: findSessionInSupabaseDetailed,
    loadUserSessions: loadUserSessionsFromSupabase,
    deleteSession: deleteSessionFromSupabase,
    deleteUserSessions: deleteUserSessionsFromSupabase,
  };

  const isStorageReady = (): boolean => {
    if (params.isStorageReady) return params.isStorageReady();
    if (!isProduction) return true;
    return remoteStore.isRemoteActive();
  };

  const shouldUseLocalSessionFile = (): boolean =>
    !isProduction && !remoteStore.isRemoteActive();

  const resolveSessionFile = (): string =>
    params.sessionFilePath || getLocalSessionsFilePath();

  const hydrateRecord = (raw: Partial<SessionRecord>, fallbackNow: number): SessionRecord | null => {
    if (
      typeof raw?.tokenHash !== 'string' ||
      typeof raw?.userId !== 'string' ||
      typeof raw?.expiresAt !== 'number' ||
      !Number.isFinite(raw.expiresAt)
    ) {
      return null;
    }
    const createdAt =
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : fallbackNow;
    const lastActiveAt =
      typeof raw.lastActiveAt === 'number' && Number.isFinite(raw.lastActiveAt)
        ? raw.lastActiveAt
        : createdAt;
    return {
      id:
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim()
          : `sess-${raw.tokenHash.slice(0, 12)}`,
      tokenHash: raw.tokenHash,
      userId: raw.userId,
      authMode: raw.authMode === 'bearer' ? 'bearer' : 'cookie',
      deviceName:
        typeof raw.deviceName === 'string' && raw.deviceName.trim()
          ? raw.deviceName.trim()
          : parseDeviceNameFromUserAgent(raw.userAgent),
      userAgent: typeof raw.userAgent === 'string' ? raw.userAgent : '',
      ipAddress: typeof raw.ipAddress === 'string' ? raw.ipAddress : null,
      createdAt,
      expiresAt: raw.expiresAt,
      lastActiveAt,
      adminUnlockedUntil:
        typeof raw.adminUnlockedUntil === 'number' && Number.isFinite(raw.adminUnlockedUntil)
          ? raw.adminUnlockedUntil
          : null,
    };
  };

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
        const rec = hydrateRecord(item, now);
        if (rec && rec.expiresAt > now) {
          activeSessions.set(rec.tokenHash, rec);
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
    authMode: 'cookie' | 'bearer' = 'cookie',
    meta?: IssueSessionMeta
  ): Promise<{ token: string; expiresAt: number; sessionId: string }> => {
    const token = signSessionToken(userId, signingSecret);
    const tokenHash = hashSessionToken(token);
    const now = meta?.nowMs ?? Date.now();
    const expiresAt = now + SESSION_TTL_MS;
    const sessionId = `sess-${crypto.randomUUID().slice(0, 12)}`;
    const userAgent = meta?.userAgent ? String(meta.userAgent).slice(0, 280) : '';
    const deviceName =
      meta?.deviceName?.trim() || parseDeviceNameFromUserAgent(userAgent);
    const ipAddress = meta?.ipAddress ? String(meta.ipAddress).slice(0, 64) : null;

    const record: SessionRecord = {
      id: sessionId,
      tokenHash,
      userId,
      authMode,
      deviceName,
      userAgent,
      ipAddress,
      createdAt: now,
      expiresAt,
      lastActiveAt: now,
      adminUnlockedUntil: null,
    };

    activeSessions.set(tokenHash, record);
    if (remoteStore.isRemoteActive()) {
      const saved = await remoteStore.saveSession(record);
      if (!saved) {
        activeSessions.delete(tokenHash);
        throw new Error('SESSION_PERSIST_FAILED');
      }
    } else {
      persistLocalSessions();
    }
    return { token, expiresAt, sessionId };
  };

  const markSessionAdminUnlocked = async (
    token: string,
    unlockedUntilMs: number
  ): Promise<void> => {
    if (!token) return;
    const tokenHash = hashSessionToken(token);
    const rec = activeSessions.get(tokenHash);
    if (!rec) return;
    rec.adminUnlockedUntil = unlockedUntilMs;
    activeSessions.set(tokenHash, rec);
    if (remoteStore.isRemoteActive()) {
      await remoteStore.touchSession(tokenHash, rec.expiresAt, rec.lastActiveAt, {
        adminUnlockedUntil: unlockedUntilMs,
      });
    } else {
      persistLocalSessions();
    }
  };

  const revokeToken = async (token: string): Promise<void> => {
    if (!token) return;
    const tokenHash = hashSessionToken(token);
    activeSessions.delete(tokenHash);
    if (remoteStore.isRemoteActive()) {
      await remoteStore.deleteSession(tokenHash);
    } else {
      persistLocalSessions();
    }
  };

  const revokeSessionById = async (
    userId: string,
    sessionId: string
  ): Promise<boolean> => {
    let targetHash: string | null = null;
    for (const [tokenHash, rec] of activeSessions.entries()) {
      if (rec.userId === userId && rec.id === sessionId) {
        targetHash = tokenHash;
        break;
      }
    }

    if (!targetHash && remoteStore.isRemoteActive()) {
      const remoteList = (await remoteStore.loadUserSessions(userId)) ?? [];
      const match = remoteList.find((r) => r.userId === userId && r.id === sessionId);
      if (match) {
        targetHash = match.tokenHash;
      }
    }

    if (!targetHash) return false;
    activeSessions.delete(targetHash);
    if (remoteStore.isRemoteActive()) {
      await remoteStore.deleteSession(targetHash);
    } else {
      persistLocalSessions();
    }
    return true;
  };

  const revokeUserSessions = async (userId: string): Promise<void> => {
    for (const [tokenHash, rec] of activeSessions.entries()) {
      if (rec.userId === userId) {
        activeSessions.delete(tokenHash);
      }
    }
    if (remoteStore.isRemoteActive()) {
      await remoteStore.deleteUserSessions(userId);
    } else {
      persistLocalSessions();
    }
  };

  const listUserSessions = async (
    userId: string,
    currentSessionId?: string
  ): Promise<DeviceSessionSummary[]> => {
    const now = Date.now();
    const merged = new Map<string, SessionRecord>();

    if (remoteStore.isRemoteActive()) {
      const remoteRows = (await remoteStore.loadUserSessions(userId)) ?? [];
      for (const row of remoteRows) {
        const rec = hydrateRecord(row, now);
        if (rec && rec.userId === userId && rec.expiresAt > now) {
          merged.set(rec.tokenHash, rec);
          activeSessions.set(rec.tokenHash, rec);
        }
      }
    }

    for (const [tokenHash, rec] of activeSessions.entries()) {
      if (rec.userId === userId && rec.expiresAt > now) {
        merged.set(tokenHash, rec);
      }
    }

    return Array.from(merged.values())
      .map((rec): DeviceSessionSummary => ({
        id: rec.id,
        deviceName: rec.deviceName || 'Unknown device',
        createdAt: new Date(rec.createdAt).toISOString(),
        lastActiveAt: new Date(rec.lastActiveAt).toISOString(),
        expiresAt: new Date(rec.expiresAt).toISOString(),
        isCurrent: Boolean(currentSessionId && rec.id === currentSessionId),
      }))
      .sort((a, b) => {
        if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
        return Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt);
      });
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
    nowMs = Date.now(),
    options?: { forceExtend?: boolean }
  ): Promise<ResolvedSessionResult> => {
    const { token, authMethod } = resolveToken(req);
    if (!token || !authMethod) return {};

    const tokenHash = hashSessionToken(token);
    let rec = activeSessions.get(tokenHash);

    if (!rec && remoteStore.isRemoteActive()) {
      if (remoteStore.findSessionDetailed) {
        const remoteRes = await remoteStore.findSessionDetailed(tokenHash);
        if (!remoteRes.ok) {
          return { transientStorageError: true };
        }
        if (remoteRes.data && remoteRes.data.expiresAt > nowMs) {
          const hydrated = hydrateRecord(remoteRes.data, nowMs);
          if (hydrated) {
            rec = hydrated;
            activeSessions.set(tokenHash, hydrated);
          }
        }
      } else {
        const remote = await remoteStore.findSession(tokenHash);
        if (remote && remote.expiresAt > nowMs) {
          const hydrated = hydrateRecord(remote, nowMs);
          if (hydrated) {
            rec = hydrated;
            activeSessions.set(tokenHash, hydrated);
          }
        }
      }
    }

    if (!rec || rec.expiresAt <= nowMs) {
      if (rec) {
        activeSessions.delete(tokenHash);
        if (remoteStore.isRemoteActive()) {
          void remoteStore.deleteSession(tokenHash).catch(() => {});
        } else {
          persistLocalSessions();
        }
      }
      return { hadInvalidCookie: authMethod === 'cookie' };
    }

    if (!verifySessionTokenSignature(token, rec.userId, signingSecret)) {
      activeSessions.delete(tokenHash);
      if (remoteStore.isRemoteActive()) {
        void remoteStore.deleteSession(tokenHash).catch(() => {});
      } else {
        persistLocalSessions();
      }
      return { hadInvalidCookie: authMethod === 'cookie' };
    }

    const userRes = await aurixDb.ensureUserLoadedDetailed(rec.userId);
    if (!userRes.ok) {
      return { transientStorageError: true };
    }
    const user = userRes.data;
    if (!user || user.isSuspended) {
      return { hadInvalidCookie: authMethod === 'cookie' };
    }

    // Rolling 365-day expiry extension whenever the app opens (/api/auth/me) or periodically during activity
    let shouldRefreshCookie = false;
    const clientIp = extractTrustedClientIp(req);
    if (options?.forceExtend || nowMs - rec.lastActiveAt >= SESSION_SLIDING_REFRESH_MS) {
      rec.expiresAt = nowMs + SESSION_TTL_MS;
      rec.lastActiveAt = nowMs;
      if (clientIp) rec.ipAddress = clientIp;
      activeSessions.set(tokenHash, rec);
      shouldRefreshCookie = authMethod === 'cookie';
      if (remoteStore.isRemoteActive()) {
        void remoteStore
          .touchSession(tokenHash, rec.expiresAt, nowMs, {
            ipAddress: rec.ipAddress ?? null,
            adminUnlockedUntil: rec.adminUnlockedUntil ?? null,
          })
          .catch(() => {});
      } else {
        persistLocalSessions();
      }
    }

    return {
      user,
      authMethod,
      token,
      sessionId: rec.id,
      sessionRecord: rec,
      expiresAt: rec.expiresAt,
      shouldRefreshCookie,
    };
  };

  const getAdminPath = (): string =>
    resolvePrivateAdminPath(getEnv().ADMIN_PATH, signingSecret);

  const buildPanelDescriptor = (allowed: boolean) =>
    allowed
      ? {
          path: getAdminPath(),
          scriptUrl: '/api/console-assets/bundle.js',
          cssUrl: '/api/console-assets/bundle.css',
          label: 'Admin',
        }
      : undefined;

  const getActiveUserStats = (nowMs = Date.now()): { activeNow: number; activeLast24h: number } => {
    const nowCutoff = nowMs - 15 * 60 * 1000;
    const dayCutoff = nowMs - 24 * 60 * 60 * 1000;
    const activeNowIds = new Set<string>();
    const active24hIds = new Set<string>();

    for (const rec of activeSessions.values()) {
      if (rec.expiresAt <= nowMs) continue;
      if (rec.lastActiveAt >= nowCutoff) activeNowIds.add(rec.userId);
      if (rec.lastActiveAt >= dayCutoff) active24hIds.add(rec.userId);
    }
    for (const u of aurixDb.state.users) {
      if (u.isSuspended) continue;
      if (u.isOnline) activeNowIds.add(u.id);
      const lastSeen = u.lastSeenAt ? Date.parse(u.lastSeenAt) : 0;
      if (Number.isFinite(lastSeen)) {
        if (lastSeen >= nowCutoff) activeNowIds.add(u.id);
        if (lastSeen >= dayCutoff) active24hIds.add(u.id);
      }
    }
    return {
      activeNow: activeNowIds.size,
      activeLast24h: active24hIds.size,
    };
  };

  const evaluateAdminForRequest = (
    req: Request,
    user?: StoredUser | null
  ): OwnerAdminAccessResult =>
    evaluateOwnerAdminAccess({
      user,
      env: getEnv(),
      clientIp: extractTrustedClientIp(req),
      enforceIpRule: aurixDb.getEnforceAdminIpRule(),
      verifiedAdminUserIds: aurixDb.getVerifiedAdminUserIds(),
    });

  const isMutationMethod = (method: string): boolean =>
    method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';

  const attachOptionalAuth = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void resolveSessionFromRequest(req)
      .then((resolved) => {
        if (resolved.transientStorageError) {
          next();
          return;
        }
        if (resolved.hadInvalidCookie) {
          clearSessionCookie(req, res, { forceSecure: isProduction });
        } else if (resolved.shouldRefreshCookie && resolved.token) {
          setSessionCookie(req, res, resolved.token, { forceSecure: isProduction });
        }
        req.user = resolved.user;
        req.authMethod = resolved.authMethod;
        req.sessionToken = resolved.token;
        req.sessionId = resolved.sessionId;
        req.sessionRecord = resolved.sessionRecord;
        req.sessionExpiresAt = resolved.expiresAt;
        next();
      })
      .catch(next);
  };

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void resolveSessionFromRequest(req)
      .then((resolved) => {
        if (resolved.transientStorageError) {
          res.status(503).json({
            error: 'Account storage is temporarily unavailable. Please try again in a moment.',
            temporaryUnavailable: true,
          });
          return;
        }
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
        req.sessionId = resolved.sessionId;
        req.sessionRecord = resolved.sessionRecord;
        req.sessionExpiresAt = resolved.expiresAt;
        next();
      })
      .catch(next);
  };

  /**
   * Owner-only admin gate (checks signed-in allowlist + optional IP rule).
   * Returns a standard 404 to everyone who is not the verified owner, and logs blocked attempts.
   */
  const requireOwnerAdmin = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Cache-Control', 'no-store');
    void resolveSessionFromRequest(req)
      .then((resolved) => {
        const clientIp = extractTrustedClientIp(req);
        const adminCheck = evaluateAdminForRequest(req, resolved.user ?? null);

        if (!resolved.user || !adminCheck.allowed) {
          aurixDb.addBlockedAdminAuditLog({
            user: resolved.user ?? null,
            clientIp,
            path: req.originalUrl || req.path,
            reason: adminCheck.reason ?? 'unauthorized',
          });
          res.status(404).json({ error: 'Not found.' });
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
        req.sessionId = resolved.sessionId;
        req.sessionRecord = resolved.sessionRecord;
        req.sessionExpiresAt = resolved.expiresAt;
        req.adminAccess = adminCheck;
        next();
      })
      .catch(next);
  };

  /**
   * Full admin action gate: owner/verified admin (+ optional IP rule) AND 30-minute re-auth unlock.
   */
  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction): void => {
    requireOwnerAdmin(req, res, () => {
      const unlockedUntil = req.sessionRecord?.adminUnlockedUntil ?? 0;
      const configuredPasscode = String(getEnv().ADMIN_PASSCODE || '').trim();
      const requireReauth = Boolean(configuredPasscode) || aurixDb.isAdminClaimed();
      if (requireReauth && unlockedUntil <= Date.now()) {
        res.status(403).json({
          error: 'Re-enter your admin passcode or account password to unlock the dashboard.',
          requiresPasscode: true,
        });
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
    isStorageReady,
    getAdminPath,
    getEnv,
    buildPanelDescriptor,
    getActiveUserStats,
    evaluateAdminForRequest,
    issueSessionToken,
    markSessionAdminUnlocked,
    listUserSessions,
    revokeSessionById,
    revokeUserSessions,
    revokeToken,
    resolveSessionFromRequest,
    attachOptionalAuth,
    requireAuth,
    requireOwnerAdmin,
    requireAdmin,
  };
}

export function registerAuthRoutes(app: Express, auth: AuthManager): void {
  // POST /api/auth/register
  app.post('/api/auth/register', async (req, res) => {
    try {
      // Never create accounts in production when Supabase is disconnected (would be lost on restart)
      if (auth.isProduction && !auth.isStorageReady()) {
        return res.status(503).json({
          error: "Server storage isn't connected yet. Please try again later.",
          storageBlocked: true,
        });
      }

      const clientIp = extractTrustedClientIp(req) || 'unknown';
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

      // Enforce Admin-configured sign-up & invite code controls
      const signupSettings = aurixDb.getAdminSettings();
      if (signupSettings.allowSignups === false) {
        return res.status(403).json({
          error: 'New sign-ups are currently paused.',
          signupsDisabled: true,
        });
      }
      if (signupSettings.requireInviteCode) {
        const expectedCode = String(signupSettings.inviteCode || '').trim();
        const providedCode = String(body.inviteCode ?? '').trim();
        if (!expectedCode || !providedCode || !constantTimeEquals(providedCode, expectedCode)) {
          return res.status(403).json({
            error: 'A valid invite code is required to sign up.',
            fieldErrors: { inviteCode: 'Invalid invite code' },
          });
        }
      }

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

      const availability = await aurixDb.checkUserAvailability(email, username);
      if (!availability.ok) {
        return res.status(503).json({
          error: 'Unable to reach account storage right now. Please try again in a moment.',
          temporaryUnavailable: true,
        });
      }
      if (availability.conflict === 'email') {
        return res.status(409).json({
          error: 'An account with this email already exists',
          fieldErrors: { email: 'An account with this email already exists' },
        });
      }
      if (availability.conflict === 'username') {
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
        emailVerified: true,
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
        lastSeenAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      aurixDb.state.users.push(newUser);

      // Persist user to Supabase BEFORE creating notifications/sessions so FK and durability are guaranteed
      const persistRes = await aurixDb.persistUserStrict(newUser);
      if (!persistRes.ok) {
        aurixDb.rollbackUnpersistedUser(userId);
        if (persistRes.conflict === 'email') {
          return res.status(409).json({
            error: 'An account with this email already exists',
            fieldErrors: { email: 'An account with this email already exists' },
          });
        }
        if (persistRes.conflict === 'username') {
          return res.status(409).json({
            error: 'Username is already taken',
            fieldErrors: { username: 'Username is already taken' },
          });
        }
        if (persistRes.conflict === 'unique') {
          return res.status(409).json({
            error: 'An account with that email or username already exists.',
          });
        }
        return res.status(503).json({
          error: 'Unable to save your account right now. Please try again in a moment.',
          temporaryUnavailable: true,
        });
      }

      let sessionResult: { token: string; expiresAt: number; sessionId: string };
      try {
        sessionResult = await auth.issueSessionToken(userId, 'cookie', {
          userAgent: req.get('user-agent'),
          ipAddress: clientIp,
        });
      } catch (sessionErr) {
        console.error('[AURIX auth/register] Session creation failed after user insert; rolling back user:', sessionErr);
        aurixDb.rollbackUnpersistedUser(userId);
        await aurixDb.removeUser(userId).catch(() => {});
        return res.status(503).json({
          error: 'Unable to start your session right now. Please try again in a moment.',
          temporaryUnavailable: true,
        });
      }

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
        'Your account is active. You can update your password or manage your signed-in devices anytime in Profile & Settings.'
      );

      auth.signupQuotaLimiter.recordSignup(clientIp);
      auth.registerLimiter.resetKeys([ipKey]);
      const { token, expiresAt, sessionId } = sessionResult;
      setSessionCookie(req, res, token, { forceSecure: auth.isProduction });

      const adminCheck = auth.evaluateAdminForRequest(req, newUser);
      const panel = auth.buildPanelDescriptor(adminCheck.allowed);
      return res.status(201).json({
        token,
        expiresAt,
        sessionId,
        user: aurixDb.sanitizeUser(newUser, { isOwnerAdmin: adminCheck.allowed }),
        ...(panel ? { panel, adminPath: panel.path } : {}),
      });
    } catch (err) {
      console.error('[AURIX auth/register] Account creation failed:', err);
      return res.status(500).json({
        error: 'Something went wrong while creating your account. Please try again.',
      });
    }
  });

  // POST /api/auth/login (accepts username or email, case-insensitive)
  app.post('/api/auth/login', async (req, res) => {
    try {
      if (auth.isProduction && !auth.isStorageReady()) {
        return res.status(503).json({
          error: "Server storage isn't connected yet",
          storageBlocked: true,
        });
      }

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

      const clientIp = extractTrustedClientIp(req) || 'unknown';
      const ipKey = `login-ip:${clientIp}`;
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

      const normalizedId = validation.identifier.trim().toLowerCase();
      const userLookup = await aurixDb.findOrLoadUserByIdentifier(normalizedId);
      if (!userLookup.ok) {
        return res.status(503).json({
          error: 'Account storage is temporarily unavailable. Please try again in a moment.',
          temporaryUnavailable: true,
        });
      }
      const user = userLookup.data;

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
        return res.status(401).json({
          error: 'No account found for that username or email',
        });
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
        return res.status(401).json({ error: 'Wrong password' });
      }

      if (user.isSuspended) {
        return res.status(403).json({ error: 'This account has been suspended by moderation.' });
      }

      // Transparently upgrade legacy scrypt password hashes to bcrypt on successful login
      const upgradedLegacyHash = isLegacyScryptHash(user.passwordHash);
      if (upgradedLegacyHash) {
        user.passwordHash = hashSecret(validation.password);
      }

      auth.loginLimiter.resetKeys(keys);
      user.isOnline = true;
      user.lastSeenAt = new Date().toISOString();
      await ensureFreshSignedAvatarUrl(user);
      const loginPersist = await aurixDb.persistUserStrict(user);
      if (!loginPersist.ok && upgradedLegacyHash) {
        return res.status(503).json({
          error: 'Account storage is temporarily unavailable. Please try again in a moment.',
          temporaryUnavailable: true,
        });
      }

      let sessionResult: { token: string; expiresAt: number; sessionId: string };
      try {
        sessionResult = await auth.issueSessionToken(user.id, 'cookie', {
          userAgent: req.get('user-agent'),
          ipAddress: clientIp,
        });
      } catch (sessionErr) {
        console.error('[AURIX auth/login] Failed to persist login session:', sessionErr);
        return res.status(503).json({
          error: 'Unable to start your session right now. Please try again in a moment.',
          temporaryUnavailable: true,
        });
      }
      const { token, expiresAt, sessionId } = sessionResult;
      setSessionCookie(req, res, token, { forceSecure: auth.isProduction });

      const adminCheck = auth.evaluateAdminForRequest(req, user);
      const panel = auth.buildPanelDescriptor(adminCheck.allowed);
      return res.json({
        token,
        expiresAt,
        sessionId,
        user: aurixDb.sanitizeUser(user, { isOwnerAdmin: adminCheck.allowed }),
        ...(panel ? { panel, adminPath: panel.path } : {}),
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

  // GET /api/auth/me (called on every app load before showing Sign In; extends rolling 365-day session)
  app.get('/api/auth/me', async (req: AuthedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      const resolved = await auth.resolveSessionFromRequest(req, Date.now(), {
        forceExtend: true,
      });
      if (resolved.transientStorageError) {
        return res.status(503).json({
          error: 'Account storage is temporarily unavailable. Please retry shortly.',
          temporaryUnavailable: true,
        });
      }
      if (!resolved.user) {
        if (resolved.hadInvalidCookie) {
          clearSessionCookie(req, res, { forceSecure: auth.isProduction });
        }
        return res.status(401).json({
          error: 'Your session has expired. Please sign in again.',
          sessionExpired: true,
        });
      }

      if (resolved.authMethod === 'cookie' && resolved.token) {
        setSessionCookie(req, res, resolved.token, { forceSecure: auth.isProduction });
      }

      await ensureFreshSignedAvatarUrl(resolved.user);
      aurixDb.touchUserLastSeen(resolved.user.id);
      const adminCheck = auth.evaluateAdminForRequest(req, resolved.user);
      const panel = auth.buildPanelDescriptor(adminCheck.allowed);
      return res.json({
        user: aurixDb.sanitizeUser(resolved.user, { isOwnerAdmin: adminCheck.allowed }),
        authMethod: resolved.authMethod ?? 'cookie',
        expiresAt: resolved.expiresAt ?? Date.now() + SESSION_TTL_MS,
        sessionId: resolved.sessionId ?? null,
        ...(panel ? { panel, adminPath: panel.path } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/auth/sessions (Profile > Devices)
  app.get('/api/auth/sessions', auth.requireAuth, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sessions = await auth.listUserSessions(req.user!.id, req.sessionId);
    return res.json({ sessions });
  });

  // DELETE /api/auth/sessions/:sessionId (Sign out a single device)
  app.delete('/api/auth/sessions/:sessionId', auth.requireAuth, async (req: AuthedRequest, res) => {
    const targetSessionId = String(req.params.sessionId || '').trim();
    if (!targetSessionId) {
      return res.status(400).json({ error: 'Invalid device session ID.' });
    }
    const revokedCurrent = Boolean(req.sessionId && req.sessionId === targetSessionId);
    const removed = await auth.revokeSessionById(req.user!.id, targetSessionId);
    if (!removed) {
      return res.status(404).json({ error: 'Device session not found.' });
    }
    if (revokedCurrent) {
      clearSessionCookie(req, res, { forceSecure: auth.isProduction });
    }
    return res.json({ ok: true, revokedCurrent });
  });

  // POST /api/auth/sessions/revoke-all (Sign out everywhere)
  app.post('/api/auth/sessions/revoke-all', auth.requireAuth, async (req: AuthedRequest, res) => {
    await auth.revokeUserSessions(req.user!.id);
    clearSessionCookie(req, res, { forceSecure: auth.isProduction });
    return res.json({ ok: true });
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

    const previousPasswordHash = user.passwordHash;
    user.passwordHash = hashSecret(newPassword);
    const pwPersist = await aurixDb.persistUserStrict(user);
    if (!pwPersist.ok) {
      user.passwordHash = previousPasswordHash;
      return res.status(503).json({
        error: 'Unable to update your password right now. Please try again in a moment.',
        temporaryUnavailable: true,
      });
    }
    await auth.revokeUserSessions(user.id);
    const { token: freshToken, expiresAt, sessionId } = await auth.issueSessionToken(
      user.id,
      req.authMethod ?? 'cookie',
      {
        userAgent: req.get('user-agent'),
        ipAddress: extractTrustedClientIp(req),
      }
    );
    setSessionCookie(req, res, freshToken, { forceSecure: auth.isProduction });

    aurixDb.addNotification(
      user.id,
      'security',
      'Password updated',
      'Your AURIX password was changed and older sessions were signed out.'
    );
    aurixDb.save();

    const adminCheck = auth.evaluateAdminForRequest(req, user);
    return res.json({
      ok: true,
      token: freshToken,
      expiresAt,
      sessionId,
      user: aurixDb.sanitizeUser(user, { isOwnerAdmin: adminCheck.allowed }),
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
      if (typeof p.hideBadgesFromFriends === 'boolean') {
        user.preferences.hideBadgesFromFriends = p.hideBadgesFromFriends;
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
    const adminCheck = auth.evaluateAdminForRequest(req, user);
    return res.json({ user: aurixDb.sanitizeUser(user, { isOwnerAdmin: adminCheck.allowed }) });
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

          const adminCheck = auth.evaluateAdminForRequest(req, user);
          return res.json({ user: aurixDb.sanitizeUser(user, { isOwnerAdmin: adminCheck.allowed }) });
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

          const adminCheck = auth.evaluateAdminForRequest(req, user);
          return res.json({ user: aurixDb.sanitizeUser(user, { isOwnerAdmin: adminCheck.allowed }) });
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
      const adminCheck = auth.evaluateAdminForRequest(req, user);
      return res.json({ user: aurixDb.sanitizeUser(user, { isOwnerAdmin: adminCheck.allowed }) });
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
}

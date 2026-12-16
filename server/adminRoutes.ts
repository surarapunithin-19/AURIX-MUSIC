import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { FilmIndustry, Track } from '../src/types/aurix.ts';
import {
  buildDailyStatsCsv,
  buildUsersCsv,
  dailyMetrics,
  generateTemporaryPassword,
  getActiveAnnouncement,
  getNextYouTubeQuotaResetInfo,
  maskJamRoomCode,
  paginateList,
  sanitizeServerErrorMessage,
  serverErrorLog,
} from './adminMetrics.ts';
import { ADMIN_UNLOCK_TTL_MS, AuthRateLimiter } from './authSecurity.ts';
import type { AuthManager, AuthedRequest } from './authRoutes.ts';
import {
  fetchIndustryTrendingFeed,
  normalizeIndustryFilter,
  prewarmIndustryTrending,
} from './industryTrending.ts';
import { clearHomeTrendingDerivedCaches } from './homeRoutes.ts';
import {
  extractTrustedClientIp,
  parseAllowedAdminIps,
  resolveServerMode,
  resolveSubdirWithFallback,
  verifyAdminPasscode,
} from './security.ts';
import { aurixDb, hashSecret, verifySecret } from './store.ts';
import { isSupabaseConfigured } from './supabaseSync.ts';
import {
  getYouTubeApiKeys,
  getYouTubeDiagnostic,
  isYouTubeConfigured,
} from './youtube.ts';
import { sharedSearchCache, youtubeKeyPool, youtubeQuota } from './youtubeQuota.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_STARTED_AT_MS = Date.now();
const SERVER_VERSION = '2.6.0';

export interface RegisterAdminRoutesOptions {
  auth: AuthManager;
  rateLimit: (maxRequests: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => void;
  isProduction: boolean;
  sessionSecretFromEnv: boolean;
  broadcastRoomState: (roomId: string) => void;
  adminBundleDir?: string;
}

const claimSchema = z.object({
  passcode: z.string().min(6).max(160),
});

const unlockSchema = z.object({
  passcode: z.string().min(1).max(160).optional(),
  password: z.string().min(1).max(160).optional(),
  credential: z.string().min(1).max(160).optional(),
});

const ipRuleSchema = z.object({
  enforceIpRule: z.boolean(),
});

const suspendSchema = z.object({
  suspend: z.boolean(),
});

const roleSchema = z.object({
  isAdmin: z.boolean(),
});

const signupSettingsSchema = z.object({
  allowSignups: z.boolean().optional(),
  requireInviteCode: z.boolean().optional(),
  inviteCode: z.string().max(64).optional(),
});

const quotaGuardSchema = z.object({
  quotaGuardPercent: z.number().int().min(10).max(95),
});

const clearTrackCacheSchema = z.object({
  query: z.string().trim().min(1).max(160),
});

const refreshTrendingSchema = z.object({
  industry: z
    .enum(['all', 'tollywood', 'bollywood', 'kollywood', 'sandalwood', 'rebelwood', 'bhaai', 'bob'])
    .optional(),
  refreshAll: z.boolean().optional(),
});

const blockContentSchema = z.object({
  kind: z.enum(['song', 'artist']),
  trackId: z.string().max(120).optional().nullable(),
  youtubeVideoId: z.string().max(32).optional().nullable(),
  title: z.string().max(200).optional().nullable(),
  artistName: z.string().max(200).optional().nullable(),
  reason: z.string().max(200).optional(),
});

const pinTrackSchema = z.object({
  trackId: z.string().min(1).max(160).optional(),
  track: z
    .object({
      id: z.string().min(1).max(160),
      title: z.string().min(1).max(200),
      artistName: z.string().min(1).max(200),
      albumTitle: z.string().max(200).optional(),
      coverUrl: z.string().max(500).optional(),
      youtubeVideoId: z.string().max(32).optional(),
      durationSeconds: z.number().min(30).max(3600).optional(),
      genre: z.string().max(80).optional(),
      industry: z.enum(['tollywood', 'bollywood', 'kollywood', 'sandalwood']).optional(),
    })
    .optional(),
});

const feedbackStatusSchema = z.object({
  status: z.enum(['new', 'done']),
});

const announcementSchema = z.object({
  message: z.string().max(200),
  startsAt: z.string().max(64).nullable().optional(),
  endsAt: z.string().max(64).nullable().optional(),
  clear: z.boolean().optional(),
});

const maintenanceSchema = z.object({
  enabled: z.boolean(),
  message: z.string().max(200).optional(),
});

const jamKickSchema = z.object({
  userId: z.string().min(1).max(120),
});

const SAFE_CONSOLE_ASSET_REGEX = /^[a-zA-Z0-9._-]+\.(?:js|css)$/;

function maskEmailPreview(email: string): string {
  const trimmed = String(email || '').trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 1) return '••••@••••';
  return `${trimmed.slice(0, 2)}••••${trimmed.slice(atIdx)}`;
}

async function probeEndpoint(
  name: string,
  fn: () => Promise<{ ok: boolean; detail: string }>
): Promise<{ service: string; ok: boolean; latencyMs: number; detail: string; checkedAt: string }> {
  const start = Date.now();
  try {
    const res = await fn();
    return {
      service: name,
      ok: res.ok,
      latencyMs: Date.now() - start,
      detail: sanitizeServerErrorMessage(res.detail),
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      service: name,
      ok: false,
      latencyMs: Date.now() - start,
      detail: sanitizeServerErrorMessage(err),
      checkedAt: new Date().toISOString(),
    };
  }
}

export function registerAdminRoutes(app: Express, options: RegisterAdminRoutesOptions): void {
  const { auth, isProduction, sessionSecretFromEnv, broadcastRoomState } = options;
  const { requireOwnerAdmin, requireAdmin } = auth;

  // Strict 5 failures -> 15-minute lockout limiter for admin claim & re-auth unlock
  const adminReauthLimiter = new AuthRateLimiter({
    maxFailures: 5,
    windowMs: 15 * 60 * 1000,
    lockoutMs: 15 * 60 * 1000,
  });

  const { isCompiledServer } = resolveServerMode({
    nodeEnv: process.env.NODE_ENV,
    importMetaUrl: import.meta.url,
  });

  const resolveAdminBundleDir = (): string =>
    options.adminBundleDir ??
    resolveSubdirWithFallback({
      serverDir: __dirname,
      cwd: process.cwd(),
      isCompiledServer,
      subdir: 'dist-admin',
      checkFile: 'bundle.js',
      exists: fs.existsSync,
    });

  let lastHealthChecks: Array<{
    service: string;
    ok: boolean;
    latencyMs: number;
    detail: string;
    checkedAt: string;
  }> = [];

  const buildIpRuleSummary = (req: AuthedRequest) => {
    const allowedIps = parseAllowedAdminIps(auth.getEnv().ADMIN_IPS);
    return {
      configuredCount: allowedIps.size,
      enforceIpRule: aurixDb.getEnforceAdminIpRule(),
      currentIp: extractTrustedClientIp(req) || 'unknown',
    };
  };

  // ---------------------------------------------------------------------------
  // PRIVATE ADMIN BUNDLE ASSETS (never in public dist/ or PWA precache)
  // Returns 404 to non-admins and signed-out visitors.
  // ---------------------------------------------------------------------------
  app.get('/api/console-assets/:filename', requireOwnerAdmin, (req: AuthedRequest, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!SAFE_CONSOLE_ASSET_REGEX.test(filename)) {
      return res.status(404).json({ error: 'Not found.' });
    }
    const baseDir = path.resolve(resolveAdminBundleDir());
    const targetPath = path.resolve(baseDir, filename);
    if (!targetPath.startsWith(`${baseDir}${path.sep}`) || !fs.existsSync(targetPath)) {
      return res.status(404).json({ error: 'Not found.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader(
      'Content-Type',
      filename.endsWith('.css')
        ? 'text/css; charset=utf-8'
        : 'application/javascript; charset=utf-8'
    );
    return res.sendFile(targetPath);
  });

  // ---------------------------------------------------------------------------
  // ONE-TIME FIRST ADMIN CLAIM (locks forever after first successful claim)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/claim', async (req: AuthedRequest, res) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('Cache-Control', 'no-store');

    const resolved = await auth.resolveSessionFromRequest(req);
    const configuredPasscode = String(auth.getEnv().ADMIN_PASSCODE || '').trim();
    const clientIp = extractTrustedClientIp(req) || 'unknown';

    // Completely invisible (404) if signed out, no passcode configured, or already claimed forever
    if (!resolved.user || !configuredPasscode || aurixDb.isAdminClaimed()) {
      return res.status(404).json({ error: 'Not found.' });
    }

    const keys = [`admin-claim-ip:${clientIp}`, `admin-claim-user:${resolved.user.id}`];
    const lockCheck = adminReauthLimiter.checkKeys(keys);
    if (!lockCheck.allowed) {
      res.setHeader('Retry-After', String(lockCheck.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many failed attempts. Try again in ${lockCheck.retryAfterMinutes} minutes.`,
        retryAfterMinutes: lockCheck.retryAfterMinutes,
      });
    }

    const parsed = claimSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a valid admin passcode (at least 6 characters).' });
    }

    const check = verifyAdminPasscode({
      envPasscode: configuredPasscode,
      providedPasscode: parsed.data.passcode,
    });
    if (!check.ok) {
      const failState = adminReauthLimiter.recordFailure(keys);
      aurixDb.addBlockedAdminAuditLog({
        user: resolved.user,
        clientIp,
        path: '/api/admin/claim',
        reason: 'invalid_claim_passcode',
      });
      if (!failState.allowed) {
        res.setHeader('Retry-After', String(failState.retryAfterSeconds));
        return res.status(429).json({
          error: `Too many failed attempts. Locked for ${failState.retryAfterMinutes} minutes.`,
          retryAfterMinutes: failState.retryAfterMinutes,
        });
      }
      return res.status(403).json({ error: 'Incorrect administrator passcode.' });
    }

    const claimed = await aurixDb.claimFirstAdmin(resolved.user.id);
    if (!claimed) {
      return res.status(404).json({ error: 'Not found.' });
    }

    adminReauthLimiter.resetKeys(keys);
    const unlockedUntil = Date.now() + ADMIN_UNLOCK_TTL_MS;
    if (resolved.token) {
      await auth.markSessionAdminUnlocked(resolved.token, unlockedUntil);
    }

    const adminUser = aurixDb.sanitizeUser(resolved.user, { isOwnerAdmin: true });
    aurixDb.addAuditLog(
      adminUser,
      'ADMIN_FIRST_CLAIM',
      'user',
      resolved.user.id,
      `First admin claimed by @${resolved.user.username}; claim endpoint permanently locked`,
      { ipAddress: clientIp, outcome: 'allowed' }
    );

    const panel = auth.buildPanelDescriptor(true);
    return res.json({
      ok: true,
      claimed: true,
      unlocked: true,
      unlockedUntil,
      user: adminUser,
      ...(panel ? { panel, adminPath: panel.path } : {}),
    });
  });

  // ---------------------------------------------------------------------------
  // STATUS & 30-MINUTE RE-AUTH UNLOCK (passcode OR admin's account password)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/status', requireOwnerAdmin, (req: AuthedRequest, res) => {
    const configuredPasscode = Boolean(String(auth.getEnv().ADMIN_PASSCODE || '').trim());
    const passcodeRequired = configuredPasscode || aurixDb.isAdminClaimed();
    const unlockedUntil = req.sessionRecord?.adminUnlockedUntil ?? null;
    const unlocked = !passcodeRequired || Boolean(unlockedUntil && unlockedUntil > Date.now());
    return res.json({
      isAdmin: true,
      passcodeRequired,
      acceptsPassword: true,
      unlocked,
      unlockedUntil: unlocked ? unlockedUntil : null,
      adminPath: auth.getAdminPath(),
      ipRule: buildIpRuleSummary(req),
      persistenceStatus: aurixDb.getPersistenceStatus(isProduction),
      sessionSecretFromEnv,
      claimed: aurixDb.isAdminClaimed(),
    });
  });

  app.post('/api/admin/unlock', requireOwnerAdmin, async (req: AuthedRequest, res) => {
    const configuredPasscode = String(auth.getEnv().ADMIN_PASSCODE || '').trim();
    const clientIp = extractTrustedClientIp(req) || 'unknown';
    const keys = [`admin-unlock-ip:${clientIp}`, `admin-unlock-user:${req.user!.id}`];

    const lockCheck = adminReauthLimiter.checkKeys(keys);
    if (!lockCheck.allowed) {
      res.setHeader('Retry-After', String(lockCheck.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many failed attempts. Locked for ${lockCheck.retryAfterMinutes} minutes.`,
        retryAfterMinutes: lockCheck.retryAfterMinutes,
      });
    }

    const parsed = unlockSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter your admin passcode or account password.' });
    }

    const credential = String(
      parsed.data.passcode ?? parsed.data.password ?? parsed.data.credential ?? ''
    ).trim();

    if (!configuredPasscode && !aurixDb.isAdminClaimed() && !credential) {
      const unlockedUntil = Date.now() + ADMIN_UNLOCK_TTL_MS;
      if (req.sessionToken) {
        await auth.markSessionAdminUnlocked(req.sessionToken, unlockedUntil);
      }
      return res.json({ ok: true, unlocked: true, unlockedUntil });
    }

    if (!credential) {
      return res.status(400).json({ error: 'Enter your admin passcode or account password.' });
    }

    const passcodeValid = configuredPasscode
      ? verifyAdminPasscode({ envPasscode: configuredPasscode, providedPasscode: credential }).ok
      : false;
    const passwordValid = verifySecret(credential, req.user!.passwordHash);

    if (!passcodeValid && !passwordValid) {
      const failState = adminReauthLimiter.recordFailure(keys);
      aurixDb.addAuditLog(
        aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
        'ADMIN_UNLOCK_FAILED',
        'admin_console',
        req.user!.id,
        `Failed dashboard re-auth attempt from IP ${clientIp}`,
        { ipAddress: clientIp, outcome: 'blocked' }
      );
      if (!failState.allowed) {
        res.setHeader('Retry-After', String(failState.retryAfterSeconds));
        return res.status(429).json({
          error: `Too many failed attempts. Locked for ${failState.retryAfterMinutes} minutes.`,
          retryAfterMinutes: failState.retryAfterMinutes,
        });
      }
      return res.status(403).json({ error: 'Incorrect passcode or account password.' });
    }

    adminReauthLimiter.resetKeys(keys);
    const unlockedUntil = Date.now() + ADMIN_UNLOCK_TTL_MS;
    if (req.sessionToken) {
      await auth.markSessionAdminUnlocked(req.sessionToken, unlockedUntil);
    }

    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'ADMIN_UNLOCKED',
      'admin_console',
      req.user!.id,
      `Unlocked admin dashboard for 30m via ${passcodeValid ? 'passcode' : 'account password'}`,
      { ipAddress: clientIp, outcome: 'allowed' }
    );

    return res.json({
      ok: true,
      unlocked: true,
      unlockedUntil,
    });
  });

  app.post('/api/admin/lock', requireOwnerAdmin, async (req: AuthedRequest, res) => {
    if (req.sessionToken) {
      await auth.markSessionAdminUnlocked(req.sessionToken, 0);
    }
    return res.json({ ok: true, unlocked: false });
  });

  app.patch('/api/admin/settings/ip-rule', requireOwnerAdmin, async (req: AuthedRequest, res) => {
    const parsed = ipRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid IP rule setting.' });
    }
    const saved = await aurixDb.setEnforceAdminIpRule(parsed.data.enforceIpRule);
    const clientIp = extractTrustedClientIp(req) || 'unknown';
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'ADMIN_IP_RULE_UPDATED',
      'admin_settings',
      'enforce_admin_ip_rule',
      `Admin IP rule turned ${saved ? 'ON' : 'OFF'}`,
      { ipAddress: clientIp, outcome: 'allowed' }
    );
    return res.json({
      ok: true,
      enforceIpRule: saved,
      ipRule: buildIpRuleSummary(req),
    });
  });

  // ---------------------------------------------------------------------------
  // OVERVIEW (cards + 7-day chart series)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, (req: AuthedRequest, res) => {
    const s = aurixDb.state;
    const nowMs = Date.now();
    const weekAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    const keys = getYouTubeApiKeys();
    const quotaStatus = youtubeQuota.getStatus(nowMs, Math.max(1, keys.length));
    const quotaReset = getNextYouTubeQuotaResetInfo(nowMs);
    const keyStatuses = youtubeKeyPool.getKeyStatuses(keys, nowMs);
    const activeUserStats = auth.getActiveUserStats(nowMs);
    const todayMetrics = dailyMetrics.getToday(nowMs);
    const last7Days = dailyMetrics.getLastNDays(7, nowMs);
    const cacheHitRate = dailyMetrics.getCacheHitRate(nowMs);
    const settings = aurixDb.getAdminSettings();
    const newSignupsWeek = s.users.filter((u) => {
      const t = Date.parse(u.createdAt);
      return Number.isFinite(t) && t >= weekAgoMs;
    }).length;
    const totalPlays = s.tracks.reduce((sum, t) => sum + t.playCount, 0);
    const activeJamRooms = s.jamRooms.filter((r) => r.isActive);
    const feedbackList = s.userFeedback ?? [];
    const newFeedbackCount = feedbackList.filter((f) => (f.status ?? 'new') === 'new').length;
    const percentUsed =
      quotaStatus.dailyLimit > 0
        ? Math.min(100, Math.round((quotaStatus.unitsUsed / quotaStatus.dailyLimit) * 1000) / 10)
        : 0;

    const normalizedKeyStatuses = keyStatuses.map((k) => ({
      ...k,
      keyIndex: k.index,
      isActive: k.active,
    }));
    const normalizedDailySeries = last7Days.map((d) => ({
      ...d,
      date: d.dateKey,
    }));

    return res.json({
      overview: {
        quota: {
          ...quotaStatus,
          percentUsed,
          quotaGuardPercent: youtubeQuota.getQuotaGuardPercent(),
          resetLabel: quotaReset.label,
          resetsInMinutes: quotaReset.resetsInMinutes,
          keys: normalizedKeyStatuses,
        },
        today: {
          plays: todayMetrics.plays,
          searches: todayMetrics.searches,
          quotaUnits: todayMetrics.quotaUnits,
        },
        users: {
          total: s.users.length,
          activeNow: activeUserStats.activeNow,
          activeLast24h: activeUserStats.activeLast24h,
          newThisWeek: newSignupsWeek,
        },
        activeJamRooms: activeJamRooms.length,
        uptimeSeconds: Math.floor((nowMs - SERVER_STARTED_AT_MS) / 1000),
        serverVersion: SERVER_VERSION,
        cacheHitRate: cacheHitRate.percent,
        cacheHitStats: cacheHitRate,
        cacheCounts: {
          matchedVideos: Object.keys(s.matchedVideoCache).length,
          searchEntries: sharedSearchCache.size(),
        },
        newFeedbackCount,
        blockedCount: aurixDb.getBlockedContent().length,
        pinnedCount: aurixDb.getPinnedTracks().length,
      },
      dailySeries: normalizedDailySeries,
      signupSettings: {
        allowSignups: settings.allowSignups !== false,
        requireInviteCode: Boolean(settings.requireInviteCode),
        hasInviteCode: Boolean(settings.inviteCode?.trim()),
        inviteCode: settings.inviteCode || '',
      },
      maintenance: {
        enabled: Boolean(settings.maintenanceMode),
        message: settings.maintenanceMessage || 'AURIX is getting a quick tune-up. Back soon!',
      },
      announcement: settings.announcement ?? null,
      activeAnnouncement: getActiveAnnouncement(settings.announcement, nowMs),
      // Backward-compatible summary fields
      stats: {
        totalUsers: s.users.length,
        activeUsers: activeUserStats.activeNow,
        totalTracks: s.tracks.length,
        pendingTracks: s.tracks.filter((t) => t.approvalStatus === 'pending').length,
        totalArtists: s.artists.length,
        totalAlbums: s.albums.length,
        totalPlaylists: s.playlists.length,
        activeJamRooms: activeJamRooms.length,
        openReports: s.reports.filter((r) => r.status === 'open').length,
        totalPlays,
      },
      youtubeConfigured: isYouTubeConfigured(),
      youtubeStatus: getYouTubeDiagnostic(),
      youtubeQuota: quotaStatus,
      supabaseConfigured: isSupabaseConfigured(),
      persistenceStatus: aurixDb.getPersistenceStatus(isProduction),
      ipRule: buildIpRuleSummary(req),
      adminPath: auth.getAdminPath(),
      sessionSecretFromEnv,
      auditLogs: s.adminAuditLogs.slice(0, 25),
    });
  });

  // ---------------------------------------------------------------------------
  // USERS (paginated, emails hidden by default, reveal audited, temp pw, delete)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/users', requireAdmin, (req: AuthedRequest, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const filter = String(req.query.filter || 'all').toLowerCase();
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);

    const playsByUser = new Map<string, number>();
    for (const entry of aurixDb.state.listeningHistory) {
      playsByUser.set(entry.userId, (playsByUser.get(entry.userId) ?? 0) + 1);
    }

    const mapped = aurixDb.state.users.map((u) => {
      const check = auth.evaluateAdminForRequest(req, u);
      const safe = aurixDb.sanitizeUser(u, { isOwnerAdmin: check.isAllowlisted });
      return {
        id: safe.id,
        displayName: safe.displayName,
        username: safe.username,
        avatarUrl: safe.avatarUrl,
        avatarId: safe.avatarId ?? null,
        roles: safe.roles,
        isAdmin: Boolean(safe.isAdmin),
        isSuspended: safe.isSuspended,
        isOnline: safe.isOnline,
        joinedAt: safe.createdAt,
        lastSeenAt: safe.lastSeenAt || safe.createdAt,
        playsCount: playsByUser.get(u.id) ?? 0,
        emailMasked: maskEmailPreview(u.email),
      };
    });

    const filtered = mapped
      .filter((u) => {
        if (filter === 'active' && u.isSuspended) return false;
        if (filter === 'disabled' && !u.isSuspended) return false;
        if (filter === 'admins' && !u.isAdmin) return false;
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Date.parse(b.joinedAt) - Date.parse(a.joinedAt));

    const settings = aurixDb.getAdminSettings();
    return res.json({
      ...paginateList(filtered, page, limit),
      signupSettings: {
        allowSignups: settings.allowSignups !== false,
        requireInviteCode: Boolean(settings.requireInviteCode),
        inviteCode: settings.inviteCode || '',
      },
    });
  });

  app.post('/api/admin/users/:id/reveal-email', requireAdmin, (req: AuthedRequest, res) => {
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'USER_EMAIL_REVEALED',
      'user',
      target.id,
      `Revealed email for @${target.username}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, userId: target.id, email: target.email });
  });

  app.post('/api/admin/users/:id/reset-password', requireAdmin, async (req: AuthedRequest, res) => {
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const prevHash = target.passwordHash;
    const temporaryPassword = generateTemporaryPassword(14);
    target.passwordHash = hashSecret(temporaryPassword);
    const writeRes = await aurixDb.persistUserStrict(target);
    if (!writeRes.ok) {
      target.passwordHash = prevHash;
      return res.status(503).json({
        error: 'Unable to save password reset right now. Please try again shortly.',
      });
    }
    await auth.revokeUserSessions(target.id);
    aurixDb.addNotification(
      target.id,
      'security',
      'Password reset',
      'Your password was reset by the workspace owner. Please change it after signing back in.'
    );
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'USER_PASSWORD_RESET',
      'user',
      target.id,
      `Issued one-time temporary password and signed out all devices for @${target.username}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({
      ok: true,
      userId: target.id,
      temporaryPassword,
      message: 'Shown once only. Copy it now and share securely.',
    });
  });

  app.post('/api/admin/users/:id/suspend', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = suspendSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid suspend payload.' });
    }
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.id === req.user!.id) {
      return res.status(400).json({ error: 'Cannot disable your own admin account.' });
    }
    const prevSuspended = target.isSuspended;
    const prevOnline = target.isOnline;
    target.isSuspended = parsed.data.suspend;
    if (target.isSuspended) {
      target.isOnline = false;
    }
    const writeRes = await aurixDb.persistUserStrict(target);
    if (!writeRes.ok) {
      target.isSuspended = prevSuspended;
      target.isOnline = prevOnline;
      return res.status(503).json({
        error: 'Unable to update account status right now. Please try again shortly.',
      });
    }
    if (target.isSuspended) {
      await auth.revokeUserSessions(target.id);
    }
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      target.isSuspended ? 'USER_DISABLED' : 'USER_ENABLED',
      'user',
      target.id,
      `${target.isSuspended ? 'Disabled' : 'Re-enabled'} @${target.username}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ user: aurixDb.sanitizeUser(target) });
  });

  app.post('/api/admin/users/:id/sign-out', requireAdmin, async (req: AuthedRequest, res) => {
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    target.isOnline = false;
    await aurixDb.persistUser(target);
    await auth.revokeUserSessions(target.id);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'USER_FORCE_SIGN_OUT',
      'user',
      target.id,
      `Signed out all sessions for @${target.username}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, userId: target.id });
  });

  app.post('/api/admin/users/:id/role', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = roleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid role payload.' });
    }
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.id === req.user!.id && !parsed.data.isAdmin) {
      return res.status(400).json({ error: 'Cannot remove admin role from your own account.' });
    }
    await aurixDb.setUserAdminRole(target.id, parsed.data.isAdmin);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      parsed.data.isAdmin ? 'USER_PROMOTED_ADMIN' : 'USER_DEMOTED_ADMIN',
      'user',
      target.id,
      `${parsed.data.isAdmin ? 'Promoted' : 'Demoted'} @${target.username}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    const check = auth.evaluateAdminForRequest(req, target);
    return res.json({
      ok: true,
      user: aurixDb.sanitizeUser(target, { isOwnerAdmin: check.isAllowlisted }),
    });
  });

  app.delete('/api/admin/users/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.id === req.user!.id) {
      return res.status(400).json({ error: 'Cannot delete your own admin account.' });
    }
    const usernameSnapshot = target.username;
    await auth.revokeUserSessions(target.id);
    await aurixDb.deleteUserCascade(target.id);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'USER_DELETED',
      'user',
      target.id,
      `Deleted account @${usernameSnapshot} and cleaned up user data`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, deletedUserId: target.id });
  });

  app.patch('/api/admin/signup-settings', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = signupSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid sign-up settings.' });
    }
    const patch: Record<string, unknown> = {};
    if (parsed.data.allowSignups !== undefined) patch.allowSignups = parsed.data.allowSignups;
    if (parsed.data.requireInviteCode !== undefined) {
      patch.requireInviteCode = parsed.data.requireInviteCode;
    }
    if (parsed.data.inviteCode !== undefined) {
      patch.inviteCode = parsed.data.inviteCode.trim();
    }
    const saved = await aurixDb.updateAdminSettings(patch);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'SIGNUP_SETTINGS_UPDATED',
      'admin_settings',
      'signup_policy',
      `Sign-ups ${saved.allowSignups !== false ? 'enabled' : 'paused'}, invite code ${saved.requireInviteCode ? 'required' : 'optional'}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({
      ok: true,
      signupSettings: {
        allowSignups: saved.allowSignups !== false,
        requireInviteCode: Boolean(saved.requireInviteCode),
        inviteCode: saved.inviteCode || '',
      },
    });
  });

  // ---------------------------------------------------------------------------
  // QUOTA & CACHE CONTROLS
  // ---------------------------------------------------------------------------
  app.get('/api/admin/quota', requireAdmin, (_req: AuthedRequest, res) => {
    const nowMs = Date.now();
    const keys = getYouTubeApiKeys();
    const status = youtubeQuota.getStatus(nowMs, Math.max(1, keys.length));
    const reset = getNextYouTubeQuotaResetInfo(nowMs);
    const keyStatuses = youtubeKeyPool.getKeyStatuses(keys, nowMs).map((k) => ({
      ...k,
      keyIndex: k.index,
      isActive: k.active,
    }));
    const cacheRate = dailyMetrics.getCacheHitRate(nowMs);
    return res.json({
      quota: {
        ...status,
        percentUsed:
          status.dailyLimit > 0
            ? Math.min(100, Math.round((status.unitsUsed / status.dailyLimit) * 1000) / 10)
            : 0,
        quotaGuardPercent: youtubeQuota.getQuotaGuardPercent(),
        resetLabel: reset.label,
        resetsInMinutes: reset.resetsInMinutes,
      },
      keys: keyStatuses,
      cache: {
        matchedVideos: Object.keys(aurixDb.state.matchedVideoCache).length,
        searchEntries: sharedSearchCache.size(),
        hitRate: cacheRate.percent,
      },
    });
  });

  app.patch('/api/admin/quota-guard', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = quotaGuardSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Quota guard must be between 10% and 95%.' });
    }
    const updated = await aurixDb.updateAdminSettings({
      quotaGuardPercent: parsed.data.quotaGuardPercent,
    });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'QUOTA_GUARD_UPDATED',
      'youtube_quota',
      'quota_guard',
      `Set quota guard to ${updated.quotaGuardPercent}%`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({
      ok: true,
      quotaGuardPercent: updated.quotaGuardPercent,
      quota: youtubeQuota.getStatus(Date.now(), Math.max(1, getYouTubeApiKeys().length)),
    });
  });

  app.post('/api/admin/cache/clear-trending', requireAdmin, async (req: AuthedRequest, res) => {
    await aurixDb.clearTrendingCachesPersisted();
    clearHomeTrendingDerivedCaches();
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'CACHE_TRENDING_CLEARED',
      'cache',
      'trending',
      'Cleared regional trending cache',
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true });
  });

  app.post('/api/admin/cache/clear-search', requireAdmin, async (req: AuthedRequest, res) => {
    await aurixDb.clearAllSearchCaches();
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'CACHE_SEARCH_CLEARED',
      'cache',
      'search',
      'Cleared search query cache',
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true });
  });

  app.post('/api/admin/cache/clear-track-video', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = clearTrackCacheSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a track title, track ID, or YouTube video ID.' });
    }
    const removed = await aurixDb.clearTrackVideoCacheEntry(parsed.data.query);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'CACHE_TRACK_VIDEO_CLEARED',
      'cache',
      parsed.data.query.slice(0, 60),
      `Removed ${removed} matched video cache entries`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, removed });
  });

  app.post('/api/admin/trending/refresh', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = refreshTrendingSchema.safeParse(req.body ?? {});
    const refreshAll = Boolean(parsed.success && parsed.data.refreshAll);
    const targetIndustry = normalizeIndustryFilter(parsed.success ? parsed.data.industry : 'all');
    await aurixDb.clearTrendingCachesPersisted();
    clearHomeTrendingDerivedCaches();

    const refreshDeps = {
      cachedCatalog: aurixDb.state.tracks,
      getCachedMatch: (t: string, a: string) => aurixDb.getCachedVideoMatch(t, a),
      onMatchedVideo: (t: string, a: string, track: Track) => aurixDb.saveCachedVideoMatch(t, a, track),
      onResolvedTracks: (tracks: Track[]) => {
        if (aurixDb.ensureTracksCached(tracks) > 0) aurixDb.save();
      },
      forceRefresh: true,
    };

    if (refreshAll) {
      const summary = await prewarmIndustryTrending(refreshDeps);
      aurixDb.addAuditLog(
        aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
        'TRENDING_FORCE_REFRESHED',
        'trending',
        'all-plus-specials',
        `Refreshed all trending (${summary.industriesWarmed.join(', ')}; ${summary.totalTracks} tracks)`,
        { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
      );
      return res.json({
        ok: true,
        industry: 'all',
        industries: summary.industriesWarmed,
        count: summary.totalTracks,
        cachedAt: new Date().toISOString(),
      });
    }

    const refreshed = await fetchIndustryTrendingFeed(targetIndustry, refreshDeps);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'TRENDING_FORCE_REFRESHED',
      'trending',
      targetIndustry,
      `Refreshed ${targetIndustry} trending (${refreshed.tracks.length} tracks)`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({
      ok: true,
      industry: targetIndustry,
      count: refreshed.tracks.length,
      cachedAt: refreshed.cachedAt,
    });
  });

  // ---------------------------------------------------------------------------
  // CONTENT CONTROL (Block/Unblock, Featured Pins max 5, Shared Links Revoke)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/content', requireAdmin, async (req: AuthedRequest, res) => {
    const blockedPage = Number(req.query.blockedPage || 1);
    const linksPage = Number(req.query.linksPage || 1);
    const catalogQuery = String(req.query.q || '').trim().toLowerCase();

    const blocked = aurixDb.getBlockedContent();
    const pinned = aurixDb.getPinnedTracks();
    const allLinks = await aurixDb.listAllShareLinks();
    const userById = new Map(aurixDb.state.users.map((u) => [u.id, u.username]));

    const enrichedLinks = allLinks.map((l) => ({
      code: l.code,
      title: l.title,
      artistName: l.artistName,
      coverUrl: l.coverUrl,
      createdBy: l.createdBy ? `@${userById.get(l.createdBy) || l.createdBy}` : 'Guest',
      createdAt: l.createdAt,
      openCount: l.openCount,
    }));

    const catalogMatches = aurixDb.state.tracks
      .filter((t) => {
        if (!catalogQuery) return true;
        return (
          t.title.toLowerCase().includes(catalogQuery) ||
          t.artistName.toLowerCase().includes(catalogQuery) ||
          t.id.toLowerCase().includes(catalogQuery)
        );
      })
      .slice(0, 15)
      .map((t) => ({
        id: t.id,
        title: t.title,
        artistName: t.artistName,
        albumTitle: t.albumTitle,
        coverUrl: t.coverUrl,
        youtubeVideoId: t.youtubeVideoId,
        durationSeconds: t.durationSeconds,
        genre: t.genre,
        industry: t.industry,
      }));

    return res.json({
      blocked: paginateList(blocked, blockedPage, 20),
      pinned,
      shareLinks: paginateList(enrichedLinks, linksPage, 20),
      catalogMatches,
    });
  });

  app.post('/api/admin/content/block', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = blockContentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Provide a song or artist to block.' });
    }
    const { kind, trackId, youtubeVideoId, title, artistName, reason } = parsed.data;
    if (kind === 'artist' && !String(artistName || title || '').trim()) {
      return res.status(400).json({ error: 'Enter an artist name to block.' });
    }
    if (
      kind === 'song' &&
      !String(trackId || youtubeVideoId || title || '').trim()
    ) {
      return res.status(400).json({ error: 'Enter a song title, track ID, or video ID to block.' });
    }

    const item = await aurixDb.addBlockedContent({
      kind,
      trackId: trackId ?? null,
      youtubeVideoId: youtubeVideoId ?? null,
      title: title ?? null,
      artistName: artistName ?? (kind === 'artist' ? title ?? null : null),
      reason,
      blockedBy: req.user!.id,
    });
    if (!item) {
      return res.status(400).json({ error: 'Unable to block that item.' });
    }

    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'CONTENT_BLOCKED',
      kind,
      item.id,
      `Blocked ${kind}: ${item.title || item.artistName || item.targetKey}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.status(201).json({ ok: true, item });
  });

  app.delete('/api/admin/content/block/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const removed = await aurixDb.removeBlockedContent(String(req.params.id || ''));
    if (!removed) return res.status(404).json({ error: 'Blocked entry not found.' });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'CONTENT_UNBLOCKED',
      removed.kind,
      removed.id,
      `Unblocked ${removed.kind}: ${removed.title || removed.artistName || removed.targetKey}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, removed });
  });

  app.post('/api/admin/content/pins', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = pinTrackSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Select a track to pin.' });
    }
    let track: Track | undefined;
    if (parsed.data.trackId) {
      track = aurixDb.state.tracks.find((t) => t.id === parsed.data.trackId);
    }
    if (!track && parsed.data.track) {
      const t = parsed.data.track;
      track = {
        id: t.id,
        source: t.youtubeVideoId ? 'youtube' : 'itunes',
        youtubeVideoId: t.youtubeVideoId,
        needsVideoResolution: !t.youtubeVideoId,
        albumId: `pin-alb-${t.id}`,
        albumTitle: t.albumTitle || `${t.title} — Single`,
        artistId: `pin-art-${t.artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        artistName: t.artistName,
        title: t.title,
        durationSeconds: t.durationSeconds || 210,
        audioUrl: t.youtubeVideoId ? `https://www.youtube.com/watch?v=${t.youtubeVideoId}` : '',
        coverUrl: t.coverUrl || '',
        genre: t.genre || 'Featured',
        moods: ['featured'],
        region: 'India',
        industry: t.industry as FilmIndustry | undefined,
        playCount: 1000,
        approvalStatus: 'approved',
        rights: {
          licenseType: 'Featured Pick',
          rightsHolder: t.artistName,
          territories: ['WORLDWIDE'],
          verified: true,
        },
        createdAt: new Date().toISOString(),
      };
    }
    if (!track) {
      return res.status(404).json({ error: 'Track not found in catalog.' });
    }
    const pinned = await aurixDb.pinTrack(track);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'CONTENT_PINNED',
      'track',
      track.id,
      `Pinned featured pick: ${track.title} by ${track.artistName}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, pinned });
  });

  app.delete('/api/admin/content/pins/:trackId', requireAdmin, async (req: AuthedRequest, res) => {
    const trackId = String(req.params.trackId || '').trim();
    const pinned = await aurixDb.unpinTrack(trackId);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'CONTENT_UNPINNED',
      'track',
      trackId,
      `Unpinned featured track ${trackId}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, pinned });
  });

  app.delete('/api/admin/share-links/:code', requireAdmin, async (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim();
    const deleted = await aurixDb.deleteShareLink(code);
    if (!deleted) return res.status(404).json({ error: 'Share link not found.' });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'SHARE_LINK_REVOKED',
      'share_link',
      code,
      `Revoked shared song link ${code}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, code });
  });

  // ---------------------------------------------------------------------------
  // FEEDBACK INBOX, ANNOUNCEMENT BANNER & MAINTENANCE MODE
  // ---------------------------------------------------------------------------
  app.get('/api/admin/feedback', requireAdmin, (req: AuthedRequest, res) => {
    const filter = String(req.query.status || 'all').toLowerCase();
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const userById = new Map(aurixDb.state.users.map((u) => [u.id, u.username]));

    const all = (aurixDb.state.userFeedback ?? []).map((f) => ({
      ...f,
      status: f.status === 'done' ? ('done' as const) : ('new' as const),
      username: f.userId ? userById.get(f.userId) || 'user' : 'guest',
    }));

    const filtered = all.filter((f) => {
      if (filter === 'new') return f.status === 'new';
      if (filter === 'done') return f.status === 'done';
      return true;
    });

    const settings = aurixDb.getAdminSettings();
    return res.json({
      ...paginateList(filtered, page, limit),
      counts: {
        all: all.length,
        new: all.filter((f) => f.status === 'new').length,
        done: all.filter((f) => f.status === 'done').length,
      },
      announcement: settings.announcement ?? null,
      activeAnnouncement: getActiveAnnouncement(settings.announcement),
      maintenance: {
        enabled: Boolean(settings.maintenanceMode),
        message: settings.maintenanceMessage || 'AURIX is getting a quick tune-up. Back soon!',
      },
    });
  });

  app.patch('/api/admin/feedback/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = feedbackStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid feedback status.' });
    }
    const updated = await aurixDb.updateFeedbackStatus(
      String(req.params.id || ''),
      parsed.data.status
    );
    if (!updated) return res.status(404).json({ error: 'Feedback entry not found.' });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'FEEDBACK_STATUS_UPDATED',
      'feedback',
      updated.id,
      `Marked feedback ${updated.id} as ${updated.status}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, item: updated });
  });

  app.delete('/api/admin/feedback/:id', requireAdmin, async (req: AuthedRequest, res) => {
    const id = String(req.params.id || '');
    const removed = await aurixDb.deleteFeedback(id);
    if (!removed) return res.status(404).json({ error: 'Feedback entry not found.' });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'FEEDBACK_DELETED',
      'feedback',
      id,
      `Deleted feedback entry ${id}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, id });
  });

  app.patch('/api/admin/announcement', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Announcement must be 200 characters or fewer.' });
    }
    const msg = parsed.data.message.trim();
    if (parsed.data.clear || !msg) {
      await aurixDb.updateAdminSettings({ announcement: null });
      aurixDb.addAuditLog(
        aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
        'ANNOUNCEMENT_CLEARED',
        'announcement',
        'banner',
        'Cleared global announcement banner',
        { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
      );
      return res.json({ ok: true, announcement: null, activeAnnouncement: null });
    }

    const startsAt = parsed.data.startsAt ? String(parsed.data.startsAt).trim() : null;
    const endsAt = parsed.data.endsAt ? String(parsed.data.endsAt).trim() : null;
    if (startsAt && !Number.isFinite(Date.parse(startsAt))) {
      return res.status(400).json({ error: 'Invalid start time.' });
    }
    if (endsAt && !Number.isFinite(Date.parse(endsAt))) {
      return res.status(400).json({ error: 'Invalid end time.' });
    }
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      return res.status(400).json({ error: 'End time must be after start time.' });
    }

    const announcement = {
      id: `ann-${crypto.randomUUID().slice(0, 8)}`,
      message: msg.slice(0, 200),
      startsAt,
      endsAt,
    };
    await aurixDb.updateAdminSettings({ announcement });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'ANNOUNCEMENT_UPDATED',
      'announcement',
      announcement.id,
      `Published announcement (${announcement.message.length} chars)`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({
      ok: true,
      announcement,
      activeAnnouncement: getActiveAnnouncement(announcement),
    });
  });

  app.patch('/api/admin/maintenance', requireAdmin, async (req: AuthedRequest, res) => {
    const parsed = maintenanceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid maintenance payload.' });
    }
    const message =
      parsed.data.message?.trim() || 'AURIX is getting a quick tune-up. Back soon!';
    const updated = await aurixDb.updateAdminSettings({
      maintenanceMode: parsed.data.enabled,
      maintenanceMessage: message,
    });
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'MAINTENANCE_MODE_UPDATED',
      'admin_settings',
      'maintenance',
      `Maintenance mode turned ${updated.maintenanceMode ? 'ON' : 'OFF'}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({
      ok: true,
      maintenance: {
        enabled: Boolean(updated.maintenanceMode),
        message: updated.maintenanceMessage,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // JAM MONITOR (masked room code, close room, remove member)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/jams', requireAdmin, (req: AuthedRequest, res) => {
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 20);
    const nowMs = Date.now();

    const active = aurixDb.state.jamRooms
      .filter((r) => r.isActive)
      .map((r) => {
        const createdMs = Date.parse(r.createdAt) || nowMs;
        const currentTrack =
          r.activeTrack ||
          (r.playback.currentTrackId
            ? aurixDb.state.tracks.find((t) => t.id === r.playback.currentTrackId) || null
            : null);
        return {
          id: r.id,
          name: r.name,
          maskedCode: maskJamRoomCode(r.roomCode),
          hostId: r.hostId,
          hostName: r.hostName,
          memberCount: r.participants.length,
          participants: r.participants.map((p) => ({
            userId: p.userId,
            displayName: p.displayName,
            username: p.username,
            isHost: p.isHost,
          })),
          currentSong: currentTrack
            ? {
                title: currentTrack.title,
                artistName: currentTrack.artistName,
                coverUrl: currentTrack.coverUrl,
              }
            : null,
          ageMinutes: Math.max(0, Math.floor((nowMs - createdMs) / 60_000)),
          createdAt: r.createdAt,
        };
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    return res.json(paginateList(active, page, limit));
  });

  app.post('/api/admin/jam/:id/close', requireAdmin, (req: AuthedRequest, res) => {
    const room = aurixDb.state.jamRooms.find((r) => r.id === req.params.id);
    if (!room) return res.status(404).json({ error: 'Room not found.' });
    room.isActive = false;
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'JAM_ROOM_CLOSED',
      'jam_room',
      room.id,
      `Closed Jam room ${room.name} (${maskJamRoomCode(room.roomCode)})`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    broadcastRoomState(room.id);
    return res.json({ ok: true });
  });

  app.post('/api/admin/jam/:id/kick', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = jamKickSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Provide a member userId to remove.' });
    }
    const room = aurixDb.state.jamRooms.find((r) => r.id === req.params.id);
    if (!room || !room.isActive) return res.status(404).json({ error: 'Room not found.' });
    const member = room.participants.find((p) => p.userId === parsed.data.userId);
    if (!member) return res.status(404).json({ error: 'Member not in room.' });

    room.participants = room.participants.filter((p) => p.userId !== parsed.data.userId);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'JAM_MEMBER_REMOVED',
      'jam_room',
      room.id,
      `Removed @${member.username} from ${room.name}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    broadcastRoomState(room.id);
    return res.json({ ok: true, memberCount: room.participants.length });
  });

  // ---------------------------------------------------------------------------
  // HEALTH, LIVE SERVICE PROBES, AUDIT LOG & CSV EXPORTS
  // ---------------------------------------------------------------------------
  app.get('/api/admin/health', requireAdmin, (req: AuthedRequest, res) => {
    const mem = process.memoryUsage();
    return res.json({
      version: SERVER_VERSION,
      uptimeSeconds: Math.floor((Date.now() - SERVER_STARTED_AT_MS) / 1000),
      startedAt: new Date(SERVER_STARTED_AT_MS).toISOString(),
      memory: {
        rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
        heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
        heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
      },
      persistenceStatus: aurixDb.getPersistenceStatus(isProduction),
      ipRule: buildIpRuleSummary(req),
      sessionSecretFromEnv,
      services: lastHealthChecks,
      errors: serverErrorLog.list(50),
    });
  });

  app.post('/api/admin/health/test-all', requireAdmin, async (req: AuthedRequest, res) => {
    const env = auth.getEnv();
    const fetchWithTimeout = async (url: string, init?: RequestInit) => {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3500);
      try {
        return await fetch(url, { ...init, signal: controller.signal });
      } finally {
        clearTimeout(t);
      }
    };

    const checks = await Promise.all([
      probeEndpoint('YouTube', async () => {
        const keys = getYouTubeApiKeys();
        if (keys.length === 0) {
          return { ok: false, detail: 'No YouTube API keys configured' };
        }
        const q = youtubeQuota.getStatus(Date.now(), keys.length);
        if (q.quotaLimited) {
          return { ok: false, detail: `Quota limited (${q.unitsUsed}/${q.dailyLimit})` };
        }
        const resp = await fetchWithTimeout(
          'https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=dQw4w9WgXcQ&format=json'
        );
        return {
          ok: resp.ok,
          detail: resp.ok
            ? `${keys.length} key(s) configured, YouTube reachable`
            : `HTTP ${resp.status}`,
        };
      }),
      probeEndpoint('iTunes', async () => {
        const resp = await fetchWithTimeout(
          'https://itunes.apple.com/search?term=anirudh&country=in&media=music&limit=1'
        );
        return { ok: resp.ok, detail: resp.ok ? 'Catalog API reachable' : `HTTP ${resp.status}` };
      }),
      probeEndpoint('LRCLIB', async () => {
        const resp = await fetchWithTimeout('https://lrclib.net/api/search?q=kesariya');
        return { ok: resp.ok, detail: resp.ok ? 'Lyrics API reachable' : `HTTP ${resp.status}` };
      }),
      probeEndpoint('Gemini', async () => {
        const key = String(env.GEMINI_API_KEY || '').trim();
        if (!key) return { ok: false, detail: 'GEMINI_API_KEY not configured' };
        const resp = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
        );
        return {
          ok: resp.ok,
          detail: resp.ok ? 'Gemini API reachable' : `HTTP ${resp.status}`,
        };
      }),
      probeEndpoint('Supabase', async () => {
        if (!isSupabaseConfigured()) {
          return { ok: false, detail: 'Supabase not configured' };
        }
        const baseUrl = String(process.env.SUPABASE_URL || '').trim();
        const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
        const resp = await fetchWithTimeout(`${baseUrl}/rest/v1/users?select=id&limit=1`, {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        });
        return {
          ok: resp.ok,
          detail: resp.ok ? 'Database reachable' : `HTTP ${resp.status}`,
        };
      }),
    ]);

    lastHealthChecks = checks;
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'HEALTH_CHECK_RUN',
      'system',
      'services',
      `Tested ${checks.length} services (${checks.filter((c) => c.ok).length} healthy)`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ ok: true, services: checks });
  });

  app.get('/api/admin/audit-logs', requireAdmin, (req: AuthedRequest, res) => {
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 25);
    const actionFilter = String(req.query.action || '').trim().toUpperCase();
    const list = actionFilter
      ? aurixDb.state.adminAuditLogs.filter((l) => l.action.toUpperCase().includes(actionFilter))
      : aurixDb.state.adminAuditLogs;
    return res.json(paginateList(list, page, limit));
  });

  app.get('/api/admin/export/users.csv', requireAdmin, (req: AuthedRequest, res) => {
    const playsByUser = new Map<string, number>();
    for (const entry of aurixDb.state.listeningHistory) {
      playsByUser.set(entry.userId, (playsByUser.get(entry.userId) ?? 0) + 1);
    }
    const rows = aurixDb.state.users.map((u) => {
      const check = auth.evaluateAdminForRequest(req, u);
      return {
        id: u.id,
        displayName: u.displayName,
        username: u.username,
        roleLabel: check.isAllowlisted ? 'admin' : u.roles.join('/'),
        isSuspended: u.isSuspended,
        joinedAt: u.createdAt,
        lastSeenAt: u.lastSeenAt || u.createdAt,
        playsCount: playsByUser.get(u.id) ?? 0,
      };
    });
    const csv = buildUsersCsv(rows);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'EXPORT_USERS_CSV',
      'export',
      'users.csv',
      `Exported ${rows.length} users (emails & passwords excluded)`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="aurix-users.csv"');
    return res.send(csv);
  });

  app.get('/api/admin/export/stats.csv', requireAdmin, (req: AuthedRequest, res) => {
    const days = dailyMetrics.getLastNDays(30);
    const csv = buildDailyStatsCsv(days);
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      'EXPORT_STATS_CSV',
      'export',
      'stats.csv',
      `Exported ${days.length} days of metrics`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="aurix-daily-stats.csv"');
    return res.send(csv);
  });

  // ---------------------------------------------------------------------------
  // LEGACY MODERATION ROUTES (kept for backward compatibility)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/tracks/:id/status', requireAdmin, (req: AuthedRequest, res) => {
    const status = req.body?.status;
    if (!['approved', 'rejected', 'pending'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    const track = aurixDb.state.tracks.find((t) => t.id === req.params.id);
    if (!track) return res.status(404).json({ error: 'Track not found.' });
    track.approvalStatus = status;
    track.rights.verified = status === 'approved';
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      `TRACK_${String(status).toUpperCase()}`,
      'track',
      track.id,
      `${track.title} by ${track.artistName}`,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ track });
  });

  app.post('/api/admin/reports/:id/resolve', requireAdmin, (req: AuthedRequest, res) => {
    const report = aurixDb.state.reports.find((r) => r.id === req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    const status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
    report.status = status;
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!, { isOwnerAdmin: true }),
      `REPORT_${status.toUpperCase()}`,
      report.targetType,
      report.targetId,
      report.reason,
      { ipAddress: extractTrustedClientIp(req), outcome: 'allowed' }
    );
    return res.json({ report });
  });
}

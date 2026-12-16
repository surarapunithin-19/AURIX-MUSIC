import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { generateAiPlaylistFromPrompt } from './server/aiPlaylist.ts';
import { generateAurixRecommendations } from './server/gemini.ts';
import {
  attachJamWebSocketServer,
  broadcastFriendsActivityUpdate,
  broadcastPlaylistSync,
  broadcastRoomState,
} from './server/jamSocket.ts';
import { registerFeatureRoutes, triggerUserPush } from './server/featureRoutes.ts';
import { runArtistReleaseCheckCycle } from './server/releaseMonitor.ts';
import {
  applyPlaylistTracksMutation,
  areAcceptedFriends,
  isStrictPlaylistOwner,
  generateJamRoomCode,
} from './server/socialAndCollab.ts';
import { lookupTrackLyrics } from './server/lyrics.ts';
import {
  createAuthManager,
  registerAuthRoutes,
  type AuthedRequest,
} from './server/authRoutes.ts';
import { ensureFreshSignedAvatarUrl } from './server/avatarService.ts';
import {
  buildSongStationFromCacheAndItunes,
  fetchProxiedArtwork,
  fetchTrackCreditsFromItunes,
  injectTrackOpenGraphMeta,
  validateTrackId,
} from './server/mediaProxyAndOg.ts';
import {
  createOrReuseSongShareLink,
  injectShortLinkOpenGraphMeta,
  isValidShareCode,
  resolveSongShareCode,
  sanitizePublicShareLink,
  ShareLinkCreationRateLimiter,
} from './server/shareLinks.ts';
import {
  resolveServerMode,
  resolveSessionSecret,
  resolveSubdirWithFallback,
} from './server/security.ts';
import { registerAdminRoutes } from './server/adminRoutes.ts';
import {
  dailyMetrics,
  filterBlockedTracks,
  getActiveAnnouncement,
  isArtistBlocked,
  isTrackBlocked,
  serverErrorLog,
} from './server/adminMetrics.ts';
import { aurixDb, type StoredUser } from './server/store.ts';
import {
  isSupabaseConfigured,
  loadValidSessionsFromSupabase,
  searchSupabaseTracks,
} from './server/supabaseSync.ts';
import {
  fetchIndustryTrendingFeed,
  normalizeIndustryFilter,
  startTrendingPrewarmScheduler,
} from './server/industryTrending.ts';
import { registerHomeRoutes } from './server/homeRoutes.ts';
import {
  DISCOVER_GENRES,
  fetchYouTubeDiscover,
  fetchYouTubeIndiaRegional,
  fetchYouTubeVideosByIds,
  getYouTubeDiagnostic,
  INDIAN_DIRECTORY_ARTISTS,
  isYouTubeConfigured,
  REGIONAL_INDIA_TAGS,
  resolveSingleTrackYouTubeVideo,
} from './server/youtube.ts';
import {
  fetchItunesAlbumTracks,
  fetchItunesArtistTracks,
  searchItunesCatalog,
} from './server/itunesSearch.ts';
import {
  normalizeSearchCacheKey,
  QUOTA_LIMITED_USER_MESSAGE,
  youtubeQuota,
} from './server/youtubeQuota.ts';
import type { Track } from './src/types/aurix.ts';
import {
  isFullLengthAudioTrack,
  isPlayableYouTubeTrack,
  isResolvableCatalogTrack,
  isValidYouTubeVideoId,
  parseLrcLyrics,
  rankTrackSearchMatches,
} from './src/utils/audioSync.ts';
import { buildYouTubeFallbackUrl } from './src/utils/audioMatching.ts';
import { isExcludedRegionText } from './src/utils/industryTrending.ts';
import { mergeAndDedupeGlobalSearch } from './src/utils/searchMerge.ts';
import { isEarlySkip, isQualifiedPlay } from './src/utils/tasteEngine.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const { isCompiledServer: IS_COMPILED_SERVER, isProduction: IS_PRODUCTION } = resolveServerMode({
  nodeEnv: process.env.NODE_ENV,
  importMetaUrl: import.meta.url,
});
const resolvedSessionSecret = resolveSessionSecret({
  envSecret: process.env.SESSION_SECRET,
  isProduction: IS_PRODUCTION,
});
if (resolvedSessionSecret.warning) {
  console.warn(resolvedSessionSecret.warning);
}
const SESSION_SECRET = resolvedSessionSecret.secret;

const allowedOrigins = getAllowedCorsOrigins();
const auth = createAuthManager({
  sessionSecret: SESSION_SECRET,
  allowedOrigins,
  isProduction: IS_PRODUCTION,
});
const { attachOptionalAuth, requireAuth } = auth;

// Lightweight sliding-window rate limiter with periodic cleanup
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    if (rateBuckets.size > 2000) {
      for (const [bucketKey, timestamps] of rateBuckets.entries()) {
        if (timestamps.length === 0 || now - timestamps[timestamps.length - 1] > 15 * 60_000) {
          rateBuckets.delete(bucketKey);
        }
      }
    }
    const list = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please pause briefly and try again.' });
    }
    list.push(now);
    rateBuckets.set(key, list);
    next();
  };
}

function getAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>();
  const rawList = [process.env.CORS_ORIGIN || '', process.env.APP_URL || '']
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of rawList) {
    try {
      origins.add(new URL(item).origin);
    } catch {
      // Ignore invalid URL entries
    }
  }
  return origins;
}

function isSafeMediaUrl(url: string): boolean {
  if (url.startsWith('/audio/') || url.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function startServer() {
  if (IS_PRODUCTION && !process.env.ADMIN_USERNAMES?.trim() && !process.env.ADMIN_EMAILS?.trim()) {
    console.warn(
      '[AURIX] WARNING: Neither ADMIN_USERNAMES nor ADMIN_EMAILS is set in production. Admin routes will return 404 to all users until configured.'
    );
  }
  if (IS_PRODUCTION && !process.env.ADMIN_PASSCODE?.trim()) {
    console.warn(
      '[AURIX] WARNING: ADMIN_PASSCODE is not set in production. Set ADMIN_PASSCODE for an extra passcode prompt on top of the owner allowlist.'
    );
  }

  const persistenceStatus = aurixDb.getPersistenceStatus(IS_PRODUCTION);
  if (persistenceStatus.storageBlocked) {
    console.error(
      `\x1b[31m[AURIX CRITICAL STORAGE ERROR] ${persistenceStatus.warning} Missing: ${persistenceStatus.missingEnvVars.join(', ')}. New sign-ups are REFUSED until Supabase is configured.\x1b[0m`
    );
  } else if (persistenceStatus.warning) {
    console.warn(`[AURIX] WARNING: ${persistenceStatus.warning}`);
  }

  if (isSupabaseConfigured()) {
    const syncHydratedSessions = async () => {
      const persistedSessions = await loadValidSessionsFromSupabase();
      for (const s of persistedSessions) {
        auth.activeSessions.set(s.tokenHash, s);
      }
      return persistedSessions.length;
    };

    const hydrated = await aurixDb.ensureHydratedFromSupabase();
    const sessionCount = await syncHydratedSessions();
    console.log(
      `[AURIX] Supabase persistence ${hydrated ? 'connected' : 'deferred (retrying)'} (${aurixDb.state.users.length} accounts, ${sessionCount} active sessions loaded).`
    );

    if (!hydrated) {
      const retryDelaysMs = [5000, 15000, 30000];
      const scheduleRetry = (attempt: number) => {
        if (attempt >= retryDelaysMs.length) return;
        const timer = setTimeout(async () => {
          if (aurixDb.isSupabaseHydrated()) return;
          const ok = await aurixDb.ensureHydratedFromSupabase();
          if (ok) {
            const loadedSessions = await syncHydratedSessions();
            console.log(
              `[AURIX] Supabase hydration recovered (${aurixDb.state.users.length} accounts, ${loadedSessions} active sessions loaded).`
            );
          } else {
            scheduleRetry(attempt + 1);
          }
        }, retryDelaysMs[attempt]);
        timer.unref?.();
      };
      scheduleRetry(0);
    }
  } else if (!IS_PRODUCTION) {
    console.log(
      `[AURIX] Local dev store active (${aurixDb.state.users.length} accounts, ${auth.activeSessions.size} sessions). Set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for cloud persistence.`
    );
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Explicit origin-matched CORS only for configured APP_URL / CORS_ORIGIN (never wildcard *)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
    } else if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
      return res.status(204).end();
    }
    next();
  });

  // Rewrite legacy local .wav requests to compressed .mp3 equivalents before static serving
  app.use('/audio', (req, _res, next) => {
    if (/\.wav(\?.*)?$/i.test(req.url)) {
      req.url = req.url.replace(/\.wav(\?.*)?$/i, '.mp3$1');
    }
    next();
  });

  const publicDir = resolveSubdirWithFallback({
    serverDir: SERVER_DIR,
    cwd: process.cwd(),
    isCompiledServer: IS_COMPILED_SERVER,
    subdir: 'public',
    checkFile: 'manifest.webmanifest',
    exists: fs.existsSync,
  });

  // Serve static audio and icons with Range support for instant HTML5 Audio seeking
  app.use(express.static(publicDir, { acceptRanges: true }));

  // Public robots.txt — intentionally excludes any private paths
  app.get('/robots.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send('User-agent: *\nAllow: /\nDisallow: /api/\n');
  });

  // ------------------------------------------------------------------
  // 1. HEALTH & CATALOG BOOTSTRAP
  // ------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: Date.now(),
      youtubeStatus: getYouTubeDiagnostic(),
    });
  });

  app.get('/api/catalog', attachOptionalAuth, async (req: AuthedRequest, res) => {
    if (isSupabaseConfigured() && !aurixDb.isSupabaseHydrated()) {
      await Promise.race([
        aurixDb.ensureHydratedFromSupabase(),
        new Promise<void>((resolve) => setTimeout(resolve, 2500)),
      ]);
    }
    const state = aurixDb.state;
    const userId = req.user?.id;
    if (req.user) {
      await ensureFreshSignedAvatarUrl(req.user);
    }
    const blockedContent = aurixDb.getBlockedContent();
    const approvedTracks = filterBlockedTracks(
      state.tracks.filter(
        (t) => t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
      ),
      blockedContent
    );
    const visibleArtists = state.artists.filter((a) => !isArtistBlocked(a.name, blockedContent));
    const visiblePlaylists = userId
      ? state.playlists
          .filter((p) => isStrictPlaylistOwner(p, userId))
          .map((p) => ({
            ...p,
            isPublic: false,
            isCollaborative: false,
            inviteCode: null,
          }))
      : [];
    const activeRooms = state.jamRooms.filter(
      (r) =>
        r.isActive &&
        (r.isPublic ||
          (userId && (r.hostId === userId || r.participants.some((p) => p.userId === userId))))
    );

    const friendUsers = userId
      ? state.friendships
          .filter((f) => f.userA === userId || f.userB === userId)
          .map((f) => (f.userA === userId ? f.userB : f.userA))
          .map((fid) => state.users.find((u) => u.id === fid))
          .filter((u): u is StoredUser => Boolean(u))
      : [];

    for (const fu of friendUsers) {
      if (fu.avatarStoragePath) {
        await ensureFreshSignedAvatarUrl(fu);
      }
    }

    const friends = friendUsers.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      avatarUrl: aurixDb.sanitizeUser(u).avatarUrl,
      avatarId: u.avatarId ?? null,
      isOnline: u.preferences.appearOnline ? u.isOnline : false,
      currentTrackId:
        u.preferences.showListeningActivity !== 'nobody' && !u.preferences.privateSession
          ? u.currentTrackId
          : null,
    }));

    const adminCheck = req.user ? auth.evaluateAdminForRequest(req, req.user) : null;
    const panel = auth.buildPanelDescriptor(Boolean(adminCheck?.allowed));
    const adminSettings = aurixDb.getAdminSettings();
    const activeAnnouncement = getActiveAnnouncement(adminSettings.announcement);
    const featuredPicks = filterBlockedTracks(aurixDb.getPinnedTracks(), blockedContent);

    res.json({
      currentUser: req.user
        ? aurixDb.sanitizeUser(req.user, { isOwnerAdmin: Boolean(adminCheck?.allowed) })
        : null,
      ...(panel ? { panel, adminPath: panel.path } : {}),
      tracks: approvedTracks,
      featuredPicks,
      announcement: activeAnnouncement,
      maintenance: {
        enabled: Boolean(adminSettings.maintenanceMode),
        message: adminSettings.maintenanceMessage || 'AURIX is getting a quick tune-up. Back soon!',
      },
      signupPolicy: {
        allowSignups: adminSettings.allowSignups !== false,
        requireInviteCode: Boolean(adminSettings.requireInviteCode),
      },
      albums: state.albums.filter((a) => !isArtistBlocked(a.artistName, blockedContent)),
      artists: visibleArtists,
      playlists: visiblePlaylists,
      jamRooms: activeRooms,
      friends,
      favourites: userId ? state.favourites[userId] ?? [] : [],
      likedPlaylists: userId ? state.likedPlaylists[userId] ?? [] : [],
      follows: userId ? state.follows[userId] ?? [] : [],
      listeningHistory: userId
        ? state.listeningHistory.filter((h) => h.userId === userId).slice(0, 60)
        : [],
      notifications: userId
        ? state.notifications.filter((n) => n.userId === userId).slice(0, 30)
        : [],
      friendRequests: userId
        ? state.friendRequests.filter((r) => r.receiverId === userId || r.senderId === userId)
        : [],
      supabaseConfigured: isSupabaseConfigured(),
      persistenceStatus: aurixDb.getPersistenceStatus(IS_PRODUCTION),
      youtubeConfigured: isYouTubeConfigured(),
    });
  });

  // ------------------------------------------------------------------
  // 2. AUTHENTICATION & ACCOUNT MANAGEMENT
  // ------------------------------------------------------------------
  registerAuthRoutes(app, auth);

  // ------------------------------------------------------------------
  // 3. ITUNES-FIRST SEARCH, SHARED 24H CACHE, ON-TAP YOUTUBE RESOLVE & LYRICS
  // ------------------------------------------------------------------
  app.get('/api/external/search', rateLimit(60, 60_000), async (req, res) => {
    const term = String(req.query.q || '').trim().slice(0, 80);
    const youtubeConfigured = isYouTubeConfigured();
    const quotaStatus = youtubeQuota.getStatus();
    if (!term) {
      return res.json({
        tracks: [],
        youtubeConfigured,
        source: 'itunes',
        quotaLimited: quotaStatus.quotaLimited,
        notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      });
    }

    const blockedContent = aurixDb.getBlockedContent();
    const cacheKey = normalizeSearchCacheKey(term, 'global');
    const cached = await aurixDb.getSharedSearchCache(cacheKey);
    if (cached && cached.songs.length > 0) {
      dailyMetrics.recordSearch();
      dailyMetrics.recordCacheHit();
      aurixDb.syncTodayDailyMetrics();
      const hydrated = filterBlockedTracks(
        cached.songs.map((song) => {
          if (isPlayableYouTubeTrack(song)) return song;
          const match = aurixDb.getCachedVideoMatch(song.title, song.artistName);
          return match
            ? {
                ...match,
                title: song.title,
                artistName: song.artistName,
                albumTitle: song.albumTitle || match.albumTitle,
                coverUrl: song.coverUrl || match.coverUrl,
                needsVideoResolution: false,
              }
            : song;
        }),
        blockedContent
      );
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.json({
        tracks: hydrated,
        youtubeConfigured,
        source: 'itunes',
        fromCache: true,
        quotaLimited: quotaStatus.quotaLimited,
        notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      });
    }

    dailyMetrics.recordSearch();
    dailyMetrics.recordCacheMiss();
    aurixDb.syncTodayDailyMetrics();

    // Zero YouTube quota: search iTunes Search API + hydrate any permanently cached YouTube video IDs
    const itunesRes = await searchItunesCatalog(term, {
      country: 'in',
      limit: 20,
      getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
    });
    const ranked = rankTrackSearchMatches(itunesRes.songs, term);
    const tracks = filterBlockedTracks(ranked.length > 0 ? ranked : itunesRes.songs, blockedContent);

    if (tracks.length > 0) {
      aurixDb.saveSharedSearchCache(cacheKey, {
        songs: tracks,
        artists: itunesRes.artists,
        albums: itunesRes.albums,
      });
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      tracks,
      youtubeConfigured,
      source: 'itunes',
      fromCache: false,
      quotaLimited: quotaStatus.quotaLimited,
      notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
    });
  });

  app.get('/api/search/global', rateLimit(60, 60_000), async (req, res) => {
    const term = String(req.query.q || '').trim().slice(0, 80);
    const supabaseConfigured = isSupabaseConfigured();
    const youtubeConfigured = isYouTubeConfigured();
    const quotaStatus = youtubeQuota.getStatus();

    if (!term) {
      return res.json({
        query: '',
        songs: [],
        artists: [],
        albums: [],
        supabaseConfigured,
        youtubeConfigured,
        quotaLimited: quotaStatus.quotaLimited,
        notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      });
    }

    const blockedContent = aurixDb.getBlockedContent();
    const approvedLocalTracks = filterBlockedTracks(
      aurixDb.state.tracks.filter(
        (t) => t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
      ),
      blockedContent
    );
    const cacheKey = normalizeSearchCacheKey(term, 'global');

    // Hydrate cached search results with any newly resolved permanent YouTube video IDs
    const hydrateSongs = (songs: Track[]): Track[] =>
      filterBlockedTracks(
        songs.map((song) => {
          if (isPlayableYouTubeTrack(song)) return song;
          const match = aurixDb.getCachedVideoMatch(song.title, song.artistName);
          if (!match) return song;
          return {
            ...match,
            title: song.title,
            artistName: song.artistName,
            albumTitle: song.albumTitle || match.albumTitle,
            coverUrl: song.coverUrl || match.coverUrl,
            needsVideoResolution: false,
          };
        }),
        blockedContent
      );

    const cachedSearch = await aurixDb.getSharedSearchCache(cacheKey);
    if (cachedSearch) {
      dailyMetrics.recordSearch();
      dailyMetrics.recordCacheHit();
      aurixDb.syncTodayDailyMetrics();
      const mergedCached = mergeAndDedupeGlobalSearch({
        query: term,
        localTracks: approvedLocalTracks,
        itunesTracks: hydrateSongs(cachedSearch.songs),
        localArtists: [...aurixDb.state.artists, ...INDIAN_DIRECTORY_ARTISTS].filter(
          (a) => !isArtistBlocked(a.name, blockedContent)
        ),
        itunesArtists: cachedSearch.artists.filter((a) => !isArtistBlocked(a.name, blockedContent)),
        localAlbums: aurixDb.state.albums.filter((a) => !isArtistBlocked(a.artistName, blockedContent)),
        itunesAlbums: cachedSearch.albums.filter((a) => !isArtistBlocked(a.artistName, blockedContent)),
      });
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.json({
        query: term,
        songs: filterBlockedTracks(mergedCached.songs, blockedContent),
        artists: mergedCached.artists.filter((a) => !isArtistBlocked(a.name, blockedContent)),
        albums: mergedCached.albums.filter((a) => !isArtistBlocked(a.artistName, blockedContent)),
        supabaseConfigured,
        youtubeConfigured,
        fromCache: true,
        quotaLimited: quotaStatus.quotaLimited,
        notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      });
    }

    dailyMetrics.recordSearch();
    dailyMetrics.recordCacheMiss();
    aurixDb.syncTodayDailyMetrics();

    // NEVER call YouTube search.list here — query iTunes Search API + Supabase + local catalog (0 YouTube quota)
    const [supabaseTracks, itunesResult] = await Promise.all([
      supabaseConfigured
        ? searchSupabaseTracks(term, 24).catch(() => [])
        : Promise.resolve<Track[]>([]),
      searchItunesCatalog(term, {
        country: 'in',
        limit: 20,
        getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
      }),
    ]);

    const merged = mergeAndDedupeGlobalSearch({
      query: term,
      localTracks: approvedLocalTracks,
      supabaseTracks: filterBlockedTracks(supabaseTracks, blockedContent),
      itunesTracks: filterBlockedTracks(itunesResult.songs, blockedContent),
      localArtists: [...aurixDb.state.artists, ...INDIAN_DIRECTORY_ARTISTS].filter(
        (a) => !isArtistBlocked(a.name, blockedContent)
      ),
      itunesArtists: itunesResult.artists.filter((a) => !isArtistBlocked(a.name, blockedContent)),
      localAlbums: aurixDb.state.albums.filter((a) => !isArtistBlocked(a.artistName, blockedContent)),
      itunesAlbums: itunesResult.albums.filter((a) => !isArtistBlocked(a.artistName, blockedContent)),
    });

    if (merged.songs.length > 0 || merged.artists.length > 0 || merged.albums.length > 0) {
      aurixDb.saveSharedSearchCache(cacheKey, {
        songs: merged.songs,
        artists: merged.artists,
        albums: merged.albums,
      });
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      query: term,
      songs: filterBlockedTracks(merged.songs, blockedContent),
      artists: merged.artists.filter((a) => !isArtistBlocked(a.name, blockedContent)),
      albums: merged.albums.filter((a) => !isArtistBlocked(a.artistName, blockedContent)),
      supabaseConfigured,
      youtubeConfigured,
      fromCache: false,
      quotaLimited: quotaStatus.quotaLimited,
      notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
    });
  });

  // On-tap single-track playback resolver: ONLY endpoint that invokes YouTube search.list,
  // strictly when the user taps a result to play it and no permanent cached video ID exists.
  app.post('/api/tracks/resolve', rateLimit(40, 60_000), async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(160),
      artistName: z.string().trim().min(1).max(120),
      albumTitle: z.string().trim().max(160).optional(),
      durationSeconds: z.number().int().min(45).max(2400).optional(),
      coverUrl: z.string().trim().max(500).optional(),
      genre: z.string().trim().max(80).optional(),
      industry: z.enum(['tollywood', 'bollywood', 'kollywood', 'sandalwood']).optional(),
      youtubeVideoId: z.string().trim().max(24).optional(),
      excludeVideoIds: z.array(z.string().trim().max(24)).max(5).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid track details.' });
    }

    if (
      isTrackBlocked(
        {
          id: parsed.data.youtubeVideoId ? `yt-${parsed.data.youtubeVideoId}` : '',
          title: parsed.data.title,
          artistName: parsed.data.artistName,
          youtubeVideoId: parsed.data.youtubeVideoId,
        },
        aurixDb.getBlockedContent()
      )
    ) {
      return res.status(404).json({
        track: null,
        candidates: [],
        fromCache: false,
        quotaLimited: false,
        reason: 'no_embeddable',
        notice: 'This song is unavailable.',
        youtubeUrl: '',
      });
    }

    const safeCover =
      parsed.data.coverUrl && /^https:\/\//i.test(parsed.data.coverUrl)
        ? parsed.data.coverUrl
        : undefined;

    const excludeSet = new Set(
      (parsed.data.excludeVideoIds ?? []).filter((id) => isValidYouTubeVideoId(id))
    );

    // Check local + shared Supabase permanent video-ID cache first (0 YouTube quota)
    const sharedCached = await aurixDb.getCachedVideoMatchAsync(
      parsed.data.title,
      parsed.data.artistName
    );
    if (
      sharedCached &&
      sharedCached.youtubeVideoId &&
      !excludeSet.has(sharedCached.youtubeVideoId)
    ) {
      dailyMetrics.recordCacheHit();
      const merged: Track = {
        ...sharedCached,
        title: parsed.data.title || sharedCached.title,
        artistName: parsed.data.artistName || sharedCached.artistName,
        albumTitle: parsed.data.albumTitle || sharedCached.albumTitle,
        coverUrl: safeCover || sharedCached.coverUrl,
        needsVideoResolution: false,
      };
      return res.json({
        track: merged,
        candidates: [merged],
        fromCache: true,
        quotaLimited: false,
        reason: 'ok',
        notice: null,
        youtubeUrl: buildYouTubeFallbackUrl({
          title: merged.title,
          artistName: merged.artistName,
          youtubeVideoId: merged.youtubeVideoId,
        }),
      });
    }

    dailyMetrics.recordCacheMiss();

    const resolved = await resolveSingleTrackYouTubeVideo(
      {
        ...parsed.data,
        coverUrl: safeCover,
        excludeVideoIds: Array.from(excludeSet),
      },
      {
        getCachedMatch: (title, artist) => {
          const hit = aurixDb.getCachedVideoMatch(title, artist);
          if (hit?.youtubeVideoId && excludeSet.has(hit.youtubeVideoId)) {
            return null;
          }
          return hit;
        },
        onCacheSave: (title, artist, track) => {
          const saved = aurixDb.saveCachedVideoMatch(title, artist, track, {
            forceReplace: excludeSet.size > 0,
          });
          const added = aurixDb.ensureTracksCached([track]);
          if (saved || added > 0) {
            aurixDb.save();
          }
        },
      }
    );

    return res.json({
      track: resolved.track,
      candidates: resolved.candidates,
      fromCache: resolved.fromCache,
      quotaLimited: resolved.quotaLimited,
      reason: resolved.reason,
      notice: resolved.notice,
      youtubeUrl: resolved.youtubeUrl,
    });
  });

  // Persists a verified fallback candidate video ID permanently to the shared track cache
  // when candidate #2 or #3 succeeds in playback after candidate #1 failed in the embed player.
  app.post('/api/tracks/cache-match', rateLimit(30, 60_000), async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(160),
      artistName: z.string().trim().min(1).max(120),
      albumTitle: z.string().trim().max(160).optional(),
      durationSeconds: z.number().int().min(45).max(2400).optional(),
      coverUrl: z.string().trim().max(500).optional(),
      genre: z.string().trim().max(80).optional(),
      industry: z.enum(['tollywood', 'bollywood', 'kollywood', 'sandalwood']).optional(),
      youtubeVideoId: z.string().trim().min(11).max(11),
      audioMatchTier: z.enum(['topic', 'official-audio', 'label-audio', 'video-fallback']).optional(),
      isAudioFallback: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !isValidYouTubeVideoId(parsed.data.youtubeVideoId)) {
      return res.status(400).json({ error: 'Invalid track match payload.' });
    }

    const safeCover =
      parsed.data.coverUrl && /^https:\/\//i.test(parsed.data.coverUrl)
        ? parsed.data.coverUrl
        : `https://i.ytimg.com/vi/${parsed.data.youtubeVideoId}/hqdefault.jpg`;

    const cachedTrack: Track = {
      id: `yt-${parsed.data.youtubeVideoId}`,
      albumId: `yt-alb-${parsed.data.youtubeVideoId}`,
      albumTitle: parsed.data.albumTitle || parsed.data.title,
      artistId: `yt-art-${parsed.data.artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
      artistName: parsed.data.artistName,
      title: parsed.data.title,
      durationSeconds: parsed.data.durationSeconds ?? 210,
      source: 'youtube',
      youtubeVideoId: parsed.data.youtubeVideoId,
      audioUrl: `youtube:${parsed.data.youtubeVideoId}`,
      coverUrl: safeCover,
      genre: parsed.data.genre || 'Music',
      moods: [],
      region: parsed.data.industry ? 'India' : 'Global',
      industry: parsed.data.industry,
      playCount: 1,
      approvalStatus: 'approved',
      isExternal: true,
      audioMatchTier: parsed.data.audioMatchTier,
      isAudioFallback: parsed.data.isAudioFallback,
      needsVideoResolution: false,
      rights: {
        licenseType: 'YouTube Official Embed',
        rightsHolder: parsed.data.artistName,
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: new Date().toISOString(),
    };

    const saved = aurixDb.saveCachedVideoMatch(parsed.data.title, parsed.data.artistName, cachedTrack, {
      forceReplace: true,
    });
    const added = aurixDb.ensureTracksCached([cachedTrack]);
    if (saved || added > 0) {
      aurixDb.save();
    }
    return res.json({ saved: true });
  });

  // Helper: find a track strictly from already-loaded server data (catalog, matchedVideoCache, searchQueryCache)
  // without ever invoking YouTube Search API.
  const findLoadedTrackById = (trackId: string): Track | null => {
    const direct = aurixDb.state.tracks.find((t) => t.id === trackId);
    if (direct) return direct;

    for (const cached of Object.values(aurixDb.state.matchedVideoCache ?? {})) {
      if (cached && (cached.id === trackId || (cached.youtubeVideoId && `yt-${cached.youtubeVideoId}` === trackId))) {
        return cached;
      }
    }

    for (const entry of Object.values(aurixDb.state.searchQueryCache ?? {})) {
      const hit = entry?.payload?.songs?.find((s) => s.id === trackId);
      if (hit) return hit;
    }

    for (const hist of aurixDb.state.listeningHistory ?? []) {
      if (hist.trackId === trackId && hist.trackSnapshot) {
        return hist.trackSnapshot;
      }
    }

    return null;
  };

  // Secure server-side image proxy for client canvas share card export (iTunes + YouTube thumbnails only)
  app.get('/api/image-proxy', rateLimit(60, 60_000), async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const result = await fetchProxiedArtwork(rawUrl);
    if (!result.ok || !result.buffer || !result.contentType) {
      return res.status(result.status).json({ error: result.error || 'Artwork unavailable.' });
    }
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return res.send(result.buffer);
  });

  // Short song share link endpoints (/s/<code>) — persisted in Supabase (local fallback only if Supabase missing)
  const shareLinkCreateLimiter = new ShareLinkCreationRateLimiter(30, 60 * 60 * 1000);
  const shareLinkStore = aurixDb.getShareLinkPersistenceAdapter();

  const resolvePublicOrigin = (req: Request): string => {
    const configuredAppUrl = process.env.APP_URL?.trim();
    if (configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)) {
      return configuredAppUrl.replace(/\/+$/, '');
    }
    const proto =
      (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
    const host =
      (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() ||
      req.get('host') ||
      'localhost:3000';
    return `${proto}://${host}`;
  };

  app.post('/api/share-links', attachOptionalAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      trackId: z.string().trim().min(2).max(80),
      youtubeVideoId: z.string().trim().max(32).optional().nullable(),
      title: z.string().trim().min(1).max(180),
      artistName: z.string().trim().min(1).max(120),
      albumTitle: z.string().trim().max(160).optional().nullable(),
      coverUrl: z.string().trim().max(1000).optional().nullable(),
      durationSeconds: z.number().int().min(45).max(2400).optional(),
      genre: z.string().trim().max(60).optional().nullable(),
      industry: z.enum(['tollywood', 'bollywood', 'kollywood', 'sandalwood']).optional().nullable(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid song share payload.' });
    }

    const rateLimitKey = req.user?.id ? `user:${req.user.id}` : `ip:${req.ip || 'unknown'}`;
    const result = await createOrReuseSongShareLink(
      {
        trackId: parsed.data.trackId,
        youtubeVideoId: parsed.data.youtubeVideoId ?? null,
        title: parsed.data.title,
        artistName: parsed.data.artistName,
        albumTitle: parsed.data.albumTitle ?? null,
        coverUrl: parsed.data.coverUrl ?? null,
        durationSeconds: parsed.data.durationSeconds,
        genre: parsed.data.genre ?? null,
        industry: parsed.data.industry ?? null,
        createdBy: req.user?.id ?? null,
      },
      {
        store: shareLinkStore,
        rateLimiter: shareLinkCreateLimiter,
        rateLimitKey,
      }
    );

    if (result.ok === false) {
      if (result.retryAfterSeconds) {
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
      }
      return res.status(result.status).json({ error: result.error });
    }

    const origin = resolvePublicOrigin(req);
    const publicLink = sanitizePublicShareLink(result.record);
    return res.status(result.reused ? 200 : 201).json({
      link: publicLink,
      shortUrl: `${origin}/s/${publicLink.code}`,
      reused: result.reused,
    });
  });

  app.get('/api/share-links/mine', requireAuth, async (req: AuthedRequest, res) => {
    const records = await shareLinkStore.listByCreator(req.user!.id);
    const origin = resolvePublicOrigin(req);
    return res.json({
      links: records.map((r) => {
        const pub = sanitizePublicShareLink(r);
        return {
          ...pub,
          shortUrl: `${origin}/s/${pub.code}`,
        };
      }),
    });
  });

  // Public lookup for /s/<code> — rate-limited per IP, NEVER calls YouTube search.list (videos.list 1-unit fallback ONLY)
  app.get('/api/share-links/:code', rateLimit(60, 60_000), async (req, res) => {
    const rawCode = String(req.params.code || '').trim();
    const skipIncrement = req.query.preview === '1';

    const resolved = await resolveSongShareCode(rawCode, {
      store: shareLinkStore,
      skipIncrement,
      fetchVideoById: async (videoId) => {
        const { videos } = await fetchYouTubeVideosByIds([videoId]);
        const v = videos[0];
        if (!v) return null;
        return {
          title: v.title,
          channelTitle: v.channelTitle,
          thumbnailUrl: v.thumbnailUrl,
          durationSeconds: v.durationSeconds,
        };
      },
    });

    if (resolved.ok === false) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const origin = resolvePublicOrigin(req);
    return res.json({
      link: resolved.link,
      track: resolved.track,
      shortUrl: `${origin}/s/${resolved.link.code}`,
    });
  });

  // Track deep-link preview data (uses only already-loaded catalog/cache; never calls YouTube search.list)
  app.get('/api/tracks/:id/preview', rateLimit(60, 60_000), (req, res) => {
    const trackId = validateTrackId(req.params.id);
    if (!trackId) {
      return res.status(400).json({ error: 'Invalid track id.' });
    }
    const track = findLoadedTrackById(trackId);
    if (!track) {
      return res.status(404).json({ error: 'Track not found.' });
    }
    return res.json({ track });
  });

  // Track credits from loaded track metadata + iTunes Search/Lookup (0 YouTube quota)
  app.get('/api/tracks/:id/credits', rateLimit(45, 60_000), async (req, res) => {
    const trackId = validateTrackId(req.params.id);
    if (!trackId) {
      return res.status(400).json({ error: 'Invalid track id.' });
    }

    const loaded = findLoadedTrackById(trackId);
    const title = String(req.query.title || loaded?.title || '').trim().slice(0, 160);
    const artistName = String(req.query.artist || loaded?.artistName || '').trim().slice(0, 120);
    const albumTitle = String(req.query.album || loaded?.albumTitle || '').trim().slice(0, 160);

    if (!loaded && (!title || !artistName)) {
      return res.status(404).json({ error: 'Track metadata not found.' });
    }

    const credits = await fetchTrackCreditsFromItunes({
      id: trackId,
      title: title || loaded!.title,
      artistName: artistName || loaded!.artistName,
      albumTitle: albumTitle || loaded?.albumTitle || '',
      genre: loaded?.genre || 'Music',
      durationSeconds: loaded?.durationSeconds || 210,
      createdAt: loaded?.createdAt || '',
      itunesTrackId: loaded?.itunesTrackId,
      rights: loaded?.rights || {
        licenseType: 'Official Music Catalog',
        rightsHolder: artistName || loaded?.artistName || 'Official Release',
        territories: ['WORLDWIDE'],
        verified: true,
      },
    });

    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.json({ credits });
  });

  // Create Song Station from similar songs using cache + iTunes ONLY (never calls YouTube search.list)
  app.post('/api/tracks/station', rateLimit(30, 60_000), async (req, res) => {
    const schema = z.object({
      id: z.string().trim().min(2).max(80),
      title: z.string().trim().min(1).max(160),
      artistName: z.string().trim().min(1).max(120),
      albumTitle: z.string().trim().max(160).optional(),
      genre: z.string().trim().max(80).optional(),
      industry: z.enum(['tollywood', 'bollywood', 'kollywood', 'sandalwood']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !validateTrackId(parsed.data.id)) {
      return res.status(400).json({ error: 'Invalid seed track.' });
    }

    const cachedPool: Track[] = [
      ...aurixDb.state.tracks,
      ...Object.values(aurixDb.state.matchedVideoCache ?? {}),
    ];

    const tracks = await buildSongStationFromCacheAndItunes(
      {
        id: parsed.data.id,
        title: parsed.data.title,
        artistName: parsed.data.artistName,
        albumTitle: parsed.data.albumTitle || '',
        genre: parsed.data.genre || 'Music',
        industry: parsed.data.industry,
      },
      cachedPool,
      {
        getCachedVideoMatch: (t, a) => aurixDb.getCachedVideoMatch(t, a),
        limit: 16,
      }
    );

    return res.json({ tracks });
  });

  app.get('/api/albums/:albumId/tracks', rateLimit(45, 60_000), async (req, res) => {
    const albumId = String(req.params.albumId || '').trim().slice(0, 80);
    if (!albumId) return res.status(400).json({ error: 'Invalid album id.' });

    const localTracks = aurixDb.state.tracks.filter(
      (t) => t.albumId === albumId && t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
    );
    if (localTracks.length > 0) {
      return res.json({ tracks: localTracks });
    }

    const collectionMatch = albumId.match(/^it-alb-(?:it-)?(\d+)$/);
    const albumTitle = String(req.query.title || '').trim().slice(0, 120);
    const artistName = String(req.query.artist || '').trim().slice(0, 120);

    const itunesTracks = await fetchItunesAlbumTracks({
      collectionId: collectionMatch?.[1],
      albumTitle,
      artistName,
      getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
    });
    return res.json({ tracks: itunesTracks });
  });

  app.get('/api/explore/regional-india', rateLimit(45, 60_000), async (req, res) => {
    const youtubeConfigured = isYouTubeConfigured();
    const rawTag = String(req.query.tag || 'indian').trim().toLowerCase().slice(0, 32);
    const validTagIds = new Set<string>(REGIONAL_INDIA_TAGS.map((t) => t.id));
    const tag = validTagIds.has(rawTag) ? rawTag : 'indian';
    const limit = Math.max(4, Math.min(Number(req.query.limit) || 16, 24));

    const cacheKey = normalizeSearchCacheKey(tag, 'explore-regional');
    const cached = await aurixDb.getSharedSearchCache(cacheKey);
    const quotaStatus = youtubeQuota.getStatus();

    const blockedContent = aurixDb.getBlockedContent();
    if (cached && cached.songs.length > 0) {
      const hydrated = filterBlockedTracks(
        cached.songs.map((s) => {
          if (isPlayableYouTubeTrack(s)) return s;
          const m = aurixDb.getCachedVideoMatch(s.title, s.artistName);
          return m ? { ...m, title: s.title, artistName: s.artistName, coverUrl: s.coverUrl || m.coverUrl, needsVideoResolution: false } : s;
        }),
        blockedContent
      );
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.json({
        tracks: hydrated.slice(0, limit),
        tag,
        tags: REGIONAL_INDIA_TAGS,
        youtubeConfigured,
        quotaLimited: quotaStatus.quotaLimited,
        notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      });
    }

    // Zero search.list calls: use cached industry trending + iTunes catalog
    let tracks: Track[] = [];
    if (tag === 'indian' || tag === 'tollywood' || tag === 'bollywood' || tag === 'kollywood' || tag === 'sandalwood') {
      const indFilter = tag === 'indian' ? 'all' : normalizeIndustryFilter(tag);
      const trending = await fetchIndustryTrendingFeed(indFilter, {
        cachedCatalog: aurixDb.state.tracks,
        getCachedMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
        onMatchedVideo: (title, artist, track) => {
          if (aurixDb.saveCachedVideoMatch(title, artist, track)) aurixDb.save();
        },
        onResolvedTracks: (resolved) => {
          if (aurixDb.ensureTracksCached(resolved) > 0) aurixDb.save();
        },
      });
      tracks = filterBlockedTracks(
        trending.tracks.filter((t) => isResolvableCatalogTrack(t)),
        blockedContent
      ).slice(0, limit);
    }

    if (tracks.length < limit) {
      const regionalRes = await fetchYouTubeIndiaRegional({
        tag,
        limit,
        getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
      });
      const seen = new Set(tracks.map((t) => `${t.title.toLowerCase()}::${t.artistName.toLowerCase()}`));
      for (const t of filterBlockedTracks(regionalRes.tracks, blockedContent)) {
        if (!isResolvableCatalogTrack(t)) continue;
        const k = `${t.title.toLowerCase()}::${t.artistName.toLowerCase()}`;
        if (!seen.has(k)) {
          seen.add(k);
          tracks.push(t);
        }
      }
      tracks = tracks.slice(0, limit);
    }

    if (tracks.length > 0) {
      aurixDb.saveSharedSearchCache(cacheKey, { songs: tracks, artists: [], albums: [] });
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      tracks,
      tag,
      tags: REGIONAL_INDIA_TAGS,
      youtubeConfigured,
      quotaLimited: quotaStatus.quotaLimited,
      notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
    });
  });

  app.get('/api/explore/discover', rateLimit(45, 60_000), async (req, res) => {
    const youtubeConfigured = isYouTubeConfigured();
    const mode = req.query.mode === 'genre' ? 'genre' : 'trending';
    const genre = String(req.query.genre || 'trending').trim().toLowerCase().slice(0, 32);
    const limit = Math.max(4, Math.min(Number(req.query.limit) || 12, 24));
    const quotaStatus = youtubeQuota.getStatus();

    const cacheKey = normalizeSearchCacheKey(`${mode}:${genre}`, 'explore-discover');
    const cached = await aurixDb.getSharedSearchCache(cacheKey);
    const blockedContent = aurixDb.getBlockedContent();
    if (cached && cached.songs.length > 0) {
      const hydrated = filterBlockedTracks(
        cached.songs.map((s) => {
          if (isPlayableYouTubeTrack(s)) return s;
          const m = aurixDb.getCachedVideoMatch(s.title, s.artistName);
          return m ? { ...m, title: s.title, artistName: s.artistName, coverUrl: s.coverUrl || m.coverUrl, needsVideoResolution: false } : s;
        }),
        blockedContent
      );
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.json({
        tracks: hydrated.slice(0, limit),
        youtubeConfigured,
        quotaLimited: quotaStatus.quotaLimited,
        notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
        mode,
        genre: mode === 'genre' ? genre : undefined,
        genres: [...DISCOVER_GENRES],
      });
    }

    // Zero search.list calls: trending & industry tabs use 6h trending cache; genre tabs use iTunes + cached matches
    let tracks: Track[] = [];
    if (
      mode === 'trending' ||
      ['trending', 'tollywood', 'bollywood', 'kollywood', 'sandalwood'].includes(genre)
    ) {
      const indFilter =
        mode === 'trending' || genre === 'trending' ? 'all' : normalizeIndustryFilter(genre);
      const trending = await fetchIndustryTrendingFeed(indFilter, {
        cachedCatalog: aurixDb.state.tracks,
        getCachedMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
        onMatchedVideo: (title, artist, track) => {
          if (aurixDb.saveCachedVideoMatch(title, artist, track)) aurixDb.save();
        },
        onResolvedTracks: (resolved) => {
          if (aurixDb.ensureTracksCached(resolved) > 0) aurixDb.save();
        },
      });
      tracks = filterBlockedTracks(
        trending.tracks.filter((t) => isResolvableCatalogTrack(t)),
        blockedContent
      ).slice(0, limit);
    }

    if (tracks.length < limit) {
      const discoverRes = await fetchYouTubeDiscover({
        mode,
        genre,
        limit,
        getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
      });
      const seen = new Set(tracks.map((t) => `${t.title.toLowerCase()}::${t.artistName.toLowerCase()}`));
      for (const t of filterBlockedTracks(discoverRes.tracks, blockedContent)) {
        if (!isResolvableCatalogTrack(t)) continue;
        const k = `${t.title.toLowerCase()}::${t.artistName.toLowerCase()}`;
        if (!seen.has(k)) {
          seen.add(k);
          tracks.push(t);
        }
      }
      tracks = tracks.slice(0, limit);
    }

    if (tracks.length > 0) {
      aurixDb.saveSharedSearchCache(cacheKey, { songs: tracks, artists: [], albums: [] });
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      tracks,
      youtubeConfigured,
      quotaLimited: quotaStatus.quotaLimited,
      notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      mode,
      genre: mode === 'genre' ? genre : undefined,
      genres: [...DISCOVER_GENRES],
    });
  });

  app.get('/api/artists/world', rateLimit(45, 60_000), async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    const region = String(req.query.region || 'all').trim().toLowerCase().slice(0, 32);
    const limit = Math.max(6, Math.min(Number(req.query.limit) || 32, 48));
    const quotaStatus = youtubeQuota.getStatus();

    const directoryMap = new Map<string, (typeof aurixDb.state.artists)[number]>();
    for (const a of [...aurixDb.state.artists, ...INDIAN_DIRECTORY_ARTISTS]) {
      if (isExcludedRegionText(`${a.name} ${a.bio} ${(a.genres || []).join(' ')}`)) continue;
      if (!directoryMap.has(a.id)) directoryMap.set(a.id, a);
    }

    const qLower = q.toLowerCase();
    const localMatches = Array.from(directoryMap.values()).filter((a) => {
      const inds = (a.industries || []).map((i) => i.toLowerCase());
      const regionOk =
        region === 'all' ||
        region === 'trending' ||
        (region === 'india'
          ? a.region.toLowerCase().includes('india') ||
            inds.length > 0 ||
            a.genres.some((g) =>
              /indian|tollywood|bollywood|kollywood|sandalwood|telugu|hindi|tamil|kannada|sufi|raga|carnatic|hindustani/i.test(
                g
              )
            )
          : a.region.toLowerCase().includes(region) ||
            inds.some((i) => i.includes(region)) ||
            a.genres.some((g) => g.toLowerCase().includes(region)));
      if (!regionOk) return false;
      if (!qLower) return true;
      return (
        a.name.toLowerCase().includes(qLower) ||
        a.region.toLowerCase().includes(qLower) ||
        inds.some((i) => i.includes(qLower)) ||
        a.bio.toLowerCase().includes(qLower) ||
        a.genres.some((g) => g.toLowerCase().includes(qLower))
      );
    });

    // Zero YouTube quota: search iTunes Search API when user types an artist query (24h cached)
    let itunesArtists: (typeof localMatches) = [];
    if (q) {
      const cacheKey = normalizeSearchCacheKey(q, 'artists');
      const cached = await aurixDb.getSharedSearchCache(cacheKey);
      if (cached) {
        itunesArtists = cached.artists;
      } else {
        const itunesRes = await searchItunesCatalog(q, {
          country: 'in',
          limit: 12,
          filterExcludedRegions: true,
          getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
        });
        itunesArtists = itunesRes.artists;
        if (itunesArtists.length > 0) {
          aurixDb.saveSharedSearchCache(cacheKey, {
            songs: itunesRes.songs,
            artists: itunesArtists,
            albums: itunesRes.albums,
          });
        }
      }
    }

    const blockedList = aurixDb.getBlockedContent();
    const mergedMap = new Map<string, (typeof localMatches)[number]>();
    for (const a of [...localMatches, ...itunesArtists]) {
      if (isExcludedRegionText(`${a.name} ${a.bio} ${(a.genres || []).join(' ')}`)) continue;
      if (isArtistBlocked(a.name, blockedList)) continue;
      const dedupeKey = a.name.toLowerCase().trim();
      if (!mergedMap.has(dedupeKey)) {
        mergedMap.set(dedupeKey, a);
      }
    }

    const artists = Array.from(mergedMap.values()).slice(0, limit);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      artists,
      youtubeConfigured: isYouTubeConfigured(),
      quotaLimited: quotaStatus.quotaLimited,
      notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      query: q,
      region,
    });
  });

  app.get('/api/artists/:artistId/tracks', rateLimit(45, 60_000), async (req, res) => {
    const artistId = String(req.params.artistId || '').trim().slice(0, 80);
    if (!artistId) return res.status(400).json({ error: 'Invalid artist id.' });
    const quotaStatus = youtubeQuota.getStatus();

    const matchedArtist =
      aurixDb.state.artists.find((a) => a.id === artistId) ||
      INDIAN_DIRECTORY_ARTISTS.find((a) => a.id === artistId);
    const artistName = String(
      req.query.name || matchedArtist?.name || artistId.replace(/^yt-art-/, '').replace(/-/g, ' ')
    ).trim();

    const blockedList = aurixDb.getBlockedContent();
    if (artistName && isArtistBlocked(artistName, blockedList)) {
      return res.json({
        artist: matchedArtist ?? null,
        tracks: [],
        albums: [],
        similarArtists: [],
        quotaLimited: quotaStatus.quotaLimited,
        notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
      });
    }

    const localTracks = filterBlockedTracks(
      aurixDb.state.tracks.filter(
        (t) =>
          t.approvalStatus === 'approved' &&
          isFullLengthAudioTrack(t) &&
          (t.artistId === artistId ||
            (artistName && t.artistName.toLowerCase().includes(artistName.toLowerCase())))
      ),
      blockedList
    );

    let externalTracks: Track[] = [];
    // Zero YouTube search.list calls: fetch artist's tracks from iTunes (24h cached) and hydrate cached video IDs
    const cacheKey = normalizeSearchCacheKey(artistName, 'artist-tracks');
    const cached = await aurixDb.getSharedSearchCache(cacheKey);
    if (cached && cached.songs.length > 0) {
      externalTracks = cached.songs.map((s) => {
        if (isPlayableYouTubeTrack(s)) return s;
        const m = aurixDb.getCachedVideoMatch(s.title, s.artistName);
        return m
          ? {
              ...m,
              title: s.title,
              artistName: s.artistName,
              albumTitle: s.albumTitle || m.albumTitle,
              coverUrl: s.coverUrl || m.coverUrl,
              needsVideoResolution: false,
            }
          : s;
      });
    } else if (artistName && (localTracks.length < 10 || artistId.startsWith('yt-art-'))) {
      externalTracks = await fetchItunesArtistTracks(artistName, {
        country: 'in',
        limit: 20,
        hintIndustry: matchedArtist?.industries?.[0],
        filterExcludedRegions: true,
        getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
      });
      if (externalTracks.length > 0) {
        aurixDb.saveSharedSearchCache(cacheKey, {
          songs: externalTracks,
          artists: [],
          albums: [],
        });
      }
    }

    const seen = new Set<string>();
    const combined: Track[] = [];
    for (const t of [...localTracks, ...externalTracks]) {
      if (!isResolvableCatalogTrack(t)) continue;
      const key = `${t.title.toLowerCase()}::${t.artistName.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(t);
    }

    const visibleCombined = filterBlockedTracks(combined, blockedList);
    const resolvedArtist =
      matchedArtist ||
      (artistName
        ? {
            id: artistId,
            name: artistName,
            avatarUrl: visibleCombined[0]?.coverUrl || '',
            bio: `${artistName} · Official Music & Releases`,
            followerCount: 0,
            region: visibleCombined[0]?.region || 'India',
            genres: Array.from(new Set(visibleCombined.map((t) => t.genre).filter(Boolean))).slice(0, 4),
            verified: true,
          }
        : null);

    // Group tracks into Albums & Singles (0 extra network calls)
    const albumBuckets = new Map<
      string,
      { id: string; title: string; artistName: string; coverUrl: string; trackCount: number; tracks: Track[] }
    >();
    for (const t of visibleCombined) {
      const albumTitle = String(t.albumTitle || t.title || '').trim();
      if (!albumTitle) continue;
      const key = albumTitle.toLowerCase();
      const existing = albumBuckets.get(key);
      if (existing) {
        existing.trackCount += 1;
        existing.tracks.push(t);
      } else {
        albumBuckets.set(key, {
          id: t.albumId || `alb-${key.replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`,
          title: albumTitle,
          artistName: artistName || t.artistName,
          coverUrl: t.coverUrl,
          trackCount: 1,
          tracks: [t],
        });
      }
    }
    const albums = Array.from(albumBuckets.values()).slice(0, 8);

    // Similar artists from local catalog + Indian directory (0 YouTube Search calls)
    const primaryGenres = new Set(
      (resolvedArtist?.genres ?? []).map((g) => g.toLowerCase().trim()).filter(Boolean)
    );
    const primaryIndustries = new Set(matchedArtist?.industries ?? []);
    const candidateArtistsMap = new Map<string, typeof INDIAN_DIRECTORY_ARTISTS[number]>();
    for (const a of [...aurixDb.state.artists, ...INDIAN_DIRECTORY_ARTISTS]) {
      if (!a?.name) continue;
      if (a.id === artistId || a.name.toLowerCase() === artistName.toLowerCase()) continue;
      if (isArtistBlocked(a.name, blockedList)) continue;
      const k = a.name.toLowerCase().trim();
      if (!candidateArtistsMap.has(k)) {
        candidateArtistsMap.set(k, a);
      }
    }
    const similarArtists = Array.from(candidateArtistsMap.values())
      .map((a) => {
        let score = 0;
        for (const g of a.genres ?? []) {
          if (primaryGenres.has(g.toLowerCase().trim())) score += 3;
        }
        for (const ind of a.industries ?? []) {
          if (primaryIndustries.has(ind)) score += 4;
        }
        if (resolvedArtist?.region && a.region === resolvedArtist.region) score += 1;
        return { artist: a, score };
      })
      .sort((a, b) => b.score - a.score || b.artist.followerCount - a.artist.followerCount)
      .slice(0, 6)
      .map((entry) => entry.artist);

    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.json({
      artist: resolvedArtist,
      tracks: visibleCombined.slice(0, 24),
      albums,
      similarArtists,
      quotaLimited: quotaStatus.quotaLimited,
      notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
    });
  });

  app.get('/api/lyrics/:trackId', rateLimit(60, 60_000), async (req, res) => {
    const trackId = String(req.params.trackId || '').trim().slice(0, 120);
    const trackMeta = aurixDb.state.tracks.find((t) => t.id === trackId);
    const title = String(req.query.title || trackMeta?.title || '').trim().slice(0, 120);
    const artist = String(req.query.artist || trackMeta?.artistName || '').trim().slice(0, 120);

    const result = await lookupTrackLyrics({
      trackId,
      title,
      artist,
      localLyrics: aurixDb.state.lyrics[trackId],
    });
    if (result.available) {
      res.setHeader('Cache-Control', 'private, max-age=3600');
    }
    return res.json(result);
  });

  // ------------------------------------------------------------------
  // 4. PERSONALIZED HOME FEED, PLAYBACK TELEMETRY, TASTE & PLAYLISTS
  // ------------------------------------------------------------------
  const { invalidateHomeFeedForUser } = registerHomeRoutes(app, {
    attachOptionalAuth,
    rateLimit,
  });

  app.post('/api/taste/preferences', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      preferredArtists: z.array(z.string().min(1).max(80)).max(12),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Select valid artists.' });
    }
    const user = req.user!;
    delete (user as unknown as Record<string, unknown>).preferredLanguages;
    user.preferredArtists = parsed.data.preferredArtists;
    user.tasteOnboardingCompleted = true;
    invalidateHomeFeedForUser(user.id);
    await aurixDb.persistUser(user);
    return res.json({ user: aurixDb.sanitizeUser(user) });
  });

  app.post('/api/taste/not-interested', requireAuth, async (req: AuthedRequest, res) => {
    const schema = z.object({
      kind: z.enum(['track', 'artist']),
      trackId: z.string().min(1).max(120).optional(),
      artistName: z.string().min(1).max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid Not Interested request.' });
    }
    const user = req.user!;
    if (parsed.data.kind === 'track' && parsed.data.trackId) {
      const existing = new Set(user.notInterestedTrackIds ?? []);
      existing.add(parsed.data.trackId.trim());
      user.notInterestedTrackIds = Array.from(existing).slice(-200);
    } else if (parsed.data.kind === 'artist' && parsed.data.artistName) {
      const existing = new Set(user.notInterestedArtists ?? []);
      existing.add(parsed.data.artistName.trim());
      user.notInterestedArtists = Array.from(existing).slice(-100);
    } else {
      return res.status(400).json({ error: 'Missing track or artist identifier.' });
    }
    invalidateHomeFeedForUser(user.id);
    await aurixDb.persistUser(user);
    return res.json({ user: aurixDb.sanitizeUser(user) });
  });

  app.delete('/api/taste/not-interested', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const kind = String(req.query.kind || '').trim();
    const value = String(req.query.value || '').trim();
    if (!kind || !value) {
      user.notInterestedTrackIds = [];
      user.notInterestedArtists = [];
    } else if (kind === 'track') {
      user.notInterestedTrackIds = (user.notInterestedTrackIds ?? []).filter((id) => id !== value);
    } else if (kind === 'artist') {
      user.notInterestedArtists = (user.notInterestedArtists ?? []).filter(
        (a) => a.toLowerCase() !== value.toLowerCase()
      );
    }
    invalidateHomeFeedForUser(user.id);
    await aurixDb.persistUser(user);
    return res.json({ user: aurixDb.sanitizeUser(user) });
  });

  app.delete('/api/history', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    aurixDb.state.listeningHistory = aurixDb.state.listeningHistory.filter(
      (h) => h.userId !== uid
    );
    req.user!.currentTrackId = null;
    invalidateHomeFeedForUser(uid);
    aurixDb.save();
    return res.json({ ok: true });
  });

  app.post('/api/tracks/:trackId/play', attachOptionalAuth, (req: AuthedRequest, res) => {
    const trackId = String(req.params.trackId || '').trim().slice(0, 120);
    if (!trackId) return res.status(400).json({ error: 'Track ID required.' });

    const candidateSnapshot = req.body?.trackSnapshot as Track | undefined;
    if (candidateSnapshot && isPlayableYouTubeTrack(candidateSnapshot)) {
      aurixDb.ensureTracksCached([candidateSnapshot]);
    }

    const track = aurixDb.state.tracks.find((t) => t.id === trackId) || candidateSnapshot;
    const progressSeconds = Math.max(0, Number(req.body?.progressSeconds || 0));
    const durationSeconds = Math.max(
      0,
      Number(req.body?.durationSeconds || track?.durationSeconds || 0)
    );
    const skipped = Boolean(req.body?.skipped);
    const eventTypeRaw = String(req.body?.eventType || '');
    const eventType: 'play' | 'repeat' | 'like' | 'playlist_add' | 'skip' =
      eventTypeRaw === 'repeat' ||
      eventTypeRaw === 'like' ||
      eventTypeRaw === 'playlist_add' ||
      eventTypeRaw === 'skip'
        ? eventTypeRaw
        : skipped
          ? 'skip'
          : 'play';

    const qualified =
      eventType === 'repeat' ||
      eventType === 'like' ||
      eventType === 'playlist_add' ||
      isQualifiedPlay(progressSeconds, durationSeconds);
    const earlySkip = eventType === 'skip' || isEarlySkip(progressSeconds, skipped);

    const dbTrack = aurixDb.state.tracks.find((t) => t.id === trackId);
    if (dbTrack && qualified && !earlySkip) {
      dbTrack.playCount += 1;
    }
    if (!earlySkip) {
      dailyMetrics.recordPlay();
      aurixDb.syncTodayDailyMetrics();
    }

    if (req.user) {
      req.user.currentTrackId = trackId;
      aurixDb.touchUserLastSeen(req.user.id);
      aurixDb.state.listeningHistory.unshift({
        id: `hist-${crypto.randomUUID().slice(0, 8)}`,
        userId: req.user.id,
        trackId,
        progressSeconds,
        durationSeconds,
        eventType,
        qualified,
        skipped: earlySkip,
        playedAt: new Date().toISOString(),
        trackSnapshot: track && isPlayableYouTubeTrack(track) ? track : undefined,
      });
      if (aurixDb.state.listeningHistory.length > 500) {
        aurixDb.state.listeningHistory.length = 500;
      }
      if (qualified || earlySkip) {
        invalidateHomeFeedForUser(req.user.id);
      }
    }
    aurixDb.save();
    res.json({ ok: true, qualified, earlySkip });
  });

  app.post('/api/favourites/toggle', requireAuth, (req: AuthedRequest, res) => {
    const trackId = String(req.body?.trackId || '');
    if (!trackId) return res.status(400).json({ error: 'Track ID required.' });
    const snapshot = req.body?.trackSnapshot as Track | undefined;
    if (snapshot && isPlayableYouTubeTrack(snapshot)) {
      aurixDb.ensureTracksCached([snapshot]);
    }
    const uid = req.user!.id;
    const list = aurixDb.state.favourites[uid] ?? [];
    const exists = list.includes(trackId);
    aurixDb.state.favourites[uid] = exists ? list.filter((id) => id !== trackId) : [trackId, ...list];
    invalidateHomeFeedForUser(uid);
    aurixDb.save();
    res.json({ favourites: aurixDb.state.favourites[uid], liked: !exists });
  });

  app.post('/api/artists/:artistId/follow', requireAuth, (req: AuthedRequest, res) => {
    const artistId = String(req.params.artistId || '').trim().slice(0, 100);
    if (!artistId) return res.status(400).json({ error: 'Invalid artist id.' });

    const bodySchema = z.object({
      artistName: z.string().trim().min(1).max(120).optional(),
      avatarUrl: z.string().max(600).optional(),
      region: z.string().max(60).optional(),
      genres: z.array(z.string().max(40)).max(6).optional(),
    });
    const parsedBody = bodySchema.safeParse(req.body ?? {});

    let artist = aurixDb.state.artists.find((a) => a.id === artistId);
    if (!artist) {
      const dirArtist = INDIAN_DIRECTORY_ARTISTS.find((a) => a.id === artistId);
      if (dirArtist) {
        artist = { ...dirArtist };
        aurixDb.state.artists.push(artist);
      } else {
        const trackMatch = aurixDb.state.tracks.find((t) => t.artistId === artistId);
        const fallbackName =
          (parsedBody.success ? parsedBody.data.artistName : undefined) ||
          trackMatch?.artistName ||
          (artistId.startsWith('yt-art-')
            ? artistId.replace(/^yt-art-/, '').replace(/-/g, ' ').trim()
            : '');
        if (!fallbackName) {
          return res.status(404).json({ error: 'Artist not found.' });
        }
        const slug =
          fallbackName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || artistId;
        artist = {
          id: artistId,
          name: fallbackName,
          slug,
          avatarUrl:
            (parsedBody.success && parsedBody.data.avatarUrl && isSafeMediaUrl(parsedBody.data.avatarUrl)
              ? parsedBody.data.avatarUrl
              : '') || trackMatch?.coverUrl || '',
          bio: `${fallbackName} · Followed on AURIX`,
          followerCount: 0,
          monthlyListeners: 0,
          region:
            (parsedBody.success ? parsedBody.data.region : undefined) ||
            trackMatch?.region ||
            'India',
          genres:
            (parsedBody.success && parsedBody.data.genres?.length
              ? parsedBody.data.genres
              : undefined) || (trackMatch?.genre ? [trackMatch.genre] : ['Music']),
          verified: true,
        };
        aurixDb.state.artists.push(artist);
      }
    }

    const targetArtist = artist;
    const uid = req.user!.id;
    const list = aurixDb.state.follows[uid] ?? [];
    const exists = list.includes(targetArtist.id);
    if (exists) {
      aurixDb.state.follows[uid] = list.filter((id) => id !== targetArtist.id);
      targetArtist.followerCount = Math.max(0, targetArtist.followerCount - 1);
    } else {
      aurixDb.state.follows[uid] = [targetArtist.id, ...list];
      targetArtist.followerCount += 1;
    }
    aurixDb.syncArtistFollowSupabase({
      userId: uid,
      artistId: targetArtist.id,
      artistName: targetArtist.name,
      avatarUrl: targetArtist.avatarUrl,
      following: !exists,
    });
    aurixDb.save();
    res.json({
      follows: aurixDb.state.follows[uid],
      following: !exists,
      followerCount: targetArtist.followerCount,
      artist: targetArtist,
    });
  });

  const playlistSchema = z.object({
    title: z.string().min(1).max(80),
    description: z.string().max(280).optional(),
    isPublic: z.boolean().optional(),
    isCollaborative: z.boolean().optional(),
    coverUrl: z.string().optional(),
    trackIds: z.array(z.string()).optional(),
  });

  app.get('/api/playlists', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const playlists = aurixDb.state.playlists
      .filter((p) => isStrictPlaylistOwner(p, uid))
      .map((p) => ({
        ...p,
        isPublic: false,
        isCollaborative: false,
        inviteCode: null,
      }));
    res.json({ playlists });
  });

  app.get('/api/playlists/:id', requireAuth, (req: AuthedRequest, res) => {
    const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
    if (!isStrictPlaylistOwner(playlist, req.user!.id)) {
      return res.status(403).json({ error: 'Private playlists can only be accessed by their owner.' });
    }
    res.json({
      playlist: {
        ...playlist,
        isPublic: false,
        isCollaborative: false,
        inviteCode: null,
      },
    });
  });

  app.post('/api/playlists', requireAuth, (req: AuthedRequest, res) => {
    const parsed = playlistSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Playlist title is required.' });
    if (
      req.body &&
      typeof req.body.ownerId === 'string' &&
      req.body.ownerId.trim() &&
      req.body.ownerId.trim() !== req.user!.id
    ) {
      return res.status(403).json({ error: 'You cannot assign playlist ownership to another user.' });
    }
    const now = new Date().toISOString();
    const cover =
      parsed.data.coverUrl && isSafeMediaUrl(parsed.data.coverUrl)
        ? parsed.data.coverUrl
        : '';

    const playlist = {
      id: `pl-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: req.user!.id,
      ownerName: req.user!.displayName,
      title: parsed.data.title.trim(),
      description: parsed.data.description?.trim() ?? '',
      coverUrl: cover,
      isPublic: false,
      isCollaborative: false,
      inviteCode: null,
      likeCount: 0,
      trackIds: parsed.data.trackIds ?? [],
      createdAt: now,
      updatedAt: now,
    };
    aurixDb.state.playlists.unshift(playlist);
    invalidateHomeFeedForUser(req.user!.id);
    aurixDb.save();
    res.status(201).json({ playlist });
  });

  app.patch('/api/playlists/:id', requireAuth, async (req: AuthedRequest, res) => {
    const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
    if (
      typeof req.body?.ownerId === 'string' &&
      req.body.ownerId.trim() !== playlist.ownerId
    ) {
      return res.status(403).json({ error: 'Playlist ownership cannot be transferred.' });
    }
    if (!isStrictPlaylistOwner(playlist, req.user!.id)) {
      return res.status(403).json({ error: 'Private playlists can only be modified by their owner.' });
    }

    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      playlist.title = req.body.title.trim().slice(0, 80);
    }
    if (typeof req.body?.description === 'string') {
      playlist.description = req.body.description.trim().slice(0, 280);
    }
    playlist.isPublic = false;
    playlist.isCollaborative = false;
    playlist.inviteCode = null;
    playlist.revision = (playlist.revision ?? 1) + 1;

    let conflictMerged = false;
    if (Array.isArray(req.body?.trackIds)) {
      await ensureFreshSignedAvatarUrl(req.user!);
      const actor = aurixDb.sanitizeUser(req.user!);
      const baseRevision =
        typeof req.body?.baseRevision === 'number' ? req.body.baseRevision : undefined;
      const trackResult = applyPlaylistTracksMutation({
        playlist,
        actor,
        nextTrackIds: req.body.trackIds.map(String),
        baseRevision,
      });
      if (trackResult.ok === false) {
        return res.status(trackResult.status).json({ error: trackResult.error });
      }
      conflictMerged = trackResult.conflictMerged;
    }

    playlist.updatedAt = new Date().toISOString();
    invalidateHomeFeedForUser(req.user!.id);
    aurixDb.save();
    broadcastPlaylistSync(playlist);
    res.json({ playlist, conflictMerged });
  });

  app.post('/api/playlists/:id/duplicate', requireAuth, (req: AuthedRequest, res) => {
    const source = aurixDb.state.playlists.find((p) => p.id === req.params.id);
    if (!source) {
      return res.status(404).json({ error: 'Playlist not found.' });
    }
    if (!isStrictPlaylistOwner(source, req.user!.id)) {
      return res.status(403).json({ error: 'Private playlists can only be duplicated by their owner.' });
    }
    const now = new Date().toISOString();
    const copy = {
      ...source,
      id: `pl-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: req.user!.id,
      ownerName: req.user!.displayName,
      title: `${source.title} (Copy)`,
      isPublic: false,
      isCollaborative: false,
      inviteCode: null,
      likeCount: 0,
      trackIds: [...source.trackIds],
      createdAt: now,
      updatedAt: now,
    };
    aurixDb.state.playlists.unshift(copy);
    aurixDb.save();
    res.status(201).json({ playlist: copy });
  });

  app.post('/api/playlists/:id/like', requireAuth, (req: AuthedRequest, res) => {
    const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
    if (!playlist) {
      return res.status(404).json({ error: 'Playlist not found.' });
    }
    if (!isStrictPlaylistOwner(playlist, req.user!.id)) {
      return res.status(403).json({ error: 'Private playlists can only be accessed by their owner.' });
    }
    const uid = req.user!.id;
    const list = aurixDb.state.likedPlaylists[uid] ?? [];
    const liked = list.includes(playlist.id);
    if (liked) {
      aurixDb.state.likedPlaylists[uid] = list.filter((id) => id !== playlist.id);
      playlist.likeCount = Math.max(0, playlist.likeCount - 1);
    } else {
      aurixDb.state.likedPlaylists[uid] = [playlist.id, ...list];
      playlist.likeCount += 1;
    }
    aurixDb.save();
    res.json({ likedPlaylists: aurixDb.state.likedPlaylists[uid], likeCount: playlist.likeCount });
  });

  app.delete('/api/playlists/:id', requireAuth, (req: AuthedRequest, res) => {
    const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
    if (!isStrictPlaylistOwner(playlist, req.user!.id)) {
      return res.status(403).json({ error: 'Only the playlist owner can delete this playlist.' });
    }
    aurixDb.state.playlists = aurixDb.state.playlists.filter((p) => p.id !== playlist.id);
    invalidateHomeFeedForUser(req.user!.id);
    aurixDb.save();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // 5. ARTIST UPLOAD & RIGHTS VERIFICATION WORKFLOW
  // ------------------------------------------------------------------
  app.post('/api/artist/tracks', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      title: z.string().min(2).max(100),
      genre: z.string().min(2).max(40),
      audioUrl: z.string().min(5).max(300),
      licenseType: z.string().min(3).max(80),
      rightsHolder: z.string().min(2).max(80),
      moods: z.array(z.string().max(24)).max(5).optional(),
      lrcContent: z.string().max(4000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Provide track title, genre, YouTube link, and rights declaration.' });
    }
    const ytMatch = parsed.data.audioUrl
      .trim()
      .match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,20})/);
    const youtubeVideoId = ytMatch?.[1];
    if (!youtubeVideoId) {
      return res.status(400).json({
        error: 'Provide a valid full-length YouTube watch URL (e.g. https://www.youtube.com/watch?v=...).',
      });
    }

    // Ensure user has an artist profile
    let artist = aurixDb.state.artists.find((a) => a.ownerUserId === req.user!.id);
    if (!artist) {
      if (!req.user!.roles.includes('artist')) req.user!.roles.push('artist');
      artist = {
        id: `art-${crypto.randomUUID().slice(0, 8)}`,
        name: req.user!.displayName,
        slug: req.user!.username,
        avatarUrl: req.user!.avatarUrl,
        bio: req.user!.bio || 'Independent artist on AURIX.',
        verified: false,
        region: 'Global',
        genres: [parsed.data.genre],
        followerCount: 0,
        monthlyListeners: 0,
        ownerUserId: req.user!.id,
      };
      aurixDb.state.artists.push(artist);
    }

    const trackId = `yt-${youtubeVideoId}`;
    const newTrack: Track = {
      id: trackId,
      externalId: `youtube:${youtubeVideoId}`,
      source: 'youtube',
      youtubeVideoId,
      albumId: `alb-single-${trackId}`,
      albumTitle: `${parsed.data.title} — Single`,
      artistId: artist.id,
      artistName: artist.name,
      title: parsed.data.title.trim(),
      durationSeconds: 180,
      audioUrl: `https://www.youtube.com/watch?v=${youtubeVideoId}`,
      coverUrl: `https://i.ytimg.com/vi/${youtubeVideoId}/hqdefault.jpg`,
      genre: parsed.data.genre.trim(),
      moods: parsed.data.moods?.length ? parsed.data.moods : ['full-length'],
      region: artist.region,
      playCount: 0,
      approvalStatus: 'pending',
      isExternal: true,
      externalSource: 'YouTube Official Embed',
      rights: {
        licenseType: parsed.data.licenseType.trim(),
        licenseUrl: `https://www.youtube.com/watch?v=${youtubeVideoId}`,
        rightsHolder: parsed.data.rightsHolder.trim(),
        territories: ['WORLDWIDE'],
        verified: false,
      },
      createdAt: new Date().toISOString(),
    };

    aurixDb.state.tracks.unshift(newTrack);
    if (parsed.data.lrcContent?.trim()) {
      const lines = parseLrcLyrics(parsed.data.lrcContent);
      aurixDb.state.lyrics[trackId] = {
        trackId,
        provider: 'Artist Authorized Lyrics',
        isSynced: lines.length > 0,
        lrcContent: parsed.data.lrcContent.trim(),
        lines,
      };
    }
    aurixDb.save();
    res.status(201).json({
      track: newTrack,
      message: 'Track submitted for rights verification and admin moderation.',
    });
  });

  app.get('/api/artist/my-tracks', requireAuth, (req: AuthedRequest, res) => {
    const artist = aurixDb.state.artists.find((a) => a.ownerUserId === req.user!.id);
    if (!artist) return res.json({ artist: null, tracks: [] });
    const tracks = aurixDb.state.tracks.filter((t) => t.artistId === artist.id);
    res.json({ artist, tracks });
  });

  // ------------------------------------------------------------------
  // 6. FRIENDS, SOCIAL & NOTIFICATIONS
  // ------------------------------------------------------------------
  app.get('/api/users/search', async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const matchedUsers = aurixDb.state.users
      .filter(
        (u) =>
          !u.isSuspended &&
          (!q ||
            u.username.toLowerCase().includes(q) ||
            u.displayName.toLowerCase().includes(q))
      )
      .slice(0, 15);

    for (const u of matchedUsers) {
      if (u.avatarStoragePath) {
        await ensureFreshSignedAvatarUrl(u);
      }
    }

    const matches = matchedUsers.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      avatarUrl: aurixDb.sanitizeUser(u).avatarUrl,
      isOnline: u.preferences.appearOnline ? u.isOnline : false,
      allowFriendRequests: u.preferences.allowFriendRequests,
    }));
    res.json({ users: matches });
  });

  app.post('/api/friends/request', requireAuth, (req: AuthedRequest, res) => {
    const receiverId = String(req.body?.receiverId || '');
    const receiver = aurixDb.state.users.find((u) => u.id === receiverId && !u.isSuspended);
    if (!receiver || receiver.id === req.user!.id) {
      return res.status(400).json({ error: 'Invalid user.' });
    }
    if (receiver.preferences.allowFriendRequests === 'nobody') {
      return res.status(403).json({ error: 'This user is not accepting friend requests.' });
    }
    const existing = aurixDb.state.friendRequests.find(
      (r) => r.senderId === req.user!.id && r.receiverId === receiver.id && r.status === 'pending'
    );
    if (existing) return res.json({ request: existing });

    const request = {
      id: `fr-${crypto.randomUUID().slice(0, 8)}`,
      senderId: req.user!.id,
      senderName: req.user!.displayName,
      senderUsername: req.user!.username,
      senderAvatar: req.user!.avatarUrl,
      receiverId: receiver.id,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    };
    aurixDb.state.friendRequests.unshift(request);
    aurixDb.addNotification(
      receiver.id,
      'friend_request',
      'New Friend Request',
      `${req.user!.displayName} (@${req.user!.username}) wants to connect.`
    );
    triggerUserPush(receiver.id, {
      title: 'New friend request on AURIX',
      body: `${req.user!.displayName} (@${req.user!.username}) wants to connect.`,
      url: '/?tab=friends',
      category: 'friend_request',
    });
    aurixDb.save();
    res.status(201).json({ request });
  });

  app.post('/api/friends/respond', requireAuth, (req: AuthedRequest, res) => {
    const { requestId, action } = req.body ?? {};
    const request = aurixDb.state.friendRequests.find(
      (r) => r.id === requestId && r.receiverId === req.user!.id
    );
    if (!request) return res.status(404).json({ error: 'Friend request not found.' });
    request.status = action === 'accept' ? 'accepted' : 'rejected';
    if (action === 'accept') {
      aurixDb.state.friendships.push({
        userA: request.senderId,
        userB: request.receiverId,
        createdAt: new Date().toISOString(),
      });
      aurixDb.addNotification(
        request.senderId,
        'friend_accepted',
        'Friend Request Accepted',
        `${req.user!.displayName} accepted your friend request.`
      );
    }
    aurixDb.save();
    res.json({ request });
  });

  app.post('/api/notifications/read', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.body ?? {};
    for (const n of aurixDb.state.notifications) {
      if (n.userId === req.user!.id && (!id || n.id === id)) {
        n.isRead = true;
      }
    }
    aurixDb.save();
    res.json({ ok: true });
  });

  app.delete('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    aurixDb.state.notifications = aurixDb.state.notifications.filter((n) => n.userId !== req.user!.id);
    aurixDb.save();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // 7. AURIX JAM ROOMS REST ENDPOINTS
  // ------------------------------------------------------------------
  app.post('/api/jam/rooms', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).max(60),
      isPublic: z.boolean().optional(),
      allowParticipantControls: z.boolean().optional(),
      initialTrackId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Room name must be between 2 and 60 characters.' });
    }

    const hostId = req.user!.id;
    const hostName = req.user!.displayName;
    const hostUsername = req.user!.username;
    const hostAvatar = aurixDb.sanitizeUser(req.user!).avatarUrl;

    let roomCode = generateJamRoomCode();
    while (aurixDb.state.jamRooms.some((r) => r.isActive && r.roomCode === roomCode)) {
      roomCode = generateJamRoomCode();
    }
    const initialTrack =
      aurixDb.state.tracks.find(
        (t) => t.id === parsed.data.initialTrackId && t.approvalStatus === 'approved'
      ) || aurixDb.state.tracks[0];

    const now = new Date().toISOString();
    const nowMs = Date.now();

    const room = {
      id: `jam-${crypto.randomUUID().slice(0, 8)}`,
      name: parsed.data.name.trim(),
      roomCode,
      hostId,
      hostName,
      isPublic: parsed.data.isPublic ?? true,
      allowParticipantControls: parsed.data.allowParticipantControls ?? false,
      isActive: true,
      participants: [
        {
          userId: hostId,
          displayName: hostName,
          username: hostUsername,
          avatarUrl: hostAvatar,
          avatarId: req.user!.avatarId ?? null,
          isHost: true,
          joinedAt: now,
        },
      ],
      playback: {
        currentTrackId: initialTrack?.id ?? null,
        isPlaying: false,
        positionSeconds: 0,
        startedAtMs: nowMs,
        serverTimeMs: nowMs,
      },
      queue: [],
      messages: [
        {
          id: `jm-${crypto.randomUUID().slice(0, 8)}`,
          roomId: '',
          userId: hostId,
          userName: hostName,
          userAvatar: hostAvatar,
          content: `Opened Jam Room "${parsed.data.name.trim()}" (${roomCode}).`,
          createdAt: now,
        },
      ],
      createdAt: now,
    };
    room.messages[0].roomId = room.id;

    aurixDb.state.jamRooms.unshift(room);
    aurixDb.recordUserJamParticipation(req.user!.id);
    aurixDb.save();

    broadcastFriendsActivityUpdate(req.user!.id);
    const acceptedFriends = aurixDb.state.users.filter((u) =>
      areAcceptedFriends(aurixDb.state.friendships, req.user!.id, u.id)
    );
    for (const friend of acceptedFriends) {
      triggerUserPush(friend.id, {
        title: `${req.user!.displayName} started a Jam`,
        body: `Tap to join "${room.name}" live on AURIX.`,
        url: `/j/${room.roomCode}`,
        category: 'jam_started',
      });
    }

    res.status(201).json({ room });
  });

  app.get('/api/jam/rooms/by-code/:code', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const room = aurixDb.state.jamRooms.find((r) => r.roomCode === code && r.isActive);
    if (!room) return res.status(404).json({ error: 'No active Jam Room matches that code.' });
    res.json({ room: { ...room, playback: { ...room.playback, serverTimeMs: Date.now() } } });
  });

  app.post('/api/jam/rooms/:id/invite', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
    const room = aurixDb.state.jamRooms.find((r) => r.id === req.params.id && r.isActive);
    const friendId = String(req.body?.friendId || '');
    const friend = aurixDb.state.users.find((u) => u.id === friendId && !u.isSuspended);
    if (!room || !friend) return res.status(404).json({ error: 'Room or user not found.' });
    const isRoomMember =
      room.hostId === req.user!.id ||
      room.participants.some((p) => p.userId === req.user!.id);
    if (!isRoomMember) {
      return res.status(403).json({ error: 'Only active Jam participants can send invites.' });
    }
    if (friend.preferences.allowJamInvites === 'nobody') {
      return res.status(403).json({ error: 'This user has disabled Jam invitations.' });
    }
    if (
      friend.preferences.allowJamInvites === 'friends' &&
      !areAcceptedFriends(aurixDb.state.friendships, req.user!.id, friend.id)
    ) {
      return res.status(403).json({ error: 'You can only invite accepted friends to this Jam.' });
    }
    aurixDb.addNotification(
      friend.id,
      'jam_invite',
      `Jam Invitation: ${room.name}`,
      `${req.user!.displayName} invited you to join room code ${room.roomCode}.`
    );
    triggerUserPush(friend.id, {
      title: `Jam invite: ${room.name}`,
      body: `${req.user!.displayName} invited you to listen together.`,
      url: `/j/${room.roomCode}`,
      category: 'jam_invite',
    });
    res.json({ ok: true });
  });

  // Register Friends Activity, Collaborative Playlists, Wrapped Stats, Transliteration, Push, Song of the Day & Feedback routes
  registerFeatureRoutes(app, {
    auth,
    rateLimit,
    resolvePublicOrigin,
    invalidateHomeFeedForUser,
  });

  // ------------------------------------------------------------------
  // 8. AURIX INTELLIGENCE (GEMINI AI + FALLBACK)
  // ------------------------------------------------------------------
  app.post('/api/ai/recommend', attachOptionalAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const schema = z.object({
      mood: z.string().max(60).optional(),
      query: z.string().max(240).optional(),
      smartPlaylistType: z.string().max(60).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid recommendation query.' });

    const uid = req.user?.id;
    const likedTrackIds = uid ? aurixDb.state.favourites[uid] ?? [] : [];
    const skippedTrackIds = uid
      ? aurixDb.state.listeningHistory.filter((h) => h.userId === uid && h.skipped).map((h) => h.trackId)
      : [];
    const favouriteGenres = req.user?.favouriteGenres ?? [];

    const result = await generateAurixRecommendations({
      catalog: aurixDb.state.tracks,
      mood: parsed.data.mood,
      query: parsed.data.query,
      smartPlaylistType: parsed.data.smartPlaylistType,
      likedTrackIds,
      skippedTrackIds,
      favouriteGenres,
    });
    res.json(result);
  });

  app.post('/api/ai/playlist', attachOptionalAuth, rateLimit(8, 60_000), async (req, res) => {
    const schema = z.object({
      prompt: z.string().trim().min(2).max(240),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please describe the playlist you want (2+ characters).' });
    }

    try {
      let addedNewTracks = false;
      const playlist = await generateAiPlaylistFromPrompt({
        prompt: parsed.data.prompt,
        catalog: aurixDb.state.tracks,
        deps: {
          getCachedMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
        },
        onResolvedPlayableTrack: (resolvedTrack) => {
          aurixDb.saveCachedVideoMatch(resolvedTrack.title, resolvedTrack.artistName, resolvedTrack);
          if (!aurixDb.state.tracks.some((t) => t.id === resolvedTrack.id)) {
            aurixDb.state.tracks.push(resolvedTrack);
            addedNewTracks = true;
          }
        },
      });
      if (addedNewTracks) {
        aurixDb.save();
      }
      return res.json(playlist);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'MISSING_GEMINI_API_KEY') {
        return res.status(503).json({
          error: 'AI playlist generation is not configured yet (missing GEMINI_API_KEY on server).',
        });
      }
      console.error('AI playlist generation error:', err);
      return res.status(502).json({
        error: 'Unable to generate an AI playlist right now. Please try again in a moment.',
      });
    }
  });

  // ------------------------------------------------------------------
  // 9. ABUSE REPORTS & SERVER-ENFORCED ADMIN DASHBOARD
  // ------------------------------------------------------------------
  app.post('/api/reports', attachOptionalAuth, rateLimit(10, 60_000), (req: AuthedRequest, res) => {
    const schema = z.object({
      targetType: z.enum(['track', 'jam_room', 'jam_message', 'user']),
      targetId: z.string().min(1).max(80),
      reason: z.string().min(3).max(240),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Provide a clear reason for the report.' });

    const report = {
      id: `rep-${crypto.randomUUID().slice(0, 8)}`,
      reporterId: req.user?.id || 'guest',
      reporterName: req.user?.displayName || 'Guest Listener',
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      reason: parsed.data.reason.trim(),
      status: 'open' as const,
      createdAt: new Date().toISOString(),
    };
    aurixDb.state.reports.unshift(report);
    aurixDb.save();
    res.status(201).json({ report });
  });

  // Owner-only admin routes (allowlist + optional IP rule + passcode unlock; returns 404 to non-admins)
  registerAdminRoutes(app, {
    auth,
    rateLimit,
    isProduction: IS_PRODUCTION,
    sessionSecretFromEnv: resolvedSessionSecret.fromEnv,
    broadcastRoomState,
  });

  // Always return structured JSON (never HTML) for errors on /api/* routes
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        error: 'Invalid request format. Please check your input and try again.',
      });
    }
    console.error('[AURIX API] Unhandled error:', err);
    serverErrorLog.record('api', err);
    if (res.headersSent) return;
    return res.status(500).json({
      error: 'Something went wrong on our end. Please try again.',
    });
  });

  // ------------------------------------------------------------------
  // 10. HTTP + WEBSOCKET SERVER & VITE MIDDLEWARE
  // ------------------------------------------------------------------
  const server = http.createServer(app);
  attachJamWebSocketServer(server, { auth });

  const distDir = resolveSubdirWithFallback({
    serverDir: SERVER_DIR,
    cwd: process.cwd(),
    isCompiledServer: IS_COMPILED_SERVER,
    subdir: 'dist',
    checkFile: 'index.html',
    exists: fs.existsSync,
  });

  // Rate-limited Open Graph HTML helper for shared track deep links (/?track=<id>)
  const renderTrackOgHtml = (rawHtml: string, req: Request): string => {
    const rawTrackParam = typeof req.query.track === 'string' ? req.query.track : '';
    const validId = validateTrackId(rawTrackParam);
    if (!validId) return rawHtml;

    const track = findLoadedTrackById(validId);
    if (!track) return rawHtml;

    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
    const pageUrl = `${proto}://${host}/?track=${encodeURIComponent(validId)}`;

    return injectTrackOpenGraphMeta(rawHtml, {
      title: track.title,
      artistName: track.artistName,
      albumTitle: track.albumTitle,
      imageUrl: track.coverUrl,
      pageUrl,
    });
  };

  const renderShortLinkOgHtml = async (rawHtml: string, req: Request): Promise<{ html: string; status: number }> => {
    const rawCode = String(req.params.code || '').trim();
    if (!isValidShareCode(rawCode)) {
      return {
        status: 404,
        html: rawHtml.replace(/<title>[\s\S]*?<\/title>/i, '<title>Song Link Unavailable | AURIX</title>'),
      };
    }

    const resolved = await resolveSongShareCode(rawCode, {
      store: shareLinkStore,
      skipIncrement: true, // Actual page hydration increments openCount once per visitor
      fetchVideoById: async (videoId) => {
        const { videos } = await fetchYouTubeVideosByIds([videoId]);
        const v = videos[0];
        if (!v) return null;
        return {
          title: v.title,
          channelTitle: v.channelTitle,
          thumbnailUrl: v.thumbnailUrl,
          durationSeconds: v.durationSeconds,
        };
      },
    });

    if (resolved.ok === false) {
      return {
        status: 404,
        html: rawHtml.replace(/<title>[\s\S]*?<\/title>/i, '<title>Song Link Unavailable | AURIX</title>'),
      };
    }

    const origin = resolvePublicOrigin(req);
    return {
      status: 200,
      html: injectShortLinkOpenGraphMeta(rawHtml, {
        title: resolved.link.title,
        artistName: resolved.link.artistName,
        coverUrl: resolved.link.coverUrl,
        origin,
        code: resolved.link.code,
      }),
    };
  };

  const trackOgRateLimit = rateLimit(60, 60_000);

  const evaluatePrivateRouteAccess = (req: AuthedRequest): {
    isAdminLikePath: boolean;
    shouldReturn404: boolean;
  } => {
    const configuredAdminPath = auth.getAdminPath();
    const normalizedPath = req.path.replace(/\/+$/, '') || '/';
    const hittingDefaultAdmin =
      normalizedPath === '/admin' || normalizedPath.startsWith('/admin/');
    const hittingConfiguredAdmin =
      normalizedPath === configuredAdminPath ||
      normalizedPath.startsWith(`${configuredAdminPath}/`);

    if (hittingDefaultAdmin) {
      return { isAdminLikePath: true, shouldReturn404: true };
    }
    if (hittingConfiguredAdmin) {
      const allowed = auth.evaluateAdminForRequest(req, req.user ?? null).allowed;
      return { isAdminLikePath: true, shouldReturn404: !allowed };
    }
    return { isAdminLikePath: false, shouldReturn404: false };
  };

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server },
        hmr: !disableHmr,
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });

    // Gate /admin and private ADMIN_PATH in dev mode too (returns HTTP 404 + noindex to non-admins)
    app.use(async (req: AuthedRequest, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/@')) {
        return next();
      }
      const configuredAdminPath = auth.getAdminPath();
      const normalizedPath = req.path.replace(/\/+$/, '') || '/';
      const matchesPrivate =
        normalizedPath === '/admin' ||
        normalizedPath.startsWith('/admin/') ||
        normalizedPath === configuredAdminPath ||
        normalizedPath.startsWith(`${configuredAdminPath}/`);
      if (!matchesPrivate) return next();

      const resolved = await auth.resolveSessionFromRequest(req);
      req.user = resolved.user;
      const access = evaluatePrivateRouteAccess(req);
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Cache-Control', 'no-store');
      const devIndexPath = path.join(process.cwd(), 'index.html');
      if (!fs.existsSync(devIndexPath)) {
        return res.status(access.shouldReturn404 ? 404 : 200).send('Not found');
      }
      const rawHtml = fs.readFileSync(devIndexPath, 'utf-8');
      const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
      return res
        .status(access.shouldReturn404 ? 404 : 200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(transformed);
    });

    app.get('/s/:code', trackOgRateLimit, async (req, res, next) => {
      try {
        const devIndexPath = path.join(process.cwd(), 'index.html');
        if (!fs.existsSync(devIndexPath)) return next();
        const rawHtml = fs.readFileSync(devIndexPath, 'utf-8');
        const { html: withOg, status } = await renderShortLinkOgHtml(rawHtml, req);
        const transformed = await vite.transformIndexHtml(req.originalUrl, withOg);
        res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.send(transformed);
      } catch {
        return next();
      }
    });

    app.get('/', (req, res, next) => {
      if (typeof req.query.track !== 'string' || !req.query.track.trim()) {
        return next();
      }
      return trackOgRateLimit(req, res, async () => {
        try {
          const devIndexPath = path.join(process.cwd(), 'index.html');
          if (!fs.existsSync(devIndexPath)) return next();
          const rawHtml = fs.readFileSync(devIndexPath, 'utf-8');
          const withOg = renderTrackOgHtml(rawHtml, req);
          const transformed = await vite.transformIndexHtml(req.originalUrl, withOg);
          res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          return res.send(transformed);
        } catch {
          return next();
        }
      });
    });

    app.use(vite.middlewares);
  } else {
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      console.error(
        `[AURIX] Production static bundle missing at ${indexHtmlPath}. Run "npm run build" before starting in production.`
      );
    }

    app.get('/s/:code', trackOgRateLimit, async (req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        return res.status(503).json({
          error: 'Frontend bundle not built yet. Run "npm run build" and restart the server.',
        });
      }
      const rawHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
      const { html: withOg, status } = await renderShortLinkOgHtml(rawHtml, req);
      res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.send(withOg);
    });

    app.get('/', (req, res, next) => {
      if (typeof req.query.track !== 'string' || !req.query.track.trim()) {
        return next();
      }
      return trackOgRateLimit(req, res, () => {
        if (!fs.existsSync(indexHtmlPath)) {
          return res.status(503).json({
            error: 'Frontend bundle not built yet. Run "npm run build" and restart the server.',
          });
        }
        const rawHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
        const withOg = renderTrackOgHtml(rawHtml, req);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        return res.send(withOg);
      });
    });

    app.use(
      express.static(distDir, {
        maxAge: '1h',
        etag: true,
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'registerSW.js') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', attachOptionalAuth, (req: AuthedRequest, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API route not found.' });
      }
      if (!fs.existsSync(indexHtmlPath)) {
        return res.status(503).json({
          error: 'Frontend bundle not built yet. Run "npm run build" and restart the server.',
        });
      }
      const access = evaluatePrivateRouteAccess(req);
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      if (access.isAdminLikePath) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      }
      if (access.shouldReturn404) {
        res.status(404);
      }
      res.sendFile(indexHtmlPath);
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `AURIX server listening on http://0.0.0.0:${PORT} (${IS_PRODUCTION ? 'production' : 'development'})`
    );
    // Pre-warm all 4 industry trending lists asynchronously on startup & keep refreshed every 6 hours
    startTrendingPrewarmScheduler(() => ({
      cachedCatalog: filterBlockedTracks(aurixDb.state.tracks, aurixDb.getBlockedContent()),
      getCachedMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
      onMatchedVideo: (title, artist, track) => {
        if (aurixDb.saveCachedVideoMatch(title, artist, track)) {
          aurixDb.save();
        }
      },
      onResolvedTracks: (resolved) => {
        if (aurixDb.ensureTracksCached(resolved) > 0) {
          aurixDb.save();
        }
      },
    }));

    // Daily followed-artist release monitor (uses cached iTunes lookup, 0 YouTube Search API calls)
    const triggerReleaseCheck = () => {
      void runArtistReleaseCheckCycle({
        users: aurixDb.state.users,
        follows: aurixDb.state.follows,
        artists: aurixDb.state.artists,
        tracks: aurixDb.state.tracks,
        existingAlerts: aurixDb.getArtistReleaseAlerts(),
        addAlert: (record) => aurixDb.addArtistReleaseAlert(record),
        addNotification: (uid, category, title, body) =>
          aurixDb.addNotification(uid, category, title, body),
        pushDeps: {
          subscriptions: aurixDb.state.pushSubscriptions ?? [],
          deliveryLog: aurixDb.state.pushDeliveryLog ?? [],
          removeSubscriptionByEndpoint: (endpoint) => aurixDb.removePushSubscription(endpoint),
          recordDelivery: (entry) => aurixDb.recordPushDelivery(entry),
        },
      }).catch(() => {});
    };
    const initialReleaseTimer = setTimeout(triggerReleaseCheck, 45_000);
    if (typeof initialReleaseTimer.unref === 'function') initialReleaseTimer.unref();
    const dailyReleaseTimer = setInterval(triggerReleaseCheck, 24 * 60 * 60 * 1000);
    if (typeof dailyReleaseTimer.unref === 'function') dailyReleaseTimer.unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start AURIX server:', err);
  process.exit(1);
});

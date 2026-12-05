import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { generateAurixRecommendations } from './server/gemini.ts';
import { attachJamWebSocketServer, broadcastRoomState } from './server/jamSocket.ts';
import {
  evaluateAdminClaim,
  hashSessionToken,
  signSessionToken,
  verifyInviteCode,
  verifySessionTokenSignature,
} from './server/security.ts';
import { aurixDb, defaultPreferences, hashSecret, verifySecret, type StoredUser } from './server/store.ts';
import {
  deleteSessionFromSupabase,
  deleteUserSessionsFromSupabase,
  isSupabaseConfigured,
  loadValidSessionsFromSupabase,
  saveSessionToSupabase,
  searchSupabaseTracks,
} from './server/supabaseSync.ts';
import {
  DISCOVER_GENRES,
  fetchYouTubeDiscover,
  fetchYouTubeIndiaRegional,
  getYouTubeDiagnostic,
  isYouTubeConfigured,
  REGIONAL_INDIA_LANGUAGES,
  REGIONAL_INDIA_TAGS,
  searchYouTubeMusic,
} from './server/youtube.ts';
import type { Track, UserProfile } from './src/types/aurix.ts';
import { isFullLengthAudioTrack, parseLrcLyrics, rankTrackSearchMatches } from './src/utils/audioSync.ts';
import { mergeAndDedupeGlobalSearch } from './src/utils/searchMerge.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const IS_COMPILED_SERVER = import.meta.url.endsWith('.js');
const IS_PRODUCTION =
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.K_SERVICE) ||
  Boolean(process.env.RENDER) ||
  IS_COMPILED_SERVER;

interface SessionRecord {
  tokenHash: string;
  userId: string;
  expiresAt: number;
}

// Indexed by SHA-256(token) so raw bearer tokens are never stored in memory or DB
const activeSessions = new Map<string, SessionRecord>();

function issueSessionToken(userId: string): string {
  const token = signSessionToken(userId, SESSION_SECRET);
  const tokenHash = hashSessionToken(token);
  const expiresAt = Date.now() + SESSION_TTL_MS;
  activeSessions.set(tokenHash, {
    tokenHash,
    userId,
    expiresAt,
  });
  void saveSessionToSupabase(tokenHash, userId, expiresAt).catch(() => {});
  return token;
}

function revokeUserSessions(userId: string): void {
  for (const [tokenHash, rec] of activeSessions.entries()) {
    if (rec.userId === userId) {
      activeSessions.delete(tokenHash);
    }
  }
  void deleteUserSessionsFromSupabase(userId).catch(() => {});
}

interface AuthedRequest extends Request {
  user?: StoredUser;
}

function resolveUserFromRequest(req: Request): StoredUser | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return undefined;
  const tokenHash = hashSessionToken(token);
  const rec = activeSessions.get(tokenHash);
  if (!rec || rec.expiresAt < Date.now()) {
    if (rec) {
      activeSessions.delete(tokenHash);
      void deleteSessionFromSupabase(tokenHash).catch(() => {});
    }
    return undefined;
  }
  // Verify cryptographic signature when SESSION_SECRET is stable in current process
  // (Sessions hydrated from Supabase across restarts with an ephemeral secret still match tokenHash + expiresAt)
  const hasExplicitSecret = Boolean(process.env.SESSION_SECRET?.trim());
  if (hasExplicitSecret && !verifySessionTokenSignature(token, rec.userId, SESSION_SECRET)) {
    activeSessions.delete(tokenHash);
    return undefined;
  }
  const user = aurixDb.state.users.find((u) => u.id === rec.userId && !u.isSuspended);
  return user;
}

function attachOptionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  req.user = resolveUserFromRequest(req);
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = resolveUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  req.user = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = resolveUserFromRequest(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  if (!user.roles.includes('admin')) {
    return res.status(403).json({ error: 'Administrator privileges required.' });
  }
  req.user = user;
  next();
}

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
  if (!process.env.INVITE_CODE?.trim()) {
    console.warn(
      '[AURIX] WARNING: INVITE_CODE is not set. Account registration is currently open without an invite code.'
    );
  }
  if (IS_PRODUCTION && !process.env.ADMIN_PASSCODE?.trim()) {
    console.warn(
      '[AURIX] WARNING: ADMIN_PASSCODE is not set in production. The /api/admin/claim endpoint is disabled.'
    );
  }

  if (isSupabaseConfigured()) {
    const hydrated = await aurixDb.hydrateFromSupabase();
    const persistedSessions = await loadValidSessionsFromSupabase();
    for (const s of persistedSessions) {
      activeSessions.set(s.tokenHash, s);
    }
    console.log(
      `[AURIX] Supabase persistence ${hydrated ? 'connected' : 'fallback to local store'} (${persistedSessions.length} active sessions loaded).`
    );
  } else {
    console.log('[AURIX] Using local .aurix-data store (set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY for cloud persistence).');
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Explicit origin-matched CORS only for configured APP_URL / CORS_ORIGIN (never wildcard *)
  const allowedOrigins = getAllowedCorsOrigins();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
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

  // Serve static audio and icons with Range support for instant HTML5 Audio seeking
  app.use(express.static(path.resolve('public'), { acceptRanges: true }));

  // ------------------------------------------------------------------
  // 1. HEALTH & CATALOG BOOTSTRAP
  // ------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: Date.now(), youtubeStatus: getYouTubeDiagnostic() });
  });

  app.get('/api/catalog', attachOptionalAuth, (req: AuthedRequest, res) => {
    const state = aurixDb.state;
    const userId = req.user?.id;
    const approvedTracks = state.tracks.filter(
      (t) => t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
    );
    const visiblePlaylists = state.playlists.filter((p) => p.isPublic || (userId && p.ownerId === userId));
    const activeRooms = state.jamRooms.filter((r) => r.isActive && (r.isPublic || (userId && r.hostId === userId)));

    const friends = userId
      ? state.friendships
          .filter((f) => f.userA === userId || f.userB === userId)
          .map((f) => (f.userA === userId ? f.userB : f.userA))
          .map((fid) => state.users.find((u) => u.id === fid))
          .filter((u): u is StoredUser => Boolean(u))
          .map((u) => ({
            id: u.id,
            username: u.username,
            displayName: u.displayName,
            avatarUrl: u.avatarUrl,
            isOnline: u.preferences.appearOnline ? u.isOnline : false,
            currentTrackId:
              u.preferences.showListeningActivity !== 'nobody' ? u.currentTrackId : null,
          }))
      : state.users.slice(0, 3).map((u) => ({
          id: u.id,
          username: u.username,
          displayName: u.displayName,
          avatarUrl: u.avatarUrl,
          isOnline: u.preferences.appearOnline ? u.isOnline : false,
          currentTrackId:
            u.preferences.showListeningActivity === 'everyone' || u.id === 'usr-kaito'
              ? u.currentTrackId
              : null,
        }));

    res.json({
      tracks: approvedTracks,
      albums: state.albums,
      artists: state.artists,
      playlists: visiblePlaylists,
      jamRooms: activeRooms,
      friends,
      favourites: userId ? state.favourites[userId] ?? [] : [],
      likedPlaylists: userId ? state.likedPlaylists[userId] ?? [] : [],
      follows: userId ? state.follows[userId] ?? [] : [],
      listeningHistory: userId
        ? state.listeningHistory.filter((h) => h.userId === userId).slice(0, 40)
        : [],
      notifications: userId
        ? state.notifications.filter((n) => n.userId === userId).slice(0, 30)
        : [],
      friendRequests: userId
        ? state.friendRequests.filter((r) => r.receiverId === userId || r.senderId === userId)
        : [],
      adminClaimed: Boolean(process.env.ADMIN_PASSCODE?.trim() || state.adminPasscodeHash),
      adminClaimEnabled: Boolean(process.env.ADMIN_PASSCODE?.trim()) || !IS_PRODUCTION,
      inviteCodeRequired: Boolean(process.env.INVITE_CODE?.trim()),
      supabaseConfigured: isSupabaseConfigured(),
      youtubeConfigured: isYouTubeConfigured(),
    });
  });

  // ------------------------------------------------------------------
  // 2. AUTHENTICATION & ACCOUNT MANAGEMENT
  // ------------------------------------------------------------------
  const registerSchema = z.object({
    email: z.string().email().max(120),
    username: z
      .string()
      .min(3)
      .max(24)
      .regex(/^[a-zA-Z0-9_]+$/),
    displayName: z.string().min(2).max(48),
    password: z.string().min(6).max(128),
    accountType: z.enum(['listener', 'artist']).optional(),
    inviteCode: z.string().max(128).optional(),
  });

  app.post('/api/auth/register', rateLimit(10, 60_000), (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please complete all fields with a valid email, username, and password (6+ chars).' });
    }
    const inviteCheck = verifyInviteCode(parsed.data.inviteCode, process.env.INVITE_CODE);
    if (!inviteCheck.ok) {
      return res.status(403).json({ error: inviteCheck.error || 'Invalid invite code.' });
    }
    const { email, username, displayName, password, accountType } = parsed.data;
    const normalizedEmail = email.toLowerCase();
    const normalizedUsername = username.toLowerCase();

    if (aurixDb.state.users.some((u) => u.email === normalizedEmail)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    if (aurixDb.state.users.some((u) => u.username === normalizedUsername)) {
      return res.status(409).json({ error: 'This username is already taken.' });
    }

    const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const roles: UserProfile['roles'] = accountType === 'artist' ? ['listener', 'artist'] : ['listener'];
    const newUser: StoredUser = {
      id: userId,
      email: normalizedEmail,
      username: normalizedUsername,
      displayName: displayName.trim(),
      avatarUrl: '/src/assets/images/album_nocturne_glass_1796450253769.jpg',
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
        name: displayName.trim(),
        slug: normalizedUsername,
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
      'Your account is active. Verify your privacy preferences anytime in Settings.'
    );
    aurixDb.save();

    const token = issueSessionToken(userId);
    res.status(201).json({ token, user: aurixDb.sanitizeUser(newUser) });
  });

  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });

  app.post('/api/auth/login', rateLimit(15, 60_000), (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a valid email and password.' });
    }
    const user = aurixDb.state.users.find((u) => u.email === parsed.data.email.toLowerCase());
    if (!user || !verifySecret(parsed.data.password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.isSuspended) {
      return res.status(403).json({ error: 'This account has been suspended by moderation.' });
    }
    user.isOnline = true;
    aurixDb.save();
    const token = issueSessionToken(user.id);
    res.json({ token, user: aurixDb.sanitizeUser(user) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      const tokenHash = hashSessionToken(header.slice('Bearer '.length).trim());
      activeSessions.delete(tokenHash);
      void deleteSessionFromSupabase(tokenHash).catch(() => {});
    }
    if (req.user) {
      req.user.isOnline = false;
      aurixDb.save();
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: aurixDb.sanitizeUser(req.user!) });
  });

  app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      displayName: z.string().min(2).max(48).optional(),
      bio: z.string().max(240).optional(),
      favouriteGenres: z.array(z.string().max(32)).max(8).optional(),
      preferences: z
        .object({
          showListeningActivity: z.enum(['everyone', 'friends', 'nobody']).optional(),
          allowFriendRequests: z.enum(['everyone', 'nobody']).optional(),
          allowJamInvites: z.enum(['everyone', 'friends', 'nobody']).optional(),
          publicPlaylistsDefault: z.boolean().optional(),
          appearOnline: z.boolean().optional(),
          notifyFriendRequests: z.boolean().optional(),
          notifyJamInvites: z.boolean().optional(),
          notifyArtistReleases: z.boolean().optional(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid profile fields.' });

    const user = req.user!;
    if (parsed.data.displayName) user.displayName = parsed.data.displayName.trim();
    if (parsed.data.bio !== undefined) user.bio = parsed.data.bio.trim();
    if (parsed.data.favouriteGenres) user.favouriteGenres = parsed.data.favouriteGenres;
    if (parsed.data.preferences) {
      user.preferences = { ...user.preferences, ...parsed.data.preferences };
    }
    aurixDb.save();
    res.json({ user: aurixDb.sanitizeUser(user) });
  });

  app.delete('/api/account', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    revokeUserSessions(uid);
    aurixDb.state.users = aurixDb.state.users.filter((u) => u.id !== uid);
    aurixDb.state.playlists = aurixDb.state.playlists.filter((p) => p.ownerId !== uid);
    delete aurixDb.state.favourites[uid];
    delete aurixDb.state.follows[uid];
    aurixDb.state.listeningHistory = aurixDb.state.listeningHistory.filter((h) => h.userId !== uid);
    aurixDb.state.notifications = aurixDb.state.notifications.filter((n) => n.userId !== uid);
    aurixDb.save();
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // 3. YOUTUBE DATA API v3 STREAMING & SUPABASE SEARCH + SYNCED LYRICS
  // ------------------------------------------------------------------
  app.get('/api/external/search', rateLimit(45, 60_000), async (req, res) => {
    const term = String(req.query.q || '').trim().slice(0, 80);
    const youtubeConfigured = isYouTubeConfigured();
    if (!term) {
      return res.json({
        tracks: [],
        youtubeConfigured,
        source: 'youtube',
        youtubeError: null,
      });
    }

    const ytRes = await searchYouTubeMusic(term, {
      regionCode: 'IN',
      regionLabel: 'India',
      limit: 18,
    });
    const ranked = rankTrackSearchMatches(ytRes.tracks, term);
    const fullLengthOnly = (ranked.length > 0 ? ranked : ytRes.tracks).filter((t) =>
      isFullLengthAudioTrack(t)
    );
    if (!ytRes.error) {
      res.setHeader('Cache-Control', 'private, max-age=120');
    }
    res.json({
      tracks: fullLengthOnly,
      youtubeConfigured,
      source: 'youtube',
      youtubeError: ytRes.error ?? null,
    });
  });

  app.get('/api/search/global', rateLimit(60, 60_000), async (req, res) => {
    const term = String(req.query.q || '').trim().slice(0, 80);
    const supabaseConfigured = isSupabaseConfigured();
    const youtubeConfigured = isYouTubeConfigured();

    if (!term) {
      return res.json({
        query: '',
        songs: [],
        artists: [],
        albums: [],
        supabaseConfigured,
        youtubeConfigured,
        youtubeError: null,
      });
    }

    const approvedLocalTracks = aurixDb.state.tracks.filter(
      (t) => t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
    );

    const [supabaseTracks, youtubeResult] = await Promise.all([
      supabaseConfigured
        ? searchSupabaseTracks(term, 24).catch(() => [])
        : Promise.resolve<Track[]>([]),
      searchYouTubeMusic(term, { regionCode: 'IN', regionLabel: 'India', limit: 16 }),
    ]);

    const merged = mergeAndDedupeGlobalSearch({
      query: term,
      localTracks: approvedLocalTracks,
      supabaseTracks,
      youtubeTracks: youtubeResult.tracks,
      localArtists: aurixDb.state.artists,
      youtubeArtists: youtubeResult.artists,
      localAlbums: aurixDb.state.albums,
      youtubeAlbums: youtubeResult.albums,
    });

    if (!youtubeResult.error) {
      res.setHeader('Cache-Control', 'private, max-age=120');
    }
    res.json({
      query: term,
      songs: merged.songs,
      artists: merged.artists,
      albums: merged.albums,
      supabaseConfigured,
      youtubeConfigured,
      youtubeError: youtubeResult.error ?? null,
    });
  });

  app.get('/api/albums/:albumId/tracks', rateLimit(45, 60_000), async (req, res) => {
    const albumId = String(req.params.albumId || '').trim().slice(0, 80);
    if (!albumId) return res.status(400).json({ error: 'Invalid album id.' });

    const localTracks = aurixDb.state.tracks.filter(
      (t) => t.albumId === albumId && t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
    );
    return res.json({ tracks: localTracks });
  });

  app.get('/api/explore/regional-india', rateLimit(45, 60_000), async (req, res) => {
    const youtubeConfigured = isYouTubeConfigured();
    const rawTag = String(req.query.tag || 'indian').trim().toLowerCase().slice(0, 32);
    const rawLang = String(req.query.language || 'all').trim().toLowerCase().slice(0, 24);
    const validTagIds = new Set<string>(REGIONAL_INDIA_TAGS.map((t) => t.id));
    const validLangIds = new Set<string>(REGIONAL_INDIA_LANGUAGES.map((l) => l.id));
    const tag = validTagIds.has(rawTag) ? rawTag : 'indian';
    const language = validLangIds.has(rawLang) ? rawLang : 'all';
    const limit = Math.max(4, Math.min(Number(req.query.limit) || 16, 24));

    const ytRes = await fetchYouTubeIndiaRegional({ tag, language, limit });
    const tracks = ytRes.tracks.filter((t) => isFullLengthAudioTrack(t)).slice(0, limit);
    if (!ytRes.error) {
      res.setHeader('Cache-Control', 'private, max-age=180');
    }
    res.json({
      tracks,
      tag,
      language,
      tags: REGIONAL_INDIA_TAGS,
      languages: REGIONAL_INDIA_LANGUAGES,
      youtubeConfigured,
      youtubeError: ytRes.error ?? null,
    });
  });

  app.get('/api/explore/discover', rateLimit(45, 60_000), async (req, res) => {
    const youtubeConfigured = isYouTubeConfigured();
    const mode = req.query.mode === 'genre' ? 'genre' : 'trending';
    const genre = String(req.query.genre || 'trending').trim().toLowerCase().slice(0, 32);
    const limit = Math.max(4, Math.min(Number(req.query.limit) || 12, 24));

    const ytRes = await fetchYouTubeDiscover({ mode, genre, limit });
    const tracks = ytRes.tracks.filter((t) => isFullLengthAudioTrack(t)).slice(0, limit);
    if (!ytRes.error) {
      res.setHeader('Cache-Control', 'private, max-age=180');
    }
    res.json({
      tracks,
      youtubeConfigured,
      youtubeError: ytRes.error ?? null,
      mode,
      genre: mode === 'genre' ? genre : undefined,
      genres: [...DISCOVER_GENRES],
    });
  });

  app.get('/api/artists/world', rateLimit(45, 60_000), async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 80);
    const region = String(req.query.region || 'all').trim().toLowerCase().slice(0, 32);
    const limit = Math.max(6, Math.min(Number(req.query.limit) || 32, 48));

    const qLower = q.toLowerCase();
    const localMatches = aurixDb.state.artists.filter((a) => {
      const langs = (a.languages || []).map((l) => l.toLowerCase());
      const regionOk =
        region === 'all' ||
        region === 'trending' ||
        (region === 'india'
          ? a.region.toLowerCase().includes('india') ||
            langs.length > 0 ||
            a.genres.some((g) =>
              /indian|hindi|telugu|tamil|malayalam|punjabi|marathi|bengali|kannada|gujarati|odia|assamese|kashmiri|urdu|sufi|raga|carnatic|bollywood|tollywood|kollywood/i.test(
                g
              )
            )
          : a.region.toLowerCase().includes(region) ||
            langs.some((l) => l.includes(region)) ||
            a.genres.some((g) => g.toLowerCase().includes(region)));
      if (!regionOk) return false;
      if (!qLower) return true;
      return (
        a.name.toLowerCase().includes(qLower) ||
        a.region.toLowerCase().includes(qLower) ||
        langs.some((l) => l.includes(qLower)) ||
        a.bio.toLowerCase().includes(qLower) ||
        a.genres.some((g) => g.toLowerCase().includes(qLower))
      );
    });

    const ytRes = q
      ? await searchYouTubeMusic(q, { regionCode: 'IN', regionLabel: 'India', limit: 12 })
      : { tracks: [], artists: [], albums: [], error: undefined };

    const mergedMap = new Map<string, (typeof localMatches)[number]>();
    for (const a of [...localMatches, ...ytRes.artists]) {
      if (!mergedMap.has(a.id)) {
        mergedMap.set(a.id, a);
      }
    }

    const artists = Array.from(mergedMap.values()).slice(0, limit);
    if (!ytRes.error) {
      res.setHeader('Cache-Control', 'private, max-age=120');
    }
    res.json({
      artists,
      youtubeConfigured: isYouTubeConfigured(),
      youtubeError: ytRes.error ?? null,
      query: q,
      region,
    });
  });

  app.get('/api/artists/:artistId/tracks', rateLimit(45, 60_000), async (req, res) => {
    const artistId = String(req.params.artistId || '').trim().slice(0, 80);
    if (!artistId) return res.status(400).json({ error: 'Invalid artist id.' });

    const localTracks = aurixDb.state.tracks.filter(
      (t) => t.artistId === artistId && t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
    );

    if (localTracks.length > 0 && !artistId.startsWith('yt-art-')) {
      return res.json({ tracks: localTracks, youtubeError: null });
    }

    if (artistId.startsWith('yt-art-')) {
      const matchedArtist = aurixDb.state.artists.find((a) => a.id === artistId);
      const artistName = String(
        req.query.name || matchedArtist?.name || artistId.replace(/^yt-art-/, '').replace(/-/g, ' ')
      ).trim();
      const ytRes = await searchYouTubeMusic(`${artistName} official songs`, {
        regionCode: 'IN',
        regionLabel: 'India',
        language: matchedArtist?.languages?.[0],
        genre: matchedArtist?.genres?.[0],
        limit: 20,
      });
      return res.json({
        tracks: ytRes.tracks.filter((t) => isFullLengthAudioTrack(t)),
        youtubeError: ytRes.error ?? null,
      });
    }

    return res.json({ tracks: localTracks, youtubeError: null });
  });

  app.get('/api/lyrics/:trackId', async (req, res) => {
    const trackId = String(req.params.trackId);
    const local = aurixDb.state.lyrics[trackId];
    if (local) {
      return res.json({ available: true, lyrics: local });
    }

    // Attempt free LRCLIB lookup when artist & title are provided (never fabricates lyrics)
    const title = String(req.query.title || '').trim().slice(0, 100);
    const artist = String(req.query.artist || '').trim().slice(0, 100);
    let lrclibFailed = false;
    if (title && artist) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const url = new URL('https://lrclib.net/api/get');
        url.searchParams.set('track_name', title);
        url.searchParams.set('artist_name', artist);
        const resp = await fetch(url.toString(), {
          signal: controller.signal,
          headers: { 'User-Agent': 'AURIX/1.0 (https://aurix.audio)' },
        });

        if (resp.ok) {
          const payload = (await resp.json()) as {
            syncedLyrics?: string;
            plainLyrics?: string;
          };
          if (payload.syncedLyrics) {
            const lines = parseLrcLyrics(payload.syncedLyrics);
            if (lines.length > 0) {
              return res.json({
                available: true,
                lyrics: {
                  trackId,
                  provider: 'LRCLIB Synced Lyrics',
                  isSynced: true,
                  lrcContent: payload.syncedLyrics,
                  lines,
                },
              });
            }
          }
          if (payload.plainLyrics) {
            const plainLines = payload.plainLyrics
              .split(/\r?\n/)
              .map((text) => text.trim())
              .filter(Boolean)
              .map((text, idx) => ({ timeSeconds: idx * 4, text }));
            return res.json({
              available: true,
              lyrics: {
                trackId,
                provider: 'LRCLIB Plain Lyrics',
                isSynced: false,
                lrcContent: payload.plainLyrics,
                lines: plainLines,
              },
            });
          }
        } else if (resp.status >= 500 || resp.status === 429) {
          lrclibFailed = true;
        }
      } catch {
        lrclibFailed = true;
      } finally {
        clearTimeout(timer);
      }
    }

    return res.json({
      available: false,
      message: lrclibFailed
        ? 'Lyrics provider is temporarily unavailable. Playback continues normally.'
        : 'Synchronized lyrics are unavailable for this track.',
    });
  });

  // ------------------------------------------------------------------
  // 4. PLAYBACK TRACKING, FAVOURITES, FOLLOWS & PLAYLISTS
  // ------------------------------------------------------------------
  app.post('/api/tracks/:trackId/play', attachOptionalAuth, (req: AuthedRequest, res) => {
    const track = aurixDb.state.tracks.find((t) => t.id === req.params.trackId);
    if (track) {
      track.playCount += 1;
    }
    if (req.user) {
      req.user.currentTrackId = String(req.params.trackId);
      aurixDb.state.listeningHistory.unshift({
        id: `hist-${crypto.randomUUID().slice(0, 8)}`,
        userId: req.user.id,
        trackId: String(req.params.trackId),
        progressSeconds: Number(req.body?.progressSeconds || 0),
        skipped: Boolean(req.body?.skipped),
        playedAt: new Date().toISOString(),
      });
      if (aurixDb.state.listeningHistory.length > 400) {
        aurixDb.state.listeningHistory.length = 400;
      }
    }
    aurixDb.save();
    res.json({ ok: true });
  });

  app.post('/api/favourites/toggle', requireAuth, (req: AuthedRequest, res) => {
    const trackId = String(req.body?.trackId || '');
    if (!trackId) return res.status(400).json({ error: 'Track ID required.' });
    const uid = req.user!.id;
    const list = aurixDb.state.favourites[uid] ?? [];
    const exists = list.includes(trackId);
    aurixDb.state.favourites[uid] = exists ? list.filter((id) => id !== trackId) : [trackId, ...list];
    aurixDb.save();
    res.json({ favourites: aurixDb.state.favourites[uid], liked: !exists });
  });

  app.post('/api/artists/:artistId/follow', requireAuth, (req: AuthedRequest, res) => {
    const artist = aurixDb.state.artists.find((a) => a.id === req.params.artistId);
    if (!artist) return res.status(404).json({ error: 'Artist not found.' });
    const uid = req.user!.id;
    const list = aurixDb.state.follows[uid] ?? [];
    const exists = list.includes(artist.id);
    if (exists) {
      aurixDb.state.follows[uid] = list.filter((id) => id !== artist.id);
      artist.followerCount = Math.max(0, artist.followerCount - 1);
    } else {
      aurixDb.state.follows[uid] = [artist.id, ...list];
      artist.followerCount += 1;
    }
    aurixDb.save();
    res.json({ follows: aurixDb.state.follows[uid], following: !exists, followerCount: artist.followerCount });
  });

  const playlistSchema = z.object({
    title: z.string().min(1).max(80),
    description: z.string().max(280).optional(),
    isPublic: z.boolean().optional(),
    isCollaborative: z.boolean().optional(),
    coverUrl: z.string().optional(),
    trackIds: z.array(z.string()).optional(),
  });

  app.post('/api/playlists', requireAuth, (req: AuthedRequest, res) => {
    const parsed = playlistSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Playlist title is required.' });
    const now = new Date().toISOString();
    const cover =
      parsed.data.coverUrl && isSafeMediaUrl(parsed.data.coverUrl)
        ? parsed.data.coverUrl
        : '/src/assets/images/album_nocturne_glass_1796450253769.jpg';

    const playlist = {
      id: `pl-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: req.user!.id,
      ownerName: req.user!.displayName,
      title: parsed.data.title.trim(),
      description: parsed.data.description?.trim() ?? '',
      coverUrl: cover,
      isPublic: parsed.data.isPublic ?? req.user!.preferences.publicPlaylistsDefault,
      isCollaborative: parsed.data.isCollaborative ?? false,
      likeCount: 0,
      trackIds: parsed.data.trackIds ?? [],
      createdAt: now,
      updatedAt: now,
    };
    aurixDb.state.playlists.unshift(playlist);
    aurixDb.save();
    res.status(201).json({ playlist });
  });

  app.patch('/api/playlists/:id', requireAuth, (req: AuthedRequest, res) => {
    const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
    if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
    const canEdit =
      playlist.ownerId === req.user!.id ||
      (playlist.isCollaborative && Array.isArray(req.body?.trackIds));
    if (!canEdit) return res.status(403).json({ error: 'You cannot edit this playlist.' });

    if (playlist.ownerId === req.user!.id) {
      if (typeof req.body?.title === 'string' && req.body.title.trim()) {
        playlist.title = req.body.title.trim().slice(0, 80);
      }
      if (typeof req.body?.description === 'string') {
        playlist.description = req.body.description.trim().slice(0, 280);
      }
      if (typeof req.body?.isPublic === 'boolean') {
        playlist.isPublic = req.body.isPublic;
      }
      if (typeof req.body?.isCollaborative === 'boolean') {
        playlist.isCollaborative = req.body.isCollaborative;
      }
    }
    if (Array.isArray(req.body?.trackIds)) {
      playlist.trackIds = req.body.trackIds.map(String);
    }
    playlist.updatedAt = new Date().toISOString();
    aurixDb.save();
    res.json({ playlist });
  });

  app.post('/api/playlists/:id/duplicate', requireAuth, (req: AuthedRequest, res) => {
    const source = aurixDb.state.playlists.find((p) => p.id === req.params.id);
    if (!source || (!source.isPublic && source.ownerId !== req.user!.id)) {
      return res.status(404).json({ error: 'Playlist not found.' });
    }
    const now = new Date().toISOString();
    const copy = {
      ...source,
      id: `pl-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: req.user!.id,
      ownerName: req.user!.displayName,
      title: `${source.title} (Copy)`,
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
    if (!playlist || (!playlist.isPublic && playlist.ownerId !== req.user!.id)) {
      return res.status(404).json({ error: 'Playlist not found.' });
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
    if (playlist.ownerId !== req.user!.id && !req.user!.roles.includes('admin')) {
      return res.status(403).json({ error: 'You can only delete your own playlists.' });
    }
    aurixDb.state.playlists = aurixDb.state.playlists.filter((p) => p.id !== playlist.id);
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
      return res.status(400).json({ error: 'Provide track title, genre, authorized audio URL, and rights declaration.' });
    }
    if (!isSafeMediaUrl(parsed.data.audioUrl)) {
      return res.status(400).json({ error: 'Audio URL must be a valid HTTPS or verified AURIX audio path.' });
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

    const trackId = `trk-${crypto.randomUUID().slice(0, 8)}`;
    const newTrack: Track = {
      id: trackId,
      albumId: `alb-single-${trackId}`,
      albumTitle: `${parsed.data.title} — Single`,
      artistId: artist.id,
      artistName: artist.name,
      title: parsed.data.title.trim(),
      durationSeconds: 36,
      audioUrl: parsed.data.audioUrl.trim(),
      coverUrl: artist.avatarUrl,
      genre: parsed.data.genre.trim(),
      moods: parsed.data.moods?.length ? parsed.data.moods : ['focus'],
      region: artist.region,
      playCount: 0,
      approvalStatus: 'pending',
      rights: {
        licenseType: parsed.data.licenseType.trim(),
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
  app.get('/api/users/search', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const matches = aurixDb.state.users
      .filter(
        (u) =>
          !u.isSuspended &&
          (!q ||
            u.username.toLowerCase().includes(q) ||
            u.displayName.toLowerCase().includes(q))
      )
      .slice(0, 15)
      .map((u) => ({
        id: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarUrl: u.avatarUrl,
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
  app.post('/api/jam/rooms', attachOptionalAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).max(60),
      isPublic: z.boolean().optional(),
      allowParticipantControls: z.boolean().optional(),
      initialTrackId: z.string().optional(),
      guestId: z.string().optional(),
      guestName: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Room name must be between 2 and 60 characters.' });
    }

    const hostId = req.user?.id || parsed.data.guestId || `guest-${crypto.randomUUID().slice(0, 6)}`;
    const hostName = req.user?.displayName || parsed.data.guestName || 'Session Host';
    const hostUsername = req.user?.username || 'host';
    const hostAvatar =
      req.user?.avatarUrl || '/src/assets/images/album_nocturne_glass_1796450253769.jpg';

    const roomCode = `AURX-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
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
          content: `Opened Jam Room "${parsed.data.name.trim()}" (${roomCode}).`,
          createdAt: now,
        },
      ],
      createdAt: now,
    };
    room.messages[0].roomId = room.id;

    aurixDb.state.jamRooms.unshift(room);
    aurixDb.save();
    res.status(201).json({ room });
  });

  app.get('/api/jam/rooms/by-code/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const room = aurixDb.state.jamRooms.find((r) => r.roomCode === code && r.isActive);
    if (!room) return res.status(404).json({ error: 'No active Jam Room matches that code.' });
    res.json({ room: { ...room, playback: { ...room.playback, serverTimeMs: Date.now() } } });
  });

  app.post('/api/jam/rooms/:id/invite', requireAuth, (req: AuthedRequest, res) => {
    const room = aurixDb.state.jamRooms.find((r) => r.id === req.params.id && r.isActive);
    const friendId = String(req.body?.friendId || '');
    const friend = aurixDb.state.users.find((u) => u.id === friendId);
    if (!room || !friend) return res.status(404).json({ error: 'Room or user not found.' });
    if (friend.preferences.allowJamInvites === 'nobody') {
      return res.status(403).json({ error: 'This user has disabled Jam invitations.' });
    }
    aurixDb.addNotification(
      friend.id,
      'jam_invite',
      `Jam Invitation: ${room.name}`,
      `${req.user!.displayName} invited you to join room code ${room.roomCode}.`
    );
    res.json({ ok: true });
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

  // Admin Claim / Passcode Verification (disabled in production if ADMIN_PASSCODE is unset)
  app.post('/api/admin/claim', requireAuth, rateLimit(8, 60_000), (req: AuthedRequest, res) => {
    const passcode = String(req.body?.passcode || '');
    const evaluation = evaluateAdminClaim({
      isProduction: IS_PRODUCTION,
      envPasscode: process.env.ADMIN_PASSCODE,
      storedHash: aurixDb.state.adminPasscodeHash,
      providedPasscode: passcode,
      verifyHash: verifySecret,
    });
    if (!evaluation.allowed) {
      return res.status(evaluation.status ?? 403).json({ error: evaluation.error || 'Admin access denied.' });
    }
    if (evaluation.mode === 'bootstrap') {
      aurixDb.state.adminPasscodeHash = hashSecret(passcode.trim());
    }

    if (!req.user!.roles.includes('admin')) {
      req.user!.roles.push('admin');
    }
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!),
      'ADMIN_ACCESS_GRANTED',
      'user',
      req.user!.id,
      'Verified administrator privileges.'
    );
    aurixDb.save();
    res.json({ user: aurixDb.sanitizeUser(req.user!) });
  });

  app.get('/api/admin/overview', requireAdmin, (_req: AuthedRequest, res) => {
    const s = aurixDb.state;
    const totalPlays = s.tracks.reduce((sum, t) => sum + t.playCount, 0);
    res.json({
      stats: {
        totalUsers: s.users.length,
        activeUsers: s.users.filter((u) => u.isOnline && !u.isSuspended).length,
        totalTracks: s.tracks.length,
        pendingTracks: s.tracks.filter((t) => t.approvalStatus === 'pending').length,
        totalArtists: s.artists.length,
        totalAlbums: s.albums.length,
        totalPlaylists: s.playlists.length,
        activeJamRooms: s.jamRooms.filter((r) => r.isActive).length,
        openReports: s.reports.filter((r) => r.status === 'open').length,
        totalPlays,
      },
      users: s.users.map((u) => aurixDb.sanitizeUser(u)),
      tracks: s.tracks,
      reports: s.reports,
      jamRooms: s.jamRooms.filter((r) => r.isActive),
      auditLogs: s.adminAuditLogs.slice(0, 40),
      youtubeConfigured: isYouTubeConfigured(),
      youtubeStatus: getYouTubeDiagnostic(),
      supabaseConfigured: isSupabaseConfigured(),
    });
  });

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
      aurixDb.sanitizeUser(req.user!),
      `TRACK_${String(status).toUpperCase()}`,
      'track',
      track.id,
      `${track.title} by ${track.artistName}`
    );
    res.json({ track });
  });

  app.post('/api/admin/users/:id/suspend', requireAdmin, (req: AuthedRequest, res) => {
    const target = aurixDb.state.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (target.id === req.user!.id) {
      return res.status(400).json({ error: 'Cannot suspend your own admin account.' });
    }
    target.isSuspended = Boolean(req.body?.suspend);
    if (target.isSuspended) {
      revokeUserSessions(target.id);
    }
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!),
      target.isSuspended ? 'USER_SUSPENDED' : 'USER_RESTORED',
      'user',
      target.id,
      target.email
    );
    res.json({ user: aurixDb.sanitizeUser(target) });
  });

  app.post('/api/admin/reports/:id/resolve', requireAdmin, (req: AuthedRequest, res) => {
    const report = aurixDb.state.reports.find((r) => r.id === req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found.' });
    const status = req.body?.status === 'dismissed' ? 'dismissed' : 'resolved';
    report.status = status;
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!),
      `REPORT_${status.toUpperCase()}`,
      report.targetType,
      report.targetId,
      report.reason
    );
    res.json({ report });
  });

  app.post('/api/admin/jam/:id/close', requireAdmin, (req: AuthedRequest, res) => {
    const room = aurixDb.state.jamRooms.find((r) => r.id === req.params.id);
    if (!room) return res.status(404).json({ error: 'Room not found.' });
    room.isActive = false;
    aurixDb.addAuditLog(
      aurixDb.sanitizeUser(req.user!),
      'JAM_ROOM_CLOSED',
      'jam_room',
      room.id,
      room.name
    );
    broadcastRoomState(room.id);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // 10. HTTP + WEBSOCKET SERVER & VITE MIDDLEWARE
  // ------------------------------------------------------------------
  const server = http.createServer(app);
  attachJamWebSocketServer(server);

  const compiledDistDir = path.resolve(SERVER_DIR, '..', 'dist');
  const cwdDistDir = path.resolve('dist');
  const distDir = fs.existsSync(path.join(cwdDistDir, 'index.html'))
    ? cwdDistDir
    : compiledDistDir;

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
    app.use(vite.middlewares);
  } else {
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
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API route not found.' });
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `AURIX server listening on http://0.0.0.0:${PORT} (${IS_PRODUCTION ? 'production' : 'development'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start AURIX server:', err);
  process.exit(1);
});

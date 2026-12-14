import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { computeListeningStats, type StatsTimeframe } from '../src/utils/listeningStats.ts';
import { evaluateAchievementsForUser } from '../src/utils/achievements.ts';
import { isPlayableYouTubeTrack } from '../src/utils/audioSync.ts';
import type { ImportedPlaylistTrackItem, Track } from '../src/types/aurix.ts';
import type { AuthManager, AuthedRequest } from './authRoutes.ts';
import { ensureFreshSignedAvatarUrl } from './avatarService.ts';
import {
  computeFriendBlend,
  formatFriendBlendForViewer,
  getRemainingDailyImports,
  MAX_DAILY_PLAYLIST_IMPORTS,
  MAX_PLAYLIST_IMPORT_TRACKS,
  matchImportedPlaylistItems,
  normalizeFriendPairKey,
  parseYouTubePlaylistUrl,
} from './blendAndImport.ts';
import { fetchIndustryTrendingFeed } from './industryTrending.ts';
import { broadcastFriendsActivityUpdate, broadcastPlaylistSync } from './jamSocket.ts';
import { lookupTrackLyrics } from './lyrics.ts';
import {
  dispatchPushToUser,
  getVapidConfig,
  pushSubscriptionInputSchema,
  type PushCategory,
} from './pushService.ts';
import {
  addCollaboratorToPlaylist,
  applyPlaylistTracksMutation,
  areAcceptedFriends,
  buildFriendsActivityFeed,
  canManagePlaylistMetadata,
  canViewPlaylist,
  generatePlaylistInviteCode,
  getUtcDateKey,
  pickSongOfTheDay,
  validateFeedbackPayload,
} from './socialAndCollab.ts';
import { aurixDb } from './store.ts';
import { transliterateTrackLyrics } from './transliteration.ts';
import { fetchYouTubePlaylistImportItems } from './youtube.ts';

export interface FeatureRoutesDeps {
  auth: AuthManager;
  rateLimit: (maxRequests: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => void;
  resolvePublicOrigin: (req: Request) => string;
  invalidateHomeFeedForUser: (uid?: string) => void;
}

export function triggerUserPush(
  targetUserId: string,
  payload: { title: string; body: string; url: string; category: PushCategory; tag?: string }
): void {
  const targetUser = aurixDb.state.users.find((u) => u.id === targetUserId && !u.isSuspended);
  if (!targetUser) return;
  void dispatchPushToUser(
    {
      userId: targetUser.id,
      preferences: targetUser.preferences,
      payload,
    },
    {
      subscriptions: aurixDb.state.pushSubscriptions ?? [],
      deliveryLog: aurixDb.state.pushDeliveryLog ?? [],
      removeSubscriptionByEndpoint: (endpoint) => aurixDb.removePushSubscription(endpoint),
      recordDelivery: (entry) => aurixDb.recordPushDelivery(entry),
    }
  ).catch(() => {});
}

export function registerFeatureRoutes(app: Express, deps: FeatureRoutesDeps): void {
  const { auth, rateLimit, resolvePublicOrigin, invalidateHomeFeedForUser } = deps;
  const { requireAuth, attachOptionalAuth } = auth;

  // ------------------------------------------------------------------
  // 1. FRIENDS ACTIVITY, PRESENCE & REMOVE FRIEND
  // ------------------------------------------------------------------
  app.get('/api/friends/activity', requireAuth, rateLimit(60, 60_000), async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const state = aurixDb.state;
    const friendUsers = state.users.filter((u) => areAcceptedFriends(state.friendships, uid, u.id));
    for (const fu of friendUsers) {
      if (fu.avatarStoragePath) {
        await ensureFreshSignedAvatarUrl(fu);
      }
    }
    const sanitizedUsers = state.users.map((u) => aurixDb.sanitizeUser(u));
    const items = buildFriendsActivityFeed({
      viewerUserId: uid,
      users: sanitizedUsers,
      friendships: state.friendships,
      livePresence: state.livePresence ?? {},
      listeningHistory: state.listeningHistory,
      tracks: state.tracks,
      jamRooms: state.jamRooms,
    });
    return res.json({ items, serverTimeMs: Date.now() });
  });

  app.post('/api/friends/presence', requireAuth, rateLimit(90, 60_000), (req: AuthedRequest, res) => {
    const schema = z.object({
      trackId: z.string().max(120).nullable().optional(),
      isPlaying: z.boolean(),
      trackSnapshot: z
        .object({
          id: z.string().min(1).max(120),
          title: z.string().min(1).max(180),
          artistName: z.string().min(1).max(120),
          albumTitle: z.string().max(180).optional(),
          coverUrl: z.string().max(600).optional(),
          durationSeconds: z.number().finite().min(1).max(14400).optional(),
          youtubeVideoId: z.string().max(32).optional(),
          audioUrl: z.string().max(500).optional(),
        })
        .optional()
        .nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid presence payload.' });
    }
    const existingTrack = parsed.data.trackId
      ? aurixDb.state.tracks.find((t) => t.id === parsed.data.trackId) ?? null
      : null;

    let snapshot: Track | null = existingTrack;
    if (!snapshot && parsed.data.trackSnapshot) {
      const s = parsed.data.trackSnapshot;
      snapshot = {
        id: s.id,
        youtubeVideoId: s.youtubeVideoId,
        albumId: `alb-${s.id}`,
        albumTitle: s.albumTitle || s.title,
        artistId: `art-${s.artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        artistName: s.artistName,
        title: s.title,
        durationSeconds: s.durationSeconds || 210,
        audioUrl: s.audioUrl || (s.youtubeVideoId ? `https://www.youtube.com/watch?v=${s.youtubeVideoId}` : ''),
        coverUrl: s.coverUrl || '',
        genre: 'Music',
        moods: [],
        region: 'India',
        playCount: 0,
        approvalStatus: 'approved',
        rights: {
          licenseType: 'Official Music Catalog',
          rightsHolder: s.artistName,
          territories: ['WORLDWIDE'],
          verified: true,
        },
        createdAt: new Date().toISOString(),
      };
    }

    aurixDb.updateUserLivePresence({
      userId: req.user!.id,
      trackId: parsed.data.trackId ?? snapshot?.id ?? null,
      trackSnapshot: snapshot,
      isPlaying: parsed.data.isPlaying,
    });
    broadcastFriendsActivityUpdate(req.user!.id);
    return res.json({ ok: true });
  });

  app.delete('/api/friends/:friendId', requireAuth, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const friendId = String(req.params.friendId || '').trim();
    if (!friendId || friendId === uid) {
      return res.status(400).json({ error: 'Invalid friend ID.' });
    }
    const before = aurixDb.state.friendships.length;
    aurixDb.state.friendships = aurixDb.state.friendships.filter(
      (f) => !((f.userA === uid && f.userB === friendId) || (f.userA === friendId && f.userB === uid))
    );
    if (aurixDb.state.friendships.length === before) {
      return res.status(404).json({ error: 'Friend relationship not found.' });
    }
    aurixDb.save();
    broadcastFriendsActivityUpdate(uid);
    broadcastFriendsActivityUpdate(friendId);
    return res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // 2. COLLABORATIVE PLAYLISTS (INVITES, REVOCABLE /p/<code>, TRACKS)
  // ------------------------------------------------------------------
  app.post(
    '/api/playlists/:id/collaborators',
    requireAuth,
    rateLimit(30, 60_000),
    async (req: AuthedRequest, res) => {
      const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
      if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
      if (!canManagePlaylistMetadata(playlist, req.user!.id)) {
        return res.status(403).json({ error: 'Only the playlist owner can invite collaborators.' });
      }
      const schema = z.object({
        username: z.string().trim().min(2).max(40).optional(),
        userId: z.string().trim().min(2).max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.username && !parsed.data.userId)) {
        return res.status(400).json({ error: 'Provide a username to invite.' });
      }

      const targetUser = aurixDb.state.users.find(
        (u) =>
          !u.isSuspended &&
          ((parsed.data.userId && u.id === parsed.data.userId) ||
            (parsed.data.username &&
              u.username.toLowerCase() === parsed.data.username.replace(/^@/, '').toLowerCase()))
      );
      if (!targetUser) {
        return res.status(404).json({ error: 'No AURIX listener matches that username.' });
      }
      if (targetUser.id === req.user!.id) {
        return res.status(400).json({ error: 'You are already the owner of this playlist.' });
      }

      if (!playlist.isCollaborative) {
        playlist.isCollaborative = true;
      }

      await ensureFreshSignedAvatarUrl(targetUser);
      const sanitizedTarget = aurixDb.sanitizeUser(targetUser);
      const result = addCollaboratorToPlaylist(playlist, sanitizedTarget);
      if (result.ok === false) {
        return res.status(400).json({ error: result.error });
      }

      aurixDb.addNotification(
        targetUser.id,
        'playlist_collab',
        `Invited to "${playlist.title}"`,
        `${req.user!.displayName} added you as a collaborator on "${playlist.title}".`
      );
      triggerUserPush(targetUser.id, {
        title: `Playlist invite: ${playlist.title}`,
        body: `${req.user!.displayName} invited you to collaborate on "${playlist.title}".`,
        url: playlist.inviteCode ? `/p/${playlist.inviteCode}` : '/?tab=playlists',
        category: 'playlist_invite',
      });

      aurixDb.save();
      broadcastPlaylistSync(playlist);
      return res.status(201).json({ playlist, collaborator: result.collaborator });
    }
  );

  app.delete(
    '/api/playlists/:id/collaborators/:userId',
    requireAuth,
    rateLimit(30, 60_000),
    (req: AuthedRequest, res) => {
      const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
      if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
      const targetUserId = String(req.params.userId || '').trim();
      const isSelfLeave = targetUserId === req.user!.id && targetUserId !== playlist.ownerId;
      if (!canManagePlaylistMetadata(playlist, req.user!.id) && !isSelfLeave) {
        return res.status(403).json({ error: 'Only the playlist owner can remove collaborators.' });
      }
      if (targetUserId === playlist.ownerId) {
        return res.status(400).json({ error: 'The playlist owner cannot be removed.' });
      }
      playlist.collaborators = (playlist.collaborators ?? []).filter(
        (c) => c.userId !== targetUserId
      );
      playlist.revision = (playlist.revision ?? 1) + 1;
      playlist.updatedAt = new Date().toISOString();
      aurixDb.save();
      broadcastPlaylistSync(playlist);
      return res.json({ playlist });
    }
  );

  app.post(
    '/api/playlists/:id/invite-link',
    requireAuth,
    rateLimit(20, 60_000),
    (req: AuthedRequest, res) => {
      const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
      if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
      if (!canManagePlaylistMetadata(playlist, req.user!.id)) {
        return res.status(403).json({ error: 'Only the playlist owner can manage invite links.' });
      }
      const rotate = Boolean(req.body?.rotate);
      if (!playlist.isCollaborative) {
        playlist.isCollaborative = true;
      }
      if (!playlist.inviteCode || rotate) {
        let code = generatePlaylistInviteCode();
        while (aurixDb.state.playlists.some((p) => p.inviteCode === code)) {
          code = generatePlaylistInviteCode();
        }
        playlist.inviteCode = code;
        playlist.revision = (playlist.revision ?? 1) + 1;
        playlist.updatedAt = new Date().toISOString();
        aurixDb.save();
        broadcastPlaylistSync(playlist);
      }
      const origin = resolvePublicOrigin(req);
      return res.json({
        inviteCode: playlist.inviteCode,
        inviteUrl: `${origin}/p/${playlist.inviteCode}`,
        playlist,
      });
    }
  );

  app.delete(
    '/api/playlists/:id/invite-link',
    requireAuth,
    rateLimit(20, 60_000),
    (req: AuthedRequest, res) => {
      const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
      if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
      if (!canManagePlaylistMetadata(playlist, req.user!.id)) {
        return res.status(403).json({ error: 'Only the playlist owner can revoke invite links.' });
      }
      playlist.inviteCode = null;
      playlist.revision = (playlist.revision ?? 1) + 1;
      playlist.updatedAt = new Date().toISOString();
      aurixDb.save();
      broadcastPlaylistSync(playlist);
      return res.json({ ok: true, playlist });
    }
  );

  // Preview a /p/<code> collaborative playlist invite before joining
  app.get('/api/playlists/invite/:code', attachOptionalAuth, rateLimit(40, 60_000), (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const playlist = aurixDb.state.playlists.find(
      (p) => p.isCollaborative && p.inviteCode && p.inviteCode.toUpperCase() === code
    );
    if (!playlist) {
      return res.status(404).json({ error: 'This playlist invite link is invalid or has been revoked.' });
    }
    return res.json({
      preview: {
        id: playlist.id,
        title: playlist.title,
        description: playlist.description,
        ownerName: playlist.ownerName,
        trackCount: playlist.trackIds.length,
        collaboratorCount: (playlist.collaborators ?? []).length + 1,
        coverUrl: playlist.coverUrl,
      },
      alreadyMember: req.user ? canViewPlaylist(playlist, req.user.id) && (playlist.ownerId === req.user.id || Boolean(playlist.collaborators?.some((c) => c.userId === req.user!.id))) : false,
    });
  });

  // Join a collaborative playlist via /p/<code>
  app.post('/api/playlists/join/:code', requireAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const playlist = aurixDb.state.playlists.find(
      (p) => p.isCollaborative && p.inviteCode && p.inviteCode.toUpperCase() === code
    );
    if (!playlist) {
      return res.status(404).json({ error: 'This playlist invite link is invalid or has been revoked.' });
    }
    await ensureFreshSignedAvatarUrl(req.user!);
    const actor = aurixDb.sanitizeUser(req.user!);
    const result = addCollaboratorToPlaylist(playlist, actor);
    if (result.ok === false) {
      return res.status(400).json({ error: result.error });
    }
    aurixDb.save();
    broadcastPlaylistSync(playlist);
    return res.json({ playlist, joined: result.added });
  });

  // Explicit track list update with optimistic revision conflict merging + attribution
  app.put(
    '/api/playlists/:id/tracks',
    requireAuth,
    rateLimit(60, 60_000),
    async (req: AuthedRequest, res) => {
      const playlist = aurixDb.state.playlists.find((p) => p.id === req.params.id);
      if (!playlist) return res.status(404).json({ error: 'Playlist not found.' });
      const schema = z.object({
        trackIds: z.array(z.string().min(1).max(120)).max(500),
        baseRevision: z.number().int().min(1).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid track list (max 500 tracks).' });
      }
      await ensureFreshSignedAvatarUrl(req.user!);
      const actor = aurixDb.sanitizeUser(req.user!);
      const result = applyPlaylistTracksMutation({
        playlist,
        actor,
        nextTrackIds: parsed.data.trackIds,
        baseRevision: parsed.data.baseRevision,
      });
      if (result.ok === false) {
        return res.status(result.status).json({ error: result.error });
      }
      invalidateHomeFeedForUser(req.user!.id);
      aurixDb.save();
      broadcastPlaylistSync(result.playlist);
      return res.json({
        playlist: result.playlist,
        conflictMerged: result.conflictMerged,
      });
    }
  );

  // ------------------------------------------------------------------
  // 3. LISTENING STATS ("WRAPPED")
  // ------------------------------------------------------------------
  app.get('/api/stats/wrapped', requireAuth, rateLimit(45, 60_000), (req: AuthedRequest, res) => {
    const rawTf = String(req.query.timeframe || 'week').trim().toLowerCase();
    const timeframe: StatsTimeframe =
      rawTf === 'month' || rawTf === 'all' ? rawTf : 'week';
    const userHistory = aurixDb.state.listeningHistory.filter((h) => h.userId === req.user!.id);
    const stats = computeListeningStats({
      history: userHistory,
      catalogTracks: aurixDb.state.tracks,
      timeframe,
    });
    return res.json({ stats });
  });

  // ------------------------------------------------------------------
  // 4. LYRICS TRANSLITERATION (ENGLISH LETTERS, PERMANENT CACHE)
  // ------------------------------------------------------------------
  app.post(
    '/api/lyrics/:trackId/transliterate',
    rateLimit(30, 60_000),
    async (req, res) => {
      const trackId = String(req.params.trackId || '').trim().slice(0, 120);
      if (!trackId) return res.status(400).json({ error: 'Track ID is required.' });

      const schema = z.object({
        title: z.string().max(160).optional(),
        artist: z.string().max(120).optional(),
        lines: z
          .array(
            z.object({
              timeSeconds: z.number().finite().min(0),
              text: z.string().max(500),
            })
          )
          .max(400)
          .optional(),
        preferAi: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid lyrics transliteration request.' });
      }

      let lines = parsed.data.lines;
      if (!lines || lines.length === 0) {
        const trackMeta = aurixDb.state.tracks.find((t) => t.id === trackId);
        const lrcLookup = await lookupTrackLyrics({
          trackId,
          title: parsed.data.title || trackMeta?.title || '',
          artist: parsed.data.artist || trackMeta?.artistName || '',
          localLyrics: aurixDb.state.lyrics[trackId],
        });
        if (!lrcLookup.available || !lrcLookup.lyrics?.lines?.length) {
          return res.json({
            available: false,
            fromCache: false,
            message: 'No lyrics found for this track.',
          });
        }
        lines = lrcLookup.lyrics.lines;
      }

      const result = await transliterateTrackLyrics({
        trackId,
        lines,
        persistence: aurixDb.getTransliterationPersistence(),
        preferAi: parsed.data.preferAi,
      });

      if (result.available) {
        res.setHeader('Cache-Control', 'private, max-age=86400');
      }
      return res.json(result);
    }
  );

  // ------------------------------------------------------------------
  // 5. WEB PUSH SUBSCRIPTIONS (VAPID, 5/HR CAP, QUIET HOURS)
  // ------------------------------------------------------------------
  app.get('/api/push/vapid-public-key', (_req, res) => {
    const cfg = getVapidConfig();
    return res.json({
      configured: cfg.configured,
      publicKey: cfg.publicKey,
    });
  });

  app.post('/api/push/subscribe', requireAuth, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const parsed = pushSubscriptionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid push subscription payload.',
      });
    }
    const now = new Date().toISOString();
    const sub = {
      id: `psub-${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user!.id,
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
      deviceLabel: parsed.data.deviceLabel || 'Web Browser',
      createdAt: now,
      updatedAt: now,
    };
    aurixDb.upsertPushSubscription(sub);
    req.user!.preferences.pushEnabled = true;
    void aurixDb.persistUser(req.user!);
    return res.status(201).json({ ok: true, id: sub.id });
  });

  app.post('/api/push/unsubscribe', requireAuth, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (endpoint) {
      aurixDb.removePushSubscription(endpoint, req.user!.id);
    } else {
      const subs = (aurixDb.state.pushSubscriptions ?? []).filter(
        (s) => s.userId === req.user!.id
      );
      for (const s of subs) {
        aurixDb.removePushSubscription(s.endpoint, req.user!.id);
      }
    }
    const remaining = (aurixDb.state.pushSubscriptions ?? []).some(
      (s) => s.userId === req.user!.id
    );
    if (!remaining) {
      req.user!.preferences.pushEnabled = false;
      void aurixDb.persistUser(req.user!);
    }
    return res.json({ ok: true });
  });

  // ------------------------------------------------------------------
  // 6. SONG OF THE DAY (14-DAY NO-REPEAT, ZERO YOUTUBE SEARCH API)
  // ------------------------------------------------------------------
  app.get('/api/song-of-the-day', attachOptionalAuth, rateLimit(45, 60_000), async (req: AuthedRequest, res) => {
    const uid = req.user?.id || 'guest';
    const state = aurixDb.state;

    // Gather accepted friends' plays (only from friends who share listening activity & aren't in private session)
    const friendPlayEntries = req.user
      ? state.listeningHistory.filter((h) => {
          if (!areAcceptedFriends(state.friendships, req.user!.id, h.userId)) return false;
          const friendUser = state.users.find((u) => u.id === h.userId && !u.isSuspended);
          if (!friendUser) return false;
          if (friendUser.preferences.showListeningActivity === 'nobody') return false;
          if (friendUser.preferences.privateSession) return false;
          return true;
        })
      : [];

    const userPlayEntries = req.user
      ? state.listeningHistory.filter((h) => h.userId === req.user!.id)
      : [];

    // Trending pool uses cached 4-industry feed / iTunes (ZERO YouTube Search API)
    let trendingPool: Track[] = state.tracks.filter((t) => t.approvalStatus === 'approved');
    if (trendingPool.length < 15) {
      try {
        const trendingRes = await Promise.race([
          fetchIndustryTrendingFeed('all', {
            cachedCatalog: state.tracks,
            getCachedMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
            onMatchedVideo: (title, artist, track) => {
              if (aurixDb.saveCachedVideoMatch(title, artist, track)) aurixDb.save();
            },
            onResolvedTracks: (resolved) => {
              if (aurixDb.ensureTracksCached(resolved) > 0) aurixDb.save();
            },
          }),
          new Promise<null>((resolve) => {
            const t = setTimeout(() => resolve(null), 2500);
            if (typeof t.unref === 'function') t.unref();
          }),
        ]);
        if (trendingRes) {
          trendingPool = [...trendingRes.tracks, ...trendingPool];
        }
      } catch {
        // Fallback to whatever is already cached
      }
    }

    const picked = pickSongOfTheDay({
      userId: uid,
      historyRecords: state.songOfTheDayHistory ?? [],
      friendPlayEntries,
      userPlayEntries,
      trendingPool,
      catalogTracks: state.tracks,
    });

    if (!picked) {
      return res.json({ songOfTheDay: null });
    }

    if (!picked.fromCache) {
      aurixDb.saveSongOfTheDay(picked.record);
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.json({
      songOfTheDay: picked.record,
      fromCache: picked.fromCache,
    });
  });

  // ------------------------------------------------------------------
  // 7. USER FEEDBACK (ZOD VALIDATED)
  // ------------------------------------------------------------------
  app.post('/api/feedback', attachOptionalAuth, rateLimit(10, 60_000), (req: AuthedRequest, res) => {
    const validated = validateFeedbackPayload(req.body);
    if (validated.ok === false) {
      return res.status(400).json({ error: validated.error });
    }
    const entry = {
      id: `fb-${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user?.id ?? null,
      category: validated.data.category,
      message: validated.data.message,
      rating: validated.data.rating,
      createdAt: new Date().toISOString(),
    };
    aurixDb.saveUserFeedback(entry);
    return res.status(201).json({ ok: true, feedback: entry });
  });

  // ------------------------------------------------------------------
  // 8. FRIEND BLEND & BADGES (ACCEPTED FRIENDS ONLY, PRIVACY-SAFE)
  // ------------------------------------------------------------------
  app.get('/api/friends/:friendId/blend', requireAuth, rateLimit(30, 60_000), async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const friendId = String(req.params.friendId || '').trim();
    if (!friendId || friendId === uid) {
      return res.status(400).json({ error: 'Choose a friend to blend with.' });
    }
    const friendUser = aurixDb.state.users.find((u) => u.id === friendId && !u.isSuspended);
    if (!friendUser) {
      return res.status(404).json({ error: 'Friend account not found.' });
    }
    if (!areAcceptedFriends(aurixDb.state.friendships, uid, friendId)) {
      return res.status(403).json({ error: 'You can only make a Blend with an accepted friend.' });
    }

    await ensureFreshSignedAvatarUrl(friendUser);
    const sanitizedFriend = aurixDb.sanitizeUser(friendUser);
    const sanitizedViewer = aurixDb.sanitizeUser(req.user!);
    const todayKey = getUtcDateKey();
    const { pairKey, userA, userB } = normalizeFriendPairKey(uid, friendId);

    let blendRecord = aurixDb.getFriendBlendRecord(pairKey);
    if (!blendRecord || blendRecord.dateKey !== todayKey || blendRecord.tracksSnapshot.length === 0) {
      const computed = computeFriendBlend({
        viewer: sanitizedViewer,
        friend: sanitizedFriend,
        history: aurixDb.state.listeningHistory,
        viewerFavourites: aurixDb.state.favourites[uid] ?? [],
        friendFavourites: aurixDb.state.favourites[friendId] ?? [],
        catalogTracks: aurixDb.state.tracks,
      });
      blendRecord = {
        pairKey,
        userA,
        userB,
        dateKey: computed.dateKey,
        matchPercent: computed.matchPercent,
        sharedArtists: computed.sharedArtists,
        trackIds: computed.tracks.map((t) => t.id),
        tracksSnapshot: computed.tracks,
        updatedAt: computed.updatedAt,
      };
      aurixDb.ensureTracksCached(computed.tracks);
      aurixDb.saveFriendBlendRecord(blendRecord);
    } else {
      aurixDb.ensureTracksCached(blendRecord.tracksSnapshot);
    }

    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.json({
      blend: formatFriendBlendForViewer({
        blend: {
          pairKey: blendRecord.pairKey,
          dateKey: blendRecord.dateKey,
          matchPercent: blendRecord.matchPercent,
          sharedArtists: blendRecord.sharedArtists,
          tracks: blendRecord.tracksSnapshot,
          updatedAt: blendRecord.updatedAt,
        },
        friend: sanitizedFriend,
      }),
    });
  });

  app.post('/api/friends/:friendId/blend/save', requireAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const friendId = String(req.params.friendId || '').trim();
    if (!friendId || friendId === uid) {
      return res.status(400).json({ error: 'Invalid friend ID.' });
    }
    const friendUser = aurixDb.state.users.find((u) => u.id === friendId && !u.isSuspended);
    if (!friendUser) {
      return res.status(404).json({ error: 'Friend account not found.' });
    }
    if (!areAcceptedFriends(aurixDb.state.friendships, uid, friendId)) {
      return res.status(403).json({ error: 'You can only save a Blend for an accepted friend.' });
    }

    const bodySchema = z.object({
      title: z.string().trim().min(1).max(80).optional(),
      isPublic: z.boolean().optional(),
    });
    const parsedBody = bodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      return res.status(400).json({ error: 'Invalid playlist title.' });
    }

    const sanitizedFriend = aurixDb.sanitizeUser(friendUser);
    const sanitizedViewer = aurixDb.sanitizeUser(req.user!);
    const todayKey = getUtcDateKey();
    const { pairKey, userA, userB } = normalizeFriendPairKey(uid, friendId);

    let blendRecord = aurixDb.getFriendBlendRecord(pairKey);
    if (!blendRecord || blendRecord.dateKey !== todayKey || blendRecord.tracksSnapshot.length === 0) {
      const computed = computeFriendBlend({
        viewer: sanitizedViewer,
        friend: sanitizedFriend,
        history: aurixDb.state.listeningHistory,
        viewerFavourites: aurixDb.state.favourites[uid] ?? [],
        friendFavourites: aurixDb.state.favourites[friendId] ?? [],
        catalogTracks: aurixDb.state.tracks,
      });
      blendRecord = {
        pairKey,
        userA,
        userB,
        dateKey: computed.dateKey,
        matchPercent: computed.matchPercent,
        sharedArtists: computed.sharedArtists,
        trackIds: computed.tracks.map((t) => t.id),
        tracksSnapshot: computed.tracks,
        updatedAt: computed.updatedAt,
      };
      aurixDb.saveFriendBlendRecord(blendRecord);
    }

    const activeBlend = blendRecord;
    const playable = activeBlend.tracksSnapshot.filter((t) => isPlayableYouTubeTrack(t));
    aurixDb.ensureTracksCached(playable);
    const trackIds = playable.map((t) => t.id);
    const now = new Date().toISOString();
    const sharedText =
      activeBlend.sharedArtists.length > 0
        ? ` Top shared: ${activeBlend.sharedArtists.join(', ')}.`
        : '';

    const playlist = {
      id: `pl-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: uid,
      ownerName: req.user!.displayName,
      title:
        parsedBody.data.title ||
        `${req.user!.displayName} × ${friendUser.displayName} Blend`,
      description: `${activeBlend.matchPercent}% taste match.${sharedText}`,
      coverUrl: playable[0]?.coverUrl || '',
      isPublic: parsedBody.data.isPublic ?? false,
      isCollaborative: false,
      likeCount: 0,
      trackIds,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };

    aurixDb.state.playlists.unshift(playlist);
    invalidateHomeFeedForUser(uid);
    aurixDb.save();
    return res.status(201).json({ playlist });
  });

  app.get('/api/friends/:friendId/badges', requireAuth, rateLimit(45, 60_000), (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const friendId = String(req.params.friendId || '').trim();
    if (!friendId) return res.status(400).json({ error: 'Invalid friend ID.' });
    const friendUser = aurixDb.state.users.find((u) => u.id === friendId && !u.isSuspended);
    if (!friendUser) {
      return res.status(404).json({ error: 'Friend account not found.' });
    }
    if (!areAcceptedFriends(aurixDb.state.friendships, uid, friendId)) {
      return res.status(403).json({ error: 'Badges are only visible to accepted friends.' });
    }
    if (friendUser.preferences?.hideBadgesFromFriends) {
      return res.json({
        hidden: true,
        streakDays: 0,
        unlockedCount: 0,
        badges: [],
      });
    }

    const acceptedFriendsCount = aurixDb.state.users.filter((u) =>
      areAcceptedFriends(aurixDb.state.friendships, friendId, u.id)
    ).length;
    const hasJam = aurixDb.state.jamRooms.some(
      (r) => r.hostId === friendId || r.participants.some((p) => p.userId === friendId)
    );
    const { summary } = evaluateAchievementsForUser({
      userId: friendId,
      history: aurixDb.state.listeningHistory,
      catalogTracks: aurixDb.state.tracks,
      acceptedFriendsCount,
      hasJoinedOrHostedJam: hasJam,
      existingRecord: aurixDb.getUserAchievementsRecord(friendId),
    });

    return res.json({
      hidden: false,
      streakDays: summary.streakDays,
      unlockedCount: summary.unlockedCount,
      badges: summary.badges,
    });
  });

  // ------------------------------------------------------------------
  // 9. IMPORT YOUTUBE / YT MUSIC PLAYLIST FROM LINK (0 search.list)
  // ------------------------------------------------------------------
  const importPreviewCache = new Map<
    string,
    {
      fetchedAtMs: number;
      playlistId: string;
      playlistTitle: string;
      items: ImportedPlaylistTrackItem[];
      tracks: Track[];
    }
  >();

  app.post('/api/playlists/import/preview', requireAuth, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const schema = z.object({
      url: z.string().trim().min(5).max(500),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Paste a valid YouTube or YouTube Music playlist link.' });
    }

    const parsedLink = parseYouTubePlaylistUrl(parsed.data.url);
    if (parsedLink.ok === false) {
      return res.status(400).json({ error: parsedLink.error });
    }

    const dateKey = getUtcDateKey();
    const usageRecords = aurixDb.getImportUsageRecords();
    const cacheKey = `${uid}::${parsedLink.playlistId}`;
    const cachedPreview = importPreviewCache.get(cacheKey);
    if (cachedPreview && Date.now() - cachedPreview.fetchedAtMs < 20 * 60 * 1000) {
      const usage = getRemainingDailyImports({ usageRecords, userId: uid, dateKey });
      return res.json({
        preview: {
          playlistId: cachedPreview.playlistId,
          title: cachedPreview.playlistTitle,
          sourceUrl: parsedLink.normalizedUrl,
          totalItemsFound: cachedPreview.items.length,
          playableCount: cachedPreview.tracks.length,
          tracks: cachedPreview.tracks,
          items: cachedPreview.items,
          remainingDailyImports: usage.remaining,
          dailyLimit: MAX_DAILY_PLAYLIST_IMPORTS,
          cached: true,
        },
      });
    }

    const usageBefore = getRemainingDailyImports({ usageRecords, userId: uid, dateKey });
    if (!usageBefore.allowed) {
      return res.status(429).json({
        error: `Daily limit reached (${MAX_DAILY_PLAYLIST_IMPORTS} playlist imports per day). Try again tomorrow.`,
        remainingToday: 0,
        dailyLimit: MAX_DAILY_PLAYLIST_IMPORTS,
      });
    }

    const fetched = await fetchYouTubePlaylistImportItems(parsedLink.playlistId, {
      maxItems: MAX_PLAYLIST_IMPORT_TRACKS,
    });
    if (fetched.ok === false) {
      const status =
        fetched.errorReason === 'private_or_unavailable'
          ? 403
          : fetched.errorReason === 'empty'
            ? 400
            : fetched.errorReason === 'quota_limited'
              ? 429
              : 502;
      return res.status(status).json({ error: fetched.message });
    }

    const matched = matchImportedPlaylistItems({
      items: fetched.items,
      catalogTracks: aurixDb.state.tracks,
      getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
    });

    if (matched.items.length === 0) {
      return res.status(400).json({
        error: 'This playlist has no playable songs to import.',
      });
    }

    // Cache playable resolved tracks so replay/import is zero-cost
    if (matched.tracks.length > 0) {
      aurixDb.ensureTracksCached(matched.tracks);
      for (const t of matched.tracks) {
        aurixDb.saveCachedVideoMatch(t.title, t.artistName, t);
      }
    }

    aurixDb.incrementImportUsage(uid, dateKey);
    const usageAfter = getRemainingDailyImports({
      usageRecords: aurixDb.getImportUsageRecords(),
      userId: uid,
      dateKey,
    });

    importPreviewCache.set(cacheKey, {
      fetchedAtMs: Date.now(),
      playlistId: parsedLink.playlistId,
      playlistTitle: fetched.playlistTitle,
      items: matched.items,
      tracks: matched.tracks,
    });

    return res.json({
      preview: {
        playlistId: parsedLink.playlistId,
        title: fetched.playlistTitle,
        sourceUrl: parsedLink.normalizedUrl,
        totalItemsFound: matched.items.length,
        playableCount: matched.tracks.length,
        tracks: matched.tracks,
        items: matched.items,
        remainingDailyImports: usageAfter.remaining,
        dailyLimit: MAX_DAILY_PLAYLIST_IMPORTS,
        cached: false,
      },
    });
  });

  const importedTrackSchema = z
    .object({
      id: z.string().min(1).max(120),
      title: z.string().min(1).max(200),
      artistName: z.string().min(1).max(160),
      albumTitle: z.string().max(200).optional(),
      albumId: z.string().max(120).optional(),
      artistId: z.string().max(120).optional(),
      youtubeVideoId: z.string().max(32).optional(),
      audioUrl: z.string().max(500).optional(),
      coverUrl: z.string().max(600).optional(),
      durationSeconds: z.number().finite().min(0).max(14400).optional(),
    })
    .passthrough();

  app.post('/api/playlists/import/commit', requireAuth, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const schema = z.object({
      title: z.string().trim().min(1).max(80),
      description: z.string().trim().max(280).optional(),
      isPublic: z.boolean().optional(),
      tracks: z.array(importedTrackSchema).min(1).max(MAX_PLAYLIST_IMPORT_TRACKS),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Provide a playlist title and at least 1 song (max 100 songs).',
      });
    }

    const validTracks: Track[] = [];
    const seenIds = new Set<string>();
    for (const rawTrack of parsed.data.tracks) {
      const candidate = rawTrack as unknown as Track;
      if (!isPlayableYouTubeTrack(candidate)) continue;
      if (seenIds.has(candidate.id)) continue;
      seenIds.add(candidate.id);
      validTracks.push(candidate);
      if (validTracks.length >= MAX_PLAYLIST_IMPORT_TRACKS) break;
    }

    if (validTracks.length === 0) {
      return res.status(400).json({ error: 'No playable songs remain to import.' });
    }

    aurixDb.ensureTracksCached(validTracks);
    const now = new Date().toISOString();
    const playlist = {
      id: `pl-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: uid,
      ownerName: req.user!.displayName,
      title: parsed.data.title,
      description: parsed.data.description || 'Imported from YouTube playlist link.',
      coverUrl: validTracks[0]?.coverUrl || '',
      isPublic: parsed.data.isPublic ?? req.user!.preferences.publicPlaylistsDefault,
      isCollaborative: false,
      likeCount: 0,
      trackIds: validTracks.map((t) => t.id),
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };

    aurixDb.state.playlists.unshift(playlist);
    invalidateHomeFeedForUser(uid);
    aurixDb.save();
    return res.status(201).json({
      playlist,
      importedCount: validTracks.length,
    });
  });

  // ------------------------------------------------------------------
  // 10. PERSISTENT USER QUEUE
  // ------------------------------------------------------------------
  app.get('/api/queue', requireAuth, rateLimit(60, 60_000), async (req: AuthedRequest, res) => {
    const saved = await aurixDb.getUserQueue(req.user!.id);
    const filtered = (saved.queueTracks ?? []).filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100);
    if (filtered.length > 0) {
      aurixDb.ensureTracksCached(filtered);
    }
    const currentIndex =
      filtered.length === 0 ? -1 : Math.max(0, Math.min(saved.currentIndex, filtered.length - 1));
    return res.json({
      queue: filtered,
      currentIndex,
      updatedAt: saved.updatedAt,
    });
  });

  app.put('/api/queue', requireAuth, rateLimit(90, 60_000), (req: AuthedRequest, res) => {
    const schema = z.object({
      queue: z.array(importedTrackSchema).max(100),
      currentIndex: z.number().int().min(-1).max(100),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid queue payload (max 100 tracks).' });
    }
    const queueTracks = (parsed.data.queue as unknown as Track[]).filter((t) =>
      isPlayableYouTubeTrack(t)
    );
    if (queueTracks.length > 0) {
      aurixDb.ensureTracksCached(queueTracks);
    }
    const saved = aurixDb.saveUserQueue(req.user!.id, queueTracks, parsed.data.currentIndex);
    return res.json({
      queue: saved.queueTracks,
      currentIndex: saved.currentIndex,
      updatedAt: saved.updatedAt,
    });
  });

  // ------------------------------------------------------------------
  // 11. ACHIEVEMENTS & STREAKS (TIMEZONE-AWARE)
  // ------------------------------------------------------------------
  function buildAndPersistAchievements(
    userId: string,
    opts?: { timeZone?: string; tzOffsetMinutes?: number }
  ) {
    const state = aurixDb.state;
    const acceptedFriendsCount = state.users.filter((u) =>
      areAcceptedFriends(state.friendships, userId, u.id)
    ).length;
    const existingRecord = aurixDb.getUserAchievementsRecord(userId);
    const hasJoinedOrHostedJam =
      Boolean(existingRecord?.firstJamAt) ||
      state.jamRooms.some(
        (r) => r.hostId === userId || r.participants.some((p) => p.userId === userId)
      );

    const evaluated = evaluateAchievementsForUser({
      userId,
      history: state.listeningHistory,
      catalogTracks: state.tracks,
      acceptedFriendsCount,
      hasJoinedOrHostedJam,
      existingRecord,
      timeZone: opts?.timeZone,
      tzOffsetMinutes: opts?.tzOffsetMinutes,
    });

    const prevKeys = JSON.stringify(existingRecord?.unlockedBadges ?? {});
    const nextKeys = JSON.stringify(evaluated.nextRecord.unlockedBadges);
    if (
      !existingRecord ||
      prevKeys !== nextKeys ||
      existingRecord.firstJamAt !== evaluated.nextRecord.firstJamAt
    ) {
      aurixDb.saveUserAchievementsRecord(evaluated.nextRecord);
    }
    return evaluated;
  }

  app.get('/api/achievements', requireAuth, rateLimit(60, 60_000), (req: AuthedRequest, res) => {
    const timeZone = typeof req.query.timeZone === 'string' ? req.query.timeZone.trim().slice(0, 64) : undefined;
    const tzRaw = req.query.tzOffsetMinutes !== undefined ? Number(req.query.tzOffsetMinutes) : undefined;
    const tzOffsetMinutes =
      typeof tzRaw === 'number' && Number.isFinite(tzRaw) ? Math.max(-840, Math.min(840, Math.trunc(tzRaw))) : undefined;
    const { summary, newlyUnlocked } = buildAndPersistAchievements(req.user!.id, {
      timeZone,
      tzOffsetMinutes,
    });
    return res.json({ summary, newlyUnlocked });
  });

  app.post('/api/achievements/sync', requireAuth, rateLimit(60, 60_000), (req: AuthedRequest, res) => {
    const schema = z.object({
      timeZone: z.string().trim().max(64).optional(),
      tzOffsetMinutes: z.number().int().min(-840).max(840).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid timezone payload.' });
    }
    const { summary, newlyUnlocked } = buildAndPersistAchievements(req.user!.id, parsed.data);
    return res.json({ summary, newlyUnlocked });
  });
}

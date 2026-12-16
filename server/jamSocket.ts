import crypto from 'crypto';
import type { IncomingMessage, Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import type { JamFloatingReaction, JamRoom, Playlist, Track } from '../src/types/aurix.ts';
import type { AuthManager } from './authRoutes.ts';
import {
  computeExpectedJamPosition,
  isFullLengthAudioTrack,
  reorderList,
} from '../src/utils/audioSync.ts';
import {
  hasReachedSkipMajority,
  isAllowedJamReaction,
  JAM_REACTION_COOLDOWN_MS,
} from '../src/utils/playerHelpers.ts';
import { AURIX_AVATAR_URL_PREFIX, extractBuiltInAvatarId } from '../src/data/builtInAvatars.ts';
import {
  areAcceptedFriends,
  buildFriendsActivityFeed,
  isStrictPlaylistOwner,
  MAX_JAM_PARTICIPANTS,
} from './socialAndCollab.ts';
import { aurixDb, type StoredUser } from './store.ts';

interface ClientMeta {
  ws: WebSocket;
  verifiedUserId: string | null;
  roomId: string | null;
  subscribedUserId: string | null;
  subscribedPlaylistIds: Set<string>;
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  lastMessageAt: number;
  lastReactionAt: number;
  lastMessageText: string;
  chatTimestamps: number[];
  actionTimestamps: number[];
}

const clients = new Set<ClientMeta>();

const playableTrackSchema = z.object({
  id: z.string().min(1).max(120),
  externalId: z.string().max(120).optional(),
  source: z.enum(['aurix', 'youtube', 'itunes']).optional(),
  youtubeVideoId: z.string().max(40).optional(),
  albumId: z.string().min(1).max(120),
  albumTitle: z.string().min(1).max(180),
  artistId: z.string().min(1).max(120),
  artistName: z.string().min(1).max(120),
  composer: z.string().max(180).optional(),
  movieTitle: z.string().max(180).optional(),
  movieYear: z.number().finite().optional(),
  title: z.string().min(1).max(180),
  durationSeconds: z.number().finite().min(1).max(14_400),
  audioUrl: z.string().max(500),
  coverUrl: z.string().min(1).max(500),
  genre: z.string().max(80).default('Music'),
  moods: z.array(z.string().max(40)).max(8).default([]),
  region: z.string().max(60).default('India'),
  industry: z.enum(['tollywood', 'bollywood', 'kollywood', 'sandalwood']).optional(),
  playCount: z.number().finite().min(0).default(0),
  isTrending: z.boolean().optional(),
  approvalStatus: z.enum(['pending', 'approved', 'rejected']).default('approved'),
  isExternal: z.boolean().optional(),
  externalSource: z.string().max(120).optional(),
  rights: z.object({
    licenseType: z.string().max(120),
    licenseUrl: z.string().max(300).optional(),
    rightsHolder: z.string().max(120),
    territories: z.array(z.string().max(24)).max(12),
    verified: z.boolean(),
  }),
  createdAt: z.string().max(80),
});

const authSchema = z.object({
  type: z.literal('jam:auth'),
  token: z.string().min(10).max(600),
});

const joinSchema = z.object({
  type: z.literal('jam:join'),
  roomId: z.string().min(1).max(80),
  roomCode: z.string().max(24).optional(),
  token: z.string().max(600).optional(),
  userId: z.string().max(80).optional(),
  displayName: z.string().max(48).optional(),
  username: z.string().max(32).optional(),
  avatarUrl: z.string().max(600).optional(),
});

const playSchema = z.object({
  type: z.literal('jam:play'),
  trackId: z.string().max(120).optional(),
  positionSeconds: z.number().finite().min(0).max(14_400).optional(),
  track: playableTrackSchema.optional(),
});

const seekSchema = z.object({
  type: z.literal('jam:seek'),
  positionSeconds: z.number().finite().min(0).max(14_400),
});

const queueAddSchema = z.object({
  type: z.literal('jam:queue-add'),
  trackId: z.string().min(1).max(120),
  track: playableTrackSchema.optional(),
});

const queueRemoveSchema = z.object({
  type: z.literal('jam:queue-remove'),
  itemId: z.string().min(1).max(80),
});

const queueReorderSchema = z.object({
  type: z.literal('jam:queue-reorder'),
  fromIndex: z.number().int().min(0),
  toIndex: z.number().int().min(0),
});

const queueVoteSchema = z.object({
  type: z.literal('jam:queue-vote'),
  itemId: z.string().min(1).max(80),
});

const reactSchema = z.object({
  type: z.literal('jam:react'),
  emoji: z.string().min(1).max(8),
});

const voteSkipSchema = z.object({
  type: z.literal('jam:vote-skip'),
});

const toggleControlsSchema = z.object({
  type: z.literal('jam:toggle-controls'),
  allow: z.boolean(),
});

const removeParticipantSchema = z.object({
  type: z.literal('jam:remove-participant'),
  targetUserId: z.string().min(1).max(80),
});

const chatSchema = z.object({
  type: z.literal('jam:chat'),
  content: z.string().max(320).optional(),
  reaction: z.string().max(8).optional(),
  sharedTrackId: z.string().max(120).optional(),
});

const presenceSubscribeSchema = z.object({
  type: z.literal('presence:subscribe'),
  userId: z.string().min(1).max(80),
  token: z.string().max(600).optional(),
});

const presenceUpdateSchema = z.object({
  type: z.literal('presence:update'),
  userId: z.string().min(1).max(80),
  token: z.string().max(600).optional(),
  trackId: z.string().max(120).nullable().optional(),
  isPlaying: z.boolean(),
  track: playableTrackSchema.optional().nullable(),
});

const playlistSubscribeSchema = z.object({
  type: z.literal('playlist:subscribe'),
  playlistId: z.string().min(1).max(80),
  userId: z.string().max(80).optional(),
  token: z.string().max(600).optional(),
});

function upsertVerifiedTrack(candidate: z.infer<typeof playableTrackSchema>): Track | null {
  const existing = aurixDb.state.tracks.find((t) => t.id === candidate.id);
  if (existing) {
    return existing.approvalStatus === 'approved' && isFullLengthAudioTrack(existing) ? existing : null;
  }
  const normalized: Track = {
    ...candidate,
    approvalStatus: 'approved',
  };
  if (!isFullLengthAudioTrack(normalized)) return null;
  aurixDb.state.tracks.push(normalized);
  return normalized;
}

export function getConnectedRoomUserCount(roomId: string, participantsFallback = 1): number {
  const connectedUsers = new Set<string>();
  for (const client of clients) {
    if (client.roomId === roomId && client.ws.readyState === WebSocket.OPEN) {
      connectedUsers.add(client.userId);
    }
  }
  return Math.max(1, connectedUsers.size || participantsFallback);
}

export function advanceJamRoomTrack(
  room: JamRoom,
  catalog: Track[],
  nowMs = Date.now()
): { changed: boolean; nextTrackId: string | null } {
  if (room.queue.length > 0) {
    room.queue.sort((a, b) => b.voterIds.length - a.voterIds.length);
    const nextItem = room.queue.shift()!;
    room.playback = {
      currentTrackId: nextItem.trackId,
      isPlaying: true,
      positionSeconds: 0,
      startedAtMs: nowMs,
      serverTimeMs: nowMs,
    };
    room.skipVotes = [];
    return { changed: true, nextTrackId: nextItem.trackId };
  }

  const playable = catalog.filter(
    (t) => t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
  );
  if (playable.length === 0) return { changed: false, nextTrackId: room.playback.currentTrackId };

  const currentIdx = playable.findIndex((t) => t.id === room.playback.currentTrackId);
  const nextTrack = playable[(currentIdx + 1) % playable.length];
  if (!nextTrack || (playable.length > 1 && nextTrack.id === room.playback.currentTrackId)) {
    return { changed: false, nextTrackId: room.playback.currentTrackId };
  }

  room.playback = {
    currentTrackId: nextTrack.id,
    isPlaying: true,
    positionSeconds: 0,
    startedAtMs: nowMs,
    serverTimeMs: nowMs,
  };
  room.skipVotes = [];
  return { changed: true, nextTrackId: nextTrack.id };
}

export function processJamReaction(params: {
  room: JamRoom;
  userId: string;
  userName: string;
  emoji: string;
  lastReactionAt: number;
  nowMs?: number;
  cooldownMs?: number;
}): {
  ok: boolean;
  reaction?: JamFloatingReaction;
  error?: string;
} {
  const nowMs = params.nowMs ?? Date.now();
  const cooldownMs = params.cooldownMs ?? JAM_REACTION_COOLDOWN_MS;
  if (!isAllowedJamReaction(params.emoji)) {
    return { ok: false, error: 'Unsupported Jam reaction emoji.' };
  }
  if (nowMs - params.lastReactionAt < cooldownMs) {
    return { ok: false, error: 'Hold on a split second before sending another reaction.' };
  }
  return {
    ok: true,
    reaction: {
      id: `jrx-${crypto.randomUUID().slice(0, 8)}`,
      roomId: params.room.id,
      userId: params.userId,
      userName: params.userName,
      emoji: params.emoji,
      createdAt: new Date(nowMs).toISOString(),
    },
  };
}

export function processJamSkipVote(params: {
  room: JamRoom;
  userId: string;
  connectedCount: number;
  catalog: Track[];
  nowMs?: number;
}): {
  skipped: boolean;
  skipVotes: string[];
  connectedCount: number;
  nextTrackId: string | null;
} {
  const nowMs = params.nowMs ?? Date.now();
  const safeCount = Math.max(1, params.connectedCount);
  const isHost = params.room.hostId === params.userId;

  if (isHost) {
    const advanced = advanceJamRoomTrack(params.room, params.catalog, nowMs);
    params.room.skipVotes = [];
    return {
      skipped: advanced.changed,
      skipVotes: [],
      connectedCount: safeCount,
      nextTrackId: advanced.nextTrackId,
    };
  }

  const existing = Array.isArray(params.room.skipVotes) ? [...params.room.skipVotes] : [];
  const nextVotes = existing.includes(params.userId)
    ? existing.filter((id) => id !== params.userId)
    : [...existing, params.userId];
  params.room.skipVotes = nextVotes;

  if (hasReachedSkipMajority(nextVotes.length, safeCount)) {
    const advanced = advanceJamRoomTrack(params.room, params.catalog, nowMs);
    params.room.skipVotes = [];
    return {
      skipped: advanced.changed,
      skipVotes: [],
      connectedCount: safeCount,
      nextTrackId: advanced.nextTrackId,
    };
  }

  return {
    skipped: false,
    skipVotes: nextVotes,
    connectedCount: safeCount,
    nextTrackId: params.room.playback.currentTrackId,
  };
}

function withServerTime(room: JamRoom): JamRoom {
  const connectedCount = getConnectedRoomUserCount(room.id, room.participants.length);
  const activeTrack = room.playback.currentTrackId
    ? aurixDb.state.tracks.find((t) => t.id === room.playback.currentTrackId) ||
      room.activeTrack ||
      null
    : null;
  const enrichedQueue = room.queue.map((item) => ({
    ...item,
    track: item.track || aurixDb.state.tracks.find((t) => t.id === item.trackId),
  }));

  return {
    ...room,
    activeTrack,
    queue: enrichedQueue,
    skipVotes: room.skipVotes ?? [],
    connectedCount,
    playback: {
      ...room.playback,
      serverTimeMs: Date.now(),
    },
  };
}

export function broadcastRoomState(roomId: string): void {
  const room = aurixDb.state.jamRooms.find((r) => r.id === roomId);
  const payload = room
    ? JSON.stringify({ type: 'jam:state', room: withServerTime(room), serverTimeMs: Date.now() })
    : JSON.stringify({ type: 'jam:ended', roomId, serverTimeMs: Date.now() });

  for (const client of clients) {
    if (client.roomId === roomId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function broadcastRoomReaction(roomId: string, reaction: JamFloatingReaction): void {
  const payload = JSON.stringify({
    type: 'jam:reaction',
    reaction,
    serverTimeMs: Date.now(),
  });
  for (const client of clients) {
    if (client.roomId === roomId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

export function broadcastFriendsActivityUpdate(actorUserId: string): void {
  const state = aurixDb.state;
  const sanitizedUsers = state.users.map((u) => aurixDb.sanitizeUser(u));

  for (const client of clients) {
    const viewerId = client.subscribedUserId;
    if (!viewerId || client.ws.readyState !== WebSocket.OPEN) continue;
    if (
      viewerId !== actorUserId &&
      !areAcceptedFriends(state.friendships, viewerId, actorUserId)
    ) {
      continue;
    }
    const items = buildFriendsActivityFeed({
      viewerUserId: viewerId,
      users: sanitizedUsers,
      friendships: state.friendships,
      livePresence: state.livePresence ?? {},
      listeningHistory: state.listeningHistory,
      tracks: state.tracks,
      jamRooms: state.jamRooms,
    });
    client.ws.send(
      JSON.stringify({
        type: 'friends:activity',
        items,
        serverTimeMs: Date.now(),
      })
    );
  }
}

export function broadcastPlaylistSync(playlist: Playlist): void {
  const safePlaylist: Playlist = {
    ...playlist,
    isPublic: false,
    isCollaborative: false,
    inviteCode: null,
  };
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const viewerId = client.verifiedUserId;
    if (!viewerId) continue;
    if (!isStrictPlaylistOwner(safePlaylist, viewerId)) continue;
    client.ws.send(
      JSON.stringify({
        type: 'playlist:sync',
        playlist: safePlaylist,
        serverTimeMs: Date.now(),
      })
    );
  }
}

function canControlPlayback(room: JamRoom, userId: string): boolean {
  return room.hostId === userId || room.allowParticipantControls;
}

export function attachJamWebSocketServer(
  server: HttpServer,
  options?: { auth?: AuthManager }
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  const auth = options?.auth;

  const hydrateClientFromUser = (meta: ClientMeta, user: StoredUser) => {
    const safeUser = aurixDb.sanitizeUser(user);
    meta.verifiedUserId = user.id;
    meta.userId = user.id;
    meta.displayName = safeUser.displayName;
    meta.username = safeUser.username;
    meta.avatarUrl = safeUser.avatarUrl;
  };

  const resolveVerifiedClient = async (
    meta: ClientMeta,
    upgradeReq: IncomingMessage,
    packetToken?: string
  ): Promise<StoredUser | null> => {
    if (meta.verifiedUserId) {
      const existing = aurixDb.state.users.find(
        (u) => u.id === meta.verifiedUserId && !u.isSuspended
      );
      if (existing) return existing;
      meta.verifiedUserId = null;
      meta.subscribedUserId = null;
      meta.subscribedPlaylistIds.clear();
    }

    if (!auth) return null;

    const cleanToken = typeof packetToken === 'string' ? packetToken.trim() : '';
    const syntheticReq = {
      headers: {
        cookie: upgradeReq.headers.cookie || '',
        authorization: cleanToken
          ? `Bearer ${cleanToken}`
          : upgradeReq.headers.authorization || '',
        'x-forwarded-for': upgradeReq.headers['x-forwarded-for'],
        'user-agent': upgradeReq.headers['user-agent'],
      },
      socket: upgradeReq.socket,
    } as any;

    try {
      const resolved = await auth.resolveSessionFromRequest(syntheticReq);
      if (resolved.user && !resolved.user.isSuspended) {
        hydrateClientFromUser(meta, resolved.user);
        return resolved.user;
      }
    } catch {
      // Ignore auth failure; caller decides how to respond
    }
    return null;
  };

  server.on('upgrade', (req, socket, head) => {
    try {
      const rawUrl = req.url || '/';
      const queryIdx = rawUrl.indexOf('?');
      const pathname = queryIdx >= 0 ? rawUrl.slice(0, queryIdx) : rawUrl;
      if (pathname !== '/ws/jam') return;
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    const meta: ClientMeta = {
      ws,
      verifiedUserId: null,
      roomId: null,
      subscribedUserId: null,
      subscribedPlaylistIds: new Set<string>(),
      userId: `unauth-${crypto.randomUUID().slice(0, 6)}`,
      displayName: 'Listener',
      username: 'listener',
      avatarUrl: '',
      lastMessageAt: 0,
      lastReactionAt: 0,
      lastMessageText: '',
      chatTimestamps: [],
      actionTimestamps: [],
    };
    clients.add(meta);

    // Pre-resolve cookie auth asynchronously if present on upgrade
    void resolveVerifiedClient(meta, req);

    ws.send(JSON.stringify({ type: 'jam:connected', serverTimeMs: Date.now() }));

    ws.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(String(rawData)) as Record<string, unknown>;
        const type = String(msg.type || '');
        const packetNowMs = Date.now();
        if (type !== 'jam:ping') {
          meta.actionTimestamps = meta.actionTimestamps.filter((ts) => packetNowMs - ts < 10_000);
          if (meta.actionTimestamps.length >= 30) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'Too many Jam actions in a short time. Please pause briefly.',
              })
            );
            return;
          }
          meta.actionTimestamps.push(packetNowMs);
        }

        if (type === 'jam:ping') {
          ws.send(
            JSON.stringify({
              type: 'jam:pong',
              clientTimeMs: Number(msg.clientTimeMs || Date.now()),
              serverTimeMs: Date.now(),
            })
          );
          return;
        }

        if (type === 'jam:auth') {
          const parsedAuth = authSchema.safeParse(msg);
          if (!parsedAuth.success) return;
          const authed = await resolveVerifiedClient(meta, req, parsedAuth.data.token);
          if (!authed) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Invalid or expired session.' }));
          }
          return;
        }

        if (type === 'presence:subscribe') {
          const parsedSub = presenceSubscribeSchema.safeParse(msg);
          if (!parsedSub.success) return;
          const verified = await resolveVerifiedClient(meta, req, parsedSub.data.token);
          if (!verified || verified.id !== parsedSub.data.userId) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Authentication required for presence updates.' }));
            return;
          }
          meta.subscribedUserId = verified.id;
          const sanitizedUsers = aurixDb.state.users.map((u) => aurixDb.sanitizeUser(u));
          const items = buildFriendsActivityFeed({
            viewerUserId: verified.id,
            users: sanitizedUsers,
            friendships: aurixDb.state.friendships,
            livePresence: aurixDb.state.livePresence ?? {},
            listeningHistory: aurixDb.state.listeningHistory,
            tracks: aurixDb.state.tracks,
            jamRooms: aurixDb.state.jamRooms,
          });
          ws.send(
            JSON.stringify({
              type: 'friends:activity',
              items,
              serverTimeMs: Date.now(),
            })
          );
          return;
        }

        if (type === 'presence:update') {
          const parsedUpd = presenceUpdateSchema.safeParse(msg);
          if (!parsedUpd.success) return;
          const verified = await resolveVerifiedClient(meta, req, parsedUpd.data.token);
          if (!verified || verified.id !== parsedUpd.data.userId) {
            return;
          }
          meta.subscribedUserId = verified.id;
          const activeTrack = parsedUpd.data.track
            ? upsertVerifiedTrack(parsedUpd.data.track) ?? parsedUpd.data.track
            : null;
          aurixDb.updateUserLivePresence({
            userId: verified.id,
            trackId: parsedUpd.data.trackId ?? activeTrack?.id ?? null,
            trackSnapshot: activeTrack,
            isPlaying: parsedUpd.data.isPlaying,
          });
          broadcastFriendsActivityUpdate(verified.id);
          return;
        }

        if (type === 'playlist:subscribe') {
          const parsedPl = playlistSubscribeSchema.safeParse(msg);
          if (!parsedPl.success) return;
          const verified = await resolveVerifiedClient(meta, req, parsedPl.data.token);
          if (!verified) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Authentication required for playlist sync.' }));
            return;
          }
          const playlist = aurixDb.state.playlists.find((p) => p.id === parsedPl.data.playlistId);
          if (!playlist || !isStrictPlaylistOwner(playlist, verified.id)) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Private playlists can only be accessed by their owner.' }));
            return;
          }
          meta.subscribedUserId = verified.id;
          meta.subscribedPlaylistIds.add(playlist.id);
          ws.send(
            JSON.stringify({
              type: 'playlist:sync',
              playlist: {
                ...playlist,
                isPublic: false,
                isCollaborative: false,
                inviteCode: null,
              },
              serverTimeMs: Date.now(),
            })
          );
          return;
        }

        if (type === 'jam:join') {
          const parsedJoin = joinSchema.safeParse(msg);
          if (!parsedJoin.success) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Invalid Jam Room join payload.' }));
            return;
          }
          const verified = await resolveVerifiedClient(meta, req, parsedJoin.data.token);
          if (!verified) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'Sign in with your AURIX account to join this Jam Room.',
              })
            );
            return;
          }
          if (parsedJoin.data.userId && parsedJoin.data.userId !== verified.id) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'Session user mismatch. Please refresh and try again.',
              })
            );
            return;
          }

          const { roomId, roomCode } = parsedJoin.data;
          const room = aurixDb.state.jamRooms.find((r) => r.id === roomId && r.isActive);
          if (!room) {
            ws.send(JSON.stringify({ type: 'jam:ended', roomId }));
            return;
          }

          const isAlreadyMember =
            room.hostId === verified.id || room.participants.some((p) => p.userId === verified.id);
          const hasMatchingCode = Boolean(
            roomCode && roomCode.trim().toUpperCase() === room.roomCode.toUpperCase()
          );
          if (!room.isPublic && !isAlreadyMember && !hasMatchingCode) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'This Jam Room is private. Use an invite code from a friend to join.',
              })
            );
            return;
          }

          meta.roomId = room.id;

          const existingParticipant = room.participants.find((p) => p.userId === verified.id);
          if (!existingParticipant) {
            if (room.participants.length >= MAX_JAM_PARTICIPANTS) {
              meta.roomId = null;
              ws.send(
                JSON.stringify({
                  type: 'jam:error',
                  error: `This Jam room is full (${MAX_JAM_PARTICIPANTS} listeners max).`,
                })
              );
              return;
            }
            room.participants.push({
              userId: verified.id,
              displayName: meta.displayName,
              username: meta.username,
              avatarUrl: meta.avatarUrl,
              avatarId: verified.avatarId ?? extractBuiltInAvatarId(meta.avatarUrl),
              isHost: room.hostId === verified.id,
              joinedAt: new Date().toISOString(),
            });
            aurixDb.save();
          } else {
            existingParticipant.displayName = meta.displayName;
            existingParticipant.username = meta.username;
            if (meta.avatarUrl) {
              existingParticipant.avatarUrl = meta.avatarUrl;
              existingParticipant.avatarId =
                verified.avatarId ?? extractBuiltInAvatarId(meta.avatarUrl);
            }
            aurixDb.save();
          }

          broadcastRoomState(room.id);
          aurixDb.recordUserJamParticipation(verified.id);
          broadcastFriendsActivityUpdate(verified.id);
          return;
        }

        if (!meta.roomId || !meta.verifiedUserId) {
          ws.send(
            JSON.stringify({
              type: 'jam:error',
              error: 'Join an active Jam Room first.',
            })
          );
          return;
        }
        const room = aurixDb.state.jamRooms.find((r) => r.id === meta.roomId && r.isActive);
        if (!room) {
          const endedRoomId = meta.roomId;
          meta.roomId = null;
          ws.send(JSON.stringify({ type: 'jam:ended', roomId: endedRoomId }));
          return;
        }
        const isActiveMember =
          room.hostId === meta.verifiedUserId ||
          room.participants.some((p) => p.userId === meta.verifiedUserId);
        if (!isActiveMember) {
          meta.roomId = null;
          ws.send(
            JSON.stringify({
              type: 'jam:error',
              error: 'You are no longer a participant in this Jam Room.',
            })
          );
          return;
        }

        const nowMs = Date.now();
        const currentTrack = aurixDb.state.tracks.find((t) => t.id === room.playback.currentTrackId);

        if (type === 'jam:play') {
          const parsedPlay = playSchema.safeParse(msg);
          if (!parsedPlay.success) return;
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'Only the host can control playback in this room.',
              })
            );
            return;
          }
          if (parsedPlay.data.track) {
            upsertVerifiedTrack(parsedPlay.data.track);
          }
          const trackId = parsedPlay.data.trackId || room.playback.currentTrackId;
          const verifiedTrack = aurixDb.state.tracks.find(
            (t) => t.id === trackId && t.approvalStatus === 'approved'
          );
          if (!verifiedTrack) return;

          const trackChanged = verifiedTrack.id !== room.playback.currentTrackId;
          const pos =
            typeof parsedPlay.data.positionSeconds === 'number'
              ? Math.max(0, Math.min(parsedPlay.data.positionSeconds, verifiedTrack.durationSeconds))
              : !trackChanged
                ? computeExpectedJamPosition(room.playback, nowMs, 0, verifiedTrack.durationSeconds)
                : 0;

          room.playback = {
            currentTrackId: verifiedTrack.id,
            isPlaying: true,
            positionSeconds: pos,
            startedAtMs: nowMs,
            serverTimeMs: nowMs,
          };
          if (trackChanged) {
            room.skipVotes = [];
          }
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:pause') {
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Host controls only.' }));
            return;
          }
          const currentPos = computeExpectedJamPosition(
            room.playback,
            nowMs,
            0,
            currentTrack?.durationSeconds
          );
          room.playback = {
            ...room.playback,
            isPlaying: false,
            positionSeconds: currentPos,
            startedAtMs: nowMs,
            serverTimeMs: nowMs,
          };
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:seek') {
          const parsedSeek = seekSchema.safeParse(msg);
          if (!parsedSeek.success) return;
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Host controls only.' }));
            return;
          }
          const clamped = Math.max(
            0,
            currentTrack
              ? Math.min(parsedSeek.data.positionSeconds, currentTrack.durationSeconds)
              : parsedSeek.data.positionSeconds
          );
          room.playback = {
            ...room.playback,
            positionSeconds: clamped,
            startedAtMs: nowMs,
            serverTimeMs: nowMs,
          };
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:next') {
          if (!canControlPlayback(room, meta.userId)) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Host controls only.' }));
            return;
          }
          const advanced = advanceJamRoomTrack(room, aurixDb.state.tracks, nowMs);
          if (advanced.changed) {
            aurixDb.save();
            broadcastRoomState(room.id);
          }
          return;
        }

        if (type === 'jam:vote-skip') {
          const parsedSkip = voteSkipSchema.safeParse(msg);
          if (!parsedSkip.success) return;
          const connectedCount = getConnectedRoomUserCount(room.id, room.participants.length);
          const result = processJamSkipVote({
            room,
            userId: meta.userId,
            connectedCount,
            catalog: aurixDb.state.tracks,
            nowMs,
          });
          if (result.skipped || result.skipVotes) {
            aurixDb.save();
            broadcastRoomState(room.id);
          }
          return;
        }

        if (type === 'jam:react') {
          const parsedReact = reactSchema.safeParse(msg);
          if (!parsedReact.success) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Invalid reaction.' }));
            return;
          }
          const result = processJamReaction({
            room,
            userId: meta.userId,
            userName: meta.displayName,
            emoji: parsedReact.data.emoji,
            lastReactionAt: meta.lastReactionAt,
            nowMs,
          });
          if (!result.ok || !result.reaction) {
            if (result.error) {
              ws.send(JSON.stringify({ type: 'jam:error', error: result.error }));
            }
            return;
          }
          meta.lastReactionAt = nowMs;
          broadcastRoomReaction(room.id, result.reaction);
          return;
        }

        if (type === 'jam:queue-add') {
          const parsedAdd = queueAddSchema.safeParse(msg);
          if (!parsedAdd.success) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Invalid song request payload.' }));
            return;
          }
          let track = aurixDb.state.tracks.find(
            (t) =>
              t.id === parsedAdd.data.trackId &&
              t.approvalStatus === 'approved' &&
              isFullLengthAudioTrack(t)
          );
          if (!track && parsedAdd.data.track) {
            track = upsertVerifiedTrack(parsedAdd.data.track) ?? undefined;
          }
          if (!track) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Selected song is not playable in Jam.' }));
            return;
          }
          if (room.queue.length >= 60) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Jam queue is full (60 tracks max).' }));
            return;
          }

          room.queue.push({
            id: `jq-${crypto.randomUUID().slice(0, 8)}`,
            trackId: track.id,
            track,
            addedByUserId: meta.userId,
            addedByName: meta.displayName,
            voterIds: [meta.userId],
            addedAt: new Date().toISOString(),
          });
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:queue-remove') {
          const parsedRemove = queueRemoveSchema.safeParse(msg);
          if (!parsedRemove.success) return;
          const item = room.queue.find((q) => q.id === parsedRemove.data.itemId);
          if (!item) return;
          if (room.hostId !== meta.userId && item.addedByUserId !== meta.userId) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Insufficient permission to remove item.' }));
            return;
          }
          room.queue = room.queue.filter((q) => q.id !== parsedRemove.data.itemId);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:queue-reorder') {
          const parsedReorder = queueReorderSchema.safeParse(msg);
          if (!parsedReorder.success) return;
          if (!canControlPlayback(room, meta.userId)) return;
          room.queue = reorderList(room.queue, parsedReorder.data.fromIndex, parsedReorder.data.toIndex);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:queue-vote') {
          const parsedVote = queueVoteSchema.safeParse(msg);
          if (!parsedVote.success) return;
          const item = room.queue.find((q) => q.id === parsedVote.data.itemId);
          if (!item) return;
          if (item.voterIds.includes(meta.userId)) {
            item.voterIds = item.voterIds.filter((id) => id !== meta.userId);
          } else {
            item.voterIds.push(meta.userId);
          }
          room.queue.sort((a, b) => b.voterIds.length - a.voterIds.length);
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:toggle-controls') {
          const parsedToggle = toggleControlsSchema.safeParse(msg);
          if (!parsedToggle.success) return;
          if (room.hostId !== meta.userId) return;
          room.allowParticipantControls = parsedToggle.data.allow;
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:remove-participant') {
          const parsedRemoveParticipant = removeParticipantSchema.safeParse(msg);
          if (!parsedRemoveParticipant.success) return;
          if (room.hostId !== meta.userId) return;
          const targetUserId = parsedRemoveParticipant.data.targetUserId;
          if (targetUserId === room.hostId) return;
          room.participants = room.participants.filter((p) => p.userId !== targetUserId);
          for (const client of clients) {
            if (
              client.roomId === room.id &&
              client.userId === targetUserId &&
              client.ws.readyState === WebSocket.OPEN
            ) {
              client.roomId = null;
              client.ws.send(
                JSON.stringify({
                  type: 'jam:ended',
                  roomId: room.id,
                  reason: 'removed',
                })
              );
            }
          }
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:chat') {
          const parsedChat = chatSchema.safeParse(msg);
          if (!parsedChat.success) return;
          const content = (parsedChat.data.content || '').trim().slice(0, 320);
          const reaction = parsedChat.data.reaction ? parsedChat.data.reaction.slice(0, 8) : undefined;
          const sharedTrackId =
            parsedChat.data.sharedTrackId &&
            aurixDb.state.tracks.some((t) => t.id === parsedChat.data.sharedTrackId)
              ? parsedChat.data.sharedTrackId
              : undefined;

          if (!content && !reaction && !sharedTrackId) return;

          if (nowMs - meta.lastMessageAt < 600) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'Slow down a moment before sending another message.',
              })
            );
            return;
          }
          meta.chatTimestamps = meta.chatTimestamps.filter((ts) => nowMs - ts < 15_000);
          if (meta.chatTimestamps.length >= 8) {
            ws.send(
              JSON.stringify({
                type: 'jam:error',
                error: 'You are sending messages too quickly. Wait a few seconds and try again.',
              })
            );
            return;
          }
          if (content && content === meta.lastMessageText && nowMs - meta.lastMessageAt < 4000) {
            ws.send(JSON.stringify({ type: 'jam:error', error: 'Duplicate message ignored.' }));
            return;
          }
          meta.lastMessageAt = nowMs;
          meta.lastMessageText = content;
          meta.chatTimestamps.push(nowMs);

          room.messages.push({
            id: `jm-${crypto.randomUUID().slice(0, 8)}`,
            roomId: room.id,
            userId: meta.userId,
            userName: meta.displayName,
            userAvatar: meta.avatarUrl,
            content: content || (reaction ? `Reacted ${reaction}` : 'Shared a track'),
            reaction,
            sharedTrackId,
            createdAt: new Date().toISOString(),
          });
          if (room.messages.length > 120) {
            room.messages = room.messages.slice(-120);
          }
          aurixDb.save();
          broadcastRoomState(room.id);
          return;
        }

        if (type === 'jam:leave') {
          room.participants = room.participants.filter((p) => p.userId !== meta.userId);
          if (Array.isArray(room.skipVotes)) {
            room.skipVotes = room.skipVotes.filter((id) => id !== meta.userId);
          }
          const oldRoom = meta.roomId;
          meta.roomId = null;
          aurixDb.save();
          broadcastRoomState(oldRoom);
          return;
        }

        if (type === 'jam:end') {
          if (room.hostId !== meta.userId) return;
          room.isActive = false;
          aurixDb.save();
          for (const client of clients) {
            if (client.roomId === room.id && client.ws.readyState === WebSocket.OPEN) {
              client.ws.send(JSON.stringify({ type: 'jam:ended', roomId: room.id }));
              client.roomId = null;
            }
          }
          return;
        }
      } catch (err) {
        console.error('Jam WebSocket message error:', err);
      }
    });

    ws.on('close', () => {
      const oldRoom = meta.roomId;
      clients.delete(meta);
      if (oldRoom) {
        const room = aurixDb.state.jamRooms.find((r) => r.id === oldRoom);
        if (room) {
          if (meta.userId.startsWith('guest-')) {
            room.participants = room.participants.filter((p) => p.userId !== meta.userId);
          }
          if (Array.isArray(room.skipVotes)) {
            room.skipVotes = room.skipVotes.filter((id) => id !== meta.userId);
          }
          aurixDb.save();
          broadcastRoomState(oldRoom);
        }
      }
    });
  });

  return wss;
}

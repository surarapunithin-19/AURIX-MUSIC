import crypto from 'crypto';
import { z } from 'zod';
import type {
  FriendActivityItem,
  JamRoom,
  ListeningHistoryEntry,
  Playlist,
  PlaylistCollaborator,
  PlaylistTrackAttribution,
  SongOfTheDayRecord,
  Track,
  UserProfile,
} from '../src/types/aurix.ts';
import { isPlayableYouTubeTrack, isResolvableCatalogTrack } from '../src/utils/audioSync.ts';
import { sanitizePlainText } from '../src/utils/authValidation.ts';

export const MAX_PLAYLIST_COLLABORATORS = 20;
export const MAX_PLAYLIST_TRACKS = 500;
export const MAX_JAM_PARTICIPANTS = 50;
export const SONG_OF_THE_DAY_NO_REPEAT_DAYS = 14;

const UNGUESSABLE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates a cryptographically random, human-readable 8-character code
 * (omitting confusing 0/O/1/I characters) for Jam rooms and Playlist invite links.
 */
export function generateUnguessableCode(length = 8): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += UNGUESSABLE_ALPHABET[bytes[i] % UNGUESSABLE_ALPHABET.length];
  }
  return out;
}

export function generateJamRoomCode(): string {
  return generateUnguessableCode(8);
}

export function generatePlaylistInviteCode(): string {
  return generateUnguessableCode(8);
}

// ---------------------------------------------------------------------------
// 1. FRIENDS & PRIVACY RULES
// ---------------------------------------------------------------------------

export function areAcceptedFriends(
  friendships: Array<{ userA: string; userB: string }>,
  userIdA: string,
  userIdB: string
): boolean {
  if (!userIdA || !userIdB || userIdA === userIdB) return false;
  return friendships.some(
    (f) =>
      (f.userA === userIdA && f.userB === userIdB) ||
      (f.userA === userIdB && f.userB === userIdA)
  );
}

/**
 * Enforces strict friend activity privacy:
 * - Viewer MUST be an accepted friend of targetUser (never public, never non-friends).
 * - targetUser MUST have sharing enabled (showListeningActivity !== 'nobody').
 * - targetUser MUST NOT be in Private Session.
 */
export function canViewFriendActivity(params: {
  viewerUserId: string | null | undefined;
  targetUser: Pick<UserProfile, 'id' | 'isSuspended' | 'preferences'>;
  friendships: Array<{ userA: string; userB: string }>;
}): boolean {
  const viewerId = params.viewerUserId;
  if (!viewerId || !params.targetUser || params.targetUser.isSuspended) return false;
  if (!areAcceptedFriends(params.friendships, viewerId, params.targetUser.id)) return false;
  if (params.targetUser.preferences.showListeningActivity === 'nobody') return false;
  if (params.targetUser.preferences.privateSession === true) return false;
  return true;
}

export function formatActivityTimeAgo(
  isoTimestamp: string | null | undefined,
  isListeningNow: boolean,
  nowMs = Date.now()
): string {
  if (isListeningNow) return 'Listening now';
  if (!isoTimestamp) return 'Recently';
  const ts = Date.parse(isoTimestamp);
  if (!Number.isFinite(ts)) return 'Recently';
  const diffMin = Math.max(1, Math.floor((nowMs - ts) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export interface LivePresenceRecord {
  userId: string;
  trackId: string | null;
  trackSnapshot?: Track | null;
  isPlaying: boolean;
  updatedAt: string;
}

export function buildFriendsActivityFeed(params: {
  viewerUserId: string;
  users: UserProfile[];
  friendships: Array<{ userA: string; userB: string }>;
  livePresence: Record<string, LivePresenceRecord>;
  listeningHistory: ListeningHistoryEntry[];
  tracks: Track[];
  jamRooms: JamRoom[];
  nowMs?: number;
}): FriendActivityItem[] {
  const nowMs = params.nowMs ?? Date.now();
  const trackMap = new Map<string, Track>(params.tracks.map((t) => [t.id, t]));
  const items: FriendActivityItem[] = [];

  for (const target of params.users) {
    if (
      !canViewFriendActivity({
        viewerUserId: params.viewerUserId,
        targetUser: target,
        friendships: params.friendships,
      })
    ) {
      continue;
    }

    const presence = params.livePresence[target.id];
    const recentPlay = params.listeningHistory.find(
      (h) => h.userId === target.id && h.eventType !== 'skip'
    );

    const activeJam = params.jamRooms.find(
      (room) =>
        room.isActive &&
        (room.hostId === target.id || room.participants.some((p) => p.userId === target.id))
    );

    const presenceFresh =
      presence && Number.isFinite(Date.parse(presence.updatedAt))
        ? nowMs - Date.parse(presence.updatedAt) <= 10 * 60_000
        : false;

    const isListeningNow = Boolean(
      (presenceFresh && presence?.isPlaying && (presence.trackSnapshot || presence.trackId)) ||
        (activeJam && activeJam.playback.isPlaying && activeJam.playback.currentTrackId)
    );

    const resolvedTrack: Track | null =
      (presenceFresh && presence?.trackSnapshot) ||
      (presenceFresh && presence?.trackId ? trackMap.get(presence.trackId) ?? null : null) ||
      (activeJam?.activeTrack ?? null) ||
      (activeJam?.playback.currentTrackId
        ? trackMap.get(activeJam.playback.currentTrackId) ?? null
        : null) ||
      recentPlay?.trackSnapshot ||
      (recentPlay?.trackId ? trackMap.get(recentPlay.trackId) ?? null : null) ||
      (target.currentTrackId ? trackMap.get(target.currentTrackId) ?? null : null);

    const updatedAt =
      (presenceFresh && presence?.updatedAt) ||
      recentPlay?.playedAt ||
      activeJam?.createdAt ||
      target.createdAt;

    items.push({
      userId: target.id,
      username: target.username,
      displayName: target.displayName,
      avatarUrl: target.avatarUrl,
      avatarId: target.avatarId ?? null,
      isOnline: target.preferences.appearOnline ? Boolean(target.isOnline || presenceFresh) : false,
      isListeningNow,
      updatedAt,
      timeAgoLabel: formatActivityTimeAgo(updatedAt, isListeningNow, nowMs),
      track: resolvedTrack,
      jamRoom: activeJam
        ? {
            roomId: activeJam.id,
            roomCode: activeJam.roomCode,
            roomName: activeJam.name,
          }
        : null,
    });
  }

  return items.sort((a, b) => {
    if (a.isListeningNow !== b.isListeningNow) return a.isListeningNow ? -1 : 1;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}

// ---------------------------------------------------------------------------
// 2. COLLABORATIVE PLAYLISTS RBAC, CAPS & CONFLICT RECONCILIATION
// ---------------------------------------------------------------------------

export function isPlaylistOwner(playlist: Playlist, userId: string): boolean {
  return Boolean(userId && playlist.ownerId === userId);
}

/**
 * Strict personal-playlist access check:
 * Every playlist belongs exclusively to its owner; no cross-user visibility, editing, or collaboration.
 */
export function isStrictPlaylistOwner(playlist: Playlist, userId?: string | null): boolean {
  return Boolean(userId && playlist.ownerId === userId);
}

export function isPlaylistCollaborator(playlist: Playlist, userId: string): boolean {
  if (!userId) return false;
  if (playlist.ownerId === userId) return true;
  if (!playlist.isCollaborative) return false;
  return Boolean(playlist.collaborators?.some((c) => c.userId === userId));
}

export function canViewPlaylist(playlist: Playlist, userId?: string | null): boolean {
  if (playlist.isPublic) return true;
  if (!userId) return false;
  return isPlaylistOwner(playlist, userId) || isPlaylistCollaborator(playlist, userId);
}

export function canEditPlaylistTracks(playlist: Playlist, userId: string): boolean {
  if (!userId) return false;
  if (isPlaylistOwner(playlist, userId)) return true;
  return Boolean(playlist.isCollaborative && isPlaylistCollaborator(playlist, userId));
}

export function canManagePlaylistMetadata(playlist: Playlist, userId: string): boolean {
  // ONLY owner can rename, delete, change visibility/collaborative mode, or remove collaborators
  return isPlaylistOwner(playlist, userId);
}

export function addCollaboratorToPlaylist(
  playlist: Playlist,
  user: Pick<UserProfile, 'id' | 'username' | 'displayName' | 'avatarUrl' | 'avatarId'>
): { ok: true; added: boolean; collaborator: PlaylistCollaborator } | { ok: false; error: string } {
  if (!playlist.isCollaborative) {
    return { ok: false, error: 'Enable Collaborative mode on this playlist first.' };
  }
  const existingList = playlist.collaborators ?? [];
  if (playlist.ownerId === user.id) {
    const ownerEntry: PlaylistCollaborator = {
      userId: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      avatarId: user.avatarId ?? null,
      role: 'owner',
      joinedAt: playlist.createdAt,
    };
    return { ok: true, added: false, collaborator: ownerEntry };
  }
  const existing = existingList.find((c) => c.userId === user.id);
  if (existing) {
    return { ok: true, added: false, collaborator: existing };
  }
  const nonOwnerCount = existingList.filter((c) => c.userId !== playlist.ownerId).length;
  if (nonOwnerCount >= MAX_PLAYLIST_COLLABORATORS) {
    return {
      ok: false,
      error: `Collaborative playlists can have at most ${MAX_PLAYLIST_COLLABORATORS} collaborators.`,
    };
  }
  const collaborator: PlaylistCollaborator = {
    userId: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    avatarId: user.avatarId ?? null,
    role: 'collaborator',
    joinedAt: new Date().toISOString(),
  };
  playlist.collaborators = [...existingList, collaborator];
  playlist.revision = (playlist.revision ?? 1) + 1;
  playlist.updatedAt = new Date().toISOString();
  return { ok: true, added: true, collaborator };
}

export function applyPlaylistTracksMutation(params: {
  playlist: Playlist;
  actor: Pick<UserProfile, 'id' | 'displayName' | 'avatarUrl' | 'avatarId'>;
  nextTrackIds: string[];
  baseRevision?: number;
}): {
  ok: true;
  playlist: Playlist;
  conflictMerged: boolean;
} | { ok: false; status: number; error: string } {
  const { playlist, actor, baseRevision } = params;
  if (!canEditPlaylistTracks(playlist, actor.id)) {
    return { ok: false, status: 403, error: 'Only playlist collaborators can edit tracks.' };
  }

  const dedupedNext: string[] = [];
  const seen = new Set<string>();
  for (const rawId of params.nextTrackIds) {
    const tid = String(rawId || '').trim();
    if (!tid || seen.has(tid)) continue;
    seen.add(tid);
    dedupedNext.push(tid);
  }

  if (dedupedNext.length > MAX_PLAYLIST_TRACKS) {
    return {
      ok: false,
      status: 400,
      error: `Playlists can hold up to ${MAX_PLAYLIST_TRACKS} tracks.`,
    };
  }

  const currentRevision = playlist.revision ?? 1;
  let conflictMerged = false;
  let finalTrackIds = dedupedNext;

  // Graceful concurrent edit reconciliation: if another collaborator added tracks while
  // this client had a stale revision, preserve newly added remote tracks instead of dropping them.
  if (typeof baseRevision === 'number' && baseRevision < currentRevision) {
    conflictMerged = true;
    const merged = [...dedupedNext];
    const nextSet = new Set(dedupedNext);
    for (const existingId of playlist.trackIds) {
      const attr = playlist.trackAttribution?.[existingId];
      if (!nextSet.has(existingId) && attr && attr.addedByUserId !== actor.id) {
        if (merged.length < MAX_PLAYLIST_TRACKS) {
          merged.push(existingId);
          nextSet.add(existingId);
        }
      }
    }
    finalTrackIds = merged;
  }

  const existingAttr: Record<string, PlaylistTrackAttribution> = {
    ...(playlist.trackAttribution ?? {}),
  };
  const nowIso = new Date().toISOString();
  const nextAttr: Record<string, PlaylistTrackAttribution> = {};
  for (const tid of finalTrackIds) {
    if (existingAttr[tid]) {
      nextAttr[tid] = existingAttr[tid];
    } else {
      nextAttr[tid] = {
        trackId: tid,
        addedByUserId: actor.id,
        addedByName: actor.displayName,
        addedByAvatarUrl: actor.avatarUrl,
        addedByAvatarId: actor.avatarId ?? null,
        addedAt: nowIso,
      };
    }
  }

  playlist.trackIds = finalTrackIds;
  playlist.trackAttribution = nextAttr;
  playlist.revision = currentRevision + 1;
  playlist.updatedAt = nowIso;

  return { ok: true, playlist, conflictMerged };
}

// ---------------------------------------------------------------------------
// 3. SONG OF THE DAY (14-DAY NO-REPEAT, ZERO YOUTUBE SEARCH API)
// ---------------------------------------------------------------------------

export function getUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Picks one Song of the Day per user per UTC day:
 * 1. Returns cached pick for today if present.
 * 2. Excludes any song picked for this user in the last 14 days.
 * 3. Priority order:
 *    a) Most-played song among accepted friends (respecting privacy)
 *    b) User's own taste / listening history
 *    c) Trending Indian / catalog pool (ZERO YouTube Search API)
 */
export function pickSongOfTheDay(params: {
  userId: string;
  historyRecords: SongOfTheDayRecord[];
  friendPlayEntries: ListeningHistoryEntry[];
  userPlayEntries: ListeningHistoryEntry[];
  trendingPool: Track[];
  catalogTracks: Track[];
  now?: Date;
}): { record: SongOfTheDayRecord; fromCache: boolean } | null {
  const now = params.now ?? new Date();
  const todayKey = getUtcDateKey(now);
  const userRecords = params.historyRecords.filter((r) => r.userId === params.userId);

  const todayExisting = userRecords.find((r) => r.dateKey === todayKey);
  if (todayExisting && todayExisting.track) {
    return { record: todayExisting, fromCache: true };
  }

  const cutoffMs = now.getTime() - SONG_OF_THE_DAY_NO_REPEAT_DAYS * 24 * 60 * 60 * 1000;
  const recentExcludedIds = new Set<string>();
  const recentExcludedTitleKeys = new Set<string>();

  for (const r of userRecords) {
    const ts = Date.parse(`${r.dateKey}T00:00:00.000Z`);
    if (Number.isFinite(ts) && ts >= cutoffMs) {
      recentExcludedIds.add(r.trackId);
      if (r.track?.title && r.track?.artistName) {
        recentExcludedTitleKeys.add(
          `${r.track.title.toLowerCase().trim()}::${r.track.artistName.toLowerCase().trim()}`
        );
      }
    }
  }

  const trackById = new Map<string, Track>();
  for (const t of [...params.catalogTracks, ...params.trendingPool]) {
    if (isResolvableCatalogTrack(t) && !trackById.has(t.id)) {
      trackById.set(t.id, t);
    }
  }

  const isEligible = (track: Track | undefined | null): track is Track => {
    if (!track || !isResolvableCatalogTrack(track)) return false;
    if (recentExcludedIds.has(track.id)) return false;
    const key = `${track.title.toLowerCase().trim()}::${track.artistName.toLowerCase().trim()}`;
    if (recentExcludedTitleKeys.has(key)) return false;
    return true;
  };

  const pickMostPlayedFromHistory = (entries: ListeningHistoryEntry[]): Track | null => {
    const counts = new Map<string, { track: Track; count: number; lastMs: number }>();
    for (const e of entries) {
      if (e.skipped || e.eventType === 'skip') continue;
      const track = e.trackSnapshot || trackById.get(e.trackId);
      if (!isEligible(track)) continue;
      const key = `${track.title.toLowerCase().trim()}::${track.artistName.toLowerCase().trim()}`;
      const ts = Date.parse(e.playedAt) || 0;
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
        prev.lastMs = Math.max(prev.lastMs, ts);
        if (!isPlayableYouTubeTrack(prev.track) && isPlayableYouTubeTrack(track)) {
          prev.track = track;
        }
      } else {
        counts.set(key, { track, count: 1, lastMs: ts });
      }
    }
    const sorted = Array.from(counts.values()).sort(
      (a, b) => b.count - a.count || b.lastMs - a.lastMs
    );
    return sorted[0]?.track ?? null;
  };

  // Priority 1: Friends' most-played
  const friendPick = pickMostPlayedFromHistory(params.friendPlayEntries);
  if (friendPick) {
    return {
      fromCache: false,
      record: {
        userId: params.userId,
        dateKey: todayKey,
        trackId: friendPick.id,
        track: friendPick,
        source: 'friends',
        reason: 'Most played among your friends',
        createdAt: now.toISOString(),
      },
    };
  }

  // Priority 2: User's own taste / history
  const tastePick = pickMostPlayedFromHistory(params.userPlayEntries);
  if (tastePick) {
    return {
      fromCache: false,
      record: {
        userId: params.userId,
        dateKey: todayKey,
        trackId: tastePick.id,
        track: tastePick,
        source: 'taste',
        reason: 'Picked from your listening taste',
        createdAt: now.toISOString(),
      },
    };
  }

  // Priority 3: Trending / catalog pool (deterministic daily rotation so it stays fresh)
  const eligibleTrending = [...params.trendingPool, ...params.catalogTracks].filter(isEligible);
  if (eligibleTrending.length > 0) {
    const hash = crypto
      .createHash('sha256')
      .update(`${params.userId}:${todayKey}`)
      .digest()
      .readUInt32BE(0);
    const chosen = eligibleTrending[hash % eligibleTrending.length];
    return {
      fromCache: false,
      record: {
        userId: params.userId,
        dateKey: todayKey,
        trackId: chosen.id,
        track: chosen,
        source: 'trending',
        reason: 'Trending on AURIX today',
        createdAt: now.toISOString(),
      },
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// 4. FEEDBACK VALIDATION
// ---------------------------------------------------------------------------

export const feedbackInputSchema = z.object({
  category: z.enum(['bug', 'feature', 'playback', 'general']),
  message: z
    .string()
    .trim()
    .min(5, 'Please share at least 5 characters of feedback.')
    .max(1000, 'Feedback must be 1,000 characters or fewer.'),
  rating: z.number().int().min(1).max(5).nullable().optional(),
});

export function validateFeedbackPayload(raw: unknown):
  | {
      ok: true;
      data: {
        category: 'bug' | 'feature' | 'playback' | 'general';
        message: string;
        rating: number | null;
      };
    }
  | { ok: false; error: string } {
  const parsed = feedbackInputSchema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Please enter valid feedback.';
    return { ok: false, error: firstIssue };
  }
  const cleanMessage = sanitizePlainText(parsed.data.message);
  if (cleanMessage.length < 5) {
    return { ok: false, error: 'Please share at least 5 characters of feedback.' };
  }
  return {
    ok: true,
    data: {
      category: parsed.data.category,
      message: cleanMessage,
      rating: parsed.data.rating ?? null,
    },
  };
}

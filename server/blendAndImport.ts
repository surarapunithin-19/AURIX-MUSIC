import type {
  FriendBlend,
  ImportedPlaylistTrackItem,
  ListeningHistoryEntry,
  PlaylistImportUsageRecord,
  Track,
  UserProfile,
} from '../src/types/aurix.ts';
import { normalizeSongCacheKey } from '../src/utils/audioMatching.ts';
import { isPlayableYouTubeTrack } from '../src/utils/audioSync.ts';
import {
  cleanYouTubeSongTitle,
  isExcludedRegionText,
} from '../src/utils/industryTrending.ts';
import { isHistoryEntryCountedPlay } from '../src/utils/listeningStats.ts';
import { getUtcDateKey } from './socialAndCollab.ts';

export const MAX_PLAYLIST_IMPORT_TRACKS = 100;
export const MAX_DAILY_PLAYLIST_IMPORTS = 5;

export function normalizeFriendPairKey(userIdA: string, userIdB: string): {
  pairKey: string;
  userA: string;
  userB: string;
} {
  const [a, b] = [String(userIdA || '').trim(), String(userIdB || '').trim()].sort();
  return {
    pairKey: `${a}__${b}`,
    userA: a,
    userB: b,
  };
}

function normalizeArtistKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeSongKey(track: Track): string {
  return normalizeSongCacheKey(cleanYouTubeSongTitle(track.title) || track.title, track.artistName);
}

interface UserTasteAggregate {
  songCounts: Map<string, { track: Track; count: number; latestTs: number }>;
  artistScores: Map<string, { displayName: string; score: number }>;
  genres: Set<string>;
}

function buildUserTasteAggregate(params: {
  userId: string;
  history: ListeningHistoryEntry[];
  favouriteTrackIds: string[];
  preferredArtists?: string[];
  trackMap: Map<string, Track>;
}): UserTasteAggregate {
  const songCounts = new Map<string, { track: Track; count: number; latestTs: number }>();
  const artistScores = new Map<string, { displayName: string; score: number }>();
  const genres = new Set<string>();

  for (const entry of params.history) {
    if (entry.userId !== params.userId || !isHistoryEntryCountedPlay(entry)) continue;
    const track = entry.trackSnapshot || params.trackMap.get(entry.trackId);
    if (!track || !isPlayableYouTubeTrack(track)) continue;

    const sk = normalizeSongKey(track);
    const ts = Date.parse(entry.playedAt) || 0;
    const prevSong = songCounts.get(sk);
    if (prevSong) {
      prevSong.count += 1;
      if (ts > prevSong.latestTs) {
        prevSong.latestTs = ts;
        prevSong.track = track;
      }
    } else {
      songCounts.set(sk, { track, count: 1, latestTs: ts });
    }

    const ak = normalizeArtistKey(track.artistName);
    if (ak) {
      const prevArt = artistScores.get(ak);
      if (prevArt) {
        prevArt.score += 1;
      } else {
        artistScores.set(ak, { displayName: track.artistName, score: 1 });
      }
    }
    if (track.genre) genres.add(track.genre.toLowerCase().trim());
  }

  // Include explicit likes & preferred artists lightly when play history is sparse
  for (const tid of params.favouriteTrackIds ?? []) {
    const track = params.trackMap.get(tid);
    if (!track || !isPlayableYouTubeTrack(track)) continue;
    const sk = normalizeSongKey(track);
    if (!songCounts.has(sk)) {
      songCounts.set(sk, { track, count: 1, latestTs: 0 });
    }
    const ak = normalizeArtistKey(track.artistName);
    if (ak) {
      const prevArt = artistScores.get(ak);
      if (prevArt) prevArt.score += 0.75;
      else artistScores.set(ak, { displayName: track.artistName, score: 0.75 });
    }
    if (track.genre) genres.add(track.genre.toLowerCase().trim());
  }

  for (const artName of params.preferredArtists ?? []) {
    const ak = normalizeArtistKey(artName);
    if (!ak) continue;
    if (!artistScores.has(ak)) {
      artistScores.set(ak, { displayName: artName.trim(), score: 0.5 });
    }
  }

  return { songCounts, artistScores, genres };
}

/**
 * Computes a daily Friend Blend from two accepted friends' aggregate tastes
 * plus a few interleaved suggestions from the catalog.
 * Privacy guarantee: returns ONLY aggregate match score, shared artist names, and
 * blended tracks — NEVER returns either friend's individual play counts or timestamps.
 */
export function computeFriendBlend(params: {
  viewer: UserProfile;
  friend: UserProfile;
  history: ListeningHistoryEntry[];
  viewerFavourites: string[];
  friendFavourites: string[];
  catalogTracks: Track[];
  nowMs?: number;
}): {
  pairKey: string;
  userA: string;
  userB: string;
  dateKey: string;
  matchPercent: number;
  sharedArtists: string[];
  tracks: Track[];
  updatedAt: string;
} {
  const nowMs = params.nowMs ?? Date.now();
  const dateKey = getUtcDateKey(new Date(nowMs));
  const { pairKey, userA, userB } = normalizeFriendPairKey(params.viewer.id, params.friend.id);

  const trackMap = new Map<string, Track>();
  for (const t of params.catalogTracks) {
    if (isPlayableYouTubeTrack(t)) {
      trackMap.set(t.id, t);
    }
  }

  const aggViewer = buildUserTasteAggregate({
    userId: params.viewer.id,
    history: params.history,
    favouriteTrackIds: params.viewerFavourites,
    preferredArtists: params.viewer.preferredArtists,
    trackMap,
  });
  const aggFriend = buildUserTasteAggregate({
    userId: params.friend.id,
    history: params.history,
    favouriteTrackIds: params.friendFavourites,
    preferredArtists: params.friend.preferredArtists,
    trackMap,
  });

  // Shared songs (played or liked by both)
  const sharedSongEntries: Array<{ track: Track; combinedCount: number }> = [];
  for (const [songKey, vData] of aggViewer.songCounts.entries()) {
    const fData = aggFriend.songCounts.get(songKey);
    if (fData) {
      sharedSongEntries.push({
        track: vData.track,
        combinedCount: vData.count + fData.count,
      });
    }
  }
  sharedSongEntries.sort((a, b) => b.combinedCount - a.combinedCount);

  // Shared artists & top 3 shared artists
  const sharedArtistsRanked: Array<{ name: string; score: number }> = [];
  for (const [ak, vArt] of aggViewer.artistScores.entries()) {
    const fArt = aggFriend.artistScores.get(ak);
    if (fArt) {
      sharedArtistsRanked.push({
        name: vArt.displayName,
        score: Math.min(vArt.score, fArt.score) * 2 + vArt.score + fArt.score,
      });
    }
  }
  sharedArtistsRanked.sort((a, b) => b.score - a.score);
  const sharedArtists = sharedArtistsRanked.slice(0, 3).map((a) => a.name);

  // Taste Match percentage calculation (Jaccard + shared artist & genre resonance, bounded 18..98)
  const viewerArtistKeys = new Set(aggViewer.artistScores.keys());
  const friendArtistKeys = new Set(aggFriend.artistScores.keys());
  const artistUnion = new Set([...viewerArtistKeys, ...friendArtistKeys]);
  const artistRatio =
    artistUnion.size > 0 ? sharedArtistsRanked.length / artistUnion.size : 0;

  const songUnionCount = new Set([
    ...aggViewer.songCounts.keys(),
    ...aggFriend.songCounts.keys(),
  ]).size;
  const songRatio = songUnionCount > 0 ? sharedSongEntries.length / songUnionCount : 0;

  const sharedGenres = Array.from(aggViewer.genres).filter((g) => aggFriend.genres.has(g)).length;
  const genreUnion = new Set([...aggViewer.genres, ...aggFriend.genres]).size;
  const genreRatio = genreUnion > 0 ? sharedGenres / genreUnion : 0;

  let matchPercent: number;
  if (artistUnion.size === 0 && songUnionCount === 0 && genreUnion === 0) {
    matchPercent = 58;
  } else {
    const weighted = songRatio * 44 + artistRatio * 42 + genreRatio * 24;
    matchPercent = Math.round(Math.max(24, Math.min(98, 28 + weighted)));
  }

  // Build alternating playlist: shared tracks, viewer top, friend top, + interleaved catalog suggestions
  const selected: Track[] = [];
  const seenKeys = new Set<string>();
  const pushUnique = (track?: Track | null) => {
    if (!track || !isPlayableYouTubeTrack(track)) return;
    if (isExcludedRegionText(`${track.title} ${track.artistName} ${track.albumTitle}`)) return;
    const sk = normalizeSongKey(track);
    if (seenKeys.has(sk)) return;
    seenKeys.add(sk);
    selected.push(track);
  };

  for (const s of sharedSongEntries.slice(0, 6)) {
    pushUnique(s.track);
  }

  const viewerTop = Array.from(aggViewer.songCounts.values())
    .sort((a, b) => b.count - a.count || b.latestTs - a.latestTs)
    .map((x) => x.track);
  const friendTop = Array.from(aggFriend.songCounts.values())
    .sort((a, b) => b.count - a.count || b.latestTs - a.latestTs)
    .map((x) => x.track);

  // Interleave viewer & friend favorites
  const maxPairs = Math.max(viewerTop.length, friendTop.length);
  for (let i = 0; i < maxPairs && selected.length < 15; i += 1) {
    if (i < viewerTop.length) pushUnique(viewerTop[i]);
    if (selected.length < 15 && i < friendTop.length) pushUnique(friendTop[i]);
  }

  // Deterministic daily seed from pairKey + dateKey so suggestions refresh daily
  const sharedArtistSet = new Set(sharedArtistsRanked.map((a) => normalizeArtistKey(a.name)));
  const combinedGenres = new Set([...aggViewer.genres, ...aggFriend.genres]);
  const seedHash = Array.from(`${pairKey}:${dateKey}`).reduce(
    (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 997,
    7
  );

  const catalogSuggestions = params.catalogTracks
    .filter((t) => isPlayableYouTubeTrack(t) && !seenKeys.has(normalizeSongKey(t)))
    .map((t, idx) => {
      const ak = normalizeArtistKey(t.artistName);
      let score = 0;
      if (sharedArtistSet.has(ak)) score += 30;
      else if (aggViewer.artistScores.has(ak) || aggFriend.artistScores.has(ak)) score += 18;
      if (t.genre && combinedGenres.has(t.genre.toLowerCase().trim())) score += 10;
      if (t.isTrending) score += 6;
      const dailyJitter = ((seedHash + idx * 17) % 13) * 0.4;
      return { track: t, score: score + dailyJitter };
    })
    .sort((a, b) => b.score - a.score);

  // Interleave 4 suggestions between main picks for discovery
  const suggestionPick = catalogSuggestions.slice(0, 6).map((s) => s.track);
  for (let i = 0; i < suggestionPick.length && selected.length < 20; i += 1) {
    const insertAt = Math.min(selected.length, 3 + i * 3);
    const candidate = suggestionPick[i];
    const sk = normalizeSongKey(candidate);
    if (!seenKeys.has(sk)) {
      seenKeys.add(sk);
      selected.splice(insertAt, 0, candidate);
    }
  }

  // Backfill up to 16 tracks from trending/approved catalog if users had sparse history
  for (const item of catalogSuggestions) {
    if (selected.length >= 16) break;
    pushUnique(item.track);
  }

  return {
    pairKey,
    userA,
    userB,
    dateKey,
    matchPercent,
    sharedArtists,
    tracks: selected.slice(0, 20),
    updatedAt: new Date(nowMs).toISOString(),
  };
}

export function formatFriendBlendForViewer(params: {
  blend: {
    pairKey: string;
    dateKey: string;
    matchPercent: number;
    sharedArtists: string[];
    tracks: Track[];
    updatedAt: string;
  };
  friend: UserProfile;
}): FriendBlend {
  return {
    pairKey: params.blend.pairKey,
    friendId: params.friend.id,
    friendName: params.friend.displayName,
    friendUsername: params.friend.username,
    friendAvatarUrl: params.friend.avatarUrl,
    dateKey: params.blend.dateKey,
    matchPercent: params.blend.matchPercent,
    sharedArtists: params.blend.sharedArtists,
    tracks: params.blend.tracks,
    updatedAt: params.blend.updatedAt,
  };
}

/**
 * Validates and extracts a YouTube / YouTube Music playlist ID (`list=...`) from a pasted URL.
 * Rejects non-YouTube domains, personal Mix (`RD...`) auto-radio lists, or malformed IDs.
 */
export function parseYouTubePlaylistUrl(rawUrl: string):
  | { ok: true; playlistId: string; normalizedUrl: string }
  | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: 'Paste a valid YouTube or YouTube Music playlist link.' };
  }

  let parsed: URL;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Invalid link format. Paste a full YouTube playlist URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Playlist link must use http or https.' };
  }

  const host = parsed.hostname.toLowerCase();
  const allowedHosts = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
  ]);
  if (!allowedHosts.has(host)) {
    return {
      ok: false,
      error: 'Only YouTube and YouTube Music playlist links are supported.',
    };
  }

  const listId = (parsed.searchParams.get('list') || '').trim();
  if (!listId || !/^[a-zA-Z0-9_-]{10,64}$/.test(listId)) {
    return {
      ok: false,
      error: 'No valid playlist ID (?list=...) was found in this YouTube link.',
    };
  }

  if (listId.startsWith('RD')) {
    return {
      ok: false,
      error: 'YouTube auto-generated Mix queues cannot be imported. Paste a saved or public playlist link.',
    };
  }

  return {
    ok: true,
    playlistId: listId,
    normalizedUrl: `https://music.youtube.com/playlist?list=${listId}`,
  };
}

export function getRemainingDailyImports(params: {
  usageRecords: PlaylistImportUsageRecord[];
  userId: string;
  dateKey?: string;
  limit?: number;
}): { countToday: number; remaining: number; allowed: boolean } {
  const limit = params.limit ?? MAX_DAILY_PLAYLIST_IMPORTS;
  const dateKey = params.dateKey ?? getUtcDateKey();
  const row = params.usageRecords.find(
    (r) => r.userId === params.userId && r.dateKey === dateKey
  );
  const countToday = row ? Math.max(0, Math.floor(row.count)) : 0;
  const remaining = Math.max(0, limit - countToday);
  return {
    countToday,
    remaining,
    allowed: countToday < limit,
  };
}

export function matchImportedPlaylistItems(params: {
  items: Array<{
    videoId: string;
    title: string;
    artistName: string;
    albumTitle?: string;
    durationSeconds?: number;
    coverUrl?: string;
    embeddable?: boolean;
    track: Track | null;
  }>;
  catalogTracks: Track[];
  getCachedVideoMatch?: (title: string, artist: string) => Track | null;
}): {
  items: ImportedPlaylistTrackItem[];
  tracks: Track[];
} {
  const catalogByVideoId = new Map<string, Track>();
  const catalogByKey = new Map<string, Track>();
  for (const t of params.catalogTracks) {
    if (!isPlayableYouTubeTrack(t)) continue;
    if (t.youtubeVideoId) catalogByVideoId.set(t.youtubeVideoId, t);
    catalogByKey.set(normalizeSongKey(t), t);
  }

  const outItems: ImportedPlaylistTrackItem[] = [];
  const tracks: Track[] = [];
  const seenVideoIds = new Set<string>();

  for (let i = 0; i < params.items.length && outItems.length < MAX_PLAYLIST_IMPORT_TRACKS; i += 1) {
    const raw = params.items[i];
    if (!raw.videoId || seenVideoIds.has(raw.videoId)) continue;
    seenVideoIds.add(raw.videoId);

    const byVideoId = catalogByVideoId.get(raw.videoId);
    const byCachedTitleArtist = params.getCachedVideoMatch?.(raw.title, raw.artistName) ?? null;
    const byCatalogTitleArtist =
      catalogByKey.get(
        normalizeSongCacheKey(cleanYouTubeSongTitle(raw.title) || raw.title, raw.artistName)
      ) ?? null;

    if (byVideoId) {
      outItems.push({
        index: outItems.length,
        videoId: raw.videoId,
        title: byVideoId.title,
        artistName: byVideoId.artistName,
        albumTitle: byVideoId.albumTitle,
        durationSeconds: byVideoId.durationSeconds,
        coverUrl: byVideoId.coverUrl,
        matchedSource: 'catalog',
        playable: true,
        track: byVideoId,
      });
      tracks.push(byVideoId);
      continue;
    }

    const cachedTrack =
      (byCachedTitleArtist && isPlayableYouTubeTrack(byCachedTitleArtist)
        ? byCachedTitleArtist
        : null) ||
      (byCatalogTitleArtist && isPlayableYouTubeTrack(byCatalogTitleArtist)
        ? byCatalogTitleArtist
        : null);

    if (cachedTrack) {
      const sourceKind = byCachedTitleArtist ? 'cache' : 'catalog';
      outItems.push({
        index: outItems.length,
        videoId: cachedTrack.youtubeVideoId || raw.videoId,
        title: cachedTrack.title,
        artistName: cachedTrack.artistName,
        albumTitle: cachedTrack.albumTitle,
        durationSeconds: cachedTrack.durationSeconds,
        coverUrl: cachedTrack.coverUrl,
        matchedSource: sourceKind,
        playable: true,
        track: cachedTrack,
      });
      tracks.push(cachedTrack);
      continue;
    }

    if (raw.track && isPlayableYouTubeTrack(raw.track)) {
      outItems.push({
        index: outItems.length,
        videoId: raw.videoId,
        title: raw.track.title,
        artistName: raw.track.artistName,
        albumTitle: raw.track.albumTitle,
        durationSeconds: raw.track.durationSeconds,
        coverUrl: raw.track.coverUrl,
        matchedSource: 'youtube_playlist',
        playable: true,
        track: raw.track,
      });
      tracks.push(raw.track);
      continue;
    }

    outItems.push({
      index: outItems.length,
      videoId: raw.videoId,
      title: raw.title,
      artistName: raw.artistName,
      albumTitle: raw.albumTitle || 'YouTube Playlist',
      durationSeconds: raw.durationSeconds || 0,
      coverUrl: raw.coverUrl || `https://i.ytimg.com/vi/${raw.videoId}/hqdefault.jpg`,
      matchedSource: 'youtube_playlist',
      playable: false,
      track: null,
      reason: raw.embeddable === false ? 'Video disabled for embedded playback' : 'Unavailable or too short',
    });
  }

  return { items: outItems, tracks };
}

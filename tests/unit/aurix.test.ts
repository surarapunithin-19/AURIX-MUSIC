import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  computeExpectedJamPosition,
  computeFallbackRecommendations,
  formatCreativeCommonsLicense,
  formatDuration,
  getActiveLyricIndex,
  getNextQueueIndex,
  isFullLengthAudioTrack,
  isPlayableYouTubeTrack,
  isValidYouTubeVideoId,
  parseLrcLyrics,
  rankTrackSearchMatches,
  reorderList,
  shouldCorrectJamDrift,
} from '../../src/utils/audioSync';
import { mergeAndDedupeGlobalSearch } from '../../src/utils/searchMerge';
import {
  mapYouTubeVideoToTrack,
  parseIso8601Duration,
  parseYouTubeTitleAndArtist,
} from '../../src/utils/youtubeParsing';
import {
  resolveSingleTrackYouTubeVideo,
  sanitizeYouTubeErrorMessage,
} from '../../server/youtube';
import {
  DAILY_SEARCH_SOFT_LIMIT,
  getYouTubeQuotaDateKey,
  normalizeSearchCacheKey,
  PLAYLIST_ITEMS_LIST_COST,
  QUOTA_LIMITED_USER_MESSAGE,
  SEARCH_CACHE_TTL_MS,
  SEARCH_LIST_COST,
  SharedSearchQueryCache,
  VIDEOS_LIST_COST,
  YouTubeQuotaManager,
} from '../../server/youtubeQuota';
import {
  evaluateAdminClaim,
  hashSessionToken,
  resolveServerMode,
  resolveSessionSecret,
  resolveSubdirWithFallback,
  signSessionToken,
  verifySessionTokenSignature,
} from '../../server/security';
import { toStableUuid } from '../../server/supabaseSync';
import { resolveApiUrl, resolveJamWebSocketUrl } from '../../src/utils/endpoints';
import { buildSearchSuggestions } from '../../src/utils/searchSuggestions';
import {
  contrastWithWhite,
  ensureVibrantReadableColor,
  extractVibrantColorFromPixels,
  pickFallbackVibrantColor,
  rgbToHsl,
} from '../../src/utils/artworkColor';
import {
  computeSleepTimerFadeFactor,
  formatSleepCountdown,
  getJamSkipThreshold,
  hasReachedSkipMajority,
  isAllowedJamReaction,
} from '../../src/utils/playerHelpers';
import {
  clearLyricsCacheForTest,
  lookupTrackLyrics,
} from '../../server/lyrics';
import {
  generateAiPlaylistFromPrompt,
  parseGeneratedPlaylistJson,
} from '../../server/aiPlaylist';
import http from 'node:http';
import express from 'express';
import {
  advanceJamRoomTrack,
  processJamReaction,
  processJamSkipVote,
} from '../../server/jamSocket';
import {
  evaluatePasswordStrength,
  sanitizePlainText,
  validateDisplayName,
  validateEmail,
  validatePassword,
  validateRegistrationInput,
  validateUsername,
} from '../../src/utils/authValidation';
import {
  AuthRateLimiter,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  hashPasswordBcrypt,
  SESSION_SLIDING_REFRESH_MS,
  SESSION_TTL_MS,
  SignupQuotaLimiter,
  verifyPasswordHash,
} from '../../server/authSecurity';
import { createAuthManager, registerAuthRoutes } from '../../server/authRoutes';
import {
  aurixDb,
  createEmptyDatabase,
  evaluatePersistenceStatus,
  sanitizePersistedCatalog,
} from '../../server/store';
import {
  clearEmbeddedSessionToken,
  isRunningInIframe,
  loadEmbeddedSessionToken,
  resolveFetchCredentials,
  saveEmbeddedSessionToken,
  shouldClearSessionOnStatus,
  type StorageLike,
} from '../../src/utils/embeddedSession';
import {
  buildTasteProfile,
  dedupeRecentHistory,
  isEarlySkip,
  isQualifiedPlay,
  recencyWeight,
  selectMadeForYouTracks,
} from '../../src/utils/tasteEngine';
import {
  classifyYouTubeAudioCandidate,
  isExcludedAudioTitle,
  rankAndFilterAudioFirstTracks,
  scoreDurationMatch,
  selectBestYouTubeAudioCandidate,
} from '../../src/utils/audioMatching';
import {
  buildBalancedAllIndustriesTop20,
  classifyTrackIndustry,
  cleanYouTubeSongTitle,
  extractRealArtistName,
  isExcludedTrendingCandidate,
  matchesNotInterested,
} from '../../src/utils/industryTrending';
import {
  clearIndustryTrendingCacheForTest,
  fetchIndustryTrendingFeed,
  INDUSTRY_CACHE_TTL_MS,
} from '../../server/industryTrending';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  BUILT_IN_AVATARS,
  BUILT_IN_AVATAR_GROUPS,
  formatBuiltInAvatarUrl,
  getUserInitials,
  isValidBuiltInAvatarId,
} from '../../src/data/builtInAvatars';
import {
  computeAvatarCropRect,
  validateAvatarFileClient,
} from '../../src/utils/avatarCrop';
import {
  AvatarUploadRateLimiter,
  detectImageMagicBytes,
  processUploadedAvatarBuffer,
  resolveLocalAvatarFilePath,
} from '../../server/avatarService';
import type { Album, Artist, FilmIndustry, JamRoom, ListeningHistoryEntry, Track } from '../../src/types/aurix';

test('formatDuration formats valid and invalid seconds consistently', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(214.9), '3:34');
  assert.equal(formatDuration(-4), '0:00');
});

test('computeExpectedJamPosition accounts for elapsed time when playing and freezes when paused', () => {
  const playingPos = computeExpectedJamPosition(
    {
      currentTrackId: 't1',
      isPlaying: true,
      positionSeconds: 10,
      startedAtMs: 10000,
      serverTimeMs: 10000,
    },
    15500,
    0,
    180
  );
  assert.equal(playingPos, 15.5);

  const pausedPos = computeExpectedJamPosition(
    {
      currentTrackId: 't1',
      isPlaying: false,
      positionSeconds: 42,
      startedAtMs: 10000,
      serverTimeMs: 10000,
    },
    25000,
    0,
    180
  );
  assert.equal(pausedPos, 42);
});

test('shouldCorrectJamDrift only triggers when drift exceeds threshold', () => {
  assert.equal(shouldCorrectJamDrift(12.2, 12.6, 0.8), false);
  assert.equal(shouldCorrectJamDrift(12.2, 13.5, 0.8), true);
});

test('parseLrcLyrics parses synced timestamps and getActiveLyricIndex resolves current line', () => {
  const lrc = `
[00:02.50] Silence settles across the glass
[00:08.00] Silver echoes trace the shoreline
[00:15.25] Stillness holds the night in place
`;
  const parsed = parseLrcLyrics(lrc);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].timeSeconds, 2.5);
  assert.equal(getActiveLyricIndex(parsed, 1.0), -1);
  assert.equal(getActiveLyricIndex(parsed, 4.0), 0);
  assert.equal(getActiveLyricIndex(parsed, 10.2), 1);
  assert.equal(getActiveLyricIndex(parsed, 30.0), 2);
});

test('reorderList moves items cleanly without mutation', () => {
  const input = ['a', 'b', 'c', 'd'];
  const moved = reorderList(input, 3, 1);
  assert.deepEqual(moved, ['a', 'd', 'b', 'c']);
  assert.deepEqual(input, ['a', 'b', 'c', 'd']);
});

test('getNextQueueIndex respects repeat-one, repeat-all, off, and shuffle', () => {
  assert.equal(getNextQueueIndex(1, 3, 'one', false), 1);
  assert.equal(getNextQueueIndex(2, 3, 'all', false), 0);
  assert.equal(getNextQueueIndex(2, 3, 'off', false), -1);
  assert.equal(getNextQueueIndex(0, 3, 'off', true, () => 0.0), 1);
});

test('computeFallbackRecommendations returns only approved catalog tracks and ranks matching moods', () => {
  const catalog: Track[] = [
    {
      id: 'trk-1',
      albumId: 'alb-1',
      albumTitle: 'Evening Raga',
      artistId: 'art-1',
      artistName: 'A.R. Rahman',
      title: 'Midnight Glass',
      durationSeconds: 180,
      source: 'youtube',
      youtubeVideoId: 'trk1Vid0001',
      audioUrl: 'youtube:trk1Vid0001',
      coverUrl: 'https://i.ytimg.com/vi/trk1Vid0001/hqdefault.jpg',
      genre: 'Modern Classical',
      moods: ['calm evening', 'focus', 'relaxing'],
      region: 'Global',
      playCount: 4000,
      approvalStatus: 'approved',
      rights: { licenseType: 'YouTube Official', rightsHolder: 'A.R. Rahman', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
    {
      id: 'trk-2',
      albumId: 'alb-2',
      albumTitle: 'Kinetic',
      artistId: 'art-2',
      artistName: 'Vespera',
      title: 'Pulse Runner',
      durationSeconds: 190,
      source: 'youtube',
      youtubeVideoId: 'trk2Vid0002',
      audioUrl: 'youtube:trk2Vid0002',
      coverUrl: 'https://i.ytimg.com/vi/trk2Vid0002/hqdefault.jpg',
      genre: 'Minimal Electronic',
      moods: ['workout', 'party'],
      region: 'Europe',
      playCount: 6000,
      approvalStatus: 'approved',
      rights: { licenseType: 'YouTube Official', rightsHolder: 'Vespera', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
    {
      id: 'trk-pending',
      albumId: 'alb-2',
      albumTitle: 'Pending',
      artistId: 'art-2',
      artistName: 'Vespera',
      title: 'Unapproved Track',
      durationSeconds: 150,
      source: 'youtube',
      youtubeVideoId: 'trk3Vid0003',
      audioUrl: 'youtube:trk3Vid0003',
      coverUrl: 'https://i.ytimg.com/vi/trk3Vid0003/hqdefault.jpg',
      genre: 'Ambient',
      moods: ['relaxing'],
      region: 'Global',
      playCount: 9999,
      approvalStatus: 'pending',
      rights: { licenseType: 'Pending', rightsHolder: 'Unknown', territories: [], verified: false },
      createdAt: '2026-01-01',
    },
  ];

  const results = computeFallbackRecommendations({
    catalog,
    mood: 'calm evening',
    query: 'peaceful focus',
    limit: 5,
  });

  assert.equal(results.length, 2);
  assert.equal(results[0].track.id, 'trk-1');
  assert.ok(results.every((r) => r.track.approvalStatus === 'approved'));
});

test('formatCreativeCommonsLicense formats CC URLs and CC0 cleanly', () => {
  assert.equal(
    formatCreativeCommonsLicense('https://creativecommons.org/licenses/by-nc-sa/3.0/'),
    'CC BY-NC-SA 3.0'
  );
  assert.equal(
    formatCreativeCommonsLicense('https://creativecommons.org/publicdomain/zero/1.0/'),
    'CC0 Public Domain'
  );
  assert.equal(formatCreativeCommonsLicense(undefined), 'Creative Commons');
});

test('isFullLengthAudioTrack blocks 30-second and iTunes previews while allowing full-length tracks', () => {
  assert.equal(
    isFullLengthAudioTrack({
      audioUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/preview.m4a',
      durationSeconds: 30,
      isExternal: true,
      externalSource: 'iTunes Authorized Preview',
    }),
    false
  );
  assert.equal(
    isFullLengthAudioTrack({
      audioUrl: '',
      youtubeVideoId: 'short123456',
      source: 'youtube',
      durationSeconds: 28,
      isExternal: true,
      externalSource: 'YouTube Music',
    }),
    false
  );
  assert.equal(
    isFullLengthAudioTrack({
      audioUrl: '',
      youtubeVideoId: 'dQw4w9WgXcQ',
      source: 'youtube',
      durationSeconds: 214,
      isExternal: true,
      externalSource: 'YouTube Music (Official IFrame)',
    }),
    true
  );
  assert.equal(
    isFullLengthAudioTrack({
      audioUrl: '/audio/nocturne-in-glass.mp3',
      durationSeconds: 180,
      isExternal: false,
    }),
    false
  );
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('bad'), false);
  assert.equal(
    isPlayableYouTubeTrack({
      youtubeVideoId: 'dQw4w9WgXcQ',
      durationSeconds: 214,
      audioUrl: 'youtube:dQw4w9WgXcQ',
    }),
    true
  );
});

test('sanitizeYouTubeErrorMessage redacts API keys while preserving real YouTube error details', () => {
  const raw =
    'Request to https://www.googleapis.com/youtube/v3/search?key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456 failed: Permission denied on the service.';
  const sanitized = sanitizeYouTubeErrorMessage(raw);
  assert.ok(!sanitized.includes('AIzaSy'));
  assert.ok(sanitized.includes('key=[REDACTED]'));
  assert.ok(sanitized.includes('Permission denied on the service.'));
});

test('rankTrackSearchMatches ranks exact title above prefix and artist/genre matches', () => {
  const sample: Track[] = [
    {
      id: 't-genre',
      albumId: 'a1',
      albumTitle: 'Study Tape',
      artistId: 'ar1',
      artistName: 'Kaito Sorel',
      title: 'Quiet Rain',
      durationSeconds: 180,
      audioUrl: '/audio/a.mp3',
      coverUrl: '/c.jpg',
      genre: 'Ambient',
      moods: ['nocturne'],
      region: 'Global',
      playCount: 9000,
      approvalStatus: 'approved',
      rights: { licenseType: 'CC', rightsHolder: 'AURIX', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
    {
      id: 't-prefix',
      albumId: 'a2',
      albumTitle: 'Glass Works',
      artistId: 'ar2',
      artistName: 'Nora Vale',
      title: 'Nocturne in Glass',
      durationSeconds: 200,
      audioUrl: '/audio/b.mp3',
      coverUrl: '/c.jpg',
      genre: 'Piano',
      moods: ['calm'],
      region: 'Global',
      playCount: 3000,
      approvalStatus: 'approved',
      rights: { licenseType: 'CC', rightsHolder: 'AURIX', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
    {
      id: 't-exact',
      albumId: 'a3',
      albumTitle: 'Monolith',
      artistId: 'ar3',
      artistName: 'Sora',
      title: 'Nocturne',
      durationSeconds: 210,
      audioUrl: '/audio/c.mp3',
      coverUrl: '/c.jpg',
      genre: 'Electronic',
      moods: ['night'],
      region: 'Global',
      playCount: 1500,
      approvalStatus: 'approved',
      rights: { licenseType: 'CC', rightsHolder: 'AURIX', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
  ];

  const ranked = rankTrackSearchMatches(sample, 'nocturne');
  assert.deepEqual(
    ranked.map((t) => t.id),
    ['t-exact', 't-prefix', 't-genre']
  );
});

test('mergeAndDedupeGlobalSearch merges YouTube, Supabase, and local catalogs with case-insensitive partial matching and strict deduplication', () => {
  const baseTrack: Track = {
    id: 'yt-abc12345678',
    externalId: 'youtube:abc12345678',
    source: 'youtube',
    youtubeVideoId: 'abc12345678',
    albumId: 'yt-alb-88',
    albumTitle: 'Monsoon Echoes',
    artistId: 'yt-art-44',
    artistName: 'A.R. Rahman',
    title: 'Midnight Sitar Raga',
    durationSeconds: 234,
    audioUrl: 'youtube:abc12345678',
    coverUrl: 'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
    genre: 'Indian Classical',
    moods: ['sitar', 'calm'],
    region: 'India',
    playCount: 4200,
    approvalStatus: 'approved',
    isExternal: true,
    rights: { licenseType: 'YouTube Official Stream', rightsHolder: 'A.R. Rahman', territories: ['IN', 'WORLDWIDE'], verified: true },
    createdAt: '2025-08-01',
  };

  // Duplicate coming from Supabase with a different local id but same externalId
  const supabaseDuplicate: Track = {
    ...baseTrack,
    id: 'sb-row-99',
    playCount: 4100,
  };

  // Duplicate by normalized title + artist name
  const titleArtistDup: Track = {
    ...baseTrack,
    id: 'local-raga-1',
    externalId: undefined,
    source: 'aurix',
    youtubeVideoId: undefined,
    audioUrl: '/audio/nocturne-in-glass.wav',
    isExternal: false,
    title: 'midnight sitar raga!',
    artistName: 'A R RAHMAN',
    playCount: 2500,
  };

  // Short 29-second external clip that must be filtered out
  const shortPreview: Track = {
    ...baseTrack,
    id: 'yt-short',
    externalId: 'youtube:short123456',
    youtubeVideoId: 'short123456',
    title: 'Sitar Snippet',
    durationSeconds: 29,
  };

  const localArtist: Artist = {
    id: 'art-ar-rahman',
    name: 'A.R. Rahman',
    slug: 'ar-rahman',
    avatarUrl: '/cover.jpg',
    bio: 'Indian composer',
    verified: true,
    region: 'India',
    genres: ['Indian Classical'],
    followerCount: 15000,
    monthlyListeners: 52000,
  };

  const youtubeArtistDup: Artist = {
    ...localArtist,
    id: 'yt-art-44',
    name: 'a r rahman',
    followerCount: 900,
  };

  const localAlbum: Album = {
    id: 'alb-monsoon',
    artistId: 'art-ar-rahman',
    artistName: 'A.R. Rahman',
    title: 'Monsoon Echoes',
    coverUrl: '/cover.jpg',
    releaseYear: 2025,
    releaseType: 'album',
    genre: 'Indian Classical',
  };

  const youtubeAlbumDup: Album = {
    ...localAlbum,
    id: 'yt-alb-88',
    title: 'MONSOON ECHOES',
  };

  // Case-insensitive partial query "sItAr"
  const partialSongResult = mergeAndDedupeGlobalSearch({
    query: 'sItAr',
    localTracks: [titleArtistDup],
    supabaseTracks: [supabaseDuplicate],
    youtubeTracks: [baseTrack, shortPreview],
    localArtists: [localArtist],
    youtubeArtists: [youtubeArtistDup],
    localAlbums: [localAlbum],
    youtubeAlbums: [youtubeAlbumDup],
  });

  assert.equal(partialSongResult.songs.length, 1);
  assert.equal(partialSongResult.songs[0].title, 'Midnight Sitar Raga');

  // Punctuation-insensitive partial query matching artist ("a r rahm")
  const partialArtistResult = mergeAndDedupeGlobalSearch({
    query: 'a r rahm',
    localTracks: [titleArtistDup],
    supabaseTracks: [supabaseDuplicate],
    youtubeTracks: [baseTrack],
    localArtists: [localArtist],
    youtubeArtists: [youtubeArtistDup],
    localAlbums: [localAlbum],
    youtubeAlbums: [youtubeAlbumDup],
  });
  assert.equal(partialArtistResult.artists.length, 1);
  assert.equal(partialArtistResult.artists[0].name, 'A.R. Rahman');
  assert.equal(partialArtistResult.albums.length, 1);

  // Non-matching query returns strictly empty arrays when YouTube returns nothing
  const emptyResult = mergeAndDedupeGlobalSearch({
    query: 'zzzznonexistent999',
    localTracks: [titleArtistDup],
    supabaseTracks: [supabaseDuplicate],
    youtubeTracks: [],
    localArtists: [localArtist],
    youtubeArtists: [],
    localAlbums: [localAlbum],
    youtubeAlbums: [],
  });
  assert.deepEqual(emptyResult, { songs: [], artists: [], albums: [] });
});

test('parseIso8601Duration parses YouTube durations cleanly and mapYouTubeVideoToTrack enforces full-length embeddable tracks', () => {
  assert.equal(parseIso8601Duration('PT4M18S'), 258);
  assert.equal(parseIso8601Duration('PT1H2M5S'), 3725);
  assert.equal(parseIso8601Duration('PT35S'), 35);
  assert.equal(parseIso8601Duration('invalid'), 0);

  const parsed = parseYouTubeTitleAndArtist(
    'Anirudh Ravichander - Hukum (Official Lyric Video) | Jailer',
    'Sun Pictures'
  );
  assert.equal(parsed.artistName, 'Anirudh Ravichander');
  assert.equal(parsed.title, 'Hukum');

  const mapped = mapYouTubeVideoToTrack(
    {
      id: 'dQw4w9WgXcQ',
      title: 'Anirudh Ravichander - Hukum (Official Audio)',
      channelTitle: 'Anirudh Ravichander - Topic',
      durationIso: 'PT3M27S',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      viewCount: 1200000,
      embeddable: true,
    },
    { region: 'India', industry: 'kollywood', genre: 'Tamil Film' }
  );

  assert.ok(mapped);
  assert.equal(mapped.source, 'youtube');
  assert.equal(mapped.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(mapped.durationSeconds, 207);
  assert.equal(mapped.artistName, 'Anirudh Ravichander');
  assert.equal(isFullLengthAudioTrack(mapped), true);

  // Reject Shorts (<60s) and non-embeddable videos
  assert.equal(
    mapYouTubeVideoToTrack({
      id: 'short12345',
      title: 'Teaser Clip',
      channelTitle: 'Channel',
      durationIso: 'PT38S',
      embeddable: true,
    }),
    null
  );
  assert.equal(
    mapYouTubeVideoToTrack({
      id: 'blocked123',
      title: 'Blocked Official Track',
      channelTitle: 'Channel',
      durationIso: 'PT4M00S',
      embeddable: false,
    }),
    null
  );
});

test('resolveApiUrl and resolveJamWebSocketUrl support same-origin and VITE_API_BASE_URL', () => {
  assert.equal(resolveApiUrl('/api/catalog', ''), '/api/catalog');
  assert.equal(resolveApiUrl('/api/catalog', 'NITHIINAURIX19'), '/api/catalog');
  assert.equal(
    resolveApiUrl('/api/catalog', 'https://aurix-friends.onrender.com/'),
    'https://aurix-friends.onrender.com/api/catalog'
  );
  assert.equal(
    resolveJamWebSocketUrl({ protocol: 'https:', host: 'aurix.onrender.com' }, ''),
    'wss://aurix.onrender.com/ws/jam'
  );
  assert.equal(
    resolveJamWebSocketUrl({ protocol: 'http:', host: 'aurix.local:3000' }, ''),
    'ws://aurix.local:3000/ws/jam'
  );
  assert.equal(
    resolveJamWebSocketUrl({ protocol: 'https:', host: 'aurix.onrender.com' }, 'NITHIINAURIX19'),
    'wss://aurix.onrender.com/ws/jam'
  );
  assert.equal(
    resolveJamWebSocketUrl(
      { protocol: 'https:', host: 'aurix.netlify.app' },
      'https://aurix-api.onrender.com/'
    ),
    'wss://aurix-api.onrender.com/ws/jam'
  );
});

test('SignupQuotaLimiter allows 5 accounts per IP per hour and blocks the 6th', () => {
  const quota = new SignupQuotaLimiter({ maxAccounts: 5, windowMs: 60 * 60_000 });
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 5; i++) {
    assert.equal(quota.checkIp('203.0.113.10', t0 + i * 1000).allowed, true);
    quota.recordSignup('203.0.113.10', t0 + i * 1000);
  }
  const blocked = quota.checkIp('203.0.113.10', t0 + 10_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMinutes >= 59);
  assert.match(blocked.message || '', /Too many accounts created/i);

  // Different IP is unaffected
  assert.equal(quota.checkIp('203.0.113.11', t0 + 10_000).allowed, true);

  // After 1 hour window expires, IP is allowed again
  assert.equal(quota.checkIp('203.0.113.10', t0 + 60 * 60_000 + 1).allowed, true);
});

test('signSessionToken and verifySessionTokenSignature validate HMAC tokens server-side', () => {
  const secret = 'test-signing-secret-1234567890';
  const token = signSessionToken('usr-friend1', secret);
  assert.equal(verifySessionTokenSignature(token, 'usr-friend1', secret), true);
  assert.equal(verifySessionTokenSignature(token, 'usr-other', secret), false);
  assert.equal(verifySessionTokenSignature(`${token}x`, 'usr-friend1', secret), false);
  assert.equal(hashSessionToken(token).length, 64);
});

test('evaluateAdminClaim disables admin claim in production when ADMIN_PASSCODE is unset', () => {
  const prodDisabled = evaluateAdminClaim({
    isProduction: true,
    envPasscode: '',
    storedHash: null,
    providedPasscode: 'secret123',
    verifyHash: () => false,
  });
  assert.equal(prodDisabled.allowed, false);
  assert.equal(prodDisabled.status, 403);

  const prodAllowed = evaluateAdminClaim({
    isProduction: true,
    envPasscode: 'ultra-secret-pass',
    storedHash: null,
    providedPasscode: 'ultra-secret-pass',
    verifyHash: () => false,
  });
  assert.equal(prodAllowed.allowed, true);
  assert.equal(prodAllowed.mode, 'env');

  const devBootstrap = evaluateAdminClaim({
    isProduction: false,
    envPasscode: '',
    storedHash: null,
    providedPasscode: 'local-dev-pass',
    verifyHash: () => false,
  });
  assert.equal(devBootstrap.allowed, true);
  assert.equal(devBootstrap.mode, 'bootstrap');
});

test('toStableUuid maps string IDs deterministically to valid UUIDs', () => {
  const u1 = toStableUuid('usr-kaito');
  const u2 = toStableUuid('usr-kaito');
  assert.equal(u1, u2);
  assert.match(u1, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  const existing = '123e4567-e89b-12d3-a456-426614174000';
  assert.equal(toStableUuid(existing), existing);
});

test('resolveServerMode distinguishes dev preview (tsx server.ts) from production build', () => {
  const devMode = resolveServerMode({
    nodeEnv: 'development',
    importMetaUrl: 'file:///app/applet/server.ts',
  });
  assert.equal(devMode.isCompiledServer, false);
  assert.equal(devMode.isProduction, false);

  const compiledMode = resolveServerMode({
    nodeEnv: undefined,
    importMetaUrl: 'file:///app/applet/dist-server/server.js',
  });
  assert.equal(compiledMode.isCompiledServer, true);
  assert.equal(compiledMode.isProduction, true);

  const explicitProd = resolveServerMode({
    nodeEnv: 'production',
    importMetaUrl: 'file:///app/applet/server.ts',
  });
  assert.equal(explicitProd.isCompiledServer, false);
  assert.equal(explicitProd.isProduction, true);
});

test('resolveSubdirWithFallback resolves dist from app root for both source and compiled servers', () => {
  const fromCompiled = resolveSubdirWithFallback({
    serverDir: '/app/applet/dist-server',
    cwd: '/app/applet',
    isCompiledServer: true,
    subdir: 'dist',
    checkFile: 'index.html',
    exists: (p) => p === '/app/applet/dist/index.html',
  });
  assert.equal(fromCompiled, '/app/applet/dist');

  const fromSourceMissingDist = resolveSubdirWithFallback({
    serverDir: '/app/applet',
    cwd: '/app/applet',
    isCompiledServer: false,
    subdir: 'dist',
    checkFile: 'index.html',
    exists: () => false,
  });
  assert.equal(fromSourceMissingDist, '/app/applet/dist');
});

test('buildSearchSuggestions requires 2+ chars, caps at 6 items, and puts matching artists first', () => {
  const artists: Artist[] = [
    {
      id: 'art-arijit',
      name: 'Arijit Singh',
      slug: 'arijit-singh',
      avatarUrl: '/a1.jpg',
      bio: 'Indian playback singer',
      verified: true,
      region: 'India',
      industries: ['bollywood'],
      genres: ['Bollywood'],
      followerCount: 950000,
      monthlyListeners: 4200000,
    },
    {
      id: 'art-armaan',
      name: 'Armaan Malik',
      slug: 'armaan-malik',
      avatarUrl: '/a2.jpg',
      bio: 'Indian vocalist',
      verified: true,
      region: 'India',
      industries: ['bollywood', 'tollywood'],
      genres: ['Pop'],
      followerCount: 510000,
      monthlyListeners: 1900000,
    },
  ];
  const tracks: Track[] = Array.from({ length: 6 }, (_, i) => ({
    id: `trk-ar-${i}`,
    albumId: `alb-${i}`,
    albumTitle: `Ar Collection ${i}`,
    artistId: 'art-arijit',
    artistName: 'Arijit Singh',
    title: `Ar Track ${i + 1}`,
    durationSeconds: 210,
    audioUrl: `/audio/ar-${i}.mp3`,
    coverUrl: '/c.jpg',
    genre: 'Bollywood',
    moods: ['romantic'],
    region: 'India',
    playCount: 5000 - i * 100,
    approvalStatus: 'approved',
    rights: { licenseType: 'CC', rightsHolder: 'AURIX', territories: ['WORLDWIDE'], verified: true },
    createdAt: '2026-01-01',
  }));
  const albums: Album[] = [
    {
      id: 'alb-ar',
      artistId: 'art-arijit',
      artistName: 'Arijit Singh',
      title: 'Arjun Anthology',
      coverUrl: '/alb.jpg',
      releaseYear: 2025,
      releaseType: 'album',
      genre: 'Bollywood',
    },
  ];

  // Fewer than 2 non-whitespace chars yields zero suggestions
  assert.equal(buildSearchSuggestions({ query: '', artists, tracks, albums }).length, 0);
  assert.equal(buildSearchSuggestions({ query: ' a ', artists, tracks, albums }).length, 0);

  // 2+ chars yields up to 6 suggestions with Artists strictly placed first
  const suggestions = buildSearchSuggestions({
    query: 'ar',
    artists,
    tracks,
    albums,
    liveArtists: [{ ...artists[0], id: 'yt-arijit-dup' }], // duplicate name should be deduped
  });

  assert.equal(suggestions.length, 6);
  assert.equal(suggestions[0].kind, 'artist');
  assert.equal(suggestions[0].label, 'Arijit Singh');
  assert.equal(suggestions[1].kind, 'artist');
  assert.equal(suggestions[1].label, 'Armaan Malik');
  assert.ok(suggestions.slice(2).every((s) => s.kind === 'song'));
});

test('extractVibrantColorFromPixels picks vibrant hue over black/gray and ensures white text contrast', () => {
  // 12 near-black/gray pixels + 4 vibrant crimson pixels
  const pixels = new Uint8ClampedArray([
    10, 10, 10, 255,
    24, 24, 24, 255,
    120, 120, 120, 255,
    18, 18, 20, 255,
    200, 36, 72, 255,
    210, 40, 80, 255,
    190, 30, 68, 255,
    205, 38, 75, 255,
  ]);
  const extracted = extractVibrantColorFromPixels(pixels, 'crimson-test');
  assert.equal(extracted.isFallback, false);
  // Dominant red channel should strongly exceed green/blue
  assert.ok(extracted.rgb[0] > extracted.rgb[1] + 40);
  assert.ok(extracted.rgb[0] > extracted.rgb[2]);
  assert.ok(contrastWithWhite(extracted.rgb) >= 4.5);

  // Pure grayscale pixels trigger vibrant fallback (never dull gray or near-black)
  const grayPixels = new Uint8ClampedArray([
    15, 15, 15, 255,
    128, 128, 128, 255,
    240, 240, 240, 255,
  ]);
  const grayResult = extractVibrantColorFromPixels(grayPixels, 'monochrome-cover');
  assert.equal(grayResult.isFallback, true);
  const { s, l } = rgbToHsl(grayResult.rgb[0], grayResult.rgb[1], grayResult.rgb[2]);
  assert.ok(s >= 0.4, `expected vibrant saturation, got ${s}`);
  assert.ok(l >= 0.16 && l <= 0.5, `expected bounded lightness, got ${l}`);
  assert.ok(contrastWithWhite(grayResult.rgb) >= 4.5);
});

test('ensureVibrantReadableColor darkens overly bright colors for white text readability', () => {
  const brightPastel = ensureVibrantReadableColor([245, 248, 130]);
  assert.ok(
    contrastWithWhite(brightPastel) >= 4.5,
    `expected >= 4.5 contrast with white, got ${contrastWithWhite(brightPastel)}`
  );

  const fallback = pickFallbackVibrantColor('trk-test-seed');
  assert.ok(contrastWithWhite(fallback.rgb) >= 4.5);
  assert.ok(fallback.topGlow.includes('0.42'));
});

test('lookupTrackLyrics uses LRCLIB /api/get, falls back to /api/search, handles plain lyrics, and caches', async () => {
  clearLyricsCacheForTest();
  let calls = 0;

  // 1. /api/get returns 404 -> falls back to /api/search -> returns synced lyrics -> caches
  const syncedResult = await lookupTrackLyrics({
    trackId: 'trk-lrclib-synced',
    title: 'Hukum (Official Audio)',
    artist: 'Anirudh Ravichander',
    fetchFn: (async (url: string | URL) => {
      calls += 1;
      const u = String(url);
      if (u.includes('/api/get')) {
        return new Response(null, { status: 404 });
      }
      if (u.includes('/api/search') && u.includes('track_name=')) {
        return new Response(
          JSON.stringify([
            {
              trackName: 'Hukum',
              artistName: 'Anirudh Ravichander',
              syncedLyrics: '[00:05.00] Alappara kelapparom\n[00:10.50] Thalaivar nirandharam',
            },
          ]),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch,
  });

  assert.equal(syncedResult.available, true);
  assert.equal(syncedResult.lyrics?.isSynced, true);
  assert.equal(syncedResult.lyrics?.lines.length, 2);
  assert.equal(calls, 2);

  // Second call hits cache with zero extra network calls
  const cachedHit = await lookupTrackLyrics({
    trackId: 'trk-lrclib-synced',
    title: 'Hukum (Official Audio)',
    artist: 'Anirudh Ravichander',
    fetchFn: (async () => {
      throw new Error('Should not fetch when cached');
    }) as typeof fetch,
  });
  assert.equal(cachedHit.available, true);
  assert.equal(cachedHit.lyrics?.lines[0].text, 'Alappara kelapparom');

  // 2. Plain lyrics fallback when syncedLyrics is null
  clearLyricsCacheForTest();
  const plainResult = await lookupTrackLyrics({
    trackId: 'trk-lrclib-plain',
    title: 'Plain Ballad',
    artist: 'Acoustic Artist',
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          plainLyrics: 'Line one of verse\nLine two of chorus',
        }),
        { status: 200 }
      )) as typeof fetch,
  });
  assert.equal(plainResult.available, true);
  assert.equal(plainResult.lyrics?.isSynced, false);
  assert.equal(plainResult.lyrics?.lines.length, 2);

  // 3. Friendly not-found message
  clearLyricsCacheForTest();
  const missingResult = await lookupTrackLyrics({
    trackId: 'trk-lrclib-missing',
    title: 'Unknown Track XYZ',
    artist: 'No Artist',
    fetchFn: (async () => new Response(JSON.stringify([]), { status: 404 })) as typeof fetch,
  });
  assert.equal(missingResult.available, false);
  assert.match(missingResult.message || '', /No lyrics found/i);
});

test('Jam reactions validate emojis and cooldown; vote-to-skip enforces >50% majority and resets on track change', () => {
  const catalog: Track[] = [
    {
      id: 'trk-jam-1',
      albumId: 'a1',
      albumTitle: 'Album 1',
      artistId: 'ar1',
      artistName: 'Artist 1',
      title: 'First Song',
      durationSeconds: 180,
      source: 'youtube',
      youtubeVideoId: 'jamVid00001',
      audioUrl: 'youtube:jamVid00001',
      coverUrl: 'https://i.ytimg.com/vi/jamVid00001/hqdefault.jpg',
      genre: 'Ambient',
      moods: [],
      region: 'Global',
      playCount: 10,
      approvalStatus: 'approved',
      rights: { licenseType: 'YouTube', rightsHolder: 'Artist 1', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
    {
      id: 'trk-jam-2',
      albumId: 'a1',
      albumTitle: 'Album 1',
      artistId: 'ar1',
      artistName: 'Artist 1',
      title: 'Second Song',
      durationSeconds: 200,
      source: 'youtube',
      youtubeVideoId: 'jamVid00002',
      audioUrl: 'youtube:jamVid00002',
      coverUrl: 'https://i.ytimg.com/vi/jamVid00002/hqdefault.jpg',
      genre: 'Ambient',
      moods: [],
      region: 'Global',
      playCount: 20,
      approvalStatus: 'approved',
      rights: { licenseType: 'YouTube', rightsHolder: 'Artist 1', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
  ];

  const room: JamRoom = {
    id: 'jam-test',
    name: 'Test Room',
    roomCode: 'AURX-99',
    hostId: 'host-1',
    hostName: 'Host',
    isPublic: true,
    allowParticipantControls: false,
    isActive: true,
    participants: [],
    playback: {
      currentTrackId: 'trk-jam-1',
      isPlaying: true,
      positionSeconds: 12,
      startedAtMs: 1000,
      serverTimeMs: 1000,
    },
    queue: [],
    messages: [],
    skipVotes: [],
    createdAt: '2026-01-01',
  };

  assert.equal(isAllowedJamReaction('🔥'), true);
  assert.equal(isAllowedJamReaction('🚀'), false);

  const okReact = processJamReaction({
    room,
    userId: 'u2',
    userName: 'Friend',
    emoji: '🔥',
    lastReactionAt: 0,
    nowMs: 5000,
  });
  assert.equal(okReact.ok, true);

  const throttled = processJamReaction({
    room,
    userId: 'u2',
    userName: 'Friend',
    emoji: '❤️',
    lastReactionAt: 5000,
    nowMs: 5300,
  });
  assert.equal(throttled.ok, false);

  // Vote-to-skip majority check: 4 connected -> threshold 3
  assert.equal(getJamSkipThreshold(4), 3);
  assert.equal(hasReachedSkipMajority(2, 4), false);
  assert.equal(hasReachedSkipMajority(3, 4), true);

  const v1 = processJamSkipVote({ room, userId: 'u2', connectedCount: 4, catalog, nowMs: 6000 });
  assert.equal(v1.skipped, false);
  assert.deepEqual(v1.skipVotes, ['u2']);

  const v2 = processJamSkipVote({ room, userId: 'u3', connectedCount: 4, catalog, nowMs: 6100 });
  assert.equal(v2.skipped, false);
  assert.deepEqual(v2.skipVotes, ['u2', 'u3']);

  const v3 = processJamSkipVote({ room, userId: 'u4', connectedCount: 4, catalog, nowMs: 6200 });
  assert.equal(v3.skipped, true);
  assert.equal(v3.nextTrackId, 'trk-jam-2');
  assert.deepEqual(room.skipVotes, []);

  // Host skips immediately and resets any pending skip votes
  room.skipVotes = ['u2'];
  const hostSkip = processJamSkipVote({ room, userId: 'host-1', connectedCount: 4, catalog, nowMs: 7000 });
  assert.equal(hostSkip.skipped, true);
  assert.equal(hostSkip.nextTrackId, 'trk-jam-1');
  assert.deepEqual(room.skipVotes, []);

  // Queue priority advancement resets skipVotes
  room.queue.push({
    id: 'jq-1',
    trackId: 'trk-jam-2',
    addedByUserId: 'u2',
    addedByName: 'Friend',
    voterIds: ['u2', 'u3'],
    addedAt: '2026-01-01',
  });
  room.skipVotes = ['u2'];
  const adv = advanceJamRoomTrack(room, catalog, 8000);
  assert.equal(adv.changed, true);
  assert.equal(adv.nextTrackId, 'trk-jam-2');
  assert.deepEqual(room.skipVotes, []);
});

test('AI playlist parser & generator matches catalog first, resolves iTunes/YouTube cleanly, and guards missing key', async () => {
  const parsed = parseGeneratedPlaylistJson(
    '```json\n{"title":"Midnight Highway","description":"Smooth nocturnal vibes.","suggestions":[{"title":"Midnight Glass","artist":"A.R. Rahman"},{"title":"Midnight Glass","artist":"A.R. Rahman"},{"title":"Hukum","artist":"Anirudh Ravichander"}]}\n```'
  );
  assert.equal(parsed.title, 'Midnight Highway');
  assert.equal(parsed.suggestions.length, 2);

  const catalog: Track[] = [
    {
      id: 'trk-cat-1',
      albumId: 'a1',
      albumTitle: 'Evening Anthology',
      artistId: 'art1',
      artistName: 'A.R. Rahman',
      title: 'Midnight Glass',
      durationSeconds: 195,
      source: 'youtube',
      youtubeVideoId: 'catVid00001',
      audioUrl: 'youtube:catVid00001',
      coverUrl: 'https://i.ytimg.com/vi/catVid00001/hqdefault.jpg',
      genre: 'Ambient',
      moods: ['night'],
      region: 'India',
      playCount: 500,
      approvalStatus: 'approved',
      rights: { licenseType: 'YouTube Official', rightsHolder: 'A.R. Rahman', territories: ['WORLDWIDE'], verified: true },
      createdAt: '2026-01-01',
    },
  ];

  let ytCalls = 0;
  const result = await generateAiPlaylistFromPrompt({
    prompt: 'late night drive, Telugu and Tamil',
    catalog,
    deps: {
      askGemini: async () => parsed,
      lookupItunes: async (title, artist) => ({
        trackName: title,
        artistName: artist,
        collectionName: 'Jailer',
        artworkUrl: 'https://example.com/art600.jpg',
        primaryGenreName: 'Tamil Film',
        durationSeconds: 207,
      }),
      isYouTubeAvailable: () => true,
      lookupYouTube: async () => {
        ytCalls += 1;
        return {
          id: 'yt-hukum',
          source: 'youtube',
          youtubeVideoId: 'hukum123456',
          albumId: 'yt-alb-1',
          albumTitle: 'Jailer',
          artistId: 'yt-art-1',
          artistName: 'Anirudh Ravichander',
          title: 'Hukum',
          durationSeconds: 207,
          audioUrl: 'youtube:hukum123456',
          coverUrl: 'https://i.ytimg.com/vi/hukum123456/hqdefault.jpg',
          genre: 'Tamil',
          moods: [],
          region: 'India',
          playCount: 1000,
          approvalStatus: 'approved',
          isExternal: true,
          rights: { licenseType: 'YouTube', rightsHolder: 'Sun', territories: ['WORLDWIDE'], verified: true },
          createdAt: '2026-01-01',
        };
      },
    },
  });

  // Catalog match did NOT spend a YouTube call; only missing track triggered YouTube
  assert.equal(ytCalls, 1);
  assert.equal(result.title, 'Midnight Highway');
  assert.equal(result.tracks.length, 2);
  assert.equal(result.items[0].matchSource, 'catalog');
  assert.equal(result.items[1].matchSource, 'youtube');

  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(
    () => generateAiPlaylistFromPrompt({ prompt: 'calm vibes', catalog }),
    /MISSING_GEMINI_API_KEY/
  );
  if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
});

test('Sleep Timer helpers compute smooth 10-second audio fade and countdown formatting', () => {
  assert.equal(computeSleepTimerFadeFactor(60), 1);
  assert.equal(computeSleepTimerFadeFactor(10), 1);
  assert.equal(computeSleepTimerFadeFactor(5), 0.5);
  assert.equal(computeSleepTimerFadeFactor(0), 0);
  assert.equal(formatSleepCountdown(125), '2:05');
  assert.equal(formatSleepCountdown(0), '0:00');
});

test('Auth validation enforces rules for displayName, username, email, password, and sanitization', () => {
  assert.equal(validateDisplayName('   ').ok, false);
  assert.equal(validateDisplayName('a'.repeat(41)).ok, false);
  assert.deepEqual(validateDisplayName('  <b>Alex</b>  '), { ok: true, value: 'bAlex/b' });
  assert.equal(sanitizePlainText('  hello\x00world  '), 'helloworld');

  assert.equal(validateUsername('ab').ok, false);
  assert.equal(validateUsername('a'.repeat(21)).ok, false);
  assert.equal(validateUsername('bad-name!').ok, false);
  assert.deepEqual(validateUsername('  Alex_99 '), {
    ok: true,
    value: 'Alex_99',
    normalized: 'alex_99',
  });

  assert.equal(validateEmail('not-an-email').ok, false);
  assert.deepEqual(validateEmail('  Friend@Example.COM  '), {
    ok: true,
    value: 'Friend@Example.COM',
    normalized: 'friend@example.com',
  });

  assert.equal(validatePassword('short1').ok, false);
  assert.equal(validatePassword('onlyletters').ok, false);
  assert.equal(validatePassword('12345678').ok, false);
  assert.equal(validatePassword('a1'.repeat(37)).ok, false);
  assert.equal(validatePassword('Secret123').ok, true);

  const weak = evaluatePasswordStrength('abc');
  assert.equal(weak.isValid, false);
  assert.equal(weak.checklist.minLength, false);
  assert.equal(weak.checklist.hasLetter, true);
  assert.equal(weak.checklist.hasNumber, false);

  const strong = evaluatePasswordStrength('ObsidianGlass!99');
  assert.equal(strong.isValid, true);
  assert.equal(strong.score, 4);
  assert.equal(strong.label, 'Strong');

  const mismatch = validateRegistrationInput(
    {
      displayName: 'Test User',
      username: 'test_user',
      email: 'test@example.com',
      password: 'Password1',
      confirmPassword: 'Password2',
    },
    { requireConfirmMatch: true }
  );
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.fieldErrors.confirmPassword, "Passwords don't match");
});

test('hashPasswordBcrypt hashes with bcrypt while verifyPasswordHash keeps legacy scrypt hashes working', () => {
  const bcryptHash = hashPasswordBcrypt('AurixPass1');
  assert.ok(bcryptHash.startsWith('$2'));
  assert.equal(verifyPasswordHash('AurixPass1', bcryptHash), true);
  assert.equal(verifyPasswordHash('WrongPass1', bcryptHash), false);

  // Legacy scrypt format (salt:hex)
  const salt = '0123456789abcdef0123456789abcdef';
  const legacyHex = crypto.scryptSync('LegacyPass1', salt, 64).toString('hex');
  const legacyHash = `${salt}:${legacyHex}`;
  assert.equal(verifyPasswordHash('LegacyPass1', legacyHash), true);
  assert.equal(verifyPasswordHash('WrongPass1', legacyHash), false);
});

test('AuthRateLimiter locks out after 5 failures in 10 minutes for 15 minutes and resets on success', () => {
  const limiter = new AuthRateLimiter();
  const keys = ['login-ip:1.2.3.4', 'login-acct:alex'];
  const t0 = 1_700_000_000_000;

  for (let i = 0; i < 4; i++) {
    const r = limiter.recordFailure(keys, t0 + i * 1000);
    assert.equal(r.allowed, true);
  }
  const locked = limiter.recordFailure(keys, t0 + 5000);
  assert.equal(locked.allowed, false);
  assert.equal(locked.retryAfterMinutes, 15);
  assert.match(locked.message || '', /Too many attempts, try again in 15 minutes/);

  const stillLocked = limiter.checkKeys(['login-acct:alex'], t0 + 5 * 60_000);
  assert.equal(stillLocked.allowed, false);
  assert.equal(stillLocked.retryAfterMinutes, 11);

  limiter.resetKeys(keys);
  assert.equal(limiter.checkKeys(keys, t0 + 5 * 60_000).allowed, true);
});

test('Auth routes support open registration without invite code, reject duplicates/weak passwords/honeypot, enforce 5/hr per-IP limit, and allow immediate login', async () => {
  const usersBackup = aurixDb.state.users.map((u) => ({ ...u }));
  const notifBackup = aurixDb.state.notifications.map((n) => ({ ...n }));
  const auditBackup = aurixDb.state.adminAuditLogs.map((a) => ({ ...a }));

  const app = express();
  app.use(express.json());
  const auth = createAuthManager({
    sessionSecret: 'unit-test-secret-0123456789abcdef',
    allowedOrigins: new Set<string>(),
  });
  registerAuthRoutes(app, auth);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Weak password -> 400 with specific password error
    const weakPwRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Rhea',
        username: 'rhea_music',
        email: 'rhea@example.com',
        password: 'weak',
        confirmPassword: 'weak',
      }),
    });
    assert.equal(weakPwRes.status, 400);
    const weakPwJson = (await weakPwRes.json()) as { error: string; fieldErrors?: Record<string, string> };
    assert.match(weakPwJson.error, /8 characters/i);
    assert.ok(weakPwJson.fieldErrors?.password);

    // 2. Password mismatch -> 400
    const mismatchRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Rhea',
        username: 'rhea_music',
        email: 'rhea@example.com',
        password: 'Password1',
        confirmPassword: 'Password2',
      }),
    });
    assert.equal(mismatchRes.status, 400);
    const mismatchJson = (await mismatchRes.json()) as { fieldErrors?: Record<string, string> };
    assert.equal(mismatchJson.fieldErrors?.confirmPassword, "Passwords don't match");

    // 3. Honeypot filled -> 400 rejected without creating account
    const botRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Bot User',
        username: 'bot_user_99',
        email: 'bot@example.com',
        password: 'Password1',
        confirmPassword: 'Password1',
        website: 'https://spam.example.com',
      }),
    });
    assert.equal(botRes.status, 400);
    assert.equal(
      aurixDb.state.users.some((u) => u.username === 'bot_user_99'),
      false
    );

    // 4. Valid registration without invite code -> 201 + 30-day HttpOnly cookie
    const okRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Rhea Kapoor',
        username: 'Rhea_Music',
        email: 'Rhea@Example.com',
        password: 'Password1',
        confirmPassword: 'Password1',
      }),
    });
    assert.equal(okRegRes.status, 201);
    const cookieHeader = okRegRes.headers.get('set-cookie') || '';
    assert.match(cookieHeader, /aurix_session=/);
    assert.match(cookieHeader, /HttpOnly/);
    assert.match(cookieHeader, /Max-Age=2592000/);
    const okRegJson = (await okRegRes.json()) as { token: string; user: { id: string; username: string; email: string } };
    assert.equal(okRegJson.user.username, 'rhea_music');
    assert.equal(okRegJson.user.email, 'rhea@example.com');

    // 5. Duplicate username (case-insensitive) -> 409
    const dupUserRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Rhea 2',
        username: 'RHEA_MUSIC',
        email: 'other@example.com',
        password: 'Password1',
        confirmPassword: 'Password1',
      }),
    });
    assert.equal(dupUserRes.status, 409);
    const dupUserJson = (await dupUserRes.json()) as { error: string };
    assert.equal(dupUserJson.error, 'Username is already taken');

    // 6. Duplicate email -> 409
    const dupEmailRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Rhea 3',
        username: 'rhea_other',
        email: 'RHEA@EXAMPLE.COM',
        password: 'Password1',
        confirmPassword: 'Password1',
      }),
    });
    assert.equal(dupEmailRes.status, 409);
    const dupEmailJson = (await dupEmailRes.json()) as { error: string };
    assert.match(dupEmailJson.error, /email already exists/i);

    // 7. Logout invalidates token server-side
    const cookiePair = cookieHeader.split(';')[0];
    const meBeforeLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meBeforeLogout.status, 200);

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair, 'X-Requested-With': 'AURIX-App' },
    });
    assert.equal(logoutRes.status, 200);

    const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${okRegJson.token}` },
    });
    assert.equal(meAfterLogout.status, 401);

    // 8. Login immediately after registering (then wrong password -> 401 & 5th failure -> 429)
    const immediateLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'rhea_music', password: 'Password1' }),
    });
    assert.equal(immediateLoginRes.status, 200);

    for (let i = 0; i < 4; i++) {
      const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'rhea_music', password: 'WrongPassword1' }),
      });
      assert.equal(badLogin.status, 401);
      const badLoginJson = (await badLogin.json()) as { error: string };
      assert.equal(badLoginJson.error, 'Wrong username or password');
    }

    const lockedLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'rhea_music', password: 'WrongPassword1' }),
    });
    assert.equal(lockedLogin.status, 429);
    const lockedJson = (await lockedLogin.json()) as { error: string };
    assert.match(lockedJson.error, /Too many attempts, try again in 15 minutes/);

    // Reset limiter to test login by email, change-password, and password-confirmed delete
    auth.loginLimiter.resetKeys(['login-ip:127.0.0.1', 'login-ip:::ffff:127.0.0.1', 'login-ip:::1', 'login-acct:rhea_music']);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'rhea@example.com', password: 'Password1' }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as { token: string };

    // 9. Change password
    const changePwRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${loginJson.token}`,
      },
      body: JSON.stringify({
        currentPassword: 'Password1',
        newPassword: 'NewPassword2',
        confirmPassword: 'NewPassword2',
      }),
    });
    assert.equal(changePwRes.status, 200);
    const changePwJson = (await changePwRes.json()) as { token: string };

    // 10. Delete account requires correct password
    const badDeleteRes = await fetch(`${baseUrl}/api/account`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${changePwJson.token}`,
      },
      body: JSON.stringify({ password: 'WrongPassword1' }),
    });
    assert.equal(badDeleteRes.status, 401);

    const goodDeleteRes = await fetch(`${baseUrl}/api/account`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${changePwJson.token}`,
      },
      body: JSON.stringify({ password: 'NewPassword2' }),
    });
    assert.equal(goodDeleteRes.status, 200);

    // 11. Per-IP limit of 5 new accounts per hour (already created 1; create 4 more, 6th blocked with 429)
    for (let i = 2; i <= 5; i++) {
      const extraRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: `User ${i}`,
          username: `quota_user_${i}`,
          email: `quota_${i}@example.com`,
          password: 'Password1',
          confirmPassword: 'Password1',
        }),
      });
      assert.equal(extraRes.status, 201);
    }

    const sixthRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'User 6',
        username: 'quota_user_6',
        email: 'quota_6@example.com',
        password: 'Password1',
        confirmPassword: 'Password1',
      }),
    });
    assert.equal(sixthRes.status, 429);
    const sixthJson = (await sixthRes.json()) as { error: string };
    assert.match(sixthJson.error, /Too many accounts created/i);
  } finally {
    server.close();
    aurixDb.state.users = usersBackup;
    aurixDb.state.notifications = notifBackup;
    aurixDb.state.adminAuditLogs = auditBackup;
    aurixDb.save();
  }
});

test('Taste Engine qualifies plays at 30s or 50%, weights recency, dedupes recent history, and enforces 70/30 Made for you mix', () => {
  assert.equal(isQualifiedPlay(15, 210), false);
  assert.equal(isQualifiedPlay(30, 210), true);
  assert.equal(isQualifiedPlay(24, 46), true); // >= 50%
  assert.equal(isEarlySkip(5, true), true);
  assert.equal(isEarlySkip(12, true), false);

  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.ok(recencyWeight(new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(), now) > 0.7);
  assert.equal(recencyWeight(new Date(now - 35 * 24 * 60 * 60 * 1000).toISOString(), now), 0);

  const mkTrack = (
    id: string,
    vid: string,
    title: string,
    artistName: string,
    industry: FilmIndustry,
    genre: string
  ): Track => ({
    id,
    albumId: `alb-${id}`,
    albumTitle: title,
    artistId: `yt-art-${artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    artistName,
    title,
    durationSeconds: 210,
    source: 'youtube',
    youtubeVideoId: vid,
    audioUrl: `youtube:${vid}`,
    coverUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
    genre,
    industry,
    moods: [industry],
    region: 'India',
    playCount: 10000,
    approvalStatus: 'approved',
    isExternal: true,
    rights: { licenseType: 'YouTube Official', rightsHolder: artistName, territories: ['IN'], verified: true },
    createdAt: '2026-01-01',
  });

  const anirudh1 = mkTrack('yt-ani1', 'aniVid00001', 'Hukum', 'Anirudh Ravichander', 'kollywood', 'Tamil Film');
  const anirudh2 = mkTrack('yt-ani2', 'aniVid00002', 'Chuttamalle', 'Anirudh Ravichander', 'tollywood', 'Telugu Film');
  const arijit1 = mkTrack('yt-ari1', 'ariVid00001', 'Kesariya', 'Arijit Singh', 'bollywood', 'Bollywood');
  const arijitSkipped = mkTrack('yt-skip', 'skpVid00001', 'Skipped Song', 'Skipped Artist', 'bollywood', 'Bollywood');
  const freshDiscovery1 = mkTrack('yt-disc1', 'dscVid00001', 'Kantara Theme', 'Vijay Prakash', 'sandalwood', 'Kannada Film');
  const freshDiscovery2 = mkTrack('yt-disc2', 'dscVid00002', 'Amaran Song', 'A. R. Rahman', 'kollywood', 'Tamil Film');
  const fakeNonYt: Track = {
    ...mkTrack('fake-1', '', 'Fake Local MP3', 'Monsoon Artist', 'bollywood', 'Classical'),
    source: 'aurix',
    youtubeVideoId: undefined,
    audioUrl: '/audio/monsoon-raga.mp3',
  };

  const history: ListeningHistoryEntry[] = [
    {
      id: 'h-1',
      userId: 'u-test',
      trackId: anirudh1.id,
      playedAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      progressSeconds: 120,
      durationSeconds: 210,
      skipped: false,
      qualified: true,
      eventType: 'play',
      trackSnapshot: anirudh1,
    },
    {
      id: 'h-2',
      userId: 'u-test',
      trackId: anirudh1.id,
      playedAt: new Date(now - 1 * 60 * 60 * 1000).toISOString(),
      progressSeconds: 90,
      durationSeconds: 210,
      skipped: false,
      qualified: true,
      eventType: 'repeat',
      trackSnapshot: anirudh1,
    },
    {
      id: 'h-3',
      userId: 'u-test',
      trackId: arijitSkipped.id,
      playedAt: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
      progressSeconds: 4,
      durationSeconds: 210,
      skipped: true,
      qualified: false,
      eventType: 'skip',
      trackSnapshot: arijitSkipped,
    },
    {
      id: 'h-4',
      userId: 'u-test',
      trackId: arijitSkipped.id,
      playedAt: new Date(now - 4 * 60 * 60 * 1000).toISOString(),
      progressSeconds: 6,
      durationSeconds: 210,
      skipped: true,
      qualified: false,
      eventType: 'skip',
      trackSnapshot: arijitSkipped,
    },
    {
      id: 'h-5',
      userId: 'u-test',
      trackId: arijit1.id,
      playedAt: new Date(now - 5 * 60 * 60 * 1000).toISOString(),
      progressSeconds: 12,
      durationSeconds: 210,
      skipped: false,
      qualified: false,
      eventType: 'play',
      trackSnapshot: arijit1,
    },
  ];

  const profile = buildTasteProfile({
    history,
    likedTrackIds: [arijit1.id],
    catalogTracks: [anirudh1, anirudh2, arijit1, arijitSkipped, freshDiscovery1, freshDiscovery2],
    nowMs: now,
  });

  assert.equal(profile.hasHistory, true);
  assert.equal(profile.topArtists[0], 'Anirudh Ravichander');
  assert.equal(profile.topArtistsByPlays.length, 1);
  assert.equal(profile.topArtistsByPlays[0].qualifiedPlayCount, 2);
  assert.ok(profile.recentlyPlayedIds24h.includes(anirudh1.id));
  assert.ok(profile.repeatedlySkippedIds.includes(arijitSkipped.id));

  const recent = dedupeRecentHistory(history, new Map([[anirudh1.id, anirudh1]]), { nowMs: now });
  assert.equal(recent[0].track.id, anirudh1.id);

  const madeForYou = selectMadeForYouTracks({
    candidatePool: [anirudh1, anirudh2, arijit1, arijitSkipped, freshDiscovery1, freshDiscovery2, fakeNonYt],
    tasteProfile: profile,
    targetCount: 4,
  });
  const madeIds = madeForYou.map((m) => m.track.id);
  // Excludes last-24h anirudh1, repeatedly skipped arijitSkipped, and non-YouTube fakeNonYt
  assert.ok(!madeIds.includes(anirudh1.id));
  assert.ok(!madeIds.includes(arijitSkipped.id));
  assert.ok(!madeIds.includes(fakeNonYt.id));
  assert.ok(madeIds.includes(anirudh2.id));
  assert.ok(madeIds.some((id) => id === freshDiscovery1.id || id === freshDiscovery2.id));
});

test('buildTasteProfile merges artist name variants sharing the same artistId into a single topArtistsByPlays entry', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const sidVariantA: Track = {
    id: 'yt-sid-a',
    albumId: 'yt-alb-1',
    albumTitle: 'Samajavaragamana',
    artistId: 'yt-art-sid-sriram',
    artistName: 'Sid Sriram',
    title: 'Samajavaragamana',
    durationSeconds: 215,
    source: 'youtube',
    youtubeVideoId: 'sidVid00001',
    audioUrl: 'https://www.youtube.com/watch?v=sidVid00001',
    coverUrl: 'https://i.ytimg.com/vi/sidVid00001/hqdefault.jpg',
    genre: 'Tollywood',
    industry: 'tollywood',
    moods: ['tollywood'],
    region: 'India',
    playCount: 50000,
    approvalStatus: 'approved',
    rights: { licenseType: 'YouTube Official', rightsHolder: 'Sid Sriram', territories: ['IN'], verified: true },
    createdAt: '2026-01-01',
  };
  const sidVariantB: Track = {
    ...sidVariantA,
    id: 'yt-sid-b',
    youtubeVideoId: 'sidVid00002',
    audioUrl: 'https://www.youtube.com/watch?v=sidVid00002',
    title: 'Inkem Inkem',
    artistName: 'Sid-Sriram.',
  };

  const profile = buildTasteProfile({
    history: [
      {
        id: 'h-sid-1',
        userId: 'u1',
        trackId: sidVariantA.id,
        playedAt: new Date(now - 3600_000).toISOString(),
        progressSeconds: 120,
        durationSeconds: 215,
        skipped: false,
        qualified: true,
        eventType: 'play',
        trackSnapshot: sidVariantA,
      },
      {
        id: 'h-sid-2',
        userId: 'u1',
        trackId: sidVariantB.id,
        playedAt: new Date(now - 1800_000).toISOString(),
        progressSeconds: 110,
        durationSeconds: 215,
        skipped: false,
        qualified: true,
        eventType: 'play',
        trackSnapshot: sidVariantB,
      },
    ],
    catalogTracks: [sidVariantA, sidVariantB],
    nowMs: now,
  });

  assert.equal(profile.topArtistsByPlays.length, 1);
  assert.equal(profile.topArtistsByPlays[0].artistId, 'yt-art-sid-sriram');
  assert.equal(profile.topArtistsByPlays[0].qualifiedPlayCount, 2);
});

test('sanitizePersistedCatalog removes demo users, fake songs, demo playlists, and demo jam rooms while preserving real YouTube content', () => {
  const dirty = createEmptyDatabase();
  dirty.users.push(
    {
      id: 'usr-kaito',
      email: 'kaito@aurix.local',
      username: 'kaito',
      displayName: 'Kaito Sorel',
      bio: '',
      avatarUrl: '/src/assets/images/artist_portrait_kaito_1796450257151.jpg',
      favouriteGenres: [],
      roles: ['listener'],
      isSuspended: false,
      isOnline: false,
      passwordHash: 'hash',
      preferences: {
        showListeningActivity: 'friends',
        allowFriendRequests: 'everyone',
        allowJamInvites: 'friends',
        publicPlaylistsDefault: true,
        appearOnline: true,
        notifyFriendRequests: true,
        notifyJamInvites: true,
        notifyArtistReleases: true,
      },
      createdAt: '2026-01-01',
    },
    {
      id: 'usr-real-friend',
      email: 'real@aurix.local',
      username: 'real_friend',
      displayName: 'Real Friend',
      bio: '',
      avatarUrl: '',
      favouriteGenres: [],
      roles: ['listener'],
      isSuspended: false,
      isOnline: true,
      passwordHash: 'hash',
      preferences: {
        showListeningActivity: 'friends',
        allowFriendRequests: 'everyone',
        allowJamInvites: 'friends',
        publicPlaylistsDefault: true,
        appearOnline: true,
        notifyFriendRequests: true,
        notifyJamInvites: true,
        notifyArtistReleases: true,
      },
      createdAt: '2026-01-01',
    }
  );
  dirty.tracks.push(
    {
      id: 'trk-monsoon',
      albumId: 'alb-1',
      albumTitle: 'Deccan',
      artistId: 'art-shyam',
      artistName: 'Shyam Velvet',
      title: 'Monsoon Raga',
      durationSeconds: 210,
      audioUrl: '/audio/monsoon-raga.mp3',
      coverUrl: '/cover.jpg',
      genre: 'Classical',
      moods: [],
      region: 'India',
      playCount: 100,
      approvalStatus: 'approved',
      rights: { licenseType: 'CC', rightsHolder: 'AURIX', territories: ['IN'], verified: true },
      createdAt: '2026-01-01',
    },
    {
      id: 'yt-real-song',
      albumId: 'yt-alb',
      albumTitle: 'Jailer',
      artistId: 'yt-art',
      artistName: 'Anirudh Ravichander',
      title: 'Hukum',
      durationSeconds: 207,
      source: 'youtube',
      youtubeVideoId: 'realYtId001',
      audioUrl: 'youtube:realYtId001',
      coverUrl: 'https://i.ytimg.com/vi/realYtId001/hqdefault.jpg',
      genre: 'Tamil',
      moods: [],
      region: 'India',
      playCount: 5000,
      approvalStatus: 'approved',
      isExternal: true,
      rights: { licenseType: 'YouTube Official', rightsHolder: 'Anirudh', territories: ['IN'], verified: true },
      createdAt: '2026-01-01',
    }
  );
  dirty.playlists.push({
    id: 'pl-india-monsoon',
    title: 'Monsoon Raga Mix',
    description: 'Demo playlist',
    ownerId: 'usr-kaito',
    ownerName: 'Kaito Sorel',
    isPublic: true,
    isCollaborative: false,
    coverUrl: '',
    trackIds: ['trk-monsoon', 'yt-real-song'],
    likeCount: 0,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  });
  dirty.jamRooms.push({
    id: 'jam-obsidian',
    name: 'Obsidian Listening',
    roomCode: 'AURX-01',
    hostId: 'usr-kaito',
    hostName: 'Kaito',
    isPublic: true,
    allowParticipantControls: false,
    isActive: true,
    participants: [],
    playback: { currentTrackId: 'trk-monsoon', isPlaying: false, positionSeconds: 0, startedAtMs: 0, serverTimeMs: 0 },
    queue: [],
    messages: [],
    createdAt: '2026-01-01',
  });

  const { cleaned, changed } = sanitizePersistedCatalog(dirty);
  assert.equal(changed, true);
  assert.deepEqual(cleaned.users.map((u) => u.id), ['usr-real-friend']);
  assert.deepEqual(cleaned.tracks.map((t) => t.id), ['yt-real-song']);
  assert.equal(cleaned.playlists.length, 0);
  assert.equal(cleaned.jamRooms.length, 0);
});

test('audioMatching prioritizes Artist - Topic > Official Audio/Lyrical > Label Audio, enforces excluded titles, and rewards ±5s iTunes duration match', () => {
  const excludedSamples = [
    'Pushpa (Video Song)',
    'Devara Full Video',
    'Kesariya Official Video',
    'Leo Music Video',
    'Jailer Making',
    'Behind the scenes of RRR',
    'Animal Teaser',
    'Kalki Trailer',
    'Song Promo',
    'Glimpse',
    'Arijit Live Concert',
    'Fan Reaction',
    'DJ Remix',
    'Instagram Reels',
    'YouTube Shorts #Shorts',
    'Karaoke Track',
    'Acoustic Cover',
    'Dance Hit #Video',
  ];
  for (const title of excludedSamples) {
    assert.equal(isExcludedAudioTitle(title), true, `Expected excluded: ${title}`);
    const cls = classifyYouTubeAudioCandidate(title, 'T-Series');
    assert.equal(cls.isAudioFallback, true);
    assert.equal(cls.tier, 'video-fallback');
  }

  const topicCls = classifyYouTubeAudioCandidate('Chuttamalle', 'Anirudh Ravichander - Topic');
  assert.equal(topicCls.tier, 'topic');
  assert.equal(topicCls.isAudioFallback, false);

  const officialAudioCls = classifyYouTubeAudioCandidate('Chuttamalle (Official Audio)', 'T-Series');
  assert.equal(officialAudioCls.tier, 'official-audio');
  assert.equal(officialAudioCls.isAudioFallback, false);

  const labelCls = classifyYouTubeAudioCandidate('Chuttamalle Full Song Audio', 'Aditya Music');
  assert.equal(labelCls.tier, 'label-audio');
  assert.equal(labelCls.isAudioFallback, false);

  assert.ok(topicCls.tierPriority > officialAudioCls.tierPriority);
  assert.ok(officialAudioCls.tierPriority > labelCls.tierPriority);

  // Duration proximity within ±5s scores much higher than >10s or clips
  assert.ok(scoreDurationMatch(213, 210) > scoreDurationMatch(235, 210));
  assert.ok(scoreDurationMatch(213, 210) > scoreDurationMatch(170, 210));

  // Best candidate selection prefers Topic + exact duration over Video Song
  const bestTopic = selectBestYouTubeAudioCandidate(
    [
      {
        id: 'vid-video',
        title: 'Chuttamalle (Full Video Song)',
        channelTitle: 'T-Series',
        durationSeconds: 210,
        viewCount: 90_000_000,
        embeddable: true,
      },
      {
        id: 'vid-official',
        title: 'Chuttamalle (Official Audio)',
        channelTitle: 'T-Series',
        durationSeconds: 211,
        viewCount: 12_000_000,
        embeddable: true,
      },
      {
        id: 'vid-topic',
        title: 'Chuttamalle',
        channelTitle: 'Anirudh Ravichander - Topic',
        durationSeconds: 210,
        viewCount: 5_000_000,
        embeddable: true,
      },
    ],
    {
      targetTitle: 'Chuttamalle',
      targetArtist: 'Anirudh Ravichander',
      targetDurationSeconds: 210,
    }
  );
  assert.equal(bestTopic?.candidate.id, 'vid-topic');
  assert.equal(bestTopic?.classification.isAudioFallback, false);

  // Falls back to video ONLY when zero non-excluded audio candidates exist
  const fallbackOnly = selectBestYouTubeAudioCandidate(
    [
      {
        id: 'vid-only',
        title: 'Chuttamalle (Official Video)',
        channelTitle: 'T-Series',
        durationSeconds: 212,
        viewCount: 50_000_000,
        embeddable: true,
      },
    ],
    { targetTitle: 'Chuttamalle', targetArtist: 'Anirudh Ravichander', targetDurationSeconds: 210 }
  );
  assert.equal(fallbackOnly?.candidate.id, 'vid-only');
  assert.equal(fallbackOnly?.classification.isAudioFallback, true);
  assert.equal(fallbackOnly?.classification.tier, 'video-fallback');

  // rankAndFilterAudioFirstTracks replaces a video upload with audio version of same song
  const mkSearchTrack = (
    id: string,
    tier: Track['audioMatchTier'],
    isFallback: boolean,
    dur: number
  ): Track => ({
    id: `yt-${id}`,
    albumId: 'alb',
    albumTitle: 'Devara',
    artistId: 'art',
    artistName: 'Anirudh Ravichander',
    title: 'Chuttamalle',
    durationSeconds: dur,
    source: 'youtube',
    youtubeVideoId: id,
    audioMatchTier: tier,
    isAudioFallback: isFallback,
    audioUrl: `youtube:${id}`,
    coverUrl: 'https://cover.jpg',
    genre: 'Tollywood',
    moods: [],
    region: 'India',
    playCount: 1000,
    approvalStatus: 'approved',
    rights: { licenseType: 'YouTube Official', rightsHolder: 'Anirudh', territories: ['IN'], verified: true },
    createdAt: '2026-01-01',
  });

  const ranked = rankAndFilterAudioFirstTracks(
    [
      mkSearchTrack('vidFallback1', 'video-fallback', true, 210),
      mkSearchTrack('topicWinner1', 'topic', false, 210),
    ],
    { targetDurationSeconds: 210 }
  );
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].youtubeVideoId, 'topicWinner1');
});

test('aurixDb video match cache stores verified audio matches and never downgrades them to video-fallback', () => {
  const backupCache = { ...aurixDb.state.matchedVideoCache };
  try {
    aurixDb.state.matchedVideoCache = {};
    const fallbackTrack: Track = {
      id: 'yt-fbVid000001',
      albumId: 'alb',
      albumTitle: 'Alb',
      artistId: 'art',
      artistName: 'Arijit Singh',
      title: 'Kesariya',
      durationSeconds: 268,
      source: 'youtube',
      youtubeVideoId: 'fbVid000001',
      audioMatchTier: 'video-fallback',
      isAudioFallback: true,
      audioUrl: 'youtube:fbVid000001',
      coverUrl: 'https://c.jpg',
      genre: 'Bollywood',
      moods: [],
      region: 'India',
      playCount: 1000,
      approvalStatus: 'approved',
      rights: { licenseType: 'YT', rightsHolder: 'Arijit', territories: ['IN'], verified: true },
      createdAt: '2026-01-01',
    };
    const topicTrack: Track = {
      ...fallbackTrack,
      id: 'yt-tpVid000002',
      youtubeVideoId: 'tpVid000002',
      audioMatchTier: 'topic',
      isAudioFallback: false,
      audioUrl: 'youtube:tpVid000002',
    };

    assert.equal(aurixDb.saveCachedVideoMatch('Kesariya', 'Arijit Singh', fallbackTrack), true);
    assert.equal(aurixDb.getCachedVideoMatch('Kesariya', 'Arijit Singh')?.youtubeVideoId, 'fbVid000001');

    // Verified topic audio upgrades fallback cache
    assert.equal(aurixDb.saveCachedVideoMatch('Kesariya', 'Arijit Singh', topicTrack), true);
    assert.equal(aurixDb.getCachedVideoMatch('Kesariya', 'Arijit Singh')?.youtubeVideoId, 'tpVid000002');

    // Subsequent fallback MUST NOT downgrade verified topic match
    assert.equal(aurixDb.saveCachedVideoMatch('Kesariya', 'Arijit Singh', fallbackTrack), false);
    assert.equal(aurixDb.getCachedVideoMatch('Kesariya', 'Arijit Singh')?.youtubeVideoId, 'tpVid000002');
  } finally {
    aurixDb.state.matchedVideoCache = backupCache;
  }
});

test('four-industry trending cleaners, 4-industry balancer, 6h cache + stale fallback, and Not Interested filtering work end to end', async () => {
  assert.equal(cleanYouTubeSongTitle('Chuttamalle (From "Devara Part 1") | Full Video Song #Video'), 'Chuttamalle (From "Devara Part 1")');
  assert.equal(cleanYouTubeSongTitle('Kesariya - Official Audio | T-Series'), 'Kesariya');

  assert.equal(
    extractRealArtistName({
      rawTitle: 'Chuttamalle',
      rawChannelTitle: 'Anirudh Ravichander - Topic',
    }),
    'Anirudh Ravichander'
  );
  assert.equal(
    extractRealArtistName({
      itunesArtist: 'Arijit Singh',
      rawTitle: 'Kesariya (Official Audio)',
      rawChannelTitle: 'T-Series',
    }),
    'Arijit Singh'
  );

  // Excluded regional songs and playlist/vlog spam rejected cleanly
  assert.equal(
    isExcludedTrendingCandidate({
      title: 'Lover',
      artistName: 'Diljit Dosanjh',
      durationSeconds: 195,
      youtubeVideoId: 'punjabVid01',
    }).excluded,
    true
  );
  assert.equal(
    isExcludedTrendingCandidate({
      title: 'South Indian Playlist You’re Craving For',
      artistName: 'playlist vlog',
      durationSeconds: 240,
      youtubeVideoId: 'vlogSpam001',
    }).excluded,
    true
  );
  assert.equal(
    isExcludedTrendingCandidate({
      title: 'Sintaa',
      artistName: 'Or Bta',
      albumTitle: 'New Haryanvi Song 2026',
      durationSeconds: 210,
      youtubeVideoId: 'haryanvi01',
    }).excluded,
    true
  );

  assert.equal(
    classifyTrackIndustry({
      title: 'Kantara Title Track',
      artistName: 'Vijay Prakash',
      genre: 'Kannada',
    }),
    'sandalwood'
  );
  assert.equal(
    classifyTrackIndustry({
      title: 'Punjabi Bhangra Beat',
      artistName: 'Diljit Dosanjh',
    }),
    null
  );

  // Balanced All mixes 5 from each of the 4 industries
  const makeInd = (ind: FilmIndustry, count: number): Track[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `yt-${ind}-${i}`,
      albumId: `alb-${ind}-${i}`,
      albumTitle: `${ind} Album`,
      artistId: `art-${ind}-${i}`,
      artistName: `${ind} Artist ${i}`,
      title: `${ind} Song ${i}`,
      durationSeconds: 200,
      source: 'youtube',
      youtubeVideoId: `${ind.slice(0, 4)}Vid00${i}`,
      audioMatchTier: 'topic',
      isAudioFallback: false,
      audioUrl: `youtube:${ind.slice(0, 4)}Vid00${i}`,
      coverUrl: 'https://cover.jpg',
      genre: ind,
      industry: ind,
      moods: [],
      region: 'India',
      playCount: 10000 - i,
      approvalStatus: 'approved',
      rights: { licenseType: 'YouTube Official', rightsHolder: 'Label', territories: ['IN'], verified: true },
      createdAt: '2026-01-01',
    }));

  const balanced = buildBalancedAllIndustriesTop20({
    tollywood: makeInd('tollywood', 8),
    bollywood: makeInd('bollywood', 8),
    kollywood: makeInd('kollywood', 8),
    sandalwood: makeInd('sandalwood', 8),
  });
  assert.equal(balanced.length, 20);
  for (const ind of ['tollywood', 'bollywood', 'kollywood', 'sandalwood'] as const) {
    assert.equal(balanced.filter((t) => t.industry === ind).length, 5);
  }

  // Not interested matches track ID and artist name
  const sample = balanced[0];
  assert.equal(matchesNotInterested(sample, [sample.id], []), true);
  assert.equal(matchesNotInterested(sample, [], [sample.artistName]), true);
  assert.equal(matchesNotInterested(sample, ['other-id'], ['Other Artist']), false);

  // 6h server cache & stale-cache fallback on failure
  clearIndustryTrendingCacheForTest();
  let rssCalls = 0;
  let shouldFailRefresh = false;
  const cachedSampleTracks = makeInd('tollywood', 4);
  const t0 = 1_700_000_000_000;

  const first = await fetchIndustryTrendingFeed('tollywood', {
    nowMs: t0,
    cachedCatalog: cachedSampleTracks,
    fetchAppleRss: async () => {
      rssCalls += 1;
      if (shouldFailRefresh) throw new Error('Network error');
      return [];
    },
    fetchItunesIndustry: async () => [],
    fetchLabelPlaylist: async () => ({ videos: [] }),
  });
  assert.equal(first.tracks.length, 4);
  assert.equal(rssCalls, 1);

  // Within 6h: served strictly from cache (no extra RSS/YouTube calls)
  const second = await fetchIndustryTrendingFeed('tollywood', {
    nowMs: t0 + 60_000,
    cachedCatalog: cachedSampleTracks,
    fetchAppleRss: async () => {
      rssCalls += 1;
      return [];
    },
    fetchItunesIndustry: async () => [],
    fetchLabelPlaylist: async () => ({ videos: [] }),
  });
  assert.equal(second.tracks.length, 4);
  assert.equal(rssCalls, 1);

  // After 6h when refresh fails: serves last cached list seamlessly
  shouldFailRefresh = true;
  const staleFallback = await fetchIndustryTrendingFeed('tollywood', {
    nowMs: t0 + INDUSTRY_CACHE_TTL_MS + 1000,
    cachedCatalog: [],
    fetchAppleRss: async () => {
      rssCalls += 1;
      throw new Error('Upstream unavailable');
    },
    fetchItunesIndustry: async () => [],
    fetchLabelPlaylist: async () => ({ videos: [] }),
  });
  assert.equal(staleFallback.tracks.length, 4);
  clearIndustryTrendingCacheForTest();
});

test('built-in avatar catalog has 40 unique original avatars across 4 groups, client validators, and crop math', () => {
  assert.equal(BUILT_IN_AVATARS.length, 40);
  const ids = new Set(BUILT_IN_AVATARS.map((a) => a.id));
  assert.equal(ids.size, 40);
  assert.deepEqual([...BUILT_IN_AVATAR_GROUPS], ['Characters', 'Vibes', 'Abstract', 'Series Vibes']);
  assert.equal(BUILT_IN_AVATARS.filter((a) => a.group === 'Characters').length, 8);
  assert.equal(BUILT_IN_AVATARS.filter((a) => a.group === 'Vibes').length, 8);
  assert.equal(BUILT_IN_AVATARS.filter((a) => a.group === 'Abstract').length, 8);
  assert.equal(BUILT_IN_AVATARS.filter((a) => a.group === 'Series Vibes').length, 16);

  assert.equal(isValidBuiltInAvatarId('sv-heist-crew'), true);
  assert.equal(isValidBuiltInAvatarId('https://evil.example/a.png'), false);
  assert.equal(isValidBuiltInAvatarId('<svg onload=alert(1)>'), false);

  // Client file size check (>5 MB rejected with exact required copy)
  assert.deepEqual(validateAvatarFileClient({ size: 5 * 1024 * 1024 + 1, type: 'image/png' }), {
    ok: false,
    error: 'Photo is too big, try another one',
  });
  assert.equal(validateAvatarFileClient({ size: 120_000, type: 'image/svg+xml' }).ok, false);
  assert.equal(validateAvatarFileClient({ size: 420_000, type: 'image/webp' }).ok, true);

  // Crop math clamps pan cleanly inside image bounds
  const crop = computeAvatarCropRect({
    imageWidth: 800,
    imageHeight: 400,
    viewportSize: 256,
    zoom: 1,
    offsetX: 9999,
    offsetY: 9999,
  });
  assert.equal(crop.dSize, 256);
  assert.equal(crop.sSize, 400);
  assert.ok(crop.sx >= 0 && crop.sx + crop.sSize <= 800);
  assert.ok(crop.sy >= 0 && crop.sy + crop.sSize <= 400);

  assert.equal(getUserInitials('Asha Rao', 'asha'), 'AR');
  assert.equal(getUserInitials('', 'kiran'), 'KI');
});

test('avatar service validates magic bytes, re-encodes to 256x256 WebP, rejects SVGs/EXEs/oversized, and enforces 10/hr limit', async () => {
  // SVG rejected even with innocuous prefix whitespace
  assert.equal(
    detectImageMagicBytes(Buffer.from('  <svg xmlns="http://www.w3.org/2000/svg"></svg>')).valid,
    false
  );
  // EXE (MZ header) rejected
  assert.equal(detectImageMagicBytes(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')).valid, false);

  // Real PNG buffer passes and re-encodes via Sharp into 256x256 WebP
  const samplePng = await sharp({
    create: { width: 320, height: 240, channels: 4, background: { r: 24, g: 160, b: 145, alpha: 1 } },
  })
    .png()
    .toBuffer();
  assert.deepEqual(detectImageMagicBytes(samplePng), { valid: true, format: 'png' });

  const processed = await processUploadedAvatarBuffer(samplePng);
  assert.equal(processed.detectedFormat, 'png');
  assert.equal(processed.webpBuffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(processed.webpBuffer.subarray(8, 12).toString('ascii'), 'WEBP');
  const meta = await sharp(processed.webpBuffer).metadata();
  assert.equal(meta.width, 256);
  assert.equal(meta.height, 256);
  assert.equal(meta.format, 'webp');

  // Oversized buffer (>2 MB) rejected
  const oversized = Buffer.alloc(2 * 1024 * 1024 + 10, 0x41);
  await assert.rejects(() => processUploadedAvatarBuffer(oversized), /Photo is too big/);

  // Rate limiter allows 10 uploads/hr per user and blocks 11th
  const limiter = new AvatarUploadRateLimiter();
  const baseMs = 1_700_000_000_000;
  for (let i = 0; i < 10; i += 1) {
    assert.equal(limiter.checkAndConsume('usr-rate', baseMs + i * 1000).allowed, true);
  }
  const eleventh = limiter.checkAndConsume('usr-rate', baseMs + 20_000);
  assert.equal(eleventh.allowed, false);
  assert.ok(eleventh.retryAfterSeconds > 0);
  // Other user unaffected
  assert.equal(limiter.checkAndConsume('usr-other', baseMs + 20_000).allowed, true);
});

test('avatar HTTP endpoints handle signup default, Series Vibes selection, invalid IDs, Sharp uploads, unauth, IDOR, cleanup & rate limit', async () => {
  const usersBackup = aurixDb.state.users.map((u) => ({ ...u }));
  const notifBackup = aurixDb.state.notifications.map((n) => ({ ...n }));
  const createdUserIds: string[] = [];

  const app = express();
  app.use(express.json());
  const auth = createAuthManager({
    sessionSecret: 'avatar-unit-test-secret-0123456789ab',
    allowedOrigins: new Set<string>(),
  });
  registerAuthRoutes(app, auth);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Unauthenticated upload -> 401
    const unauthForm = new FormData();
    unauthForm.append('file', new Blob(['fake'], { type: 'image/png' }), 'test.png');
    const unauthRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'POST',
      body: unauthForm,
    });
    assert.equal(unauthRes.status, 401);

    // Register two users; verify new account receives a random valid built-in avatar
    const regA = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Avatar Tester A',
        username: `avtest_a_${Date.now().toString().slice(-5)}`,
        email: `avtest_a_${Date.now()}@example.com`,
        password: 'Password1',
        confirmPassword: 'Password1',
      }),
    });
    assert.equal(regA.status, 201);
    const jsonA = (await regA.json()) as {
      token: string;
      user: { id: string; avatarId?: string | null; avatarUrl: string };
    };
    createdUserIds.push(jsonA.user.id);
    assert.ok(jsonA.user.avatarId && isValidBuiltInAvatarId(jsonA.user.avatarId));
    assert.equal(jsonA.user.avatarUrl, formatBuiltInAvatarUrl(jsonA.user.avatarId));

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Avatar Tester B',
        username: `avtest_b_${Date.now().toString().slice(-5)}`,
        email: `avtest_b_${Date.now()}@example.com`,
        password: 'Password1',
        confirmPassword: 'Password1',
      }),
    });
    assert.equal(regB.status, 201);
    const jsonB = (await regB.json()) as {
      token: string;
      user: { id: string; avatarId?: string | null; avatarUrl: string };
    };
    createdUserIds.push(jsonB.user.id);

    // 1. Saving a Series Vibes built-in avatar succeeds
    const svRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jsonA.token}`,
      },
      body: JSON.stringify({ avatarId: 'sv-cyberpunk-runner' }),
    });
    assert.equal(svRes.status, 200);
    const svJson = (await svRes.json()) as {
      user: { avatarId?: string | null; avatarUrl: string };
    };
    assert.equal(svJson.user.avatarId, 'sv-cyberpunk-runner');
    assert.equal(svJson.user.avatarUrl, 'aurix-avatar:sv-cyberpunk-runner');

    // 2. Invalid avatar IDs (URL, markup, unknown ID) rejected with 400
    for (const badId of ['https://evil.com/x.png', '<svg>bad</svg>', 'not-a-real-avatar']) {
      const badRes = await fetch(`${baseUrl}/api/profile/avatar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jsonA.token}`,
        },
        body: JSON.stringify({ avatarId: badId }),
      });
      assert.equal(badRes.status, 400);
    }

    // Also reject arbitrary avatarUrl injection via PATCH /api/profile
    const patchUrlRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jsonA.token}`,
      },
      body: JSON.stringify({ avatarUrl: 'https://evil.com/phish.png' }),
    });
    assert.equal(patchUrlRes.status, 400);

    // 3. Valid photo upload (PNG -> Sharp 256x256 WebP + served via safe route)
    const pngBuffer = await sharp({
      create: { width: 120, height: 120, channels: 4, background: { r: 220, g: 50, b: 90, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const validForm = new FormData();
    validForm.append('file', new Blob([new Uint8Array(pngBuffer)], { type: 'image/png' }), '../../evil.exe');
    const uploadRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jsonA.token}` },
      body: validForm,
    });
    assert.equal(uploadRes.status, 200);
    const uploadJson = (await uploadRes.json()) as {
      user: { id: string; avatarId?: string | null; avatarUrl: string };
    };
    assert.equal(uploadJson.user.avatarId, null);
    assert.ok(uploadJson.user.avatarUrl.startsWith(`/api/avatars/${jsonA.user.id}/avatar.webp?v=`));

    const storedPath = resolveLocalAvatarFilePath(jsonA.user.id);
    assert.ok(storedPath && fs.existsSync(storedPath), 'Expected uploaded avatar.webp to exist on disk');

    // Fetch served photo and verify nosniff + image/webp
    const imgGet = await fetch(`${baseUrl}${uploadJson.user.avatarUrl}`);
    assert.equal(imgGet.status, 200);
    assert.equal(imgGet.headers.get('content-type'), 'image/webp');
    assert.equal(imgGet.headers.get('x-content-type-options'), 'nosniff');

    // 4. Oversized file (>2 MB) rejected with 413
    const hugeBuf = Buffer.alloc(2 * 1024 * 1024 + 512, 0x33);
    const hugeForm = new FormData();
    hugeForm.append('file', new Blob([hugeBuf], { type: 'image/webp' }), 'huge.webp');
    const hugeRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jsonA.token}` },
      body: hugeForm,
    });
    assert.equal(hugeRes.status, 413);

    // 5. Wrong file type (spoofed MIME header + EXE/SVG/text bytes) rejected with 400
    for (const badPayload of [
      Buffer.from('MZ\x90\x00fake-executable-bytes'),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      Buffer.from('plain text masquerading as webp'),
    ]) {
      const badForm = new FormData();
      badForm.append('file', new Blob([badPayload], { type: 'image/webp' }), 'spoofed.webp');
      const badUploadRes = await fetch(`${baseUrl}/api/profile/avatar`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jsonA.token}` },
        body: badForm,
      });
      assert.equal(badUploadRes.status, 400);
    }

    // 6. IDOR attempt (User A passing targetUserId/userId of User B) rejected with 403 & User B untouched
    const userBBefore = aurixDb.state.users.find((u) => u.id === jsonB.user.id)?.avatarUrl;
    const idorForm = new FormData();
    idorForm.append('userId', jsonB.user.id);
    idorForm.append('file', new Blob([new Uint8Array(pngBuffer)], { type: 'image/png' }), 'takeover.png');
    const idorRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jsonA.token}` },
      body: idorForm,
    });
    assert.equal(idorRes.status, 403);
    assert.equal(
      aurixDb.state.users.find((u) => u.id === jsonB.user.id)?.avatarUrl,
      userBBefore
    );

    // 7. Removal cleanup: DELETE /api/profile/avatar deletes file & restores previous built-in avatar
    const delRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${jsonA.token}` },
    });
    assert.equal(delRes.status, 200);
    const delJson = (await delRes.json()) as {
      user: { avatarId?: string | null; avatarUrl: string };
    };
    assert.equal(delJson.user.avatarId, 'sv-cyberpunk-runner');
    assert.equal(delJson.user.avatarUrl, 'aurix-avatar:sv-cyberpunk-runner');
    assert.equal(fs.existsSync(storedPath!), false);

    // 8. Rate limit check on HTTP endpoint (10/hr/user)
    auth.avatarUploadLimiter.clearForTest();
    for (let i = 0; i < 10; i += 1) {
      const f = new FormData();
      f.append('file', new Blob([new Uint8Array(pngBuffer)], { type: 'image/png' }), `p${i}.png`);
      const r = await fetch(`${baseUrl}/api/profile/avatar`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jsonB.token}` },
        body: f,
      });
      assert.equal(r.status, 200);
    }
    const overLimitForm = new FormData();
    overLimitForm.append('file', new Blob([new Uint8Array(pngBuffer)], { type: 'image/png' }), 'over.png');
    const overLimitRes = await fetch(`${baseUrl}/api/profile/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jsonB.token}` },
      body: overLimitForm,
    });
    assert.equal(overLimitRes.status, 429);

    // Switching back to built-in cleans up stored photo too
    const pathB = resolveLocalAvatarFilePath(jsonB.user.id);
    assert.ok(pathB && fs.existsSync(pathB));
    const switchRes = await fetch(`${baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jsonB.token}`,
      },
      body: JSON.stringify({ avatarId: 'char-detective' }),
    });
    assert.equal(switchRes.status, 200);
    assert.equal(fs.existsSync(pathB!), false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const uid of createdUserIds) {
      const fp = resolveLocalAvatarFilePath(uid);
      if (fp && fs.existsSync(fp)) {
        try {
          fs.unlinkSync(fp);
          fs.rmdirSync(path.dirname(fp));
        } catch {
          // Ignore cleanup
        }
      }
    }
    aurixDb.state.users = usersBackup;
    aurixDb.state.notifications = notifBackup;
    aurixDb.save();
  }
});

test('resolveSessionSecret uses env secret when set and derives deterministic non-random keys across restarts when unset', () => {
  const prodFallbackA = resolveSessionSecret({
    envSecret: '',
    isProduction: true,
    env: { K_SERVICE: 'aurix-prod', APP_URL: 'https://aurix.run.app' },
  });
  const prodFallbackB = resolveSessionSecret({
    envSecret: '',
    isProduction: true,
    env: { K_SERVICE: 'aurix-prod', APP_URL: 'https://aurix.run.app' },
  });
  assert.equal(prodFallbackA.fromEnv, false);
  assert.equal(prodFallbackA.secret.length, 64);
  assert.equal(
    prodFallbackA.secret,
    prodFallbackB.secret,
    'Production fallback key must remain identical across restarts/revisions'
  );
  assert.match(prodFallbackA.warning || '', /SESSION_SECRET is not set in production/i);

  const prodOk = resolveSessionSecret({
    envSecret: 'a'.repeat(48),
    isProduction: true,
  });
  assert.equal(prodOk.secret, 'a'.repeat(48));
  assert.equal(prodOk.fromEnv, true);
  assert.equal(prodOk.warning, undefined);

  const devA = resolveSessionSecret({
    envSecret: '',
    isProduction: false,
    devSeed: 'fixed-dev-host',
  });
  const devB = resolveSessionSecret({
    envSecret: '',
    isProduction: false,
    devSeed: 'fixed-dev-host',
  });
  assert.equal(devA.secret, devB.secret, 'Dev secret must not randomize across restarts');
  assert.equal(devA.fromEnv, false);
  assert.ok(devA.warning);
});

test('Session cookie header sets 30-day persistent HttpOnly SameSite=Lax Path=/ attributes and Secure behind HTTPS', () => {
  const nowMs = Date.UTC(2026, 0, 1, 0, 0, 0);
  const header = buildSessionCookieHeader({
    token: 'abc.def',
    secure: true,
    nowMs,
  });
  assert.match(header, /aurix_session=abc\.def/);
  assert.match(header, /Path=\//);
  assert.match(header, /Max-Age=2592000/);
  assert.match(header, /Expires=Sat, 31 Jan 2026 00:00:00 GMT/);
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
  assert.match(header, /Secure/);

  const cleared = buildClearSessionCookieHeader({ secure: true });
  assert.match(cleared, /Max-Age=0/);
  assert.match(cleared, /Expires=Thu, 01 Jan 1970 00:00:00 GMT/);
  assert.match(cleared, /HttpOnly/);
  assert.match(cleared, /SameSite=Lax/);
  assert.match(cleared, /Secure/);
});

test('evaluatePersistenceStatus warns in production when Supabase is missing and passes when configured', () => {
  const prodMissing = evaluatePersistenceStatus({
    isProduction: true,
    supabaseConfigured: false,
  });
  assert.equal(prodMissing.mode, 'memory-ephemeral');
  assert.equal(prodMissing.accountsPersist, false);
  assert.match(prodMissing.warning || '', /will not persist/i);

  const prodReady = evaluatePersistenceStatus({
    isProduction: true,
    supabaseConfigured: true,
  });
  assert.equal(prodReady.mode, 'supabase');
  assert.equal(prodReady.accountsPersist, true);
  assert.equal(prodReady.warning, null);
});

test('embeddedSession helpers detect iframes, enforce same-origin credentials, only clear on 401, and expire tokens', () => {
  const fakeWin = {};
  assert.equal(isRunningInIframe({ self: fakeWin, top: fakeWin }), false);
  assert.equal(isRunningInIframe({ self: fakeWin, top: {} }), true);

  assert.equal(resolveFetchCredentials('/api/auth/me', 'https://aurix.app'), 'same-origin');
  assert.equal(
    resolveFetchCredentials('https://aurix.app/api/auth/me', 'https://aurix.app'),
    'same-origin'
  );
  assert.equal(
    resolveFetchCredentials('https://api.other.app/api/auth/me', 'https://aurix.app'),
    'include'
  );

  // Only genuine 401 should clear session — never network errors or 5xx
  assert.equal(shouldClearSessionOnStatus(401), true);
  assert.equal(shouldClearSessionOnStatus(0), false);
  assert.equal(shouldClearSessionOnStatus(undefined), false);
  assert.equal(shouldClearSessionOnStatus(500), false);
  assert.equal(shouldClearSessionOnStatus(502), false);
  assert.equal(shouldClearSessionOnStatus(503), false);

  const mem = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
    removeItem: (k) => void mem.delete(k),
  };

  saveEmbeddedSessionToken('tok-123.sig', 20_000, storage);
  assert.deepEqual(loadEmbeddedSessionToken(storage, 10_000), {
    token: 'tok-123.sig',
    expiresAt: 20_000,
  });
  assert.equal(loadEmbeddedSessionToken(storage, 25_000), null, 'Expired token must be purged');
  assert.equal(mem.size, 0);

  saveEmbeddedSessionToken('tok-456.sig', 50_000, storage);
  clearEmbeddedSessionToken(storage);
  assert.equal(loadEmbeddedSessionToken(storage, 10_000), null);
});

test('HTTP login persistence survives server restart, extends sliding 30-day expiry, sets Secure behind Render proxy, and never stores raw tokens on disk', async () => {
  const usersBackup = [...aurixDb.state.users];
  const notifBackup = [...aurixDb.state.notifications];
  const tmpSessionsFile = path.join(
    process.cwd(),
    '.aurix-data',
    `test-sessions-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.json`
  );
  const fixedSecret = 'test-fixed-session-secret-0123456789abcdef0123456789abcdef';

  const buildServer = () => {
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    const auth = createAuthManager({
      sessionSecret: fixedSecret,
      allowedOrigins: new Set(['https://aurix.onrender.com']),
      isProduction: false,
      sessionFilePath: tmpSessionsFile,
    });
    registerAuthRoutes(app, auth);
    const server = http.createServer(app);
    return { app, auth, server };
  };

  let server1: http.Server | null = null;
  let server2: http.Server | null = null;

  try {
    // 1. Start server instance #1 and register account behind simulated HTTPS reverse proxy
    const inst1 = buildServer();
    server1 = inst1.server;
    await new Promise<void>((resolve) => server1!.listen(0, '127.0.0.1', resolve));
    const port1 = (server1.address() as { port: number }).port;
    const baseUrl1 = `http://127.0.0.1:${port1}`;

    const suffix = `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;
    const regRes = await fetch(`${baseUrl1}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
        'X-Requested-With': 'AURIX-App',
      },
      body: JSON.stringify({
        displayName: 'Persist User',
        username: `persist_${suffix}`,
        email: `persist_${suffix}@example.com`,
        password: 'PersistPass123',
        confirmPassword: 'PersistPass123',
      }),
    });
    assert.equal(regRes.status, 201);
    const setCookie = regRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /aurix_session=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /Max-Age=2592000/);
    assert.match(setCookie, /Expires=/);
    assert.match(setCookie, /Secure/, 'Expected Secure attribute behind X-Forwarded-Proto: https');

    const regJson = (await regRes.json()) as {
      token: string;
      expiresAt: number;
      user: { id: string; username: string };
    };
    const cookiePair = setCookie.split(';')[0];

    // Confirm raw token is NEVER persisted in the session file (only tokenHash)
    const rawFileText = fs.readFileSync(tmpSessionsFile, 'utf-8');
    assert.equal(rawFileText.includes(regJson.token), false, 'Raw token must not be written to disk');
    assert.equal(rawFileText.includes(hashSessionToken(regJson.token)), true);

    // 2. Verify GET /api/auth/me works immediately on server #1
    const me1 = await fetch(`${baseUrl1}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(me1.status, 200);
    const me1Json = (await me1.json()) as { user: { id: string }; authMethod: string };
    assert.equal(me1Json.user.id, regJson.user.id);
    assert.equal(me1Json.authMethod, 'cookie');

    // Verify sliding session extension advances expiry after active interval
    const tokenHash = hashSessionToken(regJson.token);
    const rec = inst1.auth.activeSessions.get(tokenHash)!;
    const prevExpiry = rec.expiresAt;
    const futureNow = rec.lastActiveAt + SESSION_SLIDING_REFRESH_MS + 5_000;
    const extended = await inst1.auth.resolveSessionFromRequest(
      { headers: { cookie: cookiePair } } as express.Request,
      futureNow
    );
    assert.equal(extended.shouldRefreshCookie, true);
    assert.ok((extended.expiresAt || 0) > prevExpiry);
    assert.equal(extended.expiresAt, futureNow + SESSION_TTL_MS);

    // 3. Simulate full server restart (close server #1, start fresh server #2 with same fixed secret)
    await new Promise<void>((resolve) => server1!.close(() => resolve()));
    server1 = null;

    const inst2 = buildServer();
    server2 = inst2.server;
    await new Promise<void>((resolve) => server2!.listen(0, '127.0.0.1', resolve));
    const port2 = (server2.address() as { port: number }).port;
    const baseUrl2 = `http://127.0.0.1:${port2}`;

    // Cookie MUST still restore session on /api/auth/me after restart
    const meAfterRestart = await fetch(`${baseUrl2}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meAfterRestart.status, 200);
    const meAfterJson = (await meAfterRestart.json()) as { user: { id: string; username: string } };
    assert.equal(meAfterJson.user.id, regJson.user.id);

    // Embedded iframe Bearer fallback also survives restart
    const meBearer = await fetch(`${baseUrl2}/api/auth/me`, {
      headers: { Authorization: `Bearer ${regJson.token}` },
    });
    assert.equal(meBearer.status, 200);

    // 4. Logout revokes session so /api/auth/me now returns 401
    const logoutRes = await fetch(`${baseUrl2}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: cookiePair,
        'X-Requested-With': 'AURIX-App',
      },
    });
    assert.equal(logoutRes.status, 200);
    const clearHeader = logoutRes.headers.get('set-cookie') || '';
    assert.match(clearHeader, /Max-Age=0/);

    const meAfterLogout = await fetch(`${baseUrl2}/api/auth/me`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(meAfterLogout.status, 401);
  } finally {
    if (server1) await new Promise<void>((resolve) => server1!.close(() => resolve()));
    if (server2) await new Promise<void>((resolve) => server2!.close(() => resolve()));
    if (fs.existsSync(tmpSessionsFile)) {
      try {
        fs.unlinkSync(tmpSessionsFile);
      } catch {
        // Ignore cleanup failure
      }
    }
    aurixDb.state.users = usersBackup;
    aurixDb.state.notifications = notifBackup;
    aurixDb.save();
  }
});

test('YouTubeQuotaManager tracks endpoint unit costs, stops search.list at 8,000 units, and resets on next Pacific day', () => {
  const day1 = Date.UTC(2026, 6, 10, 18, 0, 0); // 11:00 PT
  const day2 = Date.UTC(2026, 6, 11, 18, 0, 0); // Next day PT
  const manager = new YouTubeQuotaManager({ nowMs: day1 });

  assert.equal(SEARCH_LIST_COST, 100);
  assert.equal(VIDEOS_LIST_COST, 1);
  assert.equal(PLAYLIST_ITEMS_LIST_COST, 1);
  assert.equal(DAILY_SEARCH_SOFT_LIMIT, 8000);

  assert.equal(manager.canCallSearch(day1), true);
  // 79 search.list calls = 7,900 units + 1 videos.list + 1 playlistItems.list = 7,902 units
  for (let i = 0; i < 79; i += 1) {
    manager.recordUsage('search.list', undefined, day1);
  }
  manager.recordUsage('videos.list', undefined, day1);
  manager.recordUsage('playlistItems.list', undefined, day1);
  assert.equal(manager.getStatus(day1).unitsUsed, 7902);
  assert.equal(manager.canCallSearch(day1), false, 'Next 100-unit search would exceed 8,000 soft limit');

  // Record 1 more search directly -> crosses 8,000 and sets friendly message
  manager.recordUsage('search.list', undefined, day1);
  const limited = manager.getStatus(day1);
  assert.equal(limited.unitsUsed, 8002);
  assert.equal(limited.quotaLimited, true);
  assert.equal(limited.message, QUOTA_LIMITED_USER_MESSAGE);
  assert.equal(limited.message, 'Search is limited right now, showing saved results.');

  // Low-cost videos.list (1 unit) still allowed under 9,800 hard limit
  assert.equal(manager.canCallLowCost(VIDEOS_LIST_COST, day1), true);

  // Next Pacific day resets counters cleanly
  assert.notEqual(getYouTubeQuotaDateKey(day1), getYouTubeQuotaDateKey(day2));
  const resetStatus = manager.getStatus(day2);
  assert.equal(resetStatus.unitsUsed, 0);
  assert.equal(resetStatus.quotaLimited, false);
  assert.equal(manager.canCallSearch(day2), true);

  // Upstream 403 quotaExhausted immediately blocks search.list
  manager.markApiQuotaExhausted(day2);
  assert.equal(manager.canCallSearch(day2), false);
  assert.equal(manager.getStatus(day2).message, QUOTA_LIMITED_USER_MESSAGE);
});

test('SharedSearchQueryCache normalizes query keys across users and expires after 24 hours', () => {
  const cache = new SharedSearchQueryCache();
  const t0 = Date.UTC(2026, 6, 10, 12, 0, 0);

  const keyA = normalizeSearchCacheKey('  Anirudh   Ravichander! ', 'global');
  const keyB = normalizeSearchCacheKey('anirudh ravichander', 'global');
  assert.equal(keyA, keyB);

  const samplePayload = { songs: [], artists: [], albums: [] };
  cache.set(keyA, samplePayload, t0);
  assert.deepEqual(cache.get(keyB, t0 + 60_000), samplePayload);

  // Still valid just before 24h
  assert.ok(cache.get(keyB, t0 + SEARCH_CACHE_TTL_MS - 1000));
  // Expired after 24h
  assert.equal(cache.get(keyB, t0 + SEARCH_CACHE_TTL_MS + 1000), null);
});

test('resolveSingleTrackYouTubeVideo uses permanent cache first, respects 8,000-unit cap, and never leaks raw YouTube errors', async () => {
  const permanentCache = new Map<string, Awaited<ReturnType<typeof resolveSingleTrackYouTubeVideo>>['track']>();
  const nowMs = Date.UTC(2026, 6, 12, 18, 0, 0);
  const quota = new YouTubeQuotaManager({ nowMs });
  let fetchCount = 0;

  const mockFetch: typeof fetch = async (input) => {
    fetchCount += 1;
    const url = String(input);
    if (url.includes('/search?')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: { videoId: 'AbCdEfGh123' },
              snippet: {
                title: 'Butta Bomma - Official Audio | Thaman S | Armaan Malik',
                channelTitle: 'Aditya Music',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/videos?')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'AbCdEfGh123',
              snippet: {
                title: 'Butta Bomma - Official Audio | Thaman S | Armaan Malik',
                channelTitle: 'Aditya Music',
                channelId: 'UC_aditya',
                categoryId: '10',
                publishedAt: '2024-01-01T00:00:00Z',
                thumbnails: { high: { url: 'https://i.ytimg.com/vi/AbCdEfGh123/hqdefault.jpg' } },
              },
              contentDetails: { duration: 'PT3M18S' },
              status: { embeddable: true, privacyStatus: 'public' },
              statistics: { viewCount: '5000000' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  // 1. First tap (cache miss): calls search.list (100u) + videos.list (1u) and saves permanently
  const first = await resolveSingleTrackYouTubeVideo(
    {
      title: 'Butta Bomma',
      artistName: 'Armaan Malik',
      albumTitle: 'Ala Vaikunthapurramuloo',
      durationSeconds: 198,
      coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/test/600x600bb.jpg',
    },
    {
      apiKey: 'test-key-1234',
      fetchFn: mockFetch,
      quotaManager: quota,
      nowMs,
      getCachedMatch: (t: string, a: string) => permanentCache.get(`${t}|${a}`) ?? null,
      onCacheSave: (t: string, a: string, track) => permanentCache.set(`${t}|${a}`, track),
    }
  );
  assert.equal(first.fromCache, false);
  assert.equal(first.track?.youtubeVideoId, 'AbCdEfGh123');
  assert.equal(fetchCount, 2);
  assert.equal(quota.getStatus(nowMs).unitsUsed, 101);
  assert.equal(permanentCache.get('Butta Bomma|Armaan Malik')?.youtubeVideoId, 'AbCdEfGh123');

  // 2. Second tap (cache hit): 0 fetch calls, 0 quota units!
  const second = await resolveSingleTrackYouTubeVideo(
    {
      title: 'Butta Bomma',
      artistName: 'Armaan Malik',
      albumTitle: 'Ala Vaikunthapurramuloo',
      durationSeconds: 198,
      coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/test/600x600bb.jpg',
    },
    {
      apiKey: 'test-key-1234',
      fetchFn: mockFetch,
      quotaManager: quota,
      nowMs,
      getCachedMatch: (t: string, a: string) => permanentCache.get(`${t}|${a}`) ?? null,
    }
  );
  assert.equal(second.fromCache, true);
  assert.equal(second.track?.youtubeVideoId, 'AbCdEfGh123');
  assert.equal(fetchCount, 2, 'Cache hit must not call fetch');
  assert.equal(quota.getStatus(nowMs).unitsUsed, 101, 'Cache hit must consume 0 quota units');

  // 3. When daily quota reaches 8,000, stops search.list and returns friendly message
  for (let i = 0; i < 80; i += 1) quota.recordUsage('search.list', undefined, nowMs);
  const blocked = await resolveSingleTrackYouTubeVideo(
    { title: 'Uncached Song', artistName: 'Arijit Singh' },
    {
      apiKey: 'test-key-1234',
      fetchFn: mockFetch,
      quotaManager: quota,
      nowMs,
      getCachedMatch: () => null,
    }
  );
  assert.equal(blocked.track, null);
  assert.equal(blocked.quotaLimited, true);
  assert.equal(blocked.notice, 'Search is limited right now, showing saved results.');
  assert.equal(fetchCount, 2, 'Blocked search must not call YouTube fetch');

  // 4. Upstream 403 quotaExceeded raw Google error is NEVER returned to callers
  const freshQuota = new YouTubeQuotaManager({ nowMs });
  const errorFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 403,
          message:
            'The request cannot be completed because you have exceeded your <a href="/youtube/v3/getting-started#quota">quota</a>.',
          errors: [{ reason: 'quotaExceeded' }],
        },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );
  const quotaErrRes = await resolveSingleTrackYouTubeVideo(
    { title: 'Kesariya', artistName: 'Arijit Singh' },
    {
      apiKey: 'test-key-1234',
      fetchFn: errorFetch,
      quotaManager: freshQuota,
      nowMs,
      getCachedMatch: () => null,
    }
  );
  assert.equal(quotaErrRes.track, null);
  assert.equal(quotaErrRes.quotaLimited, true);
  assert.equal(quotaErrRes.notice, 'Search is limited right now, showing saved results.');
  assert.equal(freshQuota.canCallSearch(nowMs), false);
});

test('fetchIndustryTrendingFeed uses 1-unit label playlists and iTunes fallback with zero search.list calls', async () => {
  clearIndustryTrendingCacheForTest();
  let playlistCalls = 0;

  const feed = await fetchIndustryTrendingFeed('tollywood', {
    nowMs: Date.UTC(2026, 6, 15, 10, 0, 0),
    cachedCatalog: [],
    fetchAppleRss: async () => [
      {
        title: 'Devara Title Song',
        artistName: 'Anirudh Ravichander',
        albumTitle: 'Devara',
        artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/devara/600x600bb.jpg',
        durationSeconds: 215,
        genre: 'Telugu',
        industry: 'tollywood',
      },
    ],
    fetchItunesIndustry: async (_ind, rss) => rss,
    fetchLabelPlaylist: async (_playlistId: string) => {
      playlistCalls += 1;
      return {
        videos: [
          {
            id: 'tolpl012345',
            title: 'Telugu Label Hit 1 - Official Audio | Thaman S',
            channelTitle: 'Aditya Music',
            publishedAt: '2025-02-01T00:00:00Z',
            durationSeconds: 220,
            thumbnailUrl: 'https://i.ytimg.com/vi/tolpl012345/hqdefault.jpg',
            viewCount: 500000,
            embeddable: true,
          },
          {
            id: 'tolpl112345',
            title: 'Telugu Label Hit 2 - Lyrical | Devi Sri Prasad',
            channelTitle: 'Aditya Music',
            publishedAt: '2025-02-02T00:00:00Z',
            durationSeconds: 235,
            thumbnailUrl: 'https://i.ytimg.com/vi/tolpl112345/hqdefault.jpg',
            viewCount: 400000,
            embeddable: true,
          },
        ],
      };
    },
  });

  assert.ok(playlistCalls >= 1, 'Expected 1-unit label playlist loader to run');
  assert.ok(feed.tracks.length >= 3, 'Expected label playlist tracks + iTunes chart song');
  assert.ok(
    feed.tracks.some((t) => t.title === 'Devara Title Song' && t.source === 'itunes'),
    'Uncached Apple RSS song should surface as clean tap-to-resolve iTunes track'
  );
  assert.ok(
    feed.tracks.some((t) => t.source === 'youtube' && t.youtubeVideoId === 'tolpl012345'),
    'Verified label playlist upload should be ready to stream immediately'
  );
  clearIndustryTrendingCacheForTest();
});

test('mergeAndDedupeGlobalSearch prefers cached playable YouTube track over iTunes duplicate while keeping crisp artwork', () => {
  const merged = mergeAndDedupeGlobalSearch({
    query: 'kesariya',
    localTracks: [
      {
        id: 'yt-BddP6PYo2gs',
        title: 'Kesariya',
        artistId: 'yt-art-arijit-singh',
        artistName: 'Arijit Singh',
        albumId: 'yt-alb-brahmastra',
        albumTitle: 'Brahmastra',
        genre: 'Bollywood',
        region: 'India',
        industry: 'bollywood',
        durationSeconds: 268,
        audioUrl: 'https://www.youtube.com/watch?v=BddP6PYo2gs',
        youtubeVideoId: 'BddP6PYo2gs',
        coverUrl: 'https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg',
        playCount: 999999,
        createdAt: '2022-07-17',
        moods: ['Bollywood'],
        source: 'youtube',
        approvalStatus: 'approved',
        rights: {
          licenseType: 'YouTube Official Stream',
          rightsHolder: 'Sony Music India',
          territories: ['Worldwide'],
          verified: true,
        },
      },
    ],
    localArtists: [],
    localAlbums: [],
    itunesTracks: [
      {
        id: 'itunes-123456',
        title: 'Kesariya',
        artistId: 'itunes-art-1',
        artistName: 'Arijit Singh',
        albumId: 'itunes-alb-1',
        albumTitle: 'Brahmastra (Original Motion Picture Soundtrack)',
        genre: 'Bollywood',
        region: 'India',
        industry: 'bollywood',
        durationSeconds: 268,
        audioUrl: '',
        coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/kesariya/600x600bb.jpg',
        playCount: 0,
        createdAt: '2022-07-17',
        moods: ['Bollywood'],
        source: 'itunes',
        needsVideoResolution: true,
        approvalStatus: 'approved',
        rights: {
          licenseType: 'Official Catalog Metadata',
          rightsHolder: 'Arijit Singh',
          territories: ['IN'],
          verified: true,
        },
      },
    ],
  });

  assert.equal(merged.songs.length, 1, 'Duplicate iTunes + YouTube song should collapse to 1 row');
  assert.equal(merged.songs[0].youtubeVideoId, 'BddP6PYo2gs', 'Should keep playable YouTube video ID');
  assert.equal(
    merged.songs[0].coverUrl,
    'https://is1-ssl.mzstatic.com/image/thumb/kesariya/600x600bb.jpg',
    'Should upgrade to crisp square iTunes artwork'
  );
});

test('sanitizePersistedCatalog retains valid cached fallback YouTube video IDs across restarts to save quota', () => {
  const { cleaned } = sanitizePersistedCatalog({
    users: [],
    artists: [],
    albums: [],
    tracks: [],
    lyrics: {},
    playlists: [],
    favourites: {},
    likedPlaylists: {},
    follows: {},
    listeningHistory: [],
    friendRequests: [],
    friendships: [],
    jamRooms: [],
    notifications: [],
    reports: [],
    adminAuditLogs: [],
    adminPasscodeHash: null,
    matchedVideoCache: {
      'devara title song::anirudh ravichander': {
        id: 'yt-Devara12345',
        title: 'Devara Title Song',
        artistId: 'yt-art-anirudh',
        artistName: 'Anirudh Ravichander',
        albumId: 'yt-alb-devara',
        albumTitle: 'Devara',
        genre: 'Tollywood',
        region: 'India',
        industry: 'tollywood',
        durationSeconds: 215,
        audioUrl: 'https://www.youtube.com/watch?v=Devara12345',
        youtubeVideoId: 'Devara12345',
        coverUrl: 'https://i.ytimg.com/vi/Devara12345/hqdefault.jpg',
        playCount: 120000,
        createdAt: '2025-02-01',
        moods: ['Tollywood'],
        source: 'youtube',
        isAudioFallback: true,
        approvalStatus: 'approved',
        rights: {
          licenseType: 'YouTube Official Stream',
          rightsHolder: 'T-Series Telugu',
          territories: ['Worldwide'],
          verified: true,
        },
      },
      'excluded bad track::unknown': {
        id: 'itunes-only-1',
        title: 'Excluded Non-YouTube Track',
        artistId: 'it-1',
        artistName: 'Unknown',
        albumId: 'it-alb-1',
        albumTitle: 'None',
        genre: 'Pop',
        region: 'India',
        durationSeconds: 180,
        audioUrl: '',
        coverUrl: '',
        playCount: 0,
        createdAt: '2025-01-01',
        moods: ['Pop'],
        source: 'itunes',
        approvalStatus: 'approved',
        rights: {
          licenseType: 'Official Catalog Metadata',
          rightsHolder: 'Unknown',
          territories: ['IN'],
          verified: true,
        },
      },
    },
    searchQueryCache: {},
    youtubeDailyQuota: null,
  });

  assert.ok(
    cleaned.matchedVideoCache['devara title song::anirudh ravichander'],
    'Valid fallback YouTube video match should survive server restart'
  );
  assert.equal(
    cleaned.matchedVideoCache['excluded bad track::unknown'],
    undefined,
    'Non-YouTube entry should still be stripped from matchedVideoCache'
  );
});








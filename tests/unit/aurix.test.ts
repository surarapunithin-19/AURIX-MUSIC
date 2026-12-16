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
  buildTrackShareUrl,
  cleanAlbumSubtitle,
  cleanShareTitle,
  extractReleaseYear,
} from '../../src/utils/songTitleClean';
import { computeLiquidGlassTint, LIQUID_GLASS_TOKENS } from '../../src/utils/liquidGlass';
import {
  buildImageProxyUrl,
  canvasToShareBlob,
  fitTitleLines,
  getExportFileExtension,
  getExportMimeType,
  getShareCardDimensions,
  renderShareCardToCanvas,
  SHARE_GALLERY_FALLBACK_TIP,
  SHARE_LINK_COPIED_TOAST,
  shareOrDownloadCard,
  SNAPCHAT_LINK_HINT,
  STICKER_CARD_WIDTH,
  STICKER_CORNER_RADIUS,
  STICKER_PIXEL_RATIO,
  STICKER_TRANSPARENT_MARGIN,
  STORY_EXPORT_HEIGHT,
  STORY_EXPORT_WIDTH,
  STORY_JPEG_QUALITY,
} from '../../src/utils/shareCardCanvas';
import {
  buildTrackFromShareLink,
  computeSongShareKey,
  createOrReuseSongShareLink,
  generateShortShareCode,
  injectShortLinkOpenGraphMeta,
  isValidShareCode,
  resolveSongShareCode,
  sanitizePublicShareLink,
  SHARE_CODE_REGEX,
  SHARE_LINK_HOURLY_LIMIT,
  ShareLinkCreationRateLimiter,
  type ShareLinkPersistenceAdapter,
  type StoredSongShareLink,
} from '../../server/shareLinks';
import {
  buildShortSongUrl,
  consumePendingShareCode,
  formatOpenedByFriendsLabel,
  formatReadableShortLink,
  getPendingShareCode,
  parseSongSharePath,
  resolveAutoplayOutcome,
  savePendingShareCode,
} from '../../src/utils/songShareLink';
import {
  buildSongStationFromCacheAndItunes,
  fetchProxiedArtwork,
  fetchTrackCreditsFromItunes,
  injectTrackOpenGraphMeta,
  validateImageProxyUrl,
  validateTrackId,
} from '../../server/mediaProxyAndOg';
import {
  mapYouTubeVideoToTrack,
  parseIso8601Duration,
  parseYouTubeTitleAndArtist,
} from '../../src/utils/youtubeParsing';
import {
  buildYouTubeFallbackUrl,
  rankYouTubeAudioCandidates,
} from '../../src/utils/audioMatching';
import {
  classifyYouTubeIframeError,
  decidePlaybackErrorRecovery,
  getPlaybackLoadStage,
  MAX_CONSECUTIVE_AUTO_SKIPS,
  PLAYBACK_CANT_LOAD_MESSAGE,
  PLAYBACK_LOAD_SLOW_MS,
  PLAYBACK_LOAD_TIMEOUT_MS,
  PLAYBACK_STILL_LOADING_MESSAGE,
  QUEUE_PREFETCH_COUNT,
  selectNextQueuePrefetchTargets,
} from '../../src/utils/playbackLoading';
import {
  fetchYouTubePlaylistVideos,
  OFFICIAL_LABEL_UPLOAD_PLAYLISTS,
  resolveSingleTrackYouTubeVideo,
  sanitizeYouTubeErrorMessage,
} from '../../server/youtube';
import {
  DAILY_SEARCH_SOFT_LIMIT,
  getYouTubeQuotaDateKey,
  normalizeSearchCacheKey,
  parseYouTubeApiKeys,
  PLAYBACK_QUOTA_EXCEEDED_MESSAGE,
  PLAYBACK_UNEMBEDDABLE_MESSAGE,
  PLAYLIST_ITEMS_LIST_COST,
  QUOTA_LIMITED_USER_MESSAGE,
  SEARCH_CACHE_TTL_MS,
  SEARCH_LIST_COST,
  SharedSearchQueryCache,
  VIDEOS_LIST_COST,
  YouTubeApiKeyPool,
  YouTubeQuotaManager,
} from '../../server/youtubeQuota';
import {
  evaluateOwnerAdminAccess,
  extractTrustedClientIp,
  hashSessionToken,
  normalizeAdminPath,
  parseDeviceNameFromUserAgent,
  resolvePrivateAdminPath,
  resolveServerMode,
  resolveSessionSecret,
  resolveSubdirWithFallback,
  signSessionToken,
  verifyAdminPasscode,
  verifySessionTokenSignature,
} from '../../server/security';
import { registerAdminRoutes } from '../../server/adminRoutes';
import {
  buildDailyStatsCsv,
  buildUsersCsv,
  filterBlockedTracks,
  generateTemporaryPassword,
  getActiveAnnouncement,
  isArtistBlocked,
  isTrackBlocked,
  maskJamRoomCode,
  sanitizeServerErrorMessage,
} from '../../server/adminMetrics';
import {
  clearAllUserLocalCaches,
  USER_SCOPED_LOCAL_STORAGE_KEYS,
} from '../../src/utils/userCacheCleanup';
import { saveAppStateToSupabase, toStableUuid } from '../../server/supabaseSync';
import { resolveApiUrl, resolveJamWebSocketUrl } from '../../src/utils/endpoints';
import {
  buildSearchSuggestions,
  computeSuggestionsMaxHeight,
  getSearchViewMode,
  SEARCH_Z_INDEX,
  SUGGESTION_MAX_ROWS,
  SUGGESTION_ROW_HEIGHT_PX,
} from '../../src/utils/searchSuggestions';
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
import { WebSocket } from 'ws';
import {
  advanceJamRoomTrack,
  attachJamWebSocketServer,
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
  ADMIN_UNLOCK_TTL_MS,
  AuthRateLimiter,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  hashPasswordBcrypt,
  SESSION_SLIDING_REFRESH_MS,
  SESSION_TTL_MS,
  SignupQuotaLimiter,
  verifyPasswordHash,
} from '../../server/authSecurity';
import {
  createAuthManager,
  registerAuthRoutes,
  type SessionPersistenceAdapter,
} from '../../server/authRoutes';
import {
  aurixDb,
  createEmptyDatabase,
  evaluatePersistenceStatus,
  hashSecret,
  sanitizePersistedCatalog,
  type StoredUser,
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
  FOUR_INDUSTRIES,
  INDUSTRY_OPTIONS,
  isExcludedTrendingCandidate,
  matchesNotInterested,
} from '../../src/utils/industryTrending';
import {
  clearIndustryTrendingCacheForTest,
  exportIndustryTrendingCache,
  fetchIndustryTrendingFeed,
  hydrateIndustryTrendingCache,
  INDUSTRY_CACHE_TTL_MS,
  normalizeIndustryFilter,
  prewarmIndustryTrending,
  REBELWOOD_CACHE_TTL_MS,
  startTrendingPrewarmScheduler,
} from '../../server/industryTrending';
import {
  dedupeRebelwoodTracks,
  formatRebelwoodSongTitle,
  groupRebelwoodByMovie,
  isBgmOrScoreTrack,
  isDiscoverablePrabhasTeluguAlbum,
  normalizeRebelwoodTrackFromLookup,
  PRABHAS_SEED_FILMS,
  selectBestAlbumForSeedFilm,
  sortRebelwoodTracks,
} from '../../src/utils/rebelwood';
import {
  dedupeBobTracks,
  groupBobByMovie,
  isBobCompilationTitle,
  isDiscoverableMaheshBabuTeluguAlbum,
  MAHESH_BABU_SEED_FILMS,
  normalizeBobTrackFromLookup,
  selectBestAlbumForMaheshBabuFilm,
  sortBobTracks,
} from '../../src/utils/bob';
import { StaleWhileRevalidateCache } from '../../server/homeCache';
import { registerHomeRoutes } from '../../server/homeRoutes';
import {
  buildHomeFeedFromCache,
  createServerWakeTracker,
  HOME_CACHE_STORAGE_KEY,
  loadHomeCache,
  loadStartupHomeCache,
  runWithTimeout,
  saveHomeCache,
  SECTION_TIMEOUT_MS,
  SectionTimeoutError,
  SERVER_WAKE_DELAY_MS,
  SERVER_WAKE_MESSAGE,
} from '../../src/utils/homeCache';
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
import {
  addCollaboratorToPlaylist,
  applyPlaylistTracksMutation,
  areAcceptedFriends,
  buildFriendsActivityFeed,
  canEditPlaylistTracks,
  canManagePlaylistMetadata,
  canViewFriendActivity,
  canViewPlaylist,
  generateJamRoomCode,
  generatePlaylistInviteCode,
  isStrictPlaylistOwner,
  MAX_JAM_PARTICIPANTS,
  MAX_PLAYLIST_COLLABORATORS,
  MAX_PLAYLIST_TRACKS,
  pickSongOfTheDay,
  SONG_OF_THE_DAY_NO_REPEAT_DAYS,
  validateFeedbackPayload,
} from '../../server/socialAndCollab';
import {
  countRecentUserPushDeliveries,
  dispatchPushToUser,
  isPushCategoryEnabled,
  isWithinQuietHours,
  MAX_PUSH_PER_HOUR_PER_USER,
  pushSubscriptionInputSchema,
} from '../../server/pushService';
import {
  MISSING_GEMINI_TRANSLIT_MESSAGE,
  transliterateTrackLyrics,
} from '../../server/transliteration';
import {
  detectIndicScript,
  transliterateIndicText,
  transliterateLyricLinesRuleBased,
} from '../../src/utils/indicTransliteration';
import {
  computeListeningStats,
  computeListeningStreak,
  isHistoryEntryCountedPlay,
} from '../../src/utils/listeningStats';
import {
  buildJamJoinUrl,
  buildPlaylistInviteUrl,
  extractJamCodeFromQrText,
  parseSocialDeepLinkPath,
} from '../../src/utils/deepLinkRoutes';
import type {
  Album,
  Artist,
  ArtistReleaseAlertRecord,
  FilmIndustry,
  JamRoom,
  ListeningHistoryEntry,
  Playlist,
  PlaylistImportUsageRecord,
  PushDeliveryLogEntry,
  SongOfTheDayRecord,
  StoredPushSubscription,
  Track,
  TransliterationCacheRecord,
  UserPreferences,
  UserProfile,
} from '../../src/types/aurix';
import {
  computeFriendBlend,
  formatFriendBlendForViewer,
  getRemainingDailyImports,
  matchImportedPlaylistItems,
  MAX_DAILY_PLAYLIST_IMPORTS,
  MAX_PLAYLIST_IMPORT_TRACKS,
  parseYouTubePlaylistUrl,
} from '../../server/blendAndImport';
import {
  ACHIEVEMENT_BADGES,
  evaluateAchievementsForUser,
} from '../../src/utils/achievements';
import {
  clearArtistReleaseCacheForTest,
  fetchRecentItunesReleasesForArtist,
  MAX_RELEASE_ALERTS_PER_USER_PER_DAY,
  runArtistReleaseCheckCycle,
} from '../../server/releaseMonitor';
import { registerFeatureRoutes } from '../../server/featureRoutes';
import {
  ALLU_ARJUN_SEED_FILMS,
  dedupeBhaaiTracks,
  formatBhaaiSongTitle,
  groupBhaaiByMovie,
  isDiscoverableAlluArjunTeluguAlbum,
  normalizeBhaaiTrackFromLookup,
  selectBestAlbumForAlluArjunFilm,
  sortBhaaiTracks,
} from '../../src/utils/bhaai';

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

test('evaluateOwnerAdminAccess enforces env allowlist only (never DB roles) and optional IP rule', () => {
  const env = {
    ADMIN_USERNAMES: 'Owner_One, second_owner ',
    ADMIN_EMAILS: 'owner@aurix.app',
    ADMIN_IPS: '203.0.113.5, 198.51.100.20',
  };

  // Non-allowlisted user is ALWAYS denied even if DB roles contain 'admin'
  const dbAdminOnly = evaluateOwnerAdminAccess({
    user: { id: 'usr-imp', username: 'impostor', email: 'impostor@example.com' },
    env,
    clientIp: '203.0.113.5',
    enforceIpRule: false,
  });
  assert.equal(dbAdminOnly.allowed, false);
  assert.equal(dbAdminOnly.isAllowlisted, false);
  assert.equal(dbAdminOnly.reason, 'not_in_allowlist');

  // Allowlisted username (case-insensitive) succeeds when IP rule is off
  const byUsername = evaluateOwnerAdminAccess({
    user: { id: 'usr-own1', username: 'owner_one', email: 'other@example.com' },
    env,
    clientIp: '192.0.2.99',
    enforceIpRule: false,
  });
  assert.equal(byUsername.allowed, true);
  assert.equal(byUsername.isAllowlisted, true);

  // Allowlisted email succeeds when IP matches
  const byEmailIpMatch = evaluateOwnerAdminAccess({
    user: { id: 'usr-own2', username: 'different', email: 'OWNER@AURIX.APP', emailVerified: true },
    env,
    clientIp: '::ffff:203.0.113.5',
    enforceIpRule: true,
  });
  assert.equal(byEmailIpMatch.allowed, true);
  assert.equal(byEmailIpMatch.isAllowlisted, true);

  // Allowlisted owner from non-listed IP is blocked when IP rule is ON
  const ipBlocked = evaluateOwnerAdminAccess({
    user: { id: 'usr-own1', username: 'owner_one', email: 'owner@aurix.app' },
    env,
    clientIp: '192.0.2.99',
    enforceIpRule: true,
  });
  assert.equal(ipBlocked.allowed, false);
  assert.equal(ipBlocked.ipBlocked, true);
  assert.equal(ipBlocked.reason, 'ip_not_allowed');

  // Empty allowlist denies everyone
  const unsetEnv = evaluateOwnerAdminAccess({
    user: { id: 'usr-own1', username: 'owner_one', email: 'owner@aurix.app' },
    env: {},
    clientIp: '203.0.113.5',
    enforceIpRule: false,
  });
  assert.equal(unsetEnv.allowed, false);
  assert.equal(unsetEnv.reason, 'not_in_allowlist');

  // Passcode verifier + helpers
  assert.equal(
    verifyAdminPasscode({ envPasscode: 'ultra-secret-pass', providedPasscode: 'ultra-secret-pass' }).ok,
    true
  );
  assert.equal(
    verifyAdminPasscode({ envPasscode: 'ultra-secret-pass', providedPasscode: 'wrong-pass' }).ok,
    false
  );
  assert.equal(verifyAdminPasscode({ envPasscode: '', providedPasscode: 'anything' }).ok, false);
  assert.equal(normalizeAdminPath('/ops-9f4c'), '/ops-9f4c');
  assert.equal(normalizeAdminPath(''), '/admin');
  assert.equal(
    parseDeviceNameFromUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    ),
    'Safari on iPhone'
  );
  assert.equal(
    parseDeviceNameFromUserAgent(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
    ),
    'Chrome on Android'
  );
  assert.equal(extractTrustedClientIp({ ip: '::ffff:203.0.113.42' }), '203.0.113.42');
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
    assert.match(cookieHeader, /Max-Age=31536000/);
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
      assert.equal(badLoginJson.error, 'Wrong password');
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

test('Session cookie header sets 365-day persistent HttpOnly SameSite=Lax Path=/ attributes and Secure behind HTTPS', () => {
  const nowMs = Date.UTC(2026, 0, 1, 0, 0, 0);
  const header = buildSessionCookieHeader({
    token: 'abc.def',
    secure: true,
    nowMs,
  });
  assert.match(header, /aurix_session=abc\.def/);
  assert.match(header, /Path=\//);
  assert.match(header, /Max-Age=31536000/);
  assert.match(header, /Expires=Fri, 01 Jan 2027 00:00:00 GMT/);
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
    assert.match(setCookie, /Max-Age=31536000/);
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

  // 3. When daily quota reaches 8,000, stops search.list and returns specific playback quota message
  for (let i = 0; i < 80; i += 1) quota.recordUsage('search.list', undefined, nowMs);
  const blocked = await resolveSingleTrackYouTubeVideo(
    { title: 'Uncached Song', artistName: 'Arijit Singh' },
    {
      apiKey: 'test-key-1234',
      keyPool: new YouTubeApiKeyPool(nowMs),
      fetchFn: mockFetch,
      quotaManager: quota,
      nowMs,
      getCachedMatch: () => null,
    }
  );
  assert.equal(blocked.track, null);
  assert.equal(blocked.quotaLimited, true);
  assert.equal(blocked.reason, 'quota_exceeded');
  assert.equal(blocked.notice, PLAYBACK_QUOTA_EXCEEDED_MESSAGE);
  assert.match(blocked.youtubeUrl, /^https:\/\/www\.youtube\.com\//);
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
      keyPool: new YouTubeApiKeyPool(nowMs),
      fetchFn: errorFetch,
      quotaManager: freshQuota,
      nowMs,
      getCachedMatch: () => null,
    }
  );
  assert.equal(quotaErrRes.track, null);
  assert.equal(quotaErrRes.quotaLimited, true);
  assert.equal(quotaErrRes.reason, 'quota_exceeded');
  assert.equal(quotaErrRes.notice, PLAYBACK_QUOTA_EXCEEDED_MESSAGE);
  assert.ok(!String(quotaErrRes.notice).includes('exceeded your'));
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

test('cleanShareTitle strips YouTube/video noise while keeping real song titles and builds clean deep-link URLs', () => {
  assert.equal(
    cleanShareTitle('Kesariya (Official Video) | Brahmāstra | Ranbir Kapoor | 4K', 'Arijit Singh'),
    'Kesariya'
  );
  assert.equal(
    cleanShareTitle('Anirudh Ravichander - Hukum [Official Lyric Video] (HD)', 'Anirudh Ravichander'),
    'Hukum'
  );
  assert.equal(
    cleanShareTitle('Devara Title Song (Full Video Song) #Devara', 'Anirudh Ravichander'),
    'Devara Title Song'
  );
  assert.equal(
    cleanShareTitle('Chuttamalle (From "Devara Part 1") [Official Audio]', 'Shilpa Rao'),
    'Chuttamalle (From "Devara Part 1")'
  );
  assert.equal(
    cleanAlbumSubtitle('Brahmastra (Original Motion Picture Soundtrack)', 'Kesariya', 'Arijit Singh'),
    'Brahmastra'
  );
  assert.equal(extractReleaseYear('2024-09-27T07:00:00Z'), '2024');
  assert.equal(
    buildTrackShareUrl('https://aurix.app/', 'yt-BddP6PYo2gs'),
    'https://aurix.app/?track=yt-BddP6PYo2gs'
  );
});

test('computeLiquidGlassTint auto-darkens bright covers for >= 4.5:1 white text contrast and falls back cleanly in reduced-effects mode', () => {
  const brightTint = computeLiquidGlassTint([250, 244, 196], { reduceEffects: false });
  assert.equal(brightTint.wasDarkened, true, 'Bright pastel album color should be darkened automatically');
  assert.ok(
    brightTint.estimatedContrast >= 4.5,
    `Expected >= 4.5 contrast with white text, got ${brightTint.estimatedContrast}`
  );
  assert.match(brightTint.backgroundStyle, /rgba\(255, 255, 255, 0\.08\)/);
  assert.match(brightTint.tintRgba, /0\.18\)$/);

  const reduced = computeLiquidGlassTint([120, 40, 200], { reduceEffects: true });
  assert.equal(reduced.backgroundStyle, LIQUID_GLASS_TOKENS.solidFallbackBg);
  assert.equal(reduced.backgroundStyle, 'rgba(28, 28, 30, 0.94)');
});

test('renderShareCardToCanvas exports 2x transparent PNG Sticker, 1080x1920 JPEG Full Story, shrinking titles, and Lyrics cards', async () => {
  const sampleTrack: Track = {
    id: 'yt-BddP6PYo2gs',
    title: 'Kesariya (Official Video)',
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
    coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/kesariya/600x600bb.jpg',
    playCount: 999999,
    createdAt: '2022-07-17',
    moods: ['Bollywood'],
    source: 'youtube',
    approvalStatus: 'approved',
    rights: {
      licenseType: 'Official',
      rightsHolder: 'Sony Music India',
      territories: ['IN'],
      verified: true,
    },
  };

  const drawnTexts: string[] = [];
  const fillRectCalls: Array<{ x: number; y: number; w: number; h: number; fillStyle: unknown }> = [];
  let clearRectCount = 0;
  let maxShadowBlurUsed = 0;

  const createMockCanvas = () => {
    const grad = { addColorStop: () => {} };
    let currentFillStyle: unknown = '';
    let currentShadowBlur = 0;
    let currentFont = '700 38px sans-serif';
    const ctx = {
      get fillStyle() {
        return currentFillStyle;
      },
      set fillStyle(val: unknown) {
        currentFillStyle = val;
      },
      strokeStyle: '',
      lineWidth: 1,
      get font() {
        return currentFont;
      },
      set font(val: string) {
        currentFont = val;
      },
      textAlign: 'left',
      textBaseline: 'top',
      globalAlpha: 1,
      shadowColor: '',
      get shadowBlur() {
        return currentShadowBlur;
      },
      set shadowBlur(val: number) {
        currentShadowBlur = val;
        if (val > maxShadowBlurUsed) maxShadowBlurUsed = val;
      },
      shadowOffsetY: 0,
      filter: 'none',
      clearRect: () => {
        clearRectCount += 1;
      },
      fillRect: (x: number, y: number, w: number, h: number) => {
        fillRectCalls.push({ x, y, w, h, fillStyle: currentFillStyle });
      },
      drawImage: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arcTo: () => {},
      closePath: () => {},
      fill: () => {},
      stroke: () => {},
      clip: () => {},
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      setTransform: () => {},
      createLinearGradient: () => grad,
      createRadialGradient: () => grad,
      measureText: (t: string) => {
        const sizeMatch = /(\d+(?:\.\d+)?)px/.exec(currentFont);
        const px = sizeMatch ? Number(sizeMatch[1]) : 28;
        return { width: t.length * px * 0.56 };
      },
      fillText: (t: string) => {
        drawnTexts.push(t);
      },
    };
    return {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (cb: (b: Blob | null) => void, type?: string, quality?: number) => {
        const marker = `${type || 'image/png'}:${quality ?? 'none'}`;
        cb(new Blob([marker], { type: type || 'image/png' }));
      },
    } as unknown as HTMLCanvasElement;
  };

  // 1. Sticker: 2x pixel ratio, 24px transparent margin, zero full-canvas black fill, zero shadow halo, PNG export
  const stickerCanvas = createMockCanvas();
  const stickerDims = renderShareCardToCanvas(stickerCanvas, {
    track: sampleTrack,
    format: 'sticker',
    style: 'dark-glass',
    dominantRgb: [188, 92, 42],
    shortLinkLabel: 'aurix.app/s/Ab3xK9mQ',
  });
  assert.deepEqual(stickerDims, getShareCardDimensions('sticker', false));
  assert.equal(
    stickerCanvas.width,
    (STICKER_CARD_WIDTH + STICKER_TRANSPARENT_MARGIN * 2) * STICKER_PIXEL_RATIO
  );
  assert.equal(stickerCanvas.width, 1536);
  assert.equal(STICKER_CORNER_RADIUS, 28);
  assert.ok(clearRectCount >= 1, 'Sticker canvas must be cleared to transparent alpha before drawing');
  // No fillRect should cover the outer canvas origin (0,0) with an opaque background
  assert.equal(
    fillRectCalls.some((c) => c.x <= 0 && c.y <= 0 && c.w >= stickerDims.logicalWidth),
    false,
    'Sticker must NEVER fill the outer transparent margin or corners with black/opaque background'
  );
  assert.equal(maxShadowBlurUsed, 0, 'Sticker export must not paint a dark drop-shadow halo');
  assert.ok(drawnTexts.some((t) => t === 'Kesariya'), 'Cleaned title should be drawn on sticker card');
  assert.ok(!drawnTexts.some((t) => /Official Video/i.test(t)), 'Noise must not appear on sticker card');
  assert.ok(drawnTexts.some((t) => t.includes('A U R I X')), 'AURIX wordmark must be drawn');
  assert.ok(
    drawnTexts.includes('aurix.app/s/Ab3xK9mQ'),
    'Readable short link must be printed under AURIX wordmark'
  );

  // Sticker exports as lossless PNG, Story exports as JPEG quality 0.92
  assert.equal(getExportMimeType('sticker'), 'image/png');
  assert.equal(getExportFileExtension('sticker'), 'png');
  assert.equal(getExportMimeType('story'), 'image/jpeg');
  assert.equal(getExportFileExtension('story'), 'jpg');
  const stickerBlob = await canvasToShareBlob(stickerCanvas, 'sticker');
  assert.equal(stickerBlob?.type, 'image/png');
  assert.equal(await stickerBlob?.text(), 'image/png:none');

  // 2. Story: exact 1080x1920 JPEG (0.92) with "Listen on AURIX" pill
  drawnTexts.length = 0;
  const storyCanvas = createMockCanvas();
  const storyDims = renderShareCardToCanvas(storyCanvas, {
    track: sampleTrack,
    format: 'story',
    style: 'light-glass',
    dominantRgb: [220, 180, 90],
    shortLinkLabel: 'aurix.app/s/Ab3xK9mQ',
  });
  assert.equal(storyDims.width, STORY_EXPORT_WIDTH);
  assert.equal(storyDims.height, STORY_EXPORT_HEIGHT);
  assert.equal(storyCanvas.width, 1080);
  assert.equal(storyCanvas.height, 1920);
  assert.ok(drawnTexts.includes('Listen on AURIX'), 'Full story must include Listen on AURIX pill');
  assert.ok(drawnTexts.includes('aurix.app/s/Ab3xK9mQ'), 'Story card must include short link');
  const storyBlob = await canvasToShareBlob(storyCanvas, 'story');
  assert.equal(storyBlob?.type, 'image/jpeg');
  assert.equal(await storyBlob?.text(), `image/jpeg:${STORY_JPEG_QUALITY}`);

  // 3. Long song title shrinks progressively to <= 2 lines with ellipsis and never overflows maxWidth
  const measureCtx = stickerCanvas.getContext('2d')!;
  const veryLongTitle =
    'Samajavaragamana Unplugged Acoustic Extended Midnight Orchestral Symphony Edition Featuring Guest Vocalists';
  const fitted = fitTitleLines(measureCtx, veryLongTitle, 520);
  assert.ok(fitted.lines.length <= 2, 'Long title must stay within max 2 lines');
  assert.ok(fitted.fontSize < 38, 'Long title must shrink below default font size');
  assert.ok(fitted.lines[fitted.lines.length - 1].endsWith('…'), 'Overflowing 2nd line must end with ellipsis');
  for (const line of fitted.lines) {
    measureCtx.font = `700 ${fitted.fontSize}px sans-serif`;
    assert.ok(measureCtx.measureText(line).width <= 520, `Line "${line}" must not overflow card width`);
  }

  drawnTexts.length = 0;
  const lyricsCanvas = createMockCanvas();
  renderShareCardToCanvas(lyricsCanvas, {
    track: sampleTrack,
    format: 'story',
    style: 'minimal',
    dominantRgb: [40, 60, 120],
    lyricLines: ['Kesariya tera ishq hai piya', 'Rang jaaun jo main haath lagaaun'],
  });
  assert.ok(
    drawnTexts.some((t) => t.includes('Kesariya tera')),
    'Selected lyric lines must be rendered on lyrics share card'
  );
  assert.equal(
    buildImageProxyUrl('https://is1-ssl.mzstatic.com/image/thumb/a.jpg'),
    '/api/image-proxy?url=https%3A%2F%2Fis1-ssl.mzstatic.com%2Fimage%2Fthumb%2Fa.jpg'
  );
  assert.equal(SHARE_LINK_COPIED_TOAST, 'Link copied - paste it in your Snap or chat');
  assert.equal(SNAPCHAT_LINK_HINT, 'Paste the link in your caption or a chat so friends can tap it.');
});

test('shareOrDownloadCard uses Web Share API with files, handles cancellation silently, and downloads with gallery tip fallback', async () => {
  const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

  // 1. Native Web Share API with files
  let sharedFilesCount = 0;
  const webShareRes = await shareOrDownloadCard({
    blob,
    filename: 'aurix-kesariya-sticker.png',
    title: 'Kesariya — Arijit Singh',
    text: 'Listen on AURIX',
    url: 'https://aurix.app/?track=yt-BddP6PYo2gs',
    navigatorLike: {
      canShare: (data) => Boolean(data.files && data.files.length === 1),
      share: async (data) => {
        sharedFilesCount = data.files?.length ?? 0;
      },
    },
  });
  assert.equal(webShareRes.method, 'web-share');
  assert.equal(sharedFilesCount, 1);

  // 2. User cancels native share (AbortError) -> silent, no error
  const cancelRes = await shareOrDownloadCard({
    blob,
    filename: 'aurix-kesariya-sticker.png',
    title: 'Kesariya — Arijit Singh',
    text: 'Listen on AURIX',
    url: 'https://aurix.app/?track=yt-BddP6PYo2gs',
    navigatorLike: {
      canShare: () => true,
      share: async () => {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      },
    },
  });
  assert.equal(cancelRes.method, 'cancelled');
  assert.equal(cancelRes.message, null);

  // 3. File sharing unsupported -> downloads PNG and returns exact gallery tip
  let downloadedFile = '';
  const fallbackRes = await shareOrDownloadCard({
    blob,
    filename: 'aurix-kesariya-story.png',
    title: 'Kesariya — Arijit Singh',
    text: 'Listen on AURIX',
    url: 'https://aurix.app/?track=yt-BddP6PYo2gs',
    navigatorLike: {
      canShare: () => false,
    },
    downloadFn: (_b, name) => {
      downloadedFile = name;
    },
  });
  assert.equal(fallbackRes.method, 'download');
  assert.equal(downloadedFile, 'aurix-kesariya-story.png');
  assert.equal(fallbackRes.message, SHARE_GALLERY_FALLBACK_TIP);
  assert.equal(fallbackRes.message, 'Open the app and add it from your gallery.');
});

test('validateImageProxyUrl & fetchProxiedArtwork allow only iTunes/YouTube HTTPS hosts and block SSRF/SVG/oversized', async () => {
  assert.equal(
    validateImageProxyUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/600x600bb.jpg').ok,
    true
  );
  assert.equal(
    validateImageProxyUrl('https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg').ok,
    true
  );

  // Blocked URLs: http, localhost, metadata IP, private IP, arbitrary domain, credentials, custom port
  assert.equal(validateImageProxyUrl('http://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg').ok, false);
  assert.equal(validateImageProxyUrl('https://localhost/secret.png').ok, false);
  assert.equal(validateImageProxyUrl('https://127.0.0.1/secret.png').ok, false);
  assert.equal(validateImageProxyUrl('https://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validateImageProxyUrl('https://evil.example.com/pic.jpg').ok, false);
  assert.equal(validateImageProxyUrl('https://user:pass@i.ytimg.com/vi/x/hqdefault.jpg').ok, false);
  assert.equal(validateImageProxyUrl('https://i.ytimg.com:8443/vi/x/hqdefault.jpg').ok, false);

  // Reject SVG content type
  const svgRes = await fetchProxiedArtwork('https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg', {
    fetchFn: async () =>
      new Response('<svg></svg>', { status: 200, headers: { 'content-type': 'image/svg+xml' } }),
  });
  assert.equal(svgRes.ok, false);
  assert.equal(svgRes.status, 415);

  // Reject redirect to disallowed host
  const redirRes = await fetchProxiedArtwork('https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg', {
    fetchFn: async () =>
      new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/steal' } }),
  });
  assert.equal(redirRes.ok, false);
  assert.equal(redirRes.status, 400);

  // Reject oversized image
  const bigRes = await fetchProxiedArtwork('https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg', {
    maxBytes: 16,
    fetchFn: async () =>
      new Response(new Uint8Array(64), { status: 200, headers: { 'content-type': 'image/jpeg' } }),
  });
  assert.equal(bigRes.ok, false);
  assert.equal(bigRes.status, 413);

  // Accept valid JPEG within limit
  const okRes = await fetchProxiedArtwork('https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg', {
    fetchFn: async () =>
      new Response(new Uint8Array([255, 216, 255, 224]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      }),
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.contentType, 'image/jpeg');
  assert.equal(okRes.buffer?.byteLength, 4);
});

test('validateTrackId & injectTrackOpenGraphMeta generate escaped Open Graph previews for /?track=<id>', () => {
  assert.equal(validateTrackId('yt-BddP6PYo2gs'), 'yt-BddP6PYo2gs');
  assert.equal(validateTrackId('it-1635491112'), 'it-1635491112');
  assert.equal(validateTrackId('../etc/passwd'), null);
  assert.equal(validateTrackId('track"><script>alert(1)</script>'), null);
  assert.equal(validateTrackId('a'), null);

  const baseHtml = `<!doctype html><html><head><title>AURIX</title><meta property="og:title" content="AURIX" /></head><body></body></html>`;
  const rendered = injectTrackOpenGraphMeta(baseHtml, {
    title: 'Kesariya (Official Video) "<script>"',
    artistName: 'Arijit & Pritam',
    albumTitle: 'Brahmastra',
    imageUrl: 'https://is1-ssl.mzstatic.com/image/thumb/k/600x600bb.jpg',
    pageUrl: 'https://aurix.app/?track=yt-BddP6PYo2gs',
  });

  assert.match(rendered, /property="og:type" content="music\.song"/);
  assert.match(rendered, /property="og:url" content="https:\/\/aurix\.app\/\?track=yt-BddP6PYo2gs"/);
  assert.match(rendered, /property="og:image" content="https:\/\/is1-ssl\.mzstatic\.com\/image\/thumb\/k\/600x600bb\.jpg"/);
  assert.ok(!rendered.includes('<script>'), 'Must escape any HTML injection inside OG tags');
  assert.match(rendered, /&lt;script&gt;/);
});

test('Song menu actions: Create Station and View Credits use cache + iTunes with zero YouTube Search API calls', async () => {
  const seed: Track = {
    id: 'yt-SeedTrack01',
    title: 'Hukum (Official Video)',
    artistId: 'yt-art-anirudh',
    artistName: 'Anirudh Ravichander',
    albumId: 'yt-alb-jailer',
    albumTitle: 'Jailer',
    genre: 'Kollywood',
    region: 'India',
    industry: 'kollywood',
    durationSeconds: 207,
    audioUrl: 'https://www.youtube.com/watch?v=SeedTrack01',
    youtubeVideoId: 'SeedTrack01',
    coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/hukum/600x600bb.jpg',
    playCount: 100000,
    createdAt: '2023-07-17',
    moods: ['Kollywood'],
    source: 'youtube',
    approvalStatus: 'approved',
    rights: {
      licenseType: 'Official',
      rightsHolder: 'Sun Pictures',
      territories: ['IN'],
      verified: true,
    },
  };

  const cachedSimilar: Track = {
    ...seed,
    id: 'yt-Similar0002',
    title: 'Kaavaalaa',
    youtubeVideoId: 'Similar0002',
    audioUrl: 'https://www.youtube.com/watch?v=Similar0002',
  };

  const fetchedUrls: string[] = [];
  const mockItunesFetch: typeof fetch = async (input) => {
    const url = String(input);
    fetchedUrls.push(url);
    return new Response(
      JSON.stringify({
        results: [
          {
            trackId: 998877,
            collectionId: 554433,
            trackName: 'Badass',
            artistName: 'Anirudh Ravichander',
            collectionName: 'Leo',
            artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/leo/100x100bb.jpg',
            primaryGenreName: 'Tamil',
            trackTimeMillis: 229000,
            releaseDate: '2023-09-28T07:00:00Z',
            copyright: '℗ 2023 Sony Music Entertainment India Pvt. Ltd.',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const station = await buildSongStationFromCacheAndItunes(seed, [seed, cachedSimilar], {
    fetchFn: mockItunesFetch,
    limit: 8,
  });

  assert.ok(station.some((t) => t.id === 'yt-Similar0002'), 'Station should include cached similar song');
  assert.ok(station.some((t) => t.title === 'Badass'), 'Station should top up from iTunes');
  assert.ok(!station.some((t) => t.id === seed.id), 'Station should not duplicate seed song');
  assert.ok(
    fetchedUrls.every((u) => u.startsWith('https://itunes.apple.com/')),
    'Create Station must never call YouTube Search API'
  );

  const credits = await fetchTrackCreditsFromItunes(seed, { fetchFn: mockItunesFetch });
  assert.equal(credits.artist, 'Anirudh Ravichander');
  assert.equal(credits.album, 'Leo');
  assert.equal(credits.releaseYear, '2023');
  assert.equal(credits.label, 'Sony Music Entertainment India Pvt. Ltd.');
});

test('Short song links: 8-char code generation, reuse per song, validation, privacy sanitization, and 30/hr rate limit', async () => {
  const byCode = new Map<string, StoredSongShareLink>();
  const bySongKey = new Map<string, StoredSongShareLink>();

  const store: ShareLinkPersistenceAdapter = {
    findByCode: async (code) => byCode.get(code) ?? null,
    findBySongKey: async (key) => bySongKey.get(key) ?? null,
    save: async (rec) => {
      byCode.set(rec.code, { ...rec });
      bySongKey.set(rec.songKey, { ...rec });
    },
    incrementOpenCount: async (code) => {
      const hit = byCode.get(code);
      if (!hit) return null;
      hit.openCount += 1;
      return hit.openCount;
    },
    listByCreator: async (userId) =>
      Array.from(byCode.values()).filter((r) => r.createdBy === userId),
  };

  const sampleCode = generateShortShareCode();
  assert.match(sampleCode, SHARE_CODE_REGEX);
  assert.equal(isValidShareCode(sampleCode), true);
  assert.equal(isValidShareCode('short'), false);
  assert.equal(isValidShareCode('bad!code'), false);
  assert.equal(isValidShareCode('../etc/p'), false);

  const limiter = new ShareLinkCreationRateLimiter(SHARE_LINK_HOURLY_LIMIT);
  const t0 = 1_700_000_000_000;

  const first = await createOrReuseSongShareLink(
    {
      trackId: 'yt-BddP6PYo2gs',
      youtubeVideoId: 'BddP6PYo2gs',
      title: 'Kesariya (Official Video)',
      artistName: 'Arijit Singh',
      albumTitle: 'Brahmastra',
      coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/k/600x600bb.jpg',
      createdBy: 'usr-internal-secret-id',
    },
    { store, rateLimiter: limiter, rateLimitKey: 'user:usr-internal-secret-id', nowMs: t0 }
  );
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.reused, false);
  assert.match(first.record.code, SHARE_CODE_REGEX);
  assert.equal(first.record.title, 'Kesariya');
  assert.equal(computeSongShareKey({ trackId: 'yt-BddP6PYo2gs' }), 'yt:BddP6PYo2gs');

  const second = await createOrReuseSongShareLink(
    {
      trackId: 'yt-BddP6PYo2gs',
      youtubeVideoId: 'BddP6PYo2gs',
      title: 'Kesariya',
      artistName: 'Arijit Singh',
      createdBy: 'usr-another-user',
    },
    { store, rateLimiter: limiter, rateLimitKey: 'user:usr-another-user', nowMs: t0 + 1000 }
  );
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.reused, true);
  assert.equal(second.record.code, first.record.code);

  const pub = sanitizePublicShareLink(first.record) as unknown as Record<string, unknown>;
  assert.equal('createdBy' in pub, false);
  assert.equal('email' in pub, false);

  const badTrack = await createOrReuseSongShareLink(
    { trackId: '../evil', title: 'Song', artistName: 'Artist' },
    { store, rateLimiter: limiter, rateLimitKey: 'user:bad', nowMs: t0 }
  );
  assert.equal(badTrack.ok, false);
  if (!badTrack.ok) assert.equal(badTrack.status, 400);

  for (let i = 2; i <= 30; i += 1) {
    const vid = `VidRate00${String(i).padStart(2, '0')}`;
    const res = await createOrReuseSongShareLink(
      {
        trackId: `yt-${vid}`,
        youtubeVideoId: vid,
        title: `Track ${i}`,
        artistName: 'Artist',
        createdBy: 'usr-internal-secret-id',
      },
      { store, rateLimiter: limiter, rateLimitKey: 'user:usr-internal-secret-id', nowMs: t0 + i * 100 }
    );
    assert.equal(res.ok, true, `Expected request #${i} within 30/hr limit to succeed`);
  }

  const thirtyFirst = await createOrReuseSongShareLink(
    {
      trackId: 'yt-VidRate0031',
      youtubeVideoId: 'VidRate0031',
      title: 'Track 31',
      artistName: 'Artist',
      createdBy: 'usr-internal-secret-id',
    },
    { store, rateLimiter: limiter, rateLimitKey: 'user:usr-internal-secret-id', nowMs: t0 + 5000 }
  );
  assert.equal(thirtyFirst.ok, false);
  if (!thirtyFirst.ok) {
    assert.equal(thirtyFirst.status, 429);
    assert.ok((thirtyFirst.retryAfterSeconds ?? 0) > 0);
  }
});

test('Resolving /s/<code> validates code, increments openCount without PII, uses videos.list only when missing metadata, and never calls search.list', async () => {
  const byCode = new Map<string, StoredSongShareLink>();
  const completeRecord: StoredSongShareLink = {
    code: 'Ab3xK9mQ',
    songKey: 'yt:BddP6PYo2gs',
    trackId: 'yt-BddP6PYo2gs',
    youtubeVideoId: 'BddP6PYo2gs',
    title: 'Kesariya',
    artistName: 'Arijit Singh',
    albumTitle: 'Brahmastra',
    coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/k/600x600bb.jpg',
    durationSeconds: 268,
    genre: 'Bollywood',
    industry: 'bollywood',
    createdBy: 'usr-creator-123',
    createdAt: '2026-12-11T10:00:00Z',
    openCount: 4,
  };
  const missingMetaRecord: StoredSongShareLink = {
    ...completeRecord,
    code: 'Meta1234',
    title: '',
    artistName: '',
    coverUrl: null,
    openCount: 0,
  };
  byCode.set(completeRecord.code, completeRecord);
  byCode.set(missingMetaRecord.code, missingMetaRecord);

  const store: ShareLinkPersistenceAdapter = {
    findByCode: async (code) => byCode.get(code) ?? null,
    findBySongKey: async () => null,
    save: async (rec) => {
      byCode.set(rec.code, { ...rec });
    },
    incrementOpenCount: async (code) => {
      const hit = byCode.get(code);
      if (!hit) return null;
      hit.openCount += 1;
      return hit.openCount;
    },
    listByCreator: async () => [],
  };

  let videosListCalls = 0;
  const fetchVideoById = async (_videoId: string) => {
    videosListCalls += 1;
    return {
      title: 'Kesariya (Official Audio)',
      channelTitle: 'Arijit Singh',
      thumbnailUrl: 'https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg',
      durationSeconds: 268,
    };
  };

  const invalidRes = await resolveSongShareCode('not-valid!', { store, fetchVideoById });
  assert.equal(invalidRes.ok, false);
  if (!invalidRes.ok) assert.equal(invalidRes.status, 400);

  const missingRes = await resolveSongShareCode('Z9y8X7w6', { store, fetchVideoById });
  assert.equal(missingRes.ok, false);
  if (!missingRes.ok) assert.equal(missingRes.status, 404);

  const okRes = await resolveSongShareCode('Ab3xK9mQ', { store, fetchVideoById });
  assert.equal(okRes.ok, true);
  if (!okRes.ok) return;
  assert.equal(okRes.link.openCount, 5);
  assert.equal(videosListCalls, 0, 'Complete share record must not call YouTube API at all');
  assert.equal(okRes.track.youtubeVideoId, 'BddP6PYo2gs');
  assert.equal('createdBy' in (okRes.link as unknown as Record<string, unknown>), false);

  const enrichedRes = await resolveSongShareCode('Meta1234', { store, fetchVideoById });
  assert.equal(enrichedRes.ok, true);
  if (!enrichedRes.ok) return;
  assert.equal(videosListCalls, 1, 'Missing metadata should enrich via videos.list (1 unit) once');
  assert.equal(enrichedRes.link.title, 'Kesariya');
  assert.equal(enrichedRes.link.artistName, 'Arijit Singh');
  assert.equal(enrichedRes.link.openCount, 1);

  const built = buildTrackFromShareLink(completeRecord);
  assert.equal(built.id, 'yt-BddP6PYo2gs');
  assert.equal(built.source, 'youtube');
});

test('injectShortLinkOpenGraphMeta outputs escaped OG & Twitter tags with proxied artwork for /s/<code>', () => {
  const baseHtml = `<!doctype html><html><head><title>AURIX</title><meta property="og:title" content="AURIX" /></head><body></body></html>`;
  const html = injectShortLinkOpenGraphMeta(baseHtml, {
    title: 'Chuttamalle "<script>alert(1)</script>"',
    artistName: 'Shilpa & Anirudh',
    coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/devara/600x600bb.jpg',
    origin: 'https://aurix.app',
    code: 'Ab3xK9mQ',
  });

  assert.match(html, /property="og:title" content="Chuttamalle &quot;&lt;script&gt;alert\(1\)&lt;\/script&gt;&quot; - Shilpa &amp; Anirudh"/);
  assert.match(html, /property="og:description" content="Listen on AURIX"/);
  assert.match(
    html,
    /property="og:image" content="https:\/\/aurix\.app\/api\/image-proxy\?url=https%3A%2F%2Fis1-ssl\.mzstatic\.com%2Fimage%2Fthumb%2Fdevara%2F600x600bb\.jpg"/
  );
  assert.match(html, /property="og:url" content="https:\/\/aurix\.app\/s\/Ab3xK9mQ"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.ok(!html.includes('<script>alert(1)</script>'), 'Raw script tags must never appear unescaped in OG meta');
});

test('Client /s/<code> routing, signed-out sessionStorage auth return, autoplay-blocked Tap to play, and PWA manifest/SW rules', () => {
  assert.deepEqual(parseSongSharePath('/s/Ab3xK9mQ'), {
    isShareRoute: true,
    code: 'Ab3xK9mQ',
    isValid: true,
  });
  assert.deepEqual(parseSongSharePath('/s/bad!code'), {
    isShareRoute: true,
    code: 'bad!code',
    isValid: false,
  });
  assert.deepEqual(parseSongSharePath('/'), {
    isShareRoute: false,
    code: null,
    isValid: false,
  });

  assert.equal(buildShortSongUrl('https://aurix.app/', 'Ab3xK9mQ'), 'https://aurix.app/s/Ab3xK9mQ');
  assert.equal(formatReadableShortLink('https://www.aurix.app', 'Ab3xK9mQ'), 'aurix.app/s/Ab3xK9mQ');
  assert.equal(formatOpenedByFriendsLabel(0), 'Opened by 0 friends');
  assert.equal(formatOpenedByFriendsLabel(1), 'Opened by 1 friend');
  assert.equal(formatOpenedByFriendsLabel(12), 'Opened by 12 friends');

  const mem = new Map<string, string>();
  const mockSessionStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
  };
  savePendingShareCode('Ab3xK9mQ', mockSessionStorage);
  assert.equal(getPendingShareCode(mockSessionStorage), 'Ab3xK9mQ');
  assert.equal(consumePendingShareCode(mockSessionStorage), 'Ab3xK9mQ');
  assert.equal(getPendingShareCode(mockSessionStorage), null);

  savePendingShareCode('invalid!', mockSessionStorage);
  assert.equal(getPendingShareCode(mockSessionStorage), null);

  assert.equal(
    resolveAutoplayOutcome({ attempted: false, isPlaying: false, autoplayBlocked: false }),
    'idle'
  );
  assert.equal(
    resolveAutoplayOutcome({ attempted: true, isPlaying: false, autoplayBlocked: true }),
    'needs-tap'
  );
  assert.equal(
    resolveAutoplayOutcome({ attempted: true, isPlaying: true, autoplayBlocked: false }),
    'playing'
  );

  const viteConfigSrc = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
  assert.match(viteConfigSrc, /handle_links:\s*'preferred'/);
  assert.match(viteConfigSrc, /client_mode:\s*'navigate-existing'/);
  assert.match(viteConfigSrc, /scope:\s*'\/'/);
  assert.match(viteConfigSrc, /start_url:\s*'\/'/);
  assert.match(viteConfigSrc, /navigateFallbackDenylist:[\s\S]*\/s/);
  assert.match(viteConfigSrc, /handler:\s*'NetworkOnly'/);
});

// ============================================================================
// 10-FEATURE EXPANSION UNIT TESTS
// ============================================================================

function makeTestPreferences(overrides: Partial<UserPreferences> = {}): UserPreferences {
  return {
    showListeningActivity: 'friends',
    privateSession: false,
    allowFriendRequests: 'everyone',
    allowJamInvites: 'friends',
    publicPlaylistsDefault: true,
    appearOnline: true,
    keepScreenOn: false,
    pushEnabled: true,
    notifyFriendRequests: true,
    notifyJamInvites: true,
    notifyJamStarted: true,
    notifyPlaylistInvite: true,
    notifyArtistReleases: true,
    quietHoursEnabled: false,
    quietHoursStart: '23:00',
    quietHoursEnd: '07:00',
    ...overrides,
  };
}

function makeTestUser(id: string, username: string, prefs: Partial<UserPreferences> = {}): UserProfile {
  return {
    id,
    email: `${username}@example.com`,
    username,
    displayName: username.toUpperCase(),
    bio: '',
    avatarUrl: 'builtin:avatar-char-detective',
    avatarId: 'avatar-char-detective',
    favouriteGenres: ['Pop'],
    roles: ['listener'],
    isSuspended: false,
    isOnline: true,
    preferences: makeTestPreferences(prefs),
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeTestTrack(id: string, title: string, artistName: string, ytId = 'dQw4w9WgXcQ'): Track {
  return {
    id,
    albumId: `alb-${id}`,
    albumTitle: `${title} Single`,
    artistId: `art-${artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    artistName,
    title,
    durationSeconds: 210,
    source: 'youtube',
    youtubeVideoId: ytId,
    audioUrl: `youtube:${ytId}`,
    coverUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
    genre: 'Tollywood',
    moods: ['upbeat'],
    region: 'India',
    playCount: 1000,
    approvalStatus: 'approved',
    rights: { licenseType: 'YouTube Official', rightsHolder: artistName, territories: ['WORLDWIDE'], verified: true },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

test('Friends privacy rules restrict activity strictly to accepted friends and respect sharing & Private Session toggles', () => {
  const alice = makeTestUser('u-alice', 'alice');
  const bob = makeTestUser('u-bob', 'bob');
  const carolHidden = makeTestUser('u-carol', 'carol', { showListeningActivity: 'nobody' });
  const davePrivate = makeTestUser('u-dave', 'dave', { privateSession: true });
  const eveStranger = makeTestUser('u-eve', 'eve');

  const friendships = [
    { userA: 'u-alice', userB: 'u-bob' },
    { userA: 'u-alice', userB: 'u-carol' },
    { userA: 'u-alice', userB: 'u-dave' },
  ];

  assert.equal(areAcceptedFriends(friendships, 'u-alice', 'u-bob'), true);
  assert.equal(areAcceptedFriends(friendships, 'u-bob', 'u-alice'), true);
  assert.equal(areAcceptedFriends(friendships, 'u-alice', 'u-eve'), false);

  assert.equal(canViewFriendActivity({ viewerUserId: 'u-alice', targetUser: bob, friendships }), true);
  assert.equal(canViewFriendActivity({ viewerUserId: 'u-alice', targetUser: carolHidden, friendships }), false);
  assert.equal(canViewFriendActivity({ viewerUserId: 'u-alice', targetUser: davePrivate, friendships }), false);
  assert.equal(canViewFriendActivity({ viewerUserId: 'u-alice', targetUser: eveStranger, friendships }), false);
  assert.equal(canViewFriendActivity({ viewerUserId: null, targetUser: bob, friendships }), false);

  const nowMs = Date.parse('2026-12-11T12:00:00.000Z');
  const track1 = makeTestTrack('trk-1', 'Chuttamalle', 'Shilpa Rao', 'vidChutt001');
  const jamRoom: JamRoom = {
    id: 'jam-1',
    name: 'Late Night Jam',
    roomCode: 'K8M2P9Q4',
    hostId: 'u-bob',
    hostName: 'BOB',
    isPublic: false,
    allowParticipantControls: false,
    isActive: true,
    participants: [],
    playback: {
      currentTrackId: track1.id,
      isPlaying: true,
      positionSeconds: 30,
      startedAtMs: nowMs - 30_000,
      serverTimeMs: nowMs,
    },
    queue: [],
    messages: [],
    createdAt: new Date(nowMs - 60_000).toISOString(),
  };

  const feed = buildFriendsActivityFeed({
    viewerUserId: 'u-alice',
    users: [alice, bob, carolHidden, davePrivate, eveStranger],
    friendships,
    livePresence: {
      'u-bob': {
        userId: 'u-bob',
        trackId: track1.id,
        trackSnapshot: track1,
        isPlaying: true,
        updatedAt: new Date(nowMs - 15_000).toISOString(),
      },
      'u-eve': {
        userId: 'u-eve',
        trackId: track1.id,
        trackSnapshot: track1,
        isPlaying: true,
        updatedAt: new Date(nowMs - 15_000).toISOString(),
      },
    },
    listeningHistory: [],
    tracks: [track1],
    jamRooms: [jamRoom],
    nowMs,
  });

  assert.equal(feed.length, 1);
  assert.equal(feed[0].userId, 'u-bob');
  assert.equal(feed[0].isListeningNow, true);
  assert.equal(feed[0].timeAgoLabel, 'Listening now');
  assert.equal(feed[0].jamRoom?.roomCode, 'K8M2P9Q4');
});

test('Collaborative playlists enforce owner-only metadata RBAC, 20-collaborator & 500-track caps, and revision conflict merge', () => {
  const owner = makeTestUser('u-owner', 'owner');
  const collab = makeTestUser('u-collab', 'collab');
  const outsider = makeTestUser('u-out', 'outsider');

  const playlist: Playlist = {
    id: 'pl-collab-1',
    title: 'Road Trip',
    description: 'Friends mix',
    ownerId: owner.id,
    ownerName: owner.displayName,
    isPublic: false,
    isCollaborative: true,
    inviteCode: generatePlaylistInviteCode(),
    revision: 1,
    collaborators: [],
    trackAttribution: {},
    coverUrl: '',
    trackIds: ['trk-1'],
    likeCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  assert.match(playlist.inviteCode || '', /^[A-Z2-9]{8}$/);
  assert.equal(canManagePlaylistMetadata(playlist, owner.id), true);
  assert.equal(canManagePlaylistMetadata(playlist, collab.id), false);
  assert.equal(canViewPlaylist(playlist, outsider.id), false);
  assert.equal(canEditPlaylistTracks(playlist, outsider.id), false);

  const addRes = addCollaboratorToPlaylist(playlist, collab);
  assert.equal(addRes.ok, true);
  assert.equal(canViewPlaylist(playlist, collab.id), true);
  assert.equal(canEditPlaylistTracks(playlist, collab.id), true);
  assert.equal(canManagePlaylistMetadata(playlist, collab.id), false);

  // Revision conflict merge: owner adds trk-2 (rev -> 3), then collab submits stale baseRevision=2 with trk-3
  const revBefore = playlist.revision ?? 1;
  const ownerEdit = applyPlaylistTracksMutation({
    playlist,
    actor: owner,
    nextTrackIds: ['trk-1', 'trk-2'],
    baseRevision: revBefore,
  });
  assert.equal(ownerEdit.ok, true);
  assert.equal(playlist.trackAttribution?.['trk-2']?.addedByUserId, owner.id);

  const staleCollabEdit = applyPlaylistTracksMutation({
    playlist,
    actor: collab,
    nextTrackIds: ['trk-1', 'trk-3'],
    baseRevision: revBefore,
  });
  assert.equal(staleCollabEdit.ok, true);
  if (staleCollabEdit.ok) {
    assert.equal(staleCollabEdit.conflictMerged, true);
    assert.ok(staleCollabEdit.playlist.trackIds.includes('trk-2'), 'Remote track added by owner must be preserved on conflict');
    assert.ok(staleCollabEdit.playlist.trackIds.includes('trk-3'), 'Collaborator new track must be included');
    assert.equal(staleCollabEdit.playlist.trackAttribution?.['trk-3']?.addedByUserId, collab.id);
  }

  // Enforce 500-track cap
  const tooManyTracks = Array.from({ length: MAX_PLAYLIST_TRACKS + 1 }, (_, i) => `trk-cap-${i}`);
  const overCapRes = applyPlaylistTracksMutation({
    playlist,
    actor: owner,
    nextTrackIds: tooManyTracks,
  });
  assert.equal(overCapRes.ok, false);

  // Enforce 20-collaborator cap (collab is already 1 of 20)
  for (let i = 2; i <= MAX_PLAYLIST_COLLABORATORS; i += 1) {
    const u = makeTestUser(`u-c-${i}`, `c${i}`);
    const r = addCollaboratorToPlaylist(playlist, u);
    assert.equal(r.ok, true);
  }
  const twentyFirst = addCollaboratorToPlaylist(playlist, makeTestUser('u-c-21', 'c21'));
  assert.equal(twentyFirst.ok, false);
});

test('Listening Stats (Wrapped) counts plays after 30s or 50%, computes timeframes, minutes, and consecutive-day streaks', () => {
  const nowMs = Date.parse('2026-12-11T15:00:00.000Z');
  const dayMs = 24 * 60 * 60 * 1000;
  const t1 = makeTestTrack('trk-s1', 'Devara', 'Anirudh Ravichander', 'vidDevr0001');
  const t2 = makeTestTrack('trk-s2', 'Kesariya', 'Arijit Singh', 'vidKesa0002');
  const shortTrack = { ...makeTestTrack('trk-s3', 'Interlude', 'A.R. Rahman', 'vidIntr0003'), durationSeconds: 40 };

  const history: ListeningHistoryEntry[] = [
    // Today: qualified (>=30s)
    {
      id: 'h1',
      userId: 'u1',
      trackId: t1.id,
      playedAt: new Date(nowMs - 1000).toISOString(),
      progressSeconds: 180,
      durationSeconds: 210,
      skipped: false,
      eventType: 'play',
      trackSnapshot: t1,
    },
    // Yesterday: qualified (>=50% of 40s = 22s)
    {
      id: 'h2',
      userId: 'u1',
      trackId: shortTrack.id,
      playedAt: new Date(nowMs - dayMs).toISOString(),
      progressSeconds: 22,
      durationSeconds: 40,
      skipped: false,
      eventType: 'play',
      trackSnapshot: shortTrack,
    },
    // 2 days ago: qualified
    {
      id: 'h3',
      userId: 'u1',
      trackId: t1.id,
      playedAt: new Date(nowMs - 2 * dayMs).toISOString(),
      progressSeconds: 120,
      durationSeconds: 210,
      skipped: false,
      eventType: 'play',
      trackSnapshot: t1,
    },
    // Today: skipped (must NOT count)
    {
      id: 'h4',
      userId: 'u1',
      trackId: t2.id,
      playedAt: new Date(nowMs - 5000).toISOString(),
      progressSeconds: 10,
      durationSeconds: 210,
      skipped: true,
      eventType: 'skip',
      trackSnapshot: t2,
    },
    // 15 days ago: counts in month & all, NOT week
    {
      id: 'h5',
      userId: 'u1',
      trackId: t2.id,
      playedAt: new Date(nowMs - 15 * dayMs).toISOString(),
      progressSeconds: 210,
      durationSeconds: 210,
      skipped: false,
      eventType: 'play',
      trackSnapshot: t2,
    },
    // 45 days ago: counts in all only
    {
      id: 'h6',
      userId: 'u1',
      trackId: t2.id,
      playedAt: new Date(nowMs - 45 * dayMs).toISOString(),
      progressSeconds: 210,
      durationSeconds: 210,
      skipped: false,
      eventType: 'play',
      trackSnapshot: t2,
    },
  ];

  assert.equal(isHistoryEntryCountedPlay(history[0]), true);
  assert.equal(isHistoryEntryCountedPlay(history[1]), true);
  assert.equal(isHistoryEntryCountedPlay(history[3]), false);

  const streak = computeListeningStreak(history.filter(isHistoryEntryCountedPlay), nowMs);
  assert.equal(streak.currentStreakDays, 3);
  assert.equal(streak.longestStreakDays, 3);

  const weekStats = computeListeningStats({ history, timeframe: 'week', nowMs });
  assert.equal(weekStats.totalPlays, 3);
  assert.equal(weekStats.topSongs[0].trackId, t1.id);
  assert.equal(weekStats.topArtists[0].artistName, 'Anirudh Ravichander');
  assert.equal(weekStats.streakDays, 3);

  const monthStats = computeListeningStats({ history, timeframe: 'month', nowMs });
  assert.equal(monthStats.totalPlays, 4);

  const allStats = computeListeningStats({ history, timeframe: 'all', nowMs });
  assert.equal(allStats.totalPlays, 5);
  assert.ok(allStats.totalMinutes >= 12);
});

test('Indic transliteration converts Telugu, Hindi, Tamil & Kannada into Romanized English letters, caches per track, and handles missing GEMINI_API_KEY gracefully', async () => {
  assert.equal(detectIndicScript('నమస్తే ప్రపంచం'), 'telugu');
  assert.equal(detectIndicScript('नमस्ते दुनिया'), 'hindi');
  assert.equal(detectIndicScript('வணக்கம் உலகம்'), 'tamil');
  assert.equal(detectIndicScript('ನಮಸ್ಕಾರ ಜಗತ್ತು'), 'kannada');

  assert.match(transliterateIndicText('నమస్తే'), /namaste/i);
  assert.match(transliterateIndicText('नमस्ते'), /namaste/i);
  assert.match(transliterateIndicText('வணக்கம்'), /vanakkam/i);
  assert.match(transliterateIndicText('ನಮಸ್ಕಾರ'), /namaskaara/i);

  const lines = [
    { timeSeconds: 5, text: 'నమస్తే మిత్రమా' },
    { timeSeconds: 12, text: 'పాట పాడుదాం' },
  ];
  const ruleOut = transliterateLyricLinesRuleBased(lines);
  assert.equal(ruleOut.sourceScript, 'telugu');
  assert.equal(ruleOut.lines.length, 2);
  assert.equal(ruleOut.lines[0].timeSeconds, 5);
  assert.equal(ruleOut.lines[1].timeSeconds, 12);

  const cache = new Map<string, TransliterationCacheRecord>();
  const persistence = {
    getCached: async (id: string) => cache.get(id) ?? null,
    saveCached: async (rec: TransliterationCacheRecord) => {
      cache.set(rec.trackId, rec);
    },
  };

  const first = await transliterateTrackLyrics({
    trackId: 'trk-telugu-1',
    lines,
    persistence,
    geminiApiKey: '',
  });
  assert.equal(first.available, true);
  assert.equal(first.fromCache, false);
  assert.equal(first.record?.provider, 'rule');

  const second = await transliterateTrackLyrics({
    trackId: 'trk-telugu-1',
    lines,
    persistence,
    geminiApiKey: '',
  });
  assert.equal(second.available, true);
  assert.equal(second.fromCache, true);

  // Non-Indic script (Japanese) without GEMINI_API_KEY returns friendly message, never crashes
  const missingKeyRes = await transliterateTrackLyrics({
    trackId: 'trk-jp-1',
    lines: [{ timeSeconds: 1, text: 'こんにちは世界音楽' }],
    persistence,
    geminiApiKey: '',
  });
  assert.equal(missingKeyRes.available, false);
  assert.equal(missingKeyRes.message, MISSING_GEMINI_TRANSLIT_MESSAGE);
});

test('Jam QR codes, /j/<code> and /p/<code> deep links, unguessable codes, and 50-participant cap', () => {
  const code1 = generateJamRoomCode();
  const code2 = generateJamRoomCode();
  assert.match(code1, /^[A-Z2-9]{8}$/);
  assert.notEqual(code1, code2);
  assert.equal(MAX_JAM_PARTICIPANTS, 50);

  assert.deepEqual(parseSocialDeepLinkPath('/j/K8M2P9Q4'), {
    kind: 'jam',
    code: 'K8M2P9Q4',
    isValid: true,
  });
  assert.deepEqual(parseSocialDeepLinkPath('/p/X7Y8Z9W2'), {
    kind: 'playlist',
    code: 'X7Y8Z9W2',
    isValid: true,
  });
  assert.equal(parseSocialDeepLinkPath('/j/bad!code').isValid, false);
  assert.equal(parseSocialDeepLinkPath('/home').kind, 'none');

  const jamUrl = buildJamJoinUrl('https://aurix.onrender.com/', 'K8M2P9Q4');
  assert.equal(jamUrl, 'https://aurix.onrender.com/j/K8M2P9Q4');
  assert.equal(extractJamCodeFromQrText(jamUrl), 'K8M2P9Q4');
  assert.equal(extractJamCodeFromQrText('K8M2P9Q4'), 'K8M2P9Q4');
  assert.equal(extractJamCodeFromQrText('https://aurix.app/?room=AURX-1234'), 'AURX-1234');
  assert.equal(extractJamCodeFromQrText('not valid code!'), null);

  assert.equal(
    buildPlaylistInviteUrl('https://aurix.onrender.com', 'ABCD2345'),
    'https://aurix.onrender.com/p/ABCD2345'
  );
});

test('Push notifications validate HTTPS endpoints, respect quiet hours & per-type toggles, enforce 5/hr cap, and prune expired subscriptions', async () => {
  assert.equal(
    pushSubscriptionInputSchema.safeParse({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
      keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbp' },
    }).success,
    true
  );
  // Reject non-HTTPS or private/loopback URLs (SSRF guard)
  assert.equal(
    pushSubscriptionInputSchema.safeParse({
      endpoint: 'http://127.0.0.1:8080/push',
      keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbp' },
    }).success,
    false
  );

  // Quiet hours overnight wrap (23:00 -> 07:00)
  const quietPrefs = makeTestPreferences({
    quietHoursEnabled: true,
    quietHoursStart: '23:00',
    quietHoursEnd: '07:00',
  });
  assert.equal(isWithinQuietHours(quietPrefs, new Date(2026, 11, 11, 23, 30)), true);
  assert.equal(isWithinQuietHours(quietPrefs, new Date(2026, 11, 11, 3, 15)), true);
  assert.equal(isWithinQuietHours(quietPrefs, new Date(2026, 11, 11, 14, 0)), false);

  assert.equal(isPushCategoryEnabled(makeTestPreferences({ notifyJamStarted: false }), 'jam_started'), false);
  assert.equal(isPushCategoryEnabled(makeTestPreferences({ pushEnabled: false }), 'friend_request'), false);

  const subs: StoredPushSubscription[] = [
    {
      id: 'sub-ok',
      userId: 'u1',
      endpoint: 'https://fcm.googleapis.com/fcm/send/good',
      p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa',
      auth: 'tBHItJI5svbp',
      deviceLabel: 'Chrome',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'sub-gone',
      userId: 'u1',
      endpoint: 'https://fcm.googleapis.com/fcm/send/expired',
      p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa',
      auth: 'tBHItJI5svbp',
      deviceLabel: 'Safari',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];
  const deliveryLog: PushDeliveryLogEntry[] = [];
  const removed: string[] = [];
  const now = new Date('2026-12-11T14:00:00.000Z');

  const dispatchRes = await dispatchPushToUser(
    {
      userId: 'u1',
      preferences: makeTestPreferences(),
      payload: {
        title: 'Friend started a Jam',
        body: 'Join now',
        url: '/j/K8M2P9Q4',
        category: 'jam_started',
      },
    },
    {
      subscriptions: subs,
      deliveryLog,
      removeSubscriptionByEndpoint: (ep) => removed.push(ep),
      recordDelivery: (entry) => deliveryLog.push(entry),
      sender: async (sub) => {
        if (sub.endpoint.endsWith('/expired')) {
          const err = new Error('Gone') as Error & { statusCode: number };
          err.statusCode = 410;
          throw err;
        }
      },
      now,
    }
  );

  assert.equal(dispatchRes.sent, 1);
  assert.deepEqual(dispatchRes.expiredRemoved, ['https://fcm.googleapis.com/fcm/send/expired']);
  assert.deepEqual(removed, ['https://fcm.googleapis.com/fcm/send/expired']);

  // Fill delivery log up to 5/hour cap -> next dispatch must be rate limited
  for (let i = deliveryLog.length; i < MAX_PUSH_PER_HOUR_PER_USER; i += 1) {
    deliveryLog.push({
      id: `pdl-${i}`,
      userId: 'u1',
      category: 'friend_request',
      sentAt: new Date(now.getTime() - i * 60_000).toISOString(),
    });
  }
  assert.equal(countRecentUserPushDeliveries(deliveryLog, 'u1', now.getTime()), 5);

  const cappedRes = await dispatchPushToUser(
    {
      userId: 'u1',
      preferences: makeTestPreferences(),
      payload: {
        title: 'Another ping',
        body: 'Rate capped',
        url: '/?tab=friends',
        category: 'friend_request',
      },
    },
    {
      subscriptions: [subs[0]],
      deliveryLog,
      removeSubscriptionByEndpoint: () => {},
      recordDelivery: (entry) => deliveryLog.push(entry),
      sender: async () => {},
      now,
    }
  );
  assert.equal(cappedRes.sent, 0);
  assert.equal(cappedRes.skippedReason, 'rate_limited');
});

test('Song of the Day prioritizes friends -> user taste -> trending, enforces 14-day no-repeat, and caches once per day', () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const tFriend1 = makeTestTrack('trk-f1', 'Natu Natu', 'Rahul Sipligunj', 'vidNatu0001');
  const tFriend2 = makeTestTrack('trk-f2', 'Arabic Kuthu', 'Anirudh Ravichander', 'vidArab0002');
  const tTaste = makeTestTrack('trk-t1', 'Tum Hi Ho', 'Arijit Singh', 'vidTumh0003');
  const tTrend = makeTestTrack('trk-tr1', 'Vande Mataram', 'A.R. Rahman', 'vidVand0004');

  const recentHistory: SongOfTheDayRecord[] = [
    {
      userId: 'u1',
      dateKey: '2026-12-05', // 6 days ago -> within 14-day no-repeat window!
      trackId: tFriend1.id,
      track: tFriend1,
      source: 'friends',
      reason: 'Previous pick',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
  ];

  // Friends played tFriend1 twice (excluded by 14-day window) and tFriend2 once -> picks tFriend2
  const pick1 = pickSongOfTheDay({
    userId: 'u1',
    historyRecords: recentHistory,
    friendPlayEntries: [
      { id: 'fp1', userId: 'u2', trackId: tFriend1.id, playedAt: now.toISOString(), progressSeconds: 120, skipped: false, trackSnapshot: tFriend1 },
      { id: 'fp2', userId: 'u3', trackId: tFriend1.id, playedAt: now.toISOString(), progressSeconds: 120, skipped: false, trackSnapshot: tFriend1 },
      { id: 'fp3', userId: 'u2', trackId: tFriend2.id, playedAt: now.toISOString(), progressSeconds: 120, skipped: false, trackSnapshot: tFriend2 },
    ],
    userPlayEntries: [
      { id: 'up1', userId: 'u1', trackId: tTaste.id, playedAt: now.toISOString(), progressSeconds: 150, skipped: false, trackSnapshot: tTaste },
    ],
    trendingPool: [tTrend],
    catalogTracks: [tFriend1, tFriend2, tTaste, tTrend],
    now,
  });

  assert.ok(pick1);
  assert.equal(pick1.fromCache, false);
  assert.equal(pick1.record.source, 'friends');
  assert.equal(pick1.record.trackId, tFriend2.id);
  assert.equal(SONG_OF_THE_DAY_NO_REPEAT_DAYS, 14);

  // Calling again same day with pick1 saved in history returns cached pick
  const pickCached = pickSongOfTheDay({
    userId: 'u1',
    historyRecords: [...recentHistory, pick1.record],
    friendPlayEntries: [],
    userPlayEntries: [],
    trendingPool: [tTrend],
    catalogTracks: [tTrend],
    now,
  });
  assert.ok(pickCached);
  assert.equal(pickCached.fromCache, true);
  assert.equal(pickCached.record.trackId, tFriend2.id);

  // Without friends' plays, falls back to user's taste; without taste, falls back to trending pool
  const tastePick = pickSongOfTheDay({
    userId: 'u1',
    historyRecords: [],
    friendPlayEntries: [],
    userPlayEntries: [
      { id: 'up1', userId: 'u1', trackId: tTaste.id, playedAt: now.toISOString(), progressSeconds: 150, skipped: false, trackSnapshot: tTaste },
    ],
    trendingPool: [tTrend],
    catalogTracks: [tTaste, tTrend],
    now,
  });
  assert.equal(tastePick?.record.source, 'taste');
  assert.equal(tastePick?.record.trackId, tTaste.id);

  const trendPick = pickSongOfTheDay({
    userId: 'u1',
    historyRecords: [],
    friendPlayEntries: [],
    userPlayEntries: [],
    trendingPool: [tTrend],
    catalogTracks: [],
    now,
  });
  assert.equal(trendPick?.record.source, 'trending');
  assert.equal(trendPick?.record.trackId, tTrend.id);
});

test('Feedback form validation sanitizes input, enforces bounds, and migration 0009 enables RLS on every new table', () => {
  assert.equal(validateFeedbackPayload({ category: 'bug', message: 'hi' }).ok, false);
  assert.equal(validateFeedbackPayload({ category: 'invalid', message: 'Valid message here' }).ok, false);
  assert.equal(validateFeedbackPayload({ category: 'feature', message: 'x'.repeat(1001) }).ok, false);

  const ok = validateFeedbackPayload({
    category: 'feature',
    message: '  Love the <b>liquid glass</b> design!  ',
    rating: 5,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.category, 'feature');
    assert.equal(ok.data.rating, 5);
    assert.ok(!ok.data.message.includes('<'));
  }

  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0009_friends_collab_stats_translit_push_sotd.sql'),
    'utf8'
  );
  for (const table of [
    'friend_listening_activity',
    'playlist_collaborators',
    'playlist_invite_links',
    'playlist_track_entries',
    'lyric_transliterations',
    'push_subscriptions',
    'push_delivery_log',
    'song_of_the_day_history',
    'user_feedback',
  ]) {
    assert.match(
      migrationSql,
      new RegExp(`alter table public\\.${table} enable row level security`, 'i'),
      `Migration 0009 must enable RLS on public.${table}`
    );
  }
});

test('parseYouTubeApiKeys and YouTubeApiKeyPool parse comma-separated YOUTUBE_API_KEYS, rotate on exhaustion, and reset next Pacific day', () => {
  const keys = parseYouTubeApiKeys({
    YOUTUBE_API_KEYS: '  key-alpha , "key-beta", key-alpha , key-gamma  ',
    YOUTUBE_API_KEY: 'key-delta',
  });
  assert.deepEqual(keys, ['key-alpha', 'key-beta', 'key-gamma', 'key-delta']);

  const day1 = Date.UTC(2026, 7, 1, 20, 0, 0);
  const day2 = Date.UTC(2026, 7, 2, 10, 0, 0); // past midnight PT
  const pool = new YouTubeApiKeyPool(day1);

  assert.deepEqual(pool.getNextAvailableKey(keys, day1), { key: 'key-alpha', index: 0 });
  pool.markKeyExhausted('key-alpha', day1);
  assert.deepEqual(pool.getNextAvailableKey(keys, day1), { key: 'key-beta', index: 1 });
  pool.markKeyExhausted('key-beta', day1);
  pool.markKeyExhausted('key-gamma', day1);
  pool.markKeyExhausted('key-delta', day1);
  assert.equal(pool.getNextAvailableKey(keys, day1), null);
  assert.equal(pool.hasAnyAvailableKey(keys, day1), false);

  // Automatically resets on the next Pacific day
  assert.equal(pool.hasAnyAvailableKey(keys, day2), true);
  assert.deepEqual(pool.getNextAvailableKey(keys, day2), { key: 'key-alpha', index: 0 });
});

test('resolveSingleTrackYouTubeVideo rotates across YOUTUBE_API_KEYS on quotaExceeded and surfaces IST reset notice only when all keys fail', async () => {
  const nowMs = Date.UTC(2026, 7, 10, 18, 0, 0);
  const quota = new YouTubeQuotaManager({ nowMs });
  const keyPool = new YouTubeApiKeyPool(nowMs);
  const keysUsed: string[] = [];

  const rotatingFetch: typeof fetch = async (input) => {
    const u = new URL(String(input));
    const k = u.searchParams.get('key') || '';
    keysUsed.push(k);

    // Key 1 hits YouTube quota
    if (k === 'AIzaKeyOne1111111111') {
      return new Response(
        JSON.stringify({
          error: {
            code: 403,
            message: 'Quota exceeded for key AIzaKeyOne1111111111',
            errors: [{ reason: 'quotaExceeded' }],
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Key 2 succeeds
    if (u.pathname.endsWith('/search')) {
      return new Response(
        JSON.stringify({ items: [{ id: { videoId: 'RotatVid001' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.pathname.endsWith('/videos')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'RotatVid001',
              snippet: {
                title: 'Natu Natu (Official Audio)',
                channelTitle: 'Lahari Music',
                publishedAt: '2024-02-01T00:00:00Z',
                thumbnails: { high: { url: 'https://i.ytimg.com/vi/RotatVid001/hqdefault.jpg' } },
              },
              contentDetails: { duration: 'PT3M35S' },
              status: { embeddable: true },
              statistics: { viewCount: '9000000' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const res = await resolveSingleTrackYouTubeVideo(
    { title: 'Natu Natu', artistName: 'M. M. Keeravaani', durationSeconds: 215 },
    {
      apiKeys: ['AIzaKeyOne1111111111', 'AIzaKeyTwo2222222222'],
      keyPool,
      quotaManager: quota,
      fetchFn: rotatingFetch,
      nowMs,
      getCachedMatch: () => null,
    }
  );

  assert.equal(res.reason, 'ok');
  assert.equal(res.track?.youtubeVideoId, 'RotatVid001');
  assert.equal(keyPool.isKeyExhausted('AIzaKeyOne1111111111', nowMs), true);
  assert.equal(keyPool.isKeyExhausted('AIzaKeyTwo2222222222', nowMs), false);
  // Key 1 tried on search -> rotated to Key 2 on search -> Key 2 reused directly on videos.list
  assert.deepEqual(keysUsed, [
    'AIzaKeyOne1111111111',
    'AIzaKeyTwo2222222222',
    'AIzaKeyTwo2222222222',
  ]);

  // Now exhaust Key 2 as well -> returns exact IST message and safe YouTube fallback URL (no raw Google error)
  const allQuotaFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 403,
          message: 'RAW GOOGLE QUOTA ERROR AIzaKeyTwo2222222222',
          errors: [{ reason: 'quotaExceeded' }],
        },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } }
    );

  const exhaustedRes = await resolveSingleTrackYouTubeVideo(
    { title: 'Chuttamalle', artistName: 'Shilpa Rao' },
    {
      apiKeys: ['AIzaKeyOne1111111111', 'AIzaKeyTwo2222222222'],
      keyPool,
      quotaManager: quota,
      fetchFn: allQuotaFetch,
      nowMs,
      getCachedMatch: () => null,
    }
  );
  assert.equal(exhaustedRes.track, null);
  assert.equal(exhaustedRes.quotaLimited, true);
  assert.equal(exhaustedRes.reason, 'quota_exceeded');
  assert.equal(
    exhaustedRes.notice,
    'Search limit reached for today, try again after 1:30 PM IST'
  );
  assert.ok(!String(exhaustedRes.notice).includes('RAW GOOGLE'));
  assert.ok(!String(exhaustedRes.notice).includes('AIza'));
  assert.match(exhaustedRes.youtubeUrl, /^https:\/\/www\.youtube\.com\/results\?search_query=/);
});

test('resolveSingleTrackYouTubeVideo skips non-embeddable videos via videos.list, returns up to 3 audio-first candidates, and handles all-blocked gracefully', async () => {
  const nowMs = Date.UTC(2026, 7, 12, 18, 0, 0);
  const quota = new YouTubeQuotaManager({ nowMs });
  const keyPool = new YouTubeApiKeyPool(nowMs);
  const cachedMap = new Map<string, Awaited<ReturnType<typeof resolveSingleTrackYouTubeVideo>>['track']>();

  const multiCandidateFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/search?')) {
      return new Response(
        JSON.stringify({
          items: [
            { id: { videoId: 'BlockedVid1' } },
            { id: { videoId: 'AudioCand02' } },
            { id: { videoId: 'LabelCand03' } },
            { id: { videoId: 'VideoCand04' } },
            { id: { videoId: 'ExtraCand05' } },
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
              id: 'BlockedVid1',
              snippet: { title: 'Devara Fear Song', channelTitle: 'Anirudh Ravichander - Topic' },
              contentDetails: { duration: 'PT3M16S' },
              status: { embeddable: false },
              statistics: { viewCount: '50000000' },
            },
            {
              id: 'AudioCand02',
              snippet: { title: 'Fear Song - Official Audio', channelTitle: 'T-Series Telugu' },
              contentDetails: { duration: 'PT3M15S' },
              status: { embeddable: true },
              statistics: { viewCount: '12000000' },
            },
            {
              id: 'LabelCand03',
              snippet: { title: 'Fear Song Audio', channelTitle: 'Aditya Music' },
              contentDetails: { duration: 'PT3M17S' },
              status: { embeddable: true },
              statistics: { viewCount: '4000000' },
            },
            {
              id: 'VideoCand04',
              snippet: { title: 'Fear Song Full Video Song', channelTitle: 'T-Series Telugu' },
              contentDetails: { duration: 'PT3M20S' },
              status: { embeddable: true },
              statistics: { viewCount: '80000000' },
            },
            {
              id: 'ExtraCand05',
              snippet: { title: 'Fear Song Lyrical', channelTitle: 'Sony Music South' },
              contentDetails: { duration: 'PT3M18S' },
              status: { embeddable: true },
              statistics: { viewCount: '3000000' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const res = await resolveSingleTrackYouTubeVideo(
    { title: 'Fear Song', artistName: 'Anirudh Ravichander', durationSeconds: 196 },
    {
      apiKeys: ['key-primary'],
      keyPool,
      quotaManager: quota,
      fetchFn: multiCandidateFetch,
      nowMs,
      getCachedMatch: (t, a) => cachedMap.get(`${t}|${a}`) ?? null,
      onCacheSave: (t, a, track) => cachedMap.set(`${t}|${a}`, track),
    }
  );

  assert.equal(res.reason, 'ok');
  // Non-embeddable BlockedVid1 was skipped automatically!
  assert.equal(res.track?.youtubeVideoId, 'AudioCand02');
  // Returns up to 3 ranked embeddable audio-first candidates (capped at 3, video fallback pushed below audio)
  assert.equal(res.candidates.length, 3);
  assert.deepEqual(
    res.candidates.map((c) => c.youtubeVideoId),
    ['AudioCand02', 'ExtraCand05', 'LabelCand03']
  );
  assert.ok(!res.candidates.some((c) => c.youtubeVideoId === 'BlockedVid1'));
  // Saved permanently in shared cache
  assert.equal(cachedMap.get('Fear Song|Anirudh Ravichander')?.youtubeVideoId, 'AudioCand02');

  // If runtime playback rejects AudioCand02 and client passes excludeVideoIds, server skips it and returns next embeddable match
  const fallbackRes = await resolveSingleTrackYouTubeVideo(
    {
      title: 'Fear Song',
      artistName: 'Anirudh Ravichander',
      durationSeconds: 196,
      excludeVideoIds: ['AudioCand02'],
    },
    {
      apiKeys: ['key-primary'],
      keyPool,
      quotaManager: quota,
      fetchFn: multiCandidateFetch,
      nowMs,
      getCachedMatch: (t, a) => cachedMap.get(`${t}|${a}`) ?? null,
      onCacheSave: (t, a, track) => cachedMap.set(`${t}|${a}`, track),
    }
  );
  assert.equal(fallbackRes.reason, 'ok');
  assert.equal(fallbackRes.track?.youtubeVideoId, 'ExtraCand05');

  // When ALL candidates have status.embeddable === false -> returns exact user message + Open in YouTube link
  const allBlockedFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/search?')) {
      return new Response(
        JSON.stringify({ items: [{ id: { videoId: 'NoEmbed0001' } }, { id: { videoId: 'NoEmbed0002' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        items: [
          {
            id: 'NoEmbed0001',
            snippet: { title: 'Restricted Official Audio', channelTitle: 'Label' },
            contentDetails: { duration: 'PT3M10S' },
            status: { embeddable: false },
          },
          {
            id: 'NoEmbed0002',
            snippet: { title: 'Restricted Lyrical', channelTitle: 'Label' },
            contentDetails: { duration: 'PT3M12S' },
            status: { embeddable: false },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const blockedRes = await resolveSingleTrackYouTubeVideo(
    { title: 'Restricted Song', artistName: 'Blocked Artist' },
    {
      apiKeys: ['key-primary'],
      keyPool,
      quotaManager: quota,
      fetchFn: allBlockedFetch,
      nowMs,
      getCachedMatch: () => null,
    }
  );
  assert.equal(blockedRes.track, null);
  assert.deepEqual(blockedRes.candidates, []);
  assert.equal(blockedRes.reason, 'no_embeddable');
  assert.equal(blockedRes.notice, PLAYBACK_UNEMBEDDABLE_MESSAGE);
  assert.equal(blockedRes.notice, "This song can't be played here");
  assert.equal(blockedRes.youtubeUrl, 'https://www.youtube.com/watch?v=NoEmbed0001');

  // Direct unit check on rankYouTubeAudioCandidates and buildYouTubeFallbackUrl
  const ranked = rankYouTubeAudioCandidates(
    [
      { id: 'v1', title: 'Track Official Video', channelTitle: 'T-Series', durationSeconds: 200, embeddable: true },
      { id: 'v2', title: 'Track', channelTitle: 'Artist - Topic', durationSeconds: 200, embeddable: false },
      { id: 'v3', title: 'Track Official Audio', channelTitle: 'T-Series', durationSeconds: 200, embeddable: true },
    ],
    { targetTitle: 'Track', targetArtist: 'Artist', targetDurationSeconds: 200 }
  );
  assert.deepEqual(ranked.map((r) => r.candidate.id), ['v3', 'v1']);
  assert.equal(
    buildYouTubeFallbackUrl({ title: 'Kesariya', artistName: 'Arijit Singh', youtubeVideoId: 'BddP6PYo2gs' }),
    'https://www.youtube.com/watch?v=BddP6PYo2gs'
  );
  assert.equal(
    buildYouTubeFallbackUrl({ title: 'Kesariya', artistName: 'Arijit Singh' }),
    'https://www.youtube.com/results?search_query=Kesariya%20Arijit%20Singh'
  );
});

test('Playback loading recovery thresholds and messages match 8s slow-wake and 20s timeout requirements', () => {
  assert.equal(PLAYBACK_LOAD_SLOW_MS, 8_000);
  assert.equal(PLAYBACK_LOAD_TIMEOUT_MS, 20_000);
  assert.equal(QUEUE_PREFETCH_COUNT, 2);
  assert.equal(
    PLAYBACK_STILL_LOADING_MESSAGE,
    'Still loading... the server may be waking up'
  );
  assert.equal(PLAYBACK_CANT_LOAD_MESSAGE, "Can't load this song");

  assert.equal(getPlaybackLoadStage(-100), 'loading');
  assert.equal(getPlaybackLoadStage(0), 'loading');
  assert.equal(getPlaybackLoadStage(7_999), 'loading');
  assert.equal(getPlaybackLoadStage(8_000), 'slow');
  assert.equal(getPlaybackLoadStage(19_999), 'slow');
  assert.equal(getPlaybackLoadStage(20_000), 'timeout');
  assert.equal(getPlaybackLoadStage(45_000), 'timeout');
  assert.equal(getPlaybackLoadStage(Number.NaN), 'loading');
});

test('selectNextQueuePrefetchTargets selects only the next 2 unresolved queue songs, skips playable/prefetched/duplicate tracks, and wraps on repeat all', () => {
  const makeTrack = (
    id: string,
    title: string,
    artistName: string,
    youtubeVideoId?: string
  ) => ({
    id,
    title,
    artistId: `artist-${id}`,
    artistName,
    albumId: `album-${id}`,
    albumTitle: 'Album',
    coverUrl: '',
    durationSeconds: 200,
    genre: 'Film',
    moods: ['Energetic'],
    region: 'Telugu',
    audioUrl: youtubeVideoId ? `https://www.youtube.com/watch?v=${youtubeVideoId}` : '',
    youtubeVideoId,
    needsVideoResolution: !youtubeVideoId,
    source: youtubeVideoId ? ('youtube' as const) : ('itunes' as const),
    playCount: 0,
    approvalStatus: 'approved' as const,
    rights: {
      licenseType: 'YouTube Embed',
      rightsHolder: artistName,
      territories: ['GLOBAL'],
      verified: true,
    },
    createdAt: '2026-01-01T00:00:00Z',
  });

  const q = [
    makeTrack('t0', 'Current Song', 'Artist A', 'CurrVid0001'),
    makeTrack('t1', 'Next Unresolved 1', 'Artist B'),
    makeTrack('t2', 'Next Unresolved 2', 'Artist C'),
    makeTrack('t3', 'Third Song Out Of Window', 'Artist D'),
  ];

  // Picks exactly the next 2 songs after index 0
  const targets = selectNextQueuePrefetchTargets(q, 0);
  assert.deepEqual(
    targets.map((t) => t.id),
    ['t1', 't2']
  );

  // Skips already-playable YouTube tracks within the 2-song lookahead
  const qMixed = [
    makeTrack('t0', 'Current Song', 'Artist A', 'CurrVid0001'),
    makeTrack('t1', 'Already Playable', 'Artist B', 'Playable001'),
    makeTrack('t2', 'Needs Resolve', 'Artist C'),
    makeTrack('t3', 'Beyond Lookahead', 'Artist D'),
  ];
  const mixedTargets = selectNextQueuePrefetchTargets(qMixed, 0);
  assert.deepEqual(
    mixedTargets.map((t) => t.id),
    ['t2']
  );

  // Respects alreadyPrefetchedKeys and deduplicates identical title+artist
  const qDup = [
    makeTrack('t0', 'Current', 'Artist A', 'CurrVid0001'),
    makeTrack('t1', 'Same Song', 'Artist B'),
    makeTrack('t2', 'Same Song', 'Artist B'),
  ];
  const deduped = selectNextQueuePrefetchTargets(qDup, 0);
  assert.deepEqual(
    deduped.map((t) => t.id),
    ['t1']
  );
  const skippedPrefetched = selectNextQueuePrefetchTargets(qDup, 0, {
    alreadyPrefetchedKeys: new Set(['same song::artist b']),
  });
  assert.deepEqual(skippedPrefetched, []);

  // At end of queue: returns empty when repeatMode is 'off', wraps when repeatMode is 'all'
  const qEnd = [
    makeTrack('t0', 'Wrap Song 1', 'Artist A'),
    makeTrack('t1', 'Wrap Song 2', 'Artist B'),
    makeTrack('t2', 'Last Song', 'Artist C', 'LastVid0001'),
  ];
  assert.deepEqual(
    selectNextQueuePrefetchTargets(qEnd, 2, { repeatMode: 'off' }),
    []
  );
  assert.deepEqual(
    selectNextQueuePrefetchTargets(qEnd, 2, { repeatMode: 'all' }).map((t) => t.id),
    ['t0', 't1']
  );
});

test('YouTube iframe onError classification and recovery ladder try up to 3 candidates before auto-skipping to the next song', () => {
  // Classify standard YouTube IFrame API errors
  assert.equal(classifyYouTubeIframeError(101).kind, 'embed_blocked');
  assert.equal(classifyYouTubeIframeError(150).kind, 'embed_blocked');
  assert.equal(classifyYouTubeIframeError(100).kind, 'video_unavailable');
  assert.equal(classifyYouTubeIframeError(2).kind, 'player_error');
  assert.equal(classifyYouTubeIframeError(5).kind, 'player_error');
  assert.equal(classifyYouTubeIframeError(undefined).kind, 'unknown');
  assert.equal(classifyYouTubeIframeError(150).shouldAutoRecover, true);
  assert.equal(classifyYouTubeIframeError(100).shouldAutoRecover, true);

  const candidateTrack = (id: string, videoId: string) => ({
    id,
    title: 'Fear Song',
    artistId: 'artist-1',
    artistName: 'Anirudh Ravichander',
    albumId: 'album-1',
    albumTitle: 'Devara',
    coverUrl: '',
    durationSeconds: 196,
    genre: 'Film',
    moods: ['Energetic'],
    region: 'Telugu',
    audioUrl: `https://www.youtube.com/watch?v=${videoId}`,
    youtubeVideoId: videoId,
    source: 'youtube' as const,
    playCount: 0,
    approvalStatus: 'approved' as const,
    rights: {
      licenseType: 'YouTube Embed',
      rightsHolder: 'Anirudh Ravichander',
      territories: ['GLOBAL'],
      verified: true,
    },
    createdAt: '2026-01-01T00:00:00Z',
  });

  const c2 = candidateTrack('c2', 'BackupVid02');
  const c3 = candidateTrack('c3', 'BackupVid03');

  // 1. First failure with untried local backup candidate -> try local candidate
  const step1 = decidePlaybackErrorRecovery({
    triedVideoIds: new Set(['FailedVid01']),
    localCandidates: [candidateTrack('c1', 'FailedVid01'), c2, c3],
    serverRetried: false,
    queueLength: 4,
    currentIndex: 0,
    repeatMode: 'off',
    shuffle: false,
    consecutiveAutoSkips: 0,
  });
  assert.equal(step1.action, 'try_local_candidate');
  if (step1.action === 'try_local_candidate') {
    assert.equal(step1.candidate.youtubeVideoId, 'BackupVid02');
  }

  // 2. No local candidates left, under 3 attempts, server not yet retried -> fetch alternative
  const step2 = decidePlaybackErrorRecovery({
    triedVideoIds: new Set(['FailedVid01']),
    localCandidates: [],
    serverRetried: false,
    queueLength: 4,
    currentIndex: 0,
    repeatMode: 'off',
    shuffle: false,
    consecutiveAutoSkips: 0,
  });
  assert.equal(step2.action, 'fetch_alternative');

  // 3. All 3 candidates exhausted -> auto-skip to next song even if repeatMode === 'one'
  const step3 = decidePlaybackErrorRecovery({
    triedVideoIds: new Set(['FailedVid01', 'BackupVid02', 'BackupVid03']),
    localCandidates: [],
    serverRetried: true,
    queueLength: 4,
    currentIndex: 1,
    repeatMode: 'one',
    shuffle: false,
    consecutiveAutoSkips: 0,
  });
  assert.deepEqual(step3, { action: 'skip_next_song', nextIndex: 2 });

  // 4. Consecutive auto-skip limit reached -> give up cleanly to avoid infinite loop
  const step4 = decidePlaybackErrorRecovery({
    triedVideoIds: new Set(['FailedVid01', 'BackupVid02', 'BackupVid03']),
    localCandidates: [],
    serverRetried: true,
    queueLength: 4,
    currentIndex: 1,
    repeatMode: 'all',
    shuffle: false,
    consecutiveAutoSkips: MAX_CONSECUTIVE_AUTO_SKIPS,
  });
  assert.deepEqual(step4, { action: 'give_up' });

  // 5. Single-track queue with no candidates left -> give up cleanly
  const step5 = decidePlaybackErrorRecovery({
    triedVideoIds: new Set(['FailedVid01']),
    localCandidates: [],
    serverRetried: true,
    queueLength: 1,
    currentIndex: 0,
    repeatMode: 'all',
    shuffle: false,
    consecutiveAutoSkips: 0,
  });
  assert.deepEqual(step5, { action: 'give_up' });
});

test('OFFICIAL_LABEL_UPLOAD_PLAYLISTS contains only verified UU... playlist IDs and fetchYouTubePlaylistVideos handles 404 playlistNotFound gracefully', async () => {
  const retiredBrokenIds = new Set([
    'UUn4rEMqKtwBQ6-oEwbd4T-g',
    'UULbdVNUqF5pS02z2x1V6H0g',
    'UUe4_3_vD_3tJ9hC3zH1vR2g',
  ]);
  for (const [industry, playlists] of Object.entries(OFFICIAL_LABEL_UPLOAD_PLAYLISTS)) {
    assert.ok(playlists.length >= 2, `${industry} should have at least 2 verified label playlists`);
    for (const item of playlists) {
      assert.match(item.uploadsPlaylistId, /^UU[A-Za-z0-9_-]{22}$/);
      assert.equal(retiredBrokenIds.has(item.uploadsPlaylistId), false);
    }
  }

  const keyPool = new YouTubeApiKeyPool();
  const quota = new YouTubeQuotaManager();
  const nowMs = Date.parse('2026-12-12T10:00:00Z');
  let fetchCalls = 0;

  const missingPlaylistFetch: typeof fetch = async () => {
    fetchCalls += 1;
    return new Response(
      JSON.stringify({
        error: {
          code: 404,
          message: 'The playlist identified with the request playlistId parameter cannot be found.',
          errors: [{ reason: 'playlistNotFound', message: 'Playlist not found' }],
        },
      }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const firstRes = await fetchYouTubePlaylistVideos('UU_test_missing_playlist_01', {
    apiKeys: ['key-1'],
    keyPool,
    quotaManager: quota,
    fetchFn: missingPlaylistFetch,
    nowMs,
  });
  assert.deepEqual(firstRes, { videos: [], quotaLimited: false });
  assert.equal(fetchCalls, 1);

  // Second call within 6h cache window must hit cache (0 extra API calls)
  const secondRes = await fetchYouTubePlaylistVideos('UU_test_missing_playlist_01', {
    apiKeys: ['key-1'],
    keyPool,
    quotaManager: quota,
    fetchFn: missingPlaylistFetch,
    nowMs: nowMs + 60_000,
  });
  assert.deepEqual(secondRes, { videos: [], quotaLimited: false });
  assert.equal(fetchCalls, 1);
  // API key remains available (404 playlistNotFound must not exhaust keys)
  assert.equal(keyPool.hasAnyAvailableKey(['key-1'], nowMs), true);
});

test('Search view mode separates typing suggestions from results, computes keyboard-safe visualViewport maxHeight, enforces z-index order, and deduplicates song variants', () => {
  // 1. Strict state separation: typing vs results vs discover
  assert.equal(getSearchViewMode({ isFocused: false, query: '' }), 'discover');
  assert.equal(getSearchViewMode({ isFocused: true, query: '   ' }), 'discover');
  assert.equal(getSearchViewMode({ isFocused: true, query: 'a' }), 'typing');
  assert.equal(getSearchViewMode({ isFocused: true, query: 'Anirudh' }), 'typing');
  assert.equal(getSearchViewMode({ isFocused: false, query: 'Anirudh' }), 'results');

  // 2. Z-index hierarchy: results < miniPlayer < bottomNav < suggestions
  assert.ok(SEARCH_Z_INDEX.results < SEARCH_Z_INDEX.miniPlayer);
  assert.ok(SEARCH_Z_INDEX.miniPlayer < SEARCH_Z_INDEX.bottomNav);
  assert.ok(SEARCH_Z_INDEX.bottomNav < SEARCH_Z_INDEX.suggestions);
  assert.equal(SUGGESTION_ROW_HEIGHT_PX, 56);
  assert.equal(SUGGESTION_MAX_ROWS, 6);

  // 3. visualViewport maxHeight fits above on-screen keyboard and caps cleanly
  const keyboardOpenMax = computeSuggestionsMaxHeight({
    visualViewportHeight: 440,
    panelTop: 156,
    bottomMargin: 16,
  });
  assert.equal(keyboardOpenMax, 268);
  assert.ok(156 + keyboardOpenMax + 16 <= 440);

  const tallViewportMax = computeSuggestionsMaxHeight({
    visualViewportHeight: 900,
    panelTop: 160,
    bottomMargin: 16,
  });
  assert.equal(tallViewportMax, 56 * 6 + 16);

  // 4. buildSearchSuggestions puts Artists first ("Artist"), then Songs ("Song · artist"),
  //    caps at 6 rows, and removes duplicate rows (same title & artist, including suffix variants)
  const artists: Artist[] = [
    {
      id: 'art-anirudh',
      name: 'Anirudh Ravichander',
      slug: 'anirudh-ravichander',
      avatarUrl: '/anirudh.jpg',
      bio: 'Composer',
      verified: true,
      region: 'India',
      industries: ['kollywood', 'tollywood'],
      genres: ['Film'],
      followerCount: 2000000,
      monthlyListeners: 10000000,
    },
  ];
  const makeTrack = (id: string, title: string, artistName: string, playCount = 100): Track => ({
    id,
    albumId: 'alb-1',
    albumTitle: 'Devara',
    artistId: 'art-anirudh',
    artistName,
    title,
    durationSeconds: 196,
    audioUrl: '',
    coverUrl: '/cover.jpg',
    genre: 'Tollywood',
    moods: ['Energetic'],
    region: 'Telugu',
    playCount,
    approvalStatus: 'approved',
    rights: { licenseType: 'YouTube Embed', rightsHolder: 'T-Series', territories: ['GLOBAL'], verified: true },
    createdAt: '2026-01-01',
  });

  const deduped = buildSearchSuggestions({
    query: 'Fear',
    artists,
    tracks: [
      makeTrack('t1', 'Fear Song', 'Anirudh Ravichander', 5000),
      makeTrack('t2', 'Fear Song (From "Devara")', 'Anirudh Ravichander', 3000),
      makeTrack('t3', 'Fear Song (Official Audio)', 'Anirudh Ravichander', 1000),
      makeTrack('t4', 'Fearless Anthem', 'Anirudh Ravichander', 2000),
    ],
    liveTracks: [
      makeTrack('t5', 'fear song', 'Anirudh Ravichander', 9000),
    ],
  });

  // Only 1 "Fear Song" row should remain (plus "Fearless Anthem")
  const fearSongRows = deduped.filter((s) => s.label.toLowerCase().startsWith('fear song'));
  assert.equal(fearSongRows.length, 1);
  assert.equal(fearSongRows[0].subtitle, 'Song · Anirudh Ravichander');

  const artistFirst = buildSearchSuggestions({
    query: 'Anirudh',
    artists,
    tracks: [makeTrack('t1', 'Fear Song', 'Anirudh Ravichander', 5000)],
  });
  assert.equal(artistFirst[0].kind, 'artist');
  assert.equal(artistFirst[0].subtitle, 'Artist');
  assert.equal(artistFirst[1].kind, 'song');
  assert.equal(artistFirst[1].subtitle, 'Song · Anirudh Ravichander');
});

test('Accounts and 365-day rolling sessions survive simulated Supabase server restart, 30 days of inactivity, username/email login, and per-device/all-device revocation', async () => {
  const usersBackup = [...aurixDb.state.users];
  const notifBackup = [...aurixDb.state.notifications];
  const fixedSecret = 'test-fixed-365d-session-secret-0123456789abcdef0123456789abcdef';

  // Simulated remote Supabase sessions table surviving process restarts
  const remoteSessions = new Map<string, {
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
  }>();

  const makeRemoteAdapter = (): SessionPersistenceAdapter => ({
    isRemoteActive: () => true,
    saveSession: async (session) => {
      remoteSessions.set(session.tokenHash, { ...session });
      return true;
    },
    touchSession: async (tokenHash, expiresAtMs, lastActiveAtMs, extra) => {
      const existing = remoteSessions.get(tokenHash);
      if (!existing) return;
      existing.expiresAt = expiresAtMs;
      existing.lastActiveAt = lastActiveAtMs;
      if (extra?.adminUnlockedUntil !== undefined) existing.adminUnlockedUntil = extra.adminUnlockedUntil;
      if (extra?.ipAddress !== undefined) existing.ipAddress = extra.ipAddress;
    },
    findSession: async (tokenHash) => {
      const s = remoteSessions.get(tokenHash);
      if (!s || s.expiresAt <= Date.now()) return null;
      return { ...s };
    },
    loadUserSessions: async (userId) =>
      [...remoteSessions.values()].filter((s) => s.userId === userId).map((s) => ({ ...s })),
    deleteSession: async (tokenHash) => {
      remoteSessions.delete(tokenHash);
    },
    deleteUserSessions: async (userId) => {
      for (const [k, s] of remoteSessions.entries()) {
        if (s.userId === userId) remoteSessions.delete(k);
      }
    },
  });

  const startInstance = async () => {
    const app = express();
    app.set('trust proxy', 1);
    app.use(express.json());
    const auth = createAuthManager({
      sessionSecret: fixedSecret,
      allowedOrigins: new Set(['https://aurix.onrender.com']),
      isProduction: true,
      isStorageReady: () => true,
      sessionStore: makeRemoteAdapter(),
    });
    registerAuthRoutes(app, auth);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    return { app, auth, server, baseUrl: `http://127.0.0.1:${port}` };
  };

  let inst1: Awaited<ReturnType<typeof startInstance>> | null = null;
  let inst2: Awaited<ReturnType<typeof startInstance>> | null = null;

  try {
    inst1 = await startInstance();
    const suffix = `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;
    const username = `longlived_${suffix}`;
    const email = `longlived_${suffix}@example.com`;

    // 1. Register on Device A (iPhone Safari)
    const regRes = await fetch(`${inst1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        'X-Forwarded-Proto': 'https',
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      },
      body: JSON.stringify({
        displayName: 'Long Lived User',
        username,
        email,
        password: 'StrongPassword1',
        confirmPassword: 'StrongPassword1',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as { token: string; expiresAt: number; user: { id: string; username: string } };
    const setCookie = regRes.headers.get('set-cookie') || '';
    const deviceACookie = setCookie.split(';')[0];
    assert.match(setCookie, /Max-Age=31536000/);

    // 2. Sign in on Device B (Chrome on Android) using UPPERCASE username with whitespace
    const loginByUsername = await fetch(`${inst1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      },
      body: JSON.stringify({ identifier: `  ${username.toUpperCase()}  `, password: 'StrongPassword1' }),
    });
    assert.equal(loginByUsername.status, 200);
    const deviceBJson = (await loginByUsername.json()) as { token: string };

    // 3. Sign in using UPPERCASE email + verify specific login error messages
    const loginByEmail = await fetch(`${inst1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: ` ${email.toUpperCase()} `, password: 'StrongPassword1' }),
    });
    assert.equal(loginByEmail.status, 200);
    const deviceCJson = (await loginByEmail.json()) as { token: string };

    const missingAcct = await fetch(`${inst1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'nobody_exists_here_999', password: 'StrongPassword1' }),
    });
    assert.equal(missingAcct.status, 401);
    assert.equal(
      ((await missingAcct.json()) as { error: string }).error,
      'No account found for that username or email'
    );

    const wrongPw = await fetch(`${inst1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: email, password: 'WrongPassword99' }),
    });
    assert.equal(wrongPw.status, 401);
    assert.equal(((await wrongPw.json()) as { error: string }).error, 'Wrong password');

    // 4. Simulate server restart (fresh Express + empty in-memory activeSessions map)
    await new Promise<void>((resolve) => inst1!.server.close(() => resolve()));
    inst1 = null;

    inst2 = await startInstance();
    assert.equal(inst2.auth.activeSessions.size, 0, 'Fresh instance starts with empty in-memory sessions');

    // Session restores transparently from remote Supabase adapter
    const meAfterRestart = await fetch(`${inst2.baseUrl}/api/auth/me`, {
      headers: { Cookie: deviceACookie },
    });
    assert.equal(meAfterRestart.status, 200);
    const meJson = (await meAfterRestart.json()) as { user: { id: string; username: string }; sessionId: string };
    assert.equal(meJson.user.id, regJson.user.id);
    assert.ok(meJson.sessionId);

    // 5. After 30 days of inactivity, session is STILL valid and rolling extension advances expiry to +365 days
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const futureNow = Date.now() + thirtyDaysMs;
    const resolved30d = await inst2.auth.resolveSessionFromRequest(
      { headers: { cookie: deviceACookie } } as express.Request,
      futureNow,
      { forceExtend: true }
    );
    assert.ok(resolved30d.user, 'Session must remain valid after 30 days of inactivity');
    assert.equal(resolved30d.shouldRefreshCookie, true);
    assert.equal(resolved30d.expiresAt, futureNow + SESSION_TTL_MS);

    // 6. List active devices & revoke a single device (Device B)
    const listRes = await fetch(`${inst2.baseUrl}/api/auth/sessions`, {
      headers: { Cookie: deviceACookie },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      sessions: Array<{ id: string; deviceName: string; isCurrent: boolean }>;
    };
    assert.equal(listJson.sessions.length, 3);
    assert.ok(listJson.sessions.some((s) => s.isCurrent && s.deviceName === 'Safari on iPhone'));
    const androidSession = listJson.sessions.find((s) => s.deviceName === 'Chrome on Android');
    assert.ok(androidSession);

    const revokeSingle = await fetch(`${inst2.baseUrl}/api/auth/sessions/${androidSession!.id}`, {
      method: 'DELETE',
      headers: { Cookie: deviceACookie, 'X-Requested-With': 'AURIX-App' },
    });
    assert.equal(revokeSingle.status, 200);

    // Device B now gets 401, while Device A & Device C remain signed in
    const deviceBMe = await fetch(`${inst2.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${deviceBJson.token}` },
    });
    assert.equal(deviceBMe.status, 401);

    const deviceCMe = await fetch(`${inst2.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${deviceCJson.token}` },
    });
    assert.equal(deviceCMe.status, 200);

    // 7. Sign out everywhere revokes ALL remaining sessions (both Device A & Device C -> 401)
    const revokeAll = await fetch(`${inst2.baseUrl}/api/auth/sessions/revoke-all`, {
      method: 'POST',
      headers: { Cookie: deviceACookie, 'X-Requested-With': 'AURIX-App' },
    });
    assert.equal(revokeAll.status, 200);

    const deviceAAfterRevokeAll = await fetch(`${inst2.baseUrl}/api/auth/me`, {
      headers: { Cookie: deviceACookie },
    });
    assert.equal(deviceAAfterRevokeAll.status, 401);

    const deviceCAfterRevokeAll = await fetch(`${inst2.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${deviceCJson.token}` },
    });
    assert.equal(deviceCAfterRevokeAll.status, 401);
  } finally {
    if (inst1) await new Promise<void>((resolve) => inst1!.server.close(() => resolve()));
    if (inst2) await new Promise<void>((resolve) => inst2!.server.close(() => resolve()));
    aurixDb.state.users = usersBackup;
    aurixDb.state.notifications = notifBackup;
    aurixDb.save();
  }
});

test('Production without Supabase blocks sign-ups and sign-ins with 503 and creates zero accounts', async () => {
  const usersBackup = [...aurixDb.state.users];
  const initialCount = aurixDb.state.users.length;
  const app = express();
  app.use(express.json());

  const auth = createAuthManager({
    sessionSecret: 'test-prod-storage-guard-secret-0123456789abcdef0123456789',
    allowedOrigins: new Set(),
    isProduction: true,
    isStorageReady: () => false,
  });
  registerAuthRoutes(app, auth);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Blocked Prod User',
        username: 'blocked_prod_user',
        email: 'blocked_prod@example.com',
        password: 'StrongPassword1',
        confirmPassword: 'StrongPassword1',
      }),
    });
    assert.equal(regRes.status, 503);
    const regJson = (await regRes.json()) as { error: string };
    assert.equal(regJson.error, "Server storage isn't connected yet. Please try again later.");
    assert.equal(aurixDb.state.users.length, initialCount, 'No account may be created when Supabase is disconnected in production');

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'blocked_prod_user', password: 'StrongPassword1' }),
    });
    assert.equal(loginRes.status, 503);
    const loginJson = (await loginRes.json()) as { error: string };
    assert.equal(loginJson.error, "Server storage isn't connected yet");

    // Persistence status reports storageBlocked = true
    const status = evaluatePersistenceStatus({ isProduction: true, supabaseConfigured: false });
    assert.equal(status.storageBlocked, true);
    assert.equal(status.accountsPersist, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    aurixDb.state.users = usersBackup;
    aurixDb.save();
  }
});

test('Owner admin allowlist, optional ADMIN_IPS toggle, passcode unlock, 404 stealth denial, and blocked audit logs work end-to-end', async () => {
  const usersBackup = [...aurixDb.state.users];
  const auditBackup = [...aurixDb.state.adminAuditLogs];
  const ipRuleBackup = aurixDb.getEnforceAdminIpRule();
  const suffix = `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;
  const ownerUsername = `owner_${suffix}`;
  const regularUsername = `member_${suffix}`;

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  const adminEnv: NodeJS.ProcessEnv = {
    ADMIN_USERNAMES: ownerUsername,
    ADMIN_EMAILS: '',
    ADMIN_IPS: '203.0.113.55',
    ADMIN_PASSCODE: 'owner-unlock-9876',
    ADMIN_PATH: '/ops-secret',
  };

  const auth = createAuthManager({
    sessionSecret: 'test-admin-owner-secret-0123456789abcdef0123456789abcdef',
    allowedOrigins: new Set(),
    isProduction: false,
    env: adminEnv,
  });
  registerAuthRoutes(app, auth);
  registerAdminRoutes(app, {
    auth,
    rateLimit: () => (_req, _res, next) => next(),
    isProduction: false,
    sessionSecretFromEnv: true,
    broadcastRoomState: () => {},
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Turn IP rule ON initially
    aurixDb.setEnforceAdminIpRule(true);

    // Register owner & regular user (owner registers from their allowlisted IP while IP rule is ON)
    const ownerReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        'X-Forwarded-For': '203.0.113.55',
      },
      body: JSON.stringify({
        displayName: 'AURIX Owner',
        username: ownerUsername,
        email: `${ownerUsername}@example.com`,
        password: 'OwnerPassword1',
        confirmPassword: 'OwnerPassword1',
      }),
    });
    assert.equal(ownerReg.status, 201);
    const ownerJson = (await ownerReg.json()) as { token: string; user: { id: string; isAdmin?: boolean } };
    assert.equal(ownerJson.user.isAdmin, true);

    const memberReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Regular Listener',
        username: regularUsername,
        email: `${regularUsername}@example.com`,
        password: 'MemberPassword1',
        confirmPassword: 'MemberPassword1',
      }),
    });
    assert.equal(memberReg.status, 201);
    const memberJson = (await memberReg.json()) as { token: string; user: { id: string; isAdmin?: boolean } };
    assert.equal(memberJson.user.isAdmin, false);

    // Even if someone injects 'admin' into the DB user row, server allowlist STILL blocks them with 404
    const dbMember = aurixDb.state.users.find((u) => u.id === memberJson.user.id);
    assert.ok(dbMember);
    dbMember!.roles = ['listener', 'admin'];

    const memberStatus = await fetch(`${baseUrl}/api/admin/status`, {
      headers: {
        Authorization: `Bearer ${memberJson.token}`,
        'X-Forwarded-For': '203.0.113.55',
      },
    });
    assert.equal(memberStatus.status, 404);

    const memberOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: {
        Authorization: `Bearer ${memberJson.token}`,
        'X-Forwarded-For': '203.0.113.55',
      },
    });
    assert.equal(memberOverview.status, 404);

    // Confirm blocked attempt was recorded in audit log with zero secrets
    const blockedLog = aurixDb.state.adminAuditLogs.find(
      (log) => log.outcome === 'blocked' && log.adminId === memberJson.user.id
    );
    assert.ok(blockedLog, 'Blocked non-owner admin attempt must be logged');
    assert.equal(blockedLog!.ipAddress, '203.0.113.55');

    // Owner from NON-listed IP is blocked with 404 while IP rule is ON
    const ownerWrongIp = await fetch(`${baseUrl}/api/admin/status`, {
      headers: {
        Authorization: `Bearer ${ownerJson.token}`,
        'X-Forwarded-For': '198.51.100.77',
      },
    });
    assert.equal(ownerWrongIp.status, 404);

    // Owner from LISTED IP succeeds on /api/admin/status, sees passcodeRequired = true & unlocked = false
    const ownerRightIpStatus = await fetch(`${baseUrl}/api/admin/status`, {
      headers: {
        Authorization: `Bearer ${ownerJson.token}`,
        'X-Forwarded-For': '203.0.113.55',
      },
    });
    assert.equal(ownerRightIpStatus.status, 200);
    const statusBody = (await ownerRightIpStatus.json()) as {
      isAdmin: boolean;
      passcodeRequired: boolean;
      unlocked: boolean;
      adminPath: string;
    };
    assert.equal(statusBody.isAdmin, true);
    assert.equal(statusBody.passcodeRequired, true);
    assert.equal(statusBody.unlocked, false);
    assert.equal(statusBody.adminPath, '/ops-secret');

    // Overview requires passcode unlock first (403 with passcodeRequired: true)
    const lockedOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: {
        Authorization: `Bearer ${ownerJson.token}`,
        'X-Forwarded-For': '203.0.113.55',
      },
    });
    assert.equal(lockedOverview.status, 403);
    const lockedBody = (await lockedOverview.json()) as { requiresPasscode?: boolean };
    assert.equal(lockedBody.requiresPasscode, true);

    // Unlock with ADMIN_PASSCODE
    const unlockRes = await fetch(`${baseUrl}/api/admin/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerJson.token}`,
        'X-Forwarded-For': '203.0.113.55',
      },
      body: JSON.stringify({ passcode: 'owner-unlock-9876' }),
    });
    assert.equal(unlockRes.status, 200);

    // Now overview returns 200
    const unlockedOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: {
        Authorization: `Bearer ${ownerJson.token}`,
        'X-Forwarded-For': '203.0.113.55',
      },
    });
    assert.equal(unlockedOverview.status, 200);

    // Owner toggles IP rule OFF -> owner can now access admin from a mobile/different IP
    const toggleOff = await fetch(`${baseUrl}/api/admin/settings/ip-rule`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerJson.token}`,
        'X-Forwarded-For': '203.0.113.55',
      },
      body: JSON.stringify({ enforceIpRule: false }),
    });
    assert.equal(toggleOff.status, 200);

    const ownerMobileIp = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: {
        Authorization: `Bearer ${ownerJson.token}`,
        'X-Forwarded-For': '198.51.100.77',
      },
    });
    assert.equal(ownerMobileIp.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    aurixDb.state.users = usersBackup;
    aurixDb.state.adminAuditLogs = auditBackup;
    aurixDb.setEnforceAdminIpRule(ipRuleBackup);
    aurixDb.save();
  }
});

test('clearAllUserLocalCaches wipes localStorage, sessionStorage, runtime Service Worker caches (preserving precache), and notifies SW controller', async () => {
  const lsMap = new Map<string, string>();
  const ssMap = new Map<string, string>();
  for (const key of USER_SCOPED_LOCAL_STORAGE_KEYS) {
    lsMap.set(key, '{"user":"alice"}');
  }
  lsMap.set('aurix_reduce_effects_v1', '1'); // UI preference should survive sign-out
  ssMap.set('aurix_pending_share_code_v1', 'abc12345');

  const swCaches = new Map<string, boolean>([
    ['workbox-precache-v2-https://aurix.app/', true],
    ['aurix-runtime-api-v1', true],
    ['aurix-artwork-cache-v1', true],
  ]);
  const swMessages: unknown[] = [];

  const result = await clearAllUserLocalCaches({
    localStorage: {
      getItem: (k) => lsMap.get(k) ?? null,
      setItem: (k, v) => void lsMap.set(k, v),
      removeItem: (k) => void lsMap.delete(k),
    },
    sessionStorage: {
      getItem: (k) => ssMap.get(k) ?? null,
      setItem: (k, v) => void ssMap.set(k, v),
      removeItem: (k) => void ssMap.delete(k),
    },
    cacheStorage: {
      keys: async () => [...swCaches.keys()],
      delete: async (name) => swCaches.delete(name),
    },
    swController: {
      postMessage: (msg) => swMessages.push(msg),
    },
  });

  // Every user-scoped localStorage key was removed; non-user UI preference preserved
  for (const key of USER_SCOPED_LOCAL_STORAGE_KEYS) {
    assert.equal(lsMap.has(key), false, `${key} should be cleared`);
  }
  assert.equal(lsMap.get('aurix_reduce_effects_v1'), '1');
  assert.equal(ssMap.size, 0);

  // Runtime caches deleted; static workbox precache preserved
  assert.deepEqual(result.deletedSwCaches.sort(), ['aurix-artwork-cache-v1', 'aurix-runtime-api-v1']);
  assert.equal(swCaches.has('workbox-precache-v2-https://aurix.app/'), true);

  // Active service worker was messaged to purge caches
  assert.equal(result.notifiedServiceWorker, true);
  assert.deepEqual(swMessages, [{ type: 'AURIX_CLEAR_USER_CACHE' }]);
});

test('Admin security & metrics pure helpers sanitize secrets, derive non-obvious private path, mask Jam codes, and exclude PII from CSV', () => {
  // 1. Secret sanitization
  const dirty =
    'Request failed key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12345 Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig password=SuperSecret123';
  const cleaned = sanitizeServerErrorMessage(dirty);
  assert.equal(cleaned.includes('AIzaSy'), false);
  assert.equal(cleaned.includes('eyJhbGci'), false);
  assert.equal(cleaned.includes('SuperSecret123'), false);
  assert.equal(cleaned.includes('[REDACTED'), true);

  // 2. Private admin path never falls back to /admin
  const derivedDefault = resolvePrivateAdminPath(undefined, 'seed-secret-0123456789');
  assert.match(derivedDefault, /^\/x-[a-f0-9]{12}$/);
  assert.notEqual(derivedDefault, '/admin');

  const derivedFromObvious = resolvePrivateAdminPath('/admin', 'seed-secret-0123456789');
  assert.equal(derivedFromObvious, derivedDefault);

  const customPath = resolvePrivateAdminPath('/ops-private-99', 'seed-secret-0123456789');
  assert.equal(customPath, '/ops-private-99');

  // 3. Re-auth unlock TTL is 30 minutes
  assert.equal(ADMIN_UNLOCK_TTL_MS, 30 * 60 * 1000);

  // 4. Jam code masking & temp password complexity
  assert.equal(maskJamRoomCode('AURX-01'), 'AU••••01');
  assert.equal(maskJamRoomCode('AB'), '••••');
  const tempPw = generateTemporaryPassword(14);
  assert.equal(tempPw.length, 14);
  assert.match(tempPw, /[A-Z]/);
  assert.match(tempPw, /[a-z]/);
  assert.match(tempPw, /[0-9]/);

  // 5. Scheduled announcement window
  const now = Date.parse('2026-06-15T12:00:00.000Z');
  assert.equal(
    getActiveAnnouncement(
      { id: 'a1', message: 'Future notice', startsAt: '2026-06-15T14:00:00.000Z', endsAt: null },
      now
    ),
    null
  );
  assert.equal(
    getActiveAnnouncement(
      { id: 'a2', message: 'Expired notice', startsAt: null, endsAt: '2026-06-15T10:00:00.000Z' },
      now
    ),
    null
  );
  const active = getActiveAnnouncement(
    { id: 'a3', message: 'Active maintenance window', startsAt: '2026-06-15T11:00:00.000Z', endsAt: '2026-06-15T13:00:00.000Z' },
    now
  );
  assert.ok(active);
  assert.equal(active!.message, 'Active maintenance window');

  // 6. Blocked song/artist matching
  const blocked = [
    {
      id: 'blk-1',
      kind: 'artist' as const,
      targetKey: 'artist:spam artist',
      artistName: 'Spam Artist',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'blk-2',
      kind: 'song' as const,
      targetKey: 'song:yt:abc12345678',
      youtubeVideoId: 'abc12345678',
      title: 'Blocked Single',
      artistName: 'Good Singer',
      createdAt: new Date().toISOString(),
    },
  ];
  assert.equal(isArtistBlocked('Spam Artist feat. Guest', blocked), true);
  assert.equal(isArtistBlocked('A.R. Rahman', blocked), false);
  const sampleTracks = [
    { id: 't1', title: 'Clean Song', artistName: 'A.R. Rahman', youtubeVideoId: 'clean111111' },
    { id: 't2', title: 'Bad Collab', artistName: 'Spam Artist', youtubeVideoId: 'spam2222222' },
    { id: 't3', title: 'Blocked Single', artistName: 'Good Singer', youtubeVideoId: 'abc12345678' },
  ];
  assert.equal(isTrackBlocked(sampleTracks[2], blocked), true);
  const filtered = filterBlockedTracks(sampleTracks, blocked);
  assert.deepEqual(
    filtered.map((t) => t.id),
    ['t1']
  );

  // 7. Users CSV contains zero email or password columns & neutralizes CSV formula injection
  const usersCsv = buildUsersCsv([
    {
      id: 'u-1',
      displayName: '=CMD()',
      username: 'alice',
      roleLabel: 'listener',
      isSuspended: false,
      joinedAt: '2026-01-01T00:00:00.000Z',
      lastSeenAt: '2026-01-02T00:00:00.000Z',
      playsCount: 12,
    },
  ]);
  assert.equal(usersCsv.toLowerCase().includes('email'), false);
  assert.equal(usersCsv.toLowerCase().includes('password'), false);
  assert.equal(usersCsv.includes("'=CMD()"), true);

  const statsCsv = buildDailyStatsCsv([
    { dateKey: '2026-06-15', plays: 42, searches: 11, quotaUnits: 500, cacheHits: 9, cacheMisses: 1 },
  ]);
  assert.equal(statsCsv.includes('2026-06-15,42,11,500,9,1,90'), true);
});

test('First-admin claim locks permanently, non-admins get 404 everywhere, unlock supports password + lockout, and all admin controls work end-to-end', async () => {
  const usersBackup = structuredClone(aurixDb.state.users);
  const auditBackup = structuredClone(aurixDb.state.adminAuditLogs);
  const blockedBackup = structuredClone(aurixDb.state.blockedContent);
  const feedbackBackup = structuredClone(aurixDb.state.userFeedback);
  const shareLinksBackup = structuredClone(aurixDb.state.songShareLinks);
  const jamRoomsBackup = structuredClone(aurixDb.state.jamRooms);
  const adminSettingsBackup = structuredClone(aurixDb.state.adminSettings);

  const suffix = `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;
  const firstUser = `first_${suffix}`;
  const secondUser = `second_${suffix}`;
  const thirdUser = `third_${suffix}`;
  const claimPasscode = 'FirstOwnerClaim#2026';

  // Ensure a clean claim state for this test (no existing claimed admin in users list)
  aurixDb.state.users = [];
  aurixDb.state.adminAuditLogs = [];
  aurixDb.state.blockedContent = [];
  aurixDb.state.adminSettings = {
    ...(aurixDb.state.adminSettings ?? { enforceAdminIpRule: false }),
    adminClaimedAt: null,
    adminClaimedBy: null,
    verifiedAdminUserIds: [],
    allowSignups: true,
    requireInviteCode: false,
    inviteCode: '',
    quotaGuardPercent: 80,
    announcement: { id: null, message: '', startsAt: null, endsAt: null },
    maintenanceMode: false,
    maintenanceMessage: 'Back soon',
    pinnedTrackIds: [],
    pinnedTracks: [],
  };

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  const adminEnv: NodeJS.ProcessEnv = {
    ADMIN_USERNAMES: '',
    ADMIN_EMAILS: '',
    ADMIN_IPS: '',
    ADMIN_PASSCODE: claimPasscode,
    ADMIN_PATH: '/x-test-panel-42',
  };

  const auth = createAuthManager({
    sessionSecret: 'test-claim-secret-0123456789abcdef0123456789abcdef',
    allowedOrigins: new Set(),
    isProduction: false,
    env: adminEnv,
  });
  registerAuthRoutes(app, auth);
  registerAdminRoutes(app, {
    auth,
    rateLimit: () => (_req, _res, next) => next(),
    isProduction: false,
    sessionSecretFromEnv: true,
    broadcastRoomState: () => {},
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Signed-out visitor receives 404 + X-Robots-Tag + Cache-Control: no-store on all admin routes & private console assets
    for (const ep of [
      '/api/admin/overview',
      '/api/admin/users',
      '/api/admin/quota',
      '/api/admin/content',
      '/api/admin/feedback',
      '/api/admin/jams',
      '/api/admin/health',
      '/api/admin/audit-logs',
      '/api/console-assets/bundle.js',
    ]) {
      const res = await fetch(`${baseUrl}${ep}`);
      assert.equal(res.status, 404, `Signed-out GET ${ep} must return 404`);
      assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
      assert.match(res.headers.get('cache-control') || '', /no-store/i);
    }

    // 2. Register two regular users
    const reg1 = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'First Owner',
        username: firstUser,
        email: `${firstUser}@example.com`,
        password: 'OwnerAccountPass1',
        confirmPassword: 'OwnerAccountPass1',
      }),
    });
    assert.equal(reg1.status, 201);
    const u1 = (await reg1.json()) as { token: string; user: { id: string }; panel?: { path: string; label: string } };
    assert.equal(u1.panel, undefined, 'Unclaimed user must not receive panel descriptor');

    const reg2 = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Regular User',
        username: secondUser,
        email: `${secondUser}@example.com`,
        password: 'RegularUserPass1',
        confirmPassword: 'RegularUserPass1',
      }),
    });
    assert.equal(reg2.status, 201);
    const u2 = (await reg2.json()) as { token: string; user: { id: string } };

    // 3. First user claims admin using ADMIN_PASSCODE -> succeeds once
    const claim1 = await fetch(`${baseUrl}/api/admin/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({ passcode: claimPasscode }),
    });
    assert.equal(claim1.status, 200);
    const claim1Json = (await claim1.json()) as { ok: boolean; panel?: { path: string; label: string } };
    assert.equal(claim1Json.ok, true);
    assert.equal(claim1Json.panel?.path, '/x-test-panel-42');

    // 4. Second user trying to claim with the exact same valid passcode gets 404 forever
    const claim2 = await fetch(`${baseUrl}/api/admin/claim`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        Authorization: `Bearer ${u2.token}`,
      },
      body: JSON.stringify({ passcode: claimPasscode }),
    });
    assert.equal(claim2.status, 404);

    // 5. Non-admin gets 404 on admin routes AND console assets
    const u2Overview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${u2.token}` },
    });
    assert.equal(u2Overview.status, 404);
    const u2Asset = await fetch(`${baseUrl}/api/console-assets/bundle.js`, {
      headers: { Authorization: `Bearer ${u2.token}` },
    });
    assert.equal(u2Asset.status, 404);

    // 6. Admin can lock and re-unlock with their OWN account password (not just ADMIN_PASSCODE)
    const lockFirst = await fetch(`${baseUrl}/api/admin/lock`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.token}`, 'X-Requested-With': 'AURIX-App' },
    });
    assert.equal(lockFirst.status, 200);

    const lockedOverviewCheck = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${u1.token}` },
    });
    assert.equal(lockedOverviewCheck.status, 403);

    const unlockWithPw = await fetch(`${baseUrl}/api/admin/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        'X-Forwarded-For': '203.0.113.10',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({ password: 'OwnerAccountPass1' }),
    });
    assert.equal(unlockWithPw.status, 200);

    // 7. Users list hides email by default; reveal-email returns email and writes audit log
    const usersRes = await fetch(`${baseUrl}/api/admin/users?q=${encodeURIComponent(secondUser)}`, {
      headers: { Authorization: `Bearer ${u1.token}` },
    });
    assert.equal(usersRes.status, 200);
    const usersJson = (await usersRes.json()) as {
      items: Array<{ id: string; username: string; emailMasked: string; email?: string }>;
    };
    assert.equal(usersJson.items.length, 1);
    assert.equal(usersJson.items[0].email, undefined, 'Raw email must not be exposed in default list');
    assert.ok(usersJson.items[0].emailMasked.includes('••'));

    const revealRes = await fetch(`${baseUrl}/api/admin/users/${u2.user.id}/reveal-email`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.token}`, 'X-Requested-With': 'AURIX-App' },
    });
    assert.equal(revealRes.status, 200);
    const revealJson = (await revealRes.json()) as { email: string };
    assert.equal(revealJson.email, `${secondUser}@example.com`);

    // 8. Reset password generates one-time temp password and revokes user's active sessions
    const resetRes = await fetch(`${baseUrl}/api/admin/users/${u2.user.id}/reset-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.token}`, 'X-Requested-With': 'AURIX-App' },
    });
    assert.equal(resetRes.status, 200);
    const resetJson = (await resetRes.json()) as { temporaryPassword: string };
    assert.ok(resetJson.temporaryPassword.length >= 12);

    const u2AfterReset = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${u2.token}` },
    });
    assert.equal(u2AfterReset.status, 401, 'Old session token must be revoked after admin password reset');

    // 9. Signup controls: invite code enforcement + disabling sign-ups
    const inviteOn = await fetch(`${baseUrl}/api/admin/signup-settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({ allowSignups: true, requireInviteCode: true, inviteCode: 'VIP-AURIX-26' }),
    });
    assert.equal(inviteOn.status, 200);

    const missingInvite = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'No Invite',
        username: thirdUser,
        email: `${thirdUser}@example.com`,
        password: 'ThirdUserPass1',
        confirmPassword: 'ThirdUserPass1',
      }),
    });
    assert.equal(missingInvite.status, 403);

    const validInvite = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Invited User',
        username: thirdUser,
        email: `${thirdUser}@example.com`,
        password: 'ThirdUserPass1',
        confirmPassword: 'ThirdUserPass1',
        inviteCode: 'VIP-AURIX-26',
      }),
    });
    assert.equal(validInvite.status, 201);

    // 10. Content blocking, Featured picks (max 5), and Share link revocation
    const blockRes = await fetch(`${baseUrl}/api/admin/content/block`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({ kind: 'artist', artistName: 'Blocked Artist Demo', reason: 'Rights' }),
    });
    assert.equal(blockRes.status, 201);

    // Pin 5 featured tracks -> all succeed, 6th hits 5-pin cap
    for (let i = 1; i <= 5; i += 1) {
      const p = await fetch(`${baseUrl}/api/admin/content/pins`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AURIX-App',
          Authorization: `Bearer ${u1.token}`,
        },
        body: JSON.stringify({
          track: {
            id: `pin-track-${i}`,
            title: `Featured Track ${i}`,
            artistName: `Artist ${i}`,
            youtubeVideoId: `pinVid0000${i}`,
          },
        }),
      });
      assert.equal(p.status, 200);
    }
    const pin6 = await fetch(`${baseUrl}/api/admin/content/pins`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({
        track: {
          id: 'pin-track-6',
          title: 'Featured Track 6',
          artistName: 'Artist 6',
          youtubeVideoId: 'pinVid00006',
        },
      }),
    });
    assert.equal(pin6.status, 200);
    const pin6Json = (await pin6.json()) as { pinned: Array<{ id: string }> };
    assert.equal(pin6Json.pinned.length, 5, 'Featured picks must stay capped at 5 tracks');

    // 11. Notices: announcement validation (>200 chars rejected) + valid banner + maintenance toggle
    const tooLong = await fetch(`${baseUrl}/api/admin/announcement`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({ message: 'x'.repeat(201) }),
    });
    assert.equal(tooLong.status, 400);

    const validBanner = await fetch(`${baseUrl}/api/admin/announcement`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({ message: 'Audio quality upgraded!' }),
    });
    assert.equal(validBanner.status, 200);

    // 12. Jam monitor masks code and closes room
    aurixDb.state.jamRooms.push({
      id: 'jam-test-1',
      name: 'Test Jam Room',
      roomCode: 'AURX-99',
      hostId: u1.user.id,
      hostName: 'First Owner',
      isPublic: false,
      allowParticipantControls: false,
      isActive: true,
      playback: {
        currentTrackId: null,
        isPlaying: false,
        positionSeconds: 0,
        startedAtMs: Date.now(),
        serverTimeMs: Date.now(),
      },
      participants: [
        {
          userId: u1.user.id,
          displayName: 'First Owner',
          username: firstUser,
          avatarUrl: '',
          isHost: true,
          joinedAt: new Date().toISOString(),
        },
        {
          userId: u2.user.id,
          displayName: 'Regular User',
          username: secondUser,
          avatarUrl: '',
          isHost: false,
          joinedAt: new Date().toISOString(),
        },
      ],
      queue: [],
      messages: [],
      skipVotes: [],
      createdAt: new Date().toISOString(),
    });
    const jamsRes = await fetch(`${baseUrl}/api/admin/jams`, {
      headers: { Authorization: `Bearer ${u1.token}` },
    });
    assert.equal(jamsRes.status, 200);
    const jamsJson = (await jamsRes.json()) as { items: Array<{ id: string; maskedCode: string; code?: string }> };
    const jamEntry = jamsJson.items.find((j) => j.id === 'jam-test-1');
    assert.ok(jamEntry);
    assert.equal(jamEntry!.maskedCode, 'AU••••99');
    assert.equal(jamEntry!.code, undefined, 'Unmasked Jam code must never be returned');

    const closeJam = await fetch(`${baseUrl}/api/admin/jam/jam-test-1/close`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.token}`, 'X-Requested-With': 'AURIX-App' },
    });
    assert.equal(closeJam.status, 200);
    const closedRoom = aurixDb.state.jamRooms.find((r) => r.id === 'jam-test-1');
    assert.equal(Boolean(closedRoom?.isActive), false);

    // 13. Users CSV export has NO email addresses or passwords
    const csvRes = await fetch(`${baseUrl}/api/admin/export/users.csv`, {
      headers: { Authorization: `Bearer ${u1.token}` },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.equal(csvText.includes('@example.com'), false, 'Users CSV must never expose emails');
    assert.equal(csvText.includes(resetJson.temporaryPassword), false);

    // 14. Audit logs record actions and NEVER leak passcodes, passwords, or temp passwords
    const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs`, {
      headers: { Authorization: `Bearer ${u1.token}` },
    });
    assert.equal(auditRes.status, 200);
    const auditText = await auditRes.text();
    assert.equal(auditText.includes('USER_EMAIL_REVEALED'), true);
    assert.equal(auditText.includes('USER_PASSWORD_RESET'), true);
    assert.equal(auditText.includes(claimPasscode), false, 'Audit log must never store ADMIN_PASSCODE');
    assert.equal(auditText.includes('OwnerAccountPass1'), false, 'Audit log must never store passwords');
    assert.equal(auditText.includes(resetJson.temporaryPassword), false, 'Audit log must never store temp passwords');

    // 15. Re-auth rate limit: 5 failed unlock attempts trigger 15-minute 429 lockout
    await fetch(`${baseUrl}/api/admin/lock`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${u1.token}`, 'X-Requested-With': 'AURIX-App' },
    });
    let hit429 = false;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const bad = await fetch(`${baseUrl}/api/admin/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AURIX-App',
          'X-Forwarded-For': '198.51.100.88',
          Authorization: `Bearer ${u1.token}`,
        },
        body: JSON.stringify({ passcode: 'wrong-passcode-attempt' }),
      });
      if (bad.status === 429) hit429 = true;
      else assert.equal(bad.status, 403);
    }
    const lockedOut = await fetch(`${baseUrl}/api/admin/unlock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AURIX-App',
        'X-Forwarded-For': '198.51.100.88',
        Authorization: `Bearer ${u1.token}`,
      },
      body: JSON.stringify({ passcode: claimPasscode }),
    });
    assert.equal(lockedOut.status, 429);
    assert.equal(hit429 || lockedOut.status === 429, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    aurixDb.state.users = usersBackup;
    aurixDb.state.adminAuditLogs = auditBackup;
    aurixDb.state.blockedContent = blockedBackup;
    aurixDb.state.userFeedback = feedbackBackup;
    aurixDb.state.songShareLinks = shareLinksBackup;
    aurixDb.state.jamRooms = jamRoomsBackup;
    aurixDb.state.adminSettings = adminSettingsBackup;
    aurixDb.save();
  }
});

test('Public production bundle and PWA precache contain zero admin dashboard code, routes, or strings', () => {
  const distAssetsDir = path.resolve(process.cwd(), 'dist', 'assets');
  const distAdminDir = path.resolve(process.cwd(), 'dist-admin');
  const swFile = path.resolve(process.cwd(), 'dist', 'sw.js');

  if (!fs.existsSync(distAssetsDir) || !fs.existsSync(distAdminDir)) {
    // Only assert bundle contents when a production build exists on disk
    return;
  }

  assert.equal(fs.existsSync(path.join(distAdminDir, 'bundle.js')), true, 'Isolated dist-admin/bundle.js must exist');
  assert.equal(fs.existsSync(path.join(distAdminDir, 'bundle.css')), true, 'Isolated dist-admin/bundle.css must exist');

  const jsFiles = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.length > 0, 'Public dist/assets should contain JS bundles');

  const forbidden = [
    '/api/admin/',
    'ConsoleApp',
    'AdminPage',
    'ADMIN_PASSCODE',
    'quota-guard',
    'reveal-email',
    'export/users.csv',
  ];

  for (const file of jsFiles) {
    const content = fs.readFileSync(path.join(distAssetsDir, file), 'utf8');
    for (const token of forbidden) {
      assert.equal(
        content.includes(token),
        false,
        `Public bundle ${file} must NOT contain admin token "${token}"`
      );
    }
  }

  if (fs.existsSync(swFile)) {
    const swContent = fs.readFileSync(swFile, 'utf8');
    assert.equal(swContent.includes('dist-admin'), false, 'PWA SW must never precache dist-admin');
    assert.equal(swContent.includes('console-assets'), false, 'PWA SW must never precache console-assets');
    assert.equal(swContent.includes('/api/admin'), false, 'PWA SW must never reference /api/admin');
  }
});

test('prewarmIndustryTrending warms all four industries and hydrates across server restarts', async () => {
  clearIndustryTrendingCacheForTest();
  const sampleFor = (ind: 'tollywood' | 'bollywood' | 'kollywood' | 'sandalwood') => [
    {
      id: `yt-${ind}-warm-1`,
      youtubeVideoId: `${ind.slice(0, 4)}0001234`,
      title: `${ind} Anthem`,
      artistId: `art-${ind}-1`,
      artistName: `${ind} Artist`,
      albumId: `alb-${ind}-1`,
      albumTitle: `${ind} OST`,
      audioUrl: `https://www.youtube.com/watch?v=${ind.slice(0, 4)}0001234`,
      coverUrl: `https://i.ytimg.com/vi/${ind.slice(0, 4)}0001234/hqdefault.jpg`,
      durationSeconds: 215,
      genre: 'Indian Film Music',
      moods: ['energetic'],
      region: 'India',
      industry: ind,
      approvalStatus: 'approved' as const,
      source: 'youtube' as const,
      playCount: 100,
      likesCount: 10,
      rights: {
        licenseType: 'Official Music Video',
        rightsHolder: 'Official Label',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const seededCatalog = [
    ...sampleFor('tollywood'),
    ...sampleFor('bollywood'),
    ...sampleFor('kollywood'),
    ...sampleFor('sandalwood'),
  ];

  const summary = await prewarmIndustryTrending({
    nowMs: 1_750_000_000_000,
    cachedCatalog: seededCatalog,
    fetchAppleRss: async () => [],
    fetchItunesIndustry: async () => [],
    fetchItunesAlbums: async () => [],
    fetchItunesAlbumTracks: async () => [],
    fetchLabelPlaylist: async () => ({ videos: [] }),
  });

  assert.equal(summary.industriesWarmed.includes('all'), true);
  assert.equal(summary.industriesWarmed.includes('tollywood'), true);
  assert.equal(summary.industriesWarmed.includes('bollywood'), true);
  assert.equal(summary.industriesWarmed.includes('kollywood'), true);
  assert.equal(summary.industriesWarmed.includes('sandalwood'), true);

  const exported = exportIndustryTrendingCache();
  clearIndustryTrendingCacheForTest();
  assert.equal(Object.keys(exportIndustryTrendingCache()).length, 0);

  const hydratedCount = hydrateIndustryTrendingCache(exported);
  assert.equal(hydratedCount, 5);

  // Reading stale hydrated entry must return immediately (<50 ms) even if upstream refresh is slow
  let slowRefreshStarted = false;
  const t0 = Date.now();
  const staleRes = await fetchIndustryTrendingFeed('tollywood', {
    nowMs: 1_750_000_000_000 + INDUSTRY_CACHE_TTL_MS + 5000,
    cachedCatalog: seededCatalog,
    fetchAppleRss: async () => {
      slowRefreshStarted = true;
      await new Promise((r) => setTimeout(r, 250));
      return [];
    },
    fetchItunesIndustry: async () => [],
    fetchItunesAlbums: async () => [],
    fetchItunesAlbumTracks: async () => [],
    fetchLabelPlaylist: async () => ({ videos: [] }),
  });
  const elapsedMs = Date.now() - t0;

  assert.ok(elapsedMs < 100, `Expected SWR stale hit < 100ms, got ${elapsedMs}ms`);
  assert.equal(staleRes.fromCache, true);
  assert.equal(staleRes.stale, true);
  assert.ok(staleRes.tracks.length >= 1);

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(slowRefreshStarted, true, 'Stale read must schedule background refresh');

  const scheduler = startTrendingPrewarmScheduler(
    () => ({
      cachedCatalog: seededCatalog,
      fetchAppleRss: async () => [],
      fetchItunesIndustry: async () => [],
      fetchItunesAlbums: async () => [],
      fetchItunesAlbumTracks: async () => [],
      fetchLabelPlaylist: async () => ({ videos: [] }),
    }),
    { intervalMs: INDUSTRY_CACHE_TTL_MS }
  );
  await scheduler.initialPromise;
  scheduler.stop();
  clearIndustryTrendingCacheForTest();
});

test('StaleWhileRevalidateCache returns stale hit immediately and deduplicates background refresh', async () => {
  const cache = new StaleWhileRevalidateCache<{ label: string }>({
    defaultTtlMs: 1000,
    maxEntries: 5,
  });

  const t0 = 1_760_000_000_000;
  cache.set('usr-1:all', { label: 'initial-cached' }, t0, 1000);

  let buildCount = 0;
  const startedAt = Date.now();
  const res1 = await cache.getOrRefresh(
    'usr-1:all',
    async () => {
      buildCount += 1;
      await new Promise((r) => setTimeout(r, 40));
      return { label: 'refreshed-v2' };
    },
    { nowMs: t0 + 2000 }
  );
  const res2 = await cache.getOrRefresh(
    'usr-1:all',
    async () => {
      buildCount += 1;
      return { label: 'should-dedupe' };
    },
    { nowMs: t0 + 2005 }
  );
  const elapsed = Date.now() - startedAt;

  assert.ok(elapsed < 35, `Stale read should return immediately, took ${elapsed}ms`);
  assert.equal(res1.value.label, 'initial-cached');
  assert.equal(res1.fromCache, true);
  assert.equal(res1.stale, true);
  assert.equal(res2.value.label, 'initial-cached');

  await new Promise((r) => setTimeout(r, 90));
  assert.equal(buildCount, 1, 'Concurrent stale reads must coalesce to 1 background refresh');

  const res3 = await cache.getOrRefresh(
    'usr-1:all',
    async () => {
      buildCount += 1;
      return { label: 'unused' };
    },
    { nowMs: Date.now() + 10 }
  );
  assert.equal(res3.value.label, 'refreshed-v2');
  assert.equal(res3.fromCache, true);
  assert.equal(res3.stale, false);
});

test('Home API /api/health, /api/home/trending, and /api/home/suggestions serve cached data in <300ms independently', async () => {
  clearIndustryTrendingCacheForTest();
  const sampleTrack = {
    id: 'yt-tol-api-1',
    youtubeVideoId: 'api00012345',
    title: 'Fast Home Track',
    artistId: 'art-anirudh',
    artistName: 'Anirudh Ravichander',
    albumId: 'alb-fast',
    albumTitle: 'Fast Album',
    audioUrl: 'https://www.youtube.com/watch?v=api00012345',
    coverUrl: 'https://i.ytimg.com/vi/api00012345/hqdefault.jpg',
    durationSeconds: 205,
    genre: 'Tollywood',
    moods: ['energetic'],
    region: 'India',
    industry: 'tollywood' as const,
    approvalStatus: 'approved' as const,
    source: 'youtube' as const,
    playCount: 42,
    likesCount: 5,
    rights: {
      licenseType: 'Official Music Video',
      rightsHolder: 'Official Label',
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  hydrateIndustryTrendingCache({
    tollywood: {
      tracks: [sampleTrack],
      fetchedAtMs: Date.now(),
      expiresAtMs: Date.now() + INDUSTRY_CACHE_TTL_MS,
    },
    all: {
      tracks: [sampleTrack],
      fetchedAtMs: Date.now(),
      expiresAtMs: Date.now() + INDUSTRY_CACHE_TTL_MS,
    },
  });

  const tracksBackup = aurixDb.state.tracks;
  aurixDb.state.tracks = [sampleTrack, ...tracksBackup];

  const app = express();
  app.use(express.json());
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: Date.now(),
    });
  });

  registerHomeRoutes(app, {
    attachOptionalAuth: (req, _res, next) => {
      const testUser = req.header('x-test-user');
      if (testUser) {
        (req as unknown as { user?: { id: string; preferredArtists?: string[] } }).user = {
          id: testUser,
          preferredArtists: [],
        };
      }
      next();
    },
    rateLimit: () => (_req, _res, next) => next(),
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const hStart = Date.now();
    const healthResp = await fetch(`${baseUrl}/api/health`);
    const healthElapsed = Date.now() - hStart;
    assert.equal(healthResp.status, 200);
    assert.ok(healthElapsed < 150);
    const healthBody = (await healthResp.json()) as { ok: boolean; status: string };
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.status, 'ok');

    const tStart = Date.now();
    const trendResp = await fetch(`${baseUrl}/api/home/trending?industry=tollywood`);
    const trendElapsed = Date.now() - tStart;
    assert.equal(trendResp.status, 200);
    assert.ok(trendElapsed < 300, `Expected /api/home/trending < 300ms, got ${trendElapsed}ms`);
    const trendBody = (await trendResp.json()) as {
      tracks: Array<{ id: string }>;
      industry: string;
      fromCache: boolean;
    };
    assert.equal(trendBody.industry, 'tollywood');
    assert.equal(trendBody.fromCache, true);
    assert.equal(trendBody.tracks[0]?.id, 'yt-tol-api-1');

    const sStart = Date.now();
    const sugResp = await fetch(`${baseUrl}/api/home/suggestions`, {
      headers: { 'x-test-user': 'usr-home-test' },
    });
    const sugElapsed = Date.now() - sStart;
    assert.equal(sugResp.status, 200);
    assert.ok(sugElapsed < 300, `Expected /api/home/suggestions < 300ms, got ${sugElapsed}ms`);
    const sugBody = (await sugResp.json()) as { madeForYou: unknown[]; hasHistory: boolean };
    assert.ok(Array.isArray(sugBody.madeForYou));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    aurixDb.state.tracks = tracksBackup;
    clearIndustryTrendingCacheForTest();
  }
});

test('Client Home localStorage cache hydrates immediately, isolates per account, and cleans up on sign-out', async () => {
  const backing = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => {
      backing.set(k, v);
    },
    removeItem: (k) => {
      backing.delete(k);
    },
  };

  assert.equal(USER_SCOPED_LOCAL_STORAGE_KEYS.includes(HOME_CACHE_STORAGE_KEY), true);

  const track = {
    id: 'yt-cache-1',
    youtubeVideoId: 'cache123456',
    title: 'Cached Hit',
    artistId: 'art-dsp',
    artistName: 'DSP',
    albumId: 'alb-hit',
    albumTitle: 'Hit OST',
    audioUrl: 'https://www.youtube.com/watch?v=cache123456',
    coverUrl: 'https://i.ytimg.com/vi/cache123456/hqdefault.jpg',
    durationSeconds: 210,
    genre: 'Tollywood',
    moods: ['energetic'],
    region: 'India',
    industry: 'tollywood' as const,
    approvalStatus: 'approved' as const,
    source: 'youtube' as const,
    playCount: 1,
    likesCount: 0,
    rights: {
      licenseType: 'Official Music Video',
      rightsHolder: 'Official Label',
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  saveHomeCache(
    {
      trending: {
        industry: 'tollywood',
        bucket: { tracks: [track], cachedAt: '2026-06-01T00:00:00.000Z' },
      },
      songOfTheDay: {
        userId: 'usr-alice',
        dateKey: '2026-06-01',
        trackId: track.id,
        track,
        source: 'taste',
        reason: 'Alice pick',
        createdAt: '2026-06-01T00:00:00.000Z',
      },
      suggestions: {
        madeForYou: [{ track, reason: 'Alice mix' }],
        topArtists: [],
        hasHistory: true,
      },
    },
    'usr-alice',
    storage
  );

  const aliceStartup = loadStartupHomeCache(storage);
  assert.ok(aliceStartup);
  assert.equal(aliceStartup.songOfTheDay?.reason, 'Alice pick');
  const feed = buildHomeFeedFromCache(aliceStartup, 'tollywood');
  assert.equal(feed?.trendingIndia.length, 1);
  assert.equal(feed?.madeForYou.length, 1);

  // Another account must NEVER receive Alice's private suggestions/songOfTheDay
  const bobView = loadHomeCache('usr-bob', storage);
  assert.ok(bobView);
  assert.equal(bobView.trendingByIndustry.tollywood?.tracks.length, 1);
  assert.equal(bobView.songOfTheDay, null);
  assert.equal(bobView.suggestions, null);

  await clearAllUserLocalCaches({ localStorage: storage, sessionStorage: null, cacheStorage: null, swController: null });
  assert.equal(storage.getItem(HOME_CACHE_STORAGE_KEY), null);
});

test('Home 8-second section timeout aborts hung requests and 5-second server wake tracker toggles banner state', async () => {
  assert.equal(SECTION_TIMEOUT_MS, 8000);
  assert.equal(SERVER_WAKE_DELAY_MS, 5000);
  assert.equal(SERVER_WAKE_MESSAGE, 'Waking up the server, one moment...');

  let aborted = false;
  await assert.rejects(
    () =>
      runWithTimeout(
        (signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              aborted = true;
              reject(new Error('aborted'));
            });
          }),
        25
      ),
    (err: unknown) => err instanceof SectionTimeoutError && err.isTimeout === true
  );
  assert.equal(aborted, true);

  const states: boolean[] = [];
  const tracker = createServerWakeTracker({
    delayMs: 25,
    onChange: (waking) => states.push(waking),
  });
  tracker.beginWait();
  assert.equal(tracker.isWaking(), false);
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(tracker.isWaking(), true);
  tracker.markAwake();
  assert.equal(tracker.isWaking(), false);
  assert.deepEqual(states, [true, false]);
  tracker.dispose();
});

test('Supabase account persistence: atomic signup rollback, remote duplicate check, cold-restart login, /api/auth/me transient 503 safety, and hydration guards', async () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origFetch = globalThis.fetch;
  const usersBackup = [...aurixDb.state.users];
  const notifBackup = [...aurixDb.state.notifications];
  const artistsBackup = [...aurixDb.state.artists];
  const playlistsBackup = [...aurixDb.state.playlists];
  const favouritesBackup = { ...aurixDb.state.favourites };
  const supabaseHydratedBackup = (aurixDb as unknown as { supabaseHydrated: boolean }).supabaseHydrated;

  const remoteUsers = new Map<string, Record<string, unknown>>();
  const remoteSessions = new Map<string, Record<string, unknown>>();
  const remoteAppState = new Map<string, Record<string, unknown>>();

  let failUserUpsertStatus: number | null = null;
  let failSessionUpsertStatus: number | null = null;
  let failSessionLookupStatus: number | null = null;
  let failUserLookupStatus: number | null = null;
  let failAppStateReadStatus: number | null = null;
  let primaryAppStateWrites = 0;

  process.env.SUPABASE_URL = 'https://aurix-test.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

  const makeJsonResp = (status: number, body: unknown) =>
    new Response(body === null ? '' : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!urlStr.startsWith('https://aurix-test.supabase.co/')) {
      return origFetch(input, init);
    }

    const parsed = new URL(urlStr);
    const method = (init?.method || 'GET').toUpperCase();
    const rawBody = typeof init?.body === 'string' ? init.body : '';

    if (parsed.pathname === '/rest/v1/users') {
      if (method === 'POST') {
        if (failUserUpsertStatus) {
          return makeJsonResp(failUserUpsertStatus, { message: 'Temporary database error' });
        }
        const rows = JSON.parse(rawBody || '[]') as Array<Record<string, unknown>>;
        for (const r of rows) {
          const email = String(r.email || '').toLowerCase();
          const username = String(r.username || '').toLowerCase();
          for (const [id, existing] of remoteUsers.entries()) {
            if (id !== r.id && String(existing.email || '').toLowerCase() === email) {
              return makeJsonResp(409, { message: 'duplicate key value violates unique constraint idx_aurix_users_email_lower' });
            }
            if (id !== r.id && String(existing.username || '').toLowerCase() === username) {
              return makeJsonResp(409, { message: 'duplicate key value violates unique constraint idx_aurix_users_username_lower' });
            }
          }
          remoteUsers.set(String(r.id), r);
        }
        return makeJsonResp(201, []);
      }

      if (method === 'GET') {
        if (failUserLookupStatus) {
          return makeJsonResp(failUserLookupStatus, { message: 'Upstream timeout' });
        }
        const idEq = parsed.searchParams.get('id');
        if (idEq?.startsWith('eq.')) {
          const targetId = idEq.slice(3);
          const row = remoteUsers.get(targetId);
          return makeJsonResp(200, row ? [row] : []);
        }
        const orParam = parsed.searchParams.get('or');
        if (orParam) {
          const inner = orParam.replace(/^\(/, '').replace(/\)$/, '');
          const clauses = inner.split(',');
          const matched: Array<Record<string, unknown>> = [];
          for (const row of remoteUsers.values()) {
            const hit = clauses.some((c) => {
              if (c.startsWith('email.ilike.')) {
                return String(row.email || '').toLowerCase() === decodeURIComponent(c.slice(12)).toLowerCase();
              }
              if (c.startsWith('username.ilike.')) {
                return String(row.username || '').toLowerCase() === decodeURIComponent(c.slice(15)).toLowerCase();
              }
              return false;
            });
            if (hit) matched.push(row);
          }
          return makeJsonResp(200, matched);
        }
        return makeJsonResp(200, Array.from(remoteUsers.values()));
      }

      if (method === 'DELETE') {
        const idEq = parsed.searchParams.get('id');
        if (idEq?.startsWith('eq.')) {
          remoteUsers.delete(idEq.slice(3));
        }
        return makeJsonResp(204, null);
      }
    }

    if (parsed.pathname === '/rest/v1/sessions') {
      if (method === 'POST') {
        if (failSessionUpsertStatus) {
          return makeJsonResp(failSessionUpsertStatus, { message: 'Session DB error' });
        }
        const rows = JSON.parse(rawBody || '[]') as Array<Record<string, unknown>>;
        for (const r of rows) {
          remoteSessions.set(String(r.token_hash), r);
        }
        return makeJsonResp(201, []);
      }
      if (method === 'PATCH') {
        const hashEq = parsed.searchParams.get('token_hash');
        if (hashEq?.startsWith('eq.')) {
          const existing = remoteSessions.get(hashEq.slice(3));
          if (existing) {
            const patch = JSON.parse(rawBody || '{}') as Record<string, unknown>;
            remoteSessions.set(hashEq.slice(3), { ...existing, ...patch });
          }
        }
        return makeJsonResp(204, null);
      }
      if (method === 'DELETE') {
        const hashEq = parsed.searchParams.get('token_hash');
        const userEq = parsed.searchParams.get('user_id');
        if (hashEq?.startsWith('eq.')) {
          remoteSessions.delete(hashEq.slice(3));
        } else if (userEq?.startsWith('eq.')) {
          const uid = userEq.slice(3);
          for (const [k, v] of remoteSessions.entries()) {
            if (v.user_id === uid) remoteSessions.delete(k);
          }
        }
        return makeJsonResp(204, null);
      }
      if (method === 'GET') {
        if (failSessionLookupStatus) {
          return makeJsonResp(failSessionLookupStatus, { message: 'Session read failed' });
        }
        const hashEq = parsed.searchParams.get('token_hash');
        if (hashEq?.startsWith('eq.')) {
          const row = remoteSessions.get(hashEq.slice(3));
          return makeJsonResp(200, row ? [row] : []);
        }
        return makeJsonResp(200, Array.from(remoteSessions.values()));
      }
    }

    if (parsed.pathname === '/rest/v1/aurix_app_state') {
      if (method === 'POST') {
        const rows = JSON.parse(rawBody || '[]') as Array<Record<string, unknown>>;
        for (const r of rows) {
          const key = String(r.state_key || '');
          if (key === 'primary') primaryAppStateWrites += 1;
          remoteAppState.set(key, r.payload as Record<string, unknown>);
        }
        return makeJsonResp(201, []);
      }
      if (method === 'GET') {
        if (failAppStateReadStatus) {
          return makeJsonResp(failAppStateReadStatus, { message: 'aurix_app_state temporarily unavailable' });
        }
        const keyEq = parsed.searchParams.get('state_key');
        const key = keyEq?.startsWith('eq.') ? keyEq.slice(3) : '';
        const payload = remoteAppState.get(key);
        return makeJsonResp(200, payload ? [{ payload }] : []);
      }
    }

    // Default empty success for auxiliary mirror/telemetry tables
    return makeJsonResp(200, []);
  }) as typeof fetch;

  const startTestApp = async () => {
    const app = express();
    app.use(express.json());
    const auth = createAuthManager({
      sessionSecret: 'test-supabase-account-lifecycle-secret-0123456789abcdef',
      allowedOrigins: new Set(),
      isProduction: false,
    });
    registerAuthRoutes(app, auth);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    return { server, auth, baseUrl: `http://127.0.0.1:${port}` };
  };

  let srv1: Awaited<ReturnType<typeof startTestApp>> | null = null;
  let srv2: Awaited<ReturnType<typeof startTestApp>> | null = null;

  try {
    srv1 = await startTestApp();
    const email = `persist_${Date.now()}@example.com`;
    const username = `persist_${Date.now().toString(36)}`;

    // 1a. Signup rollback when public.users upsert fails (503) — never leaves RAM-only ghost account
    failUserUpsertStatus = 503;
    const failedUserReg = await origFetch(`${srv1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Rollback One',
        username,
        email,
        password: 'StrongPassword1',
        confirmPassword: 'StrongPassword1',
      }),
    });
    assert.equal(failedUserReg.status, 503);
    assert.equal(
      aurixDb.state.users.some((u) => u.email.toLowerCase() === email.toLowerCase()),
      false,
      'Ghost account must be rolled back from memory when Supabase user insert fails'
    );
    assert.equal(remoteUsers.size, 0);
    failUserUpsertStatus = null;

    // 1b. Signup rollback when session insert fails (503)
    failSessionUpsertStatus = 503;
    const failedSessionReg = await origFetch(`${srv1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Rollback Two',
        username,
        email,
        password: 'StrongPassword1',
        confirmPassword: 'StrongPassword1',
      }),
    });
    assert.equal(failedSessionReg.status, 503);
    assert.equal(
      aurixDb.state.users.some((u) => u.email.toLowerCase() === email.toLowerCase()),
      false,
      'Account must be rolled back from memory if session creation fails'
    );
    assert.equal(remoteUsers.size, 0, 'User row must also be cleaned up in Supabase if session creation fails');
    failSessionUpsertStatus = null;

    // 1c. Successful atomic signup writes user + session to Supabase
    const okReg = await origFetch(`${srv1.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Persistent Listener',
        username,
        email,
        password: 'StrongPassword1',
        confirmPassword: 'StrongPassword1',
      }),
    });
    assert.equal(okReg.status, 201);
    const regData = (await okReg.json()) as { token: string; user: { id: string; username: string } };
    const cookieHeader = (okReg.headers.get('set-cookie') || '').split(';')[0];
    assert.equal(remoteUsers.size, 1);
    assert.equal(remoteSessions.size, 1);

    // 2 & 3 & 4. Simulate server restart / sleeping backend + closed/reopened browser
    await new Promise<void>((resolve) => srv1!.server.close(() => resolve()));
    srv1 = null;
    aurixDb.state.users = [];
    srv2 = await startTestApp();
    assert.equal(srv2.auth.activeSessions.size, 0);

    // Remote duplicate check catches existing email even when RAM cache is empty
    const dupRes = await origFetch(`${srv2.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AURIX-App' },
      body: JSON.stringify({
        displayName: 'Dup User',
        username: `${username.slice(0, 14)}_2`,
        email: email.toUpperCase(),
        password: 'StrongPassword1',
        confirmPassword: 'StrongPassword1',
      }),
    });
    assert.equal(dupRes.status, 409);

    // 4. Restore via cookie across server restart
    const meCookie = await origFetch(`${srv2.baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(meCookie.status, 200);
    const meJson = (await meCookie.json()) as { user: { id: string } };
    assert.equal(meJson.user.id, regData.user.id);

    // 5. Transient Supabase 503 during /api/auth/me returns 503 (NEVER 401 and NEVER clears cookies!)
    srv2.auth.activeSessions.clear();
    aurixDb.state.users = [];
    failSessionLookupStatus = 503;
    const meTransient = await origFetch(`${srv2.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(meTransient.status, 503);
    assert.equal(shouldClearSessionOnStatus(meTransient.status), false);
    assert.equal(meTransient.headers.get('set-cookie'), null, '503 must not issue Clear-Cookie');
    failSessionLookupStatus = null;

    // 7. Transient 503 during login must return 503, NEVER "No account found"
    failUserLookupStatus = 503;
    const loginTransient = await origFetch(`${srv2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: email, password: 'StrongPassword1' }),
    });
    assert.equal(loginTransient.status, 503);
    failUserLookupStatus = null;

    // 2. Case-insensitive email login restores account directly from Supabase
    const loginUpper = await origFetch(`${srv2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: ` ${email.toUpperCase()} `, password: 'StrongPassword1' }),
    });
    assert.equal(loginUpper.status, 200);

    // 5b. Cold-boot hydrateFromSupabase() aborts cleanly on aurix_app_state 503 without overwriting remote snapshot
    failAppStateReadStatus = 503;
    const writesBefore = primaryAppStateWrites;
    const hydratedOk = await aurixDb.hydrateFromSupabase();
    assert.equal(hydratedOk, false);
    assert.equal(primaryAppStateWrites, writesBefore, 'Failed cold-boot read must never overwrite aurix_app_state');
    failAppStateReadStatus = null;

    // 8. Legacy aurix_app_state 'primary' user backfill + scrypt auto-upgrade + slim snapshot check
    const legacyId = 'usr-legacy-scrypt';
    const legacyEmail = `legacy_${Date.now()}@example.com`;
    const legacyUsername = `legacy_${Date.now().toString(36)}`;
    const baseSnapshot = createEmptyDatabase();
    remoteAppState.set('primary', {
      ...baseSnapshot,
      users: [
        {
          ...JSON.parse(JSON.stringify(Array.from(remoteUsers.values())[0])),
          id: legacyId,
          email: legacyEmail,
          username: legacyUsername,
          displayName: 'Legacy User',
          passwordHash: hashSecret('LegacyPass123!'),
          avatarUrl: '',
          roles: ['listener'],
          isSuspended: false,
          isOnline: false,
          currentTrackId: null,
          preferences: {
            showListeningActivity: 'friends',
            allowFriendRequests: true,
            allowJamInvites: true,
            publicPlaylistsDefault: true,
            appearOnline: true,
            notifyFriendRequests: true,
            notifyJamInvites: true,
            notifyArtistReleases: true,
            keepScreenOn: false,
            privateSession: false,
            quietHoursEnabled: false,
            quietHoursStart: '23:00',
            quietHoursEnd: '07:00',
          },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      favourites: { [legacyId]: ['yt-abc12345678'] },
    });

    aurixDb.state.users = [];
    const legacyLogin = await origFetch(`${srv2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: legacyEmail, password: 'LegacyPass123!' }),
    });
    assert.equal(legacyLogin.status, 200);
    // Allow microtask backfill to complete
    await new Promise((r) => setTimeout(r, 20));
    const backfilledRow = remoteUsers.get(legacyId);
    assert.ok(backfilledRow, 'Legacy aurix_app_state user must be backfilled to public.users');
    assert.match(String(backfilledRow?.password_hash || ''), /^\$2/, 'Legacy scrypt hash must auto-upgrade to bcrypt');

    // Slim primary snapshot omits large caches while preserving user favourites
    await saveAppStateToSupabase({
      ...createEmptyDatabase(),
      users: aurixDb.state.users,
      favourites: { [legacyId]: ['yt-keep123'] },
      matchedVideoCache: { 'a::b': {} as never },
      searchQueryCache: { q: {} as never },
      industryTrendingCache: { all: {} as never },
    });
    const savedPrimary = remoteAppState.get('primary') as Record<string, unknown>;
    assert.deepEqual(savedPrimary.matchedVideoCache, {});
    assert.deepEqual(savedPrimary.searchQueryCache, {});
    assert.deepEqual(savedPrimary.industryTrendingCache, {});
    assert.deepEqual(savedPrimary.favourites, { [legacyId]: ['yt-keep123'] });

    // sanitizePersistedCatalog never drops real user favourites/playlists even if users list is empty
    const partialSnapshot = createEmptyDatabase();
    partialSnapshot.users = [];
    partialSnapshot.tracks = [
      {
        id: 'yt-keep123',
        albumId: 'alb-1',
        albumTitle: 'Keep Album',
        artistId: 'art-1',
        artistName: 'Real Artist',
        title: 'Keep Track',
        durationSeconds: 195,
        source: 'youtube',
        youtubeVideoId: 'dQw4w9WgXcQ',
        audioUrl: 'youtube:dQw4w9WgXcQ',
        coverUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        genre: 'Pop',
        moods: [],
        region: 'Global',
        playCount: 1,
        approvalStatus: 'approved',
        rights: {
          licenseType: 'Official',
          rightsHolder: 'Label',
          territories: ['WORLDWIDE'],
          verified: true,
        },
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    partialSnapshot.favourites = {
      'usr-real-account': ['yt-keep123'],
      'usr-kaito': ['yt-keep123'],
    };
    partialSnapshot.notifications = [
      { id: 'n1', userId: 'usr-real-account', category: 'security', title: 'Hi', body: 'Keep me', isRead: false, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'n2', userId: 'usr-kaito', category: 'security', title: 'Demo', body: 'Strip me', isRead: false, createdAt: '2026-01-01T00:00:00.000Z' },
    ];
    const { cleaned } = sanitizePersistedCatalog(partialSnapshot);
    assert.deepEqual(cleaned.favourites['usr-real-account'], ['yt-keep123']);
    assert.equal('usr-kaito' in cleaned.favourites, false);
    assert.equal(cleaned.notifications.some((n) => n.userId === 'usr-real-account'), true);
    assert.equal(cleaned.notifications.some((n) => n.userId === 'usr-kaito'), false);
  } finally {
    if (srv1) await new Promise<void>((resolve) => srv1!.server.close(() => resolve()));
    if (srv2) await new Promise<void>((resolve) => srv2!.server.close(() => resolve()));
    globalThis.fetch = origFetch;
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
    aurixDb.state.users = usersBackup;
    aurixDb.state.notifications = notifBackup;
    aurixDb.state.artists = artistsBackup;
    aurixDb.state.playlists = playlistsBackup;
    aurixDb.state.favourites = favouritesBackup;
    (aurixDb as unknown as { supabaseHydrated: boolean }).supabaseHydrated = supabaseHydratedBackup;
    aurixDb.save();
  }
});

// =====================================================================
// NEW FEATURES SUITE: Blend, Playlist Import, Queue, Achievements, Releases
// =====================================================================

function makeFeatureTrack(id: string, title: string, artistName: string, extra?: Partial<Track>): Track {
  const videoId = `vid${id.replace(/[^a-zA-Z0-9]/g, '').padEnd(8, '0').slice(0, 8)}`;
  return {
    id,
    albumId: `alb-${id}`,
    albumTitle: extra?.albumTitle ?? 'Featured Album',
    artistId: extra?.artistId ?? `art-${artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    artistName,
    title,
    durationSeconds: extra?.durationSeconds ?? 210,
    source: 'youtube',
    youtubeVideoId: extra?.youtubeVideoId ?? videoId,
    audioUrl: `youtube:${extra?.youtubeVideoId ?? videoId}`,
    coverUrl: `https://i.ytimg.com/vi/${extra?.youtubeVideoId ?? videoId}/hqdefault.jpg`,
    genre: extra?.genre ?? 'Pop',
    moods: extra?.moods ?? ['chill'],
    region: extra?.region ?? 'India',
    industry: extra?.industry,
    playCount: 10,
    approvalStatus: 'approved',
    rights: {
      licenseType: 'Official',
      rightsHolder: 'Label',
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

function makeFeatureUser(id: string, username: string, displayName: string, extra?: Partial<UserProfile>): UserProfile & { passwordHash: string } {
  return {
    id,
    email: `${username}@example.com`,
    username,
    displayName,
    avatarUrl: '',
    bio: 'AURIX Listener',
    favouriteGenres: ['Pop'],
    roles: ['listener'],
    isSuspended: false,
    isOnline: true,
    currentTrackId: null,
    passwordHash: '$2b$10$dummyhashdummyhashdummyhashdummyhashdummyhashdu',
    preferences: {
      showListeningActivity: 'friends',
      allowFriendRequests: 'everyone',
      allowJamInvites: 'friends',
      publicPlaylistsDefault: true,
      appearOnline: true,
      notifyFriendRequests: true,
      notifyJamInvites: true,
      notifyArtistReleases: true,
      keepScreenOn: false,
      privateSession: false,
      quietHoursEnabled: false,
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00',
      hideBadgesFromFriends: false,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

function makeFeatureHistory(id: string, userId: string, trackId: string, playedAt: string, listenedSeconds = 180): ListeningHistoryEntry {
  return {
    id,
    userId,
    trackId,
    progressSeconds: listenedSeconds,
    durationSeconds: 210,
    qualified: true,
    skipped: false,
    playedAt,
  };
}

test('computeFriendBlend computes taste match, top 3 shared artists, daily seed, and leaks zero raw history', () => {
  const viewer = makeFeatureUser('usr-a', 'alice_m', 'Alice');
  const friend = makeFeatureUser('usr-b', 'bob_m', 'Bob');
  const t1 = makeFeatureTrack('trk-1', 'Kesariya', 'Arijit Singh', { industry: 'bollywood', genre: 'Bollywood' });
  const t2 = makeFeatureTrack('trk-2', 'Naatu Naatu', 'Anirudh Ravichander', { industry: 'tollywood', genre: 'Tollywood' });
  const t3 = makeFeatureTrack('trk-3', 'Hukum', 'Anirudh Ravichander', { industry: 'kollywood', genre: 'Kollywood' });
  const t4 = makeFeatureTrack('trk-4', 'Perfect', 'Ed Sheeran', { genre: 'Pop' });
  const t5 = makeFeatureTrack('trk-5', 'Arabic Kuthu', 'Anirudh Ravichander', { industry: 'kollywood', genre: 'Kollywood' });
  const t6 = makeFeatureTrack('trk-6', 'Chaleya', 'Arijit Singh', { industry: 'bollywood', genre: 'Bollywood' });
  const t7 = makeFeatureTrack('trk-7', 'Sapta Sagaradaache', 'Charan Raj', { industry: 'sandalwood', genre: 'Sandalwood' });
  const t8 = makeFeatureTrack('trk-8', 'Shape of You', 'Ed Sheeran', { genre: 'Pop' });
  const catalog = [t1, t2, t3, t4, t5, t6, t7, t8];

  const history: ListeningHistoryEntry[] = [
    makeFeatureHistory('h1', 'usr-a', 'trk-1', '2026-10-01T10:00:00.000Z', 180),
    makeFeatureHistory('h2', 'usr-a', 'trk-2', '2026-10-01T10:05:00.000Z', 180),
    makeFeatureHistory('h3', 'usr-a', 'trk-4', '2026-10-01T10:10:00.000Z', 180),
    makeFeatureHistory('h4', 'usr-b', 'trk-1', '2026-10-01T11:00:00.000Z', 190),
    makeFeatureHistory('h5', 'usr-b', 'trk-3', '2026-10-01T11:05:00.000Z', 190),
    makeFeatureHistory('h6', 'usr-b', 'trk-8', '2026-10-01T11:10:00.000Z', 190),
  ];

  const blend = computeFriendBlend({
    viewer,
    friend,
    history,
    viewerFavourites: ['trk-7'],
    friendFavourites: ['trk-7'],
    catalogTracks: catalog,
    nowMs: Date.parse('2026-10-02T12:00:00.000Z'),
  });

  assert.equal(blend.dateKey, '2026-10-02');
  assert.ok(blend.matchPercent >= 24 && blend.matchPercent <= 98);
  assert.equal(blend.sharedArtists.length <= 3, true);
  assert.equal(blend.sharedArtists.includes('Arijit Singh'), true);
  assert.equal(blend.sharedArtists.includes('Anirudh Ravichander'), true);
  assert.ok(blend.tracks.length >= 6);

  const formatted = formatFriendBlendForViewer({ blend, friend });
  assert.equal('history' in formatted, false);
  assert.equal(JSON.stringify(formatted).includes('11:05:00.000Z'), false);
});

test('parseYouTubePlaylistUrl, matchImportedPlaylistItems, and getRemainingDailyImports enforce caps and reject mixes/non-YT', () => {
  const validYtm = parseYouTubePlaylistUrl('https://music.youtube.com/playlist?list=PL1234567890abcdef');
  assert.equal(validYtm.ok, true);
  if (validYtm.ok) {
    assert.equal(validYtm.playlistId, 'PL1234567890abcdef');
  }

  const validYt = parseYouTubePlaylistUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdef1234567890');
  assert.equal(validYt.ok, true);

  const mixUrl = parseYouTubePlaylistUrl('https://music.youtube.com/watch?v=abc&list=RDAMVMabc1234567');
  assert.equal(mixUrl.ok, false);

  const nonYt = parseYouTubePlaylistUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(nonYt.ok, false);

  const cachedTrack = makeFeatureTrack('trk-cat-1', 'Kesariya', 'Arijit Singh', { youtubeVideoId: 'BddP6PYo2gs' });
  const cacheHitTrack = makeFeatureTrack('trk-cache-2', 'Heeriye', 'Jasleen Royal', { youtubeVideoId: 'RLzC55ai0eo' });

  const matched = matchImportedPlaylistItems({
    items: [
      {
        videoId: 'BddP6PYo2gs',
        title: 'Kesariya (Audio)',
        artistName: 'Arijit Singh',
        track: null,
      },
      {
        videoId: 'differentVidId',
        title: 'Heeriye',
        artistName: 'Jasleen Royal',
        track: null,
      },
      {
        videoId: 'privateVid00',
        title: 'Private Song',
        artistName: 'Unknown',
        embeddable: false,
        track: null,
      },
    ],
    catalogTracks: [cachedTrack],
    getCachedVideoMatch: (t, a) => (t.includes('Heeriye') && a.includes('Jasleen') ? cacheHitTrack : null),
  });

  assert.equal(matched.items.length, 3);
  assert.equal(matched.items[0].matchedSource, 'catalog');
  assert.equal(matched.items[1].matchedSource, 'cache');
  assert.equal(matched.items[2].playable, false);
  assert.equal(matched.tracks.length, 2);

  // Enforce 100-song cap
  const over100 = Array.from({ length: 120 }, (_, i) => ({
    videoId: `vidImport${String(i).padStart(3, '0')}`,
    title: `Song ${i}`,
    artistName: 'Artist X',
    track: makeFeatureTrack(`trk-i-${i}`, `Song ${i}`, 'Artist X', {
      youtubeVideoId: `vidImport${String(i).padStart(3, '0')}`,
    }),
  }));
  const capped = matchImportedPlaylistItems({ items: over100, catalogTracks: [] });
  assert.equal(capped.items.length, MAX_PLAYLIST_IMPORT_TRACKS);
  assert.equal(capped.tracks.length, MAX_PLAYLIST_IMPORT_TRACKS);

  // Enforce 5/day usage quota
  const usageRecords: PlaylistImportUsageRecord[] = [
    { userId: 'usr-u1', dateKey: '2026-10-02', count: MAX_DAILY_PLAYLIST_IMPORTS, updatedAt: '2026-10-02T10:00:00.000Z' },
  ];
  const quotaExceeded = getRemainingDailyImports({
    usageRecords,
    userId: 'usr-u1',
    dateKey: '2026-10-02',
  });
  assert.equal(quotaExceeded.allowed, false);
  assert.equal(quotaExceeded.remaining, 0);
});

test('computeListeningStreak and evaluateAchievementsForUser respect user timezone and evaluate all 6 badges', () => {
  // 2026-10-10T19:00:00.000Z is 2026-10-11 00:30 AM in Asia/Kolkata (+05:30)!
  const tInd0 = makeFeatureTrack('t-tol', 'S1', 'A1', { industry: 'tollywood' });
  const tInd1 = makeFeatureTrack('t-bol', 'S2', 'A2', { industry: 'bollywood' });
  const tInd2 = makeFeatureTrack('t-kol', 'S3', 'A3', { industry: 'kollywood' });
  const tInd3 = makeFeatureTrack('t-san', 'S4', 'A4', { industry: 'sandalwood' });

  const history: ListeningHistoryEntry[] = [
    // 7 consecutive days in Asia/Kolkata ending 2026-10-11 (using 19:00 UTC on Oct 4..10 -> Oct 5..11 00:30 IST!)
    ...Array.from({ length: 7 }, (_, i) =>
      makeFeatureHistory(
        `st-${i}`,
        'usr-ach',
        i === 0 ? 't-tol' : i === 1 ? 't-bol' : i === 2 ? 't-kol' : 't-san',
        new Date(Date.UTC(2026, 9, 4 + i, 19, 30, 0)).toISOString(),
        120
      )
    ),
  ];

  // Add 93 more plays on Oct 11 daytime IST so total = 100 qualified plays
  for (let i = 0; i < 93; i += 1) {
    history.push(makeFeatureHistory(`extra-${i}`, 'usr-ach', 't-tol', '2026-10-11T08:00:00.000Z', 95));
  }

  const nowMs = Date.parse('2026-10-11T09:00:00.000Z');
  const istResult = evaluateAchievementsForUser({
    userId: 'usr-ach',
    history,
    catalogTracks: [tInd0, tInd1, tInd2, tInd3],
    acceptedFriendsCount: 5,
    hasJoinedOrHostedJam: true,
    nowMs,
    timeZone: 'Asia/Kolkata',
  });

  assert.equal(ACHIEVEMENT_BADGES.length, 6);
  assert.equal(istResult.summary.streakDays, 7);
  assert.equal(istResult.summary.lastActiveDateKey, '2026-10-11');
  assert.equal(istResult.summary.unlockedCount, 6);
  assert.equal(istResult.summary.nextBadge, null);
  assert.equal(istResult.summary.badges.every((b) => b.unlocked), true);

  // Verify partial progress calculates nextBadge cleanly when fewer badges are unlocked
  const partialResult = evaluateAchievementsForUser({
    userId: 'usr-ach',
    history: history.slice(0, 4),
    catalogTracks: [tInd0, tInd1, tInd2, tInd3],
    acceptedFriendsCount: 2,
    hasJoinedOrHostedJam: false,
    nowMs,
    timeZone: 'Asia/Kolkata',
  });
  assert.equal(partialResult.summary.unlockedCount, 2); // explorer (4 industries) + night_owl (01:00 IST)
  assert.ok(partialResult.summary.nextBadge !== null);
  assert.ok(partialResult.summary.nextBadge!.percent > 0 && partialResult.summary.nextBadge!.percent < 100);
});

test('runArtistReleaseCheckCycle caches iTunes per-artist checks for 12h, deduplicates, and caps at 3 release notifications per user/day', async () => {
  clearArtistReleaseCacheForTest();
  let fetchCalls = 0;
  const fakeFetch = (async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        results: [
          { trackId: 1001, trackName: 'Drop One', collectionName: 'Single', artistName: 'Anirudh Ravichander', releaseDate: '2026-10-10T10:00:00.000Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg' },
          { trackId: 1002, trackName: 'Drop Two', collectionName: 'Single', artistName: 'Anirudh Ravichander', releaseDate: '2026-10-09T10:00:00.000Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg' },
          { trackId: 1003, trackName: 'Drop Three', collectionName: 'Single', artistName: 'Anirudh Ravichander', releaseDate: '2026-10-08T10:00:00.000Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg' },
          { trackId: 1004, trackName: 'Drop Four (Capped)', collectionName: 'Single', artistName: 'Anirudh Ravichander', releaseDate: '2026-10-07T10:00:00.000Z', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg' },
        ],
      }),
    } as Response;
  }) as unknown as typeof fetch;

  const u1 = makeFeatureUser('usr-r1', 'relfan1', 'Release Fan');
  const artist: Artist = {
    id: 'art-ani',
    name: 'Anirudh Ravichander',
    slug: 'anirudh-ravichander',
    avatarUrl: '',
    bio: 'Composer',
    verified: true,
    region: 'India',
    genres: ['Kollywood'],
    followerCount: 10,
    monthlyListeners: 1000,
    industries: ['kollywood'],
  };
  const alerts: ArtistReleaseAlertRecord[] = [];
  const notifications: Array<{ userId: string; category: string; title: string; body: string }> = [];
  const nowMs = Date.parse('2026-10-11T10:00:00.000Z');

  // Direct cache check: 2 calls within 12h hit iTunes only once
  await fetchRecentItunesReleasesForArtist({ artistId: artist.id, artistName: artist.name, nowMs, fetchFn: fakeFetch });
  await fetchRecentItunesReleasesForArtist({ artistId: artist.id, artistName: artist.name, nowMs: nowMs + 60_000, fetchFn: fakeFetch });
  assert.equal(fetchCalls, 1);

  const cycle1 = await runArtistReleaseCheckCycle({
    users: [u1],
    follows: { [u1.id]: [artist.id] },
    artists: [artist],
    tracks: [],
    existingAlerts: alerts,
    addAlert: (rec) => alerts.push(rec),
    addNotification: (userId, category, title, body) => notifications.push({ userId, category, title, body }),
    fetchFn: fakeFetch,
    nowMs,
  });

  assert.equal(cycle1.alertsSent, MAX_RELEASE_ALERTS_PER_USER_PER_DAY);
  assert.equal(notifications.length, 3);
  assert.equal(notifications[0].title, 'New song from Anirudh Ravichander');

  // Re-running on same day respects dedupe & 3/day cap -> 0 new notifications
  const cycle2 = await runArtistReleaseCheckCycle({
    users: [u1],
    follows: { [u1.id]: [artist.id] },
    artists: [artist],
    tracks: [],
    existingAlerts: alerts,
    addAlert: (rec) => alerts.push(rec),
    addNotification: (userId, category, title, body) => notifications.push({ userId, category, title, body }),
    fetchFn: fakeFetch,
    nowMs: nowMs + 60 * 60 * 1000,
  });
  assert.equal(cycle2.alertsSent, 0);
  clearArtistReleaseCacheForTest();
});

test('Feature HTTP routes enforce accepted-friend Blends, hide-badges privacy, Queue persistence, and Preview/Commit import with 0 search.list', async () => {
  const usersBackup = [...aurixDb.state.users];
  const friendshipsBackup = [...aurixDb.state.friendships];
  const playlistsBackup = [...aurixDb.state.playlists];
  const tracksBackup = [...aurixDb.state.tracks];
  const historyBackup = [...aurixDb.state.listeningHistory];
  const queuesBackup = structuredClone(aurixDb.state.userQueues);
  const playlistImportUsageBackup = structuredClone(aurixDb.state.playlistImportUsage ?? []);
  const friendBlendsBackup = structuredClone(aurixDb.state.friendBlends);
  const userAchievementsBackup = structuredClone(aurixDb.state.userAchievements);
  const origFetch = globalThis.fetch;
  const prevYtKey = process.env.YOUTUBE_API_KEY;

  const uViewer = makeFeatureUser('usr-fv-1', 'fviewer', 'Feature Viewer');
  const uFriend = makeFeatureUser('usr-fv-2', 'ffriend', 'Feature Friend');
  const uStranger = makeFeatureUser('usr-fv-3', 'fstranger', 'Stranger User');
  const t1 = makeFeatureTrack('trk-ft-1', 'Kesariya', 'Arijit Singh', { youtubeVideoId: 'BddP6PYo2gs' });
  const t2 = makeFeatureTrack('trk-ft-2', 'Hukum', 'Anirudh Ravichander', { youtubeVideoId: '1F3hm6MfR1k' });

  let server: http.Server | null = null;
  try {
    process.env.YOUTUBE_API_KEY = 'test-yt-key-for-import';
    const youtubeUrlsCalled: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.includes('googleapis.com/youtube/v3/')) {
        youtubeUrlsCalled.push(urlStr);
        if (urlStr.includes('/playlistItems')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  contentDetails: { videoId: 'BddP6PYo2gs' },
                  snippet: {
                    title: 'Kesariya (Audio)',
                    videoOwnerChannelTitle: 'Arijit Singh',
                    resourceId: { videoId: 'BddP6PYo2gs' },
                  },
                },
              ],
            }),
          } as Response;
        }
        if (urlStr.includes('/playlists')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [{ snippet: { title: 'Roadtrip Playlist' } }],
            }),
          } as Response;
        }
        if (urlStr.includes('/videos')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              items: [
                {
                  id: 'BddP6PYo2gs',
                  snippet: { title: 'Kesariya', channelTitle: 'Arijit Singh', publishedAt: '2025-01-01T00:00:00Z' },
                  contentDetails: { duration: 'PT4M28S' },
                  status: { embeddable: true },
                  statistics: { viewCount: '100000' },
                },
              ],
            }),
          } as Response;
        }
      }
      return origFetch(input, init);
    }) as typeof fetch;

    aurixDb.state.users = [uViewer, uFriend, uStranger];
    aurixDb.state.playlistImportUsage = (aurixDb.state.playlistImportUsage ?? []).filter(
      (u) => !u.userId.startsWith('usr-fv-')
    );
    aurixDb.state.friendships = [
      {
        userA: uViewer.id,
        userB: uFriend.id,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    aurixDb.state.tracks = [t1, t2];
    aurixDb.state.listeningHistory = [
      makeFeatureHistory('fh-1', uViewer.id, t1.id, new Date().toISOString(), 180),
      makeFeatureHistory('fh-2', uFriend.id, t2.id, new Date().toISOString(), 180),
    ];

    const app = express();
    app.use(express.json());
    const auth = createAuthManager({
      sessionSecret: 'feature-routes-test-secret-0123456789abcdef',
      allowedOrigins: new Set(),
      isProduction: false,
    });
    registerAuthRoutes(app, auth);
    registerFeatureRoutes(app, {
      auth,
      rateLimit: () => (_req, _res, next) => next(),
      resolvePublicOrigin: () => 'http://127.0.0.1:3000',
      invalidateHomeFeedForUser: () => {},
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Create a session token directly for uViewer
    const viewerSession = await auth.issueSessionToken(uViewer.id, 'bearer', {
      deviceName: 'Test Browser',
      ipAddress: '127.0.0.1',
    });
    const authHeaders = {
      Authorization: `Bearer ${viewerSession.token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'AURIX-App',
    };

    // 1. Blend blocked for non-friend (403) and works for accepted friend (200 + save 201)
    const nonFriendBlend = await origFetch(`${baseUrl}/api/friends/${uStranger.id}/blend`, { headers: authHeaders });
    assert.equal(nonFriendBlend.status, 403);

    const friendBlendRes = await origFetch(`${baseUrl}/api/friends/${uFriend.id}/blend`, { headers: authHeaders });
    assert.equal(friendBlendRes.status, 200);
    const friendBlendJson = (await friendBlendRes.json()) as { blend: { matchPercent: number; tracks: Track[] } };
    assert.ok(friendBlendJson.blend.matchPercent >= 24);
    assert.ok(friendBlendJson.blend.tracks.length >= 2);

    const saveBlendRes = await origFetch(`${baseUrl}/api/friends/${uFriend.id}/blend/save`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: 'Our Daily Blend' }),
    });
    assert.equal(saveBlendRes.status, 201);

    // 2. Friend badges honor hideBadgesFromFriends toggle
    const badgesVisible = await origFetch(`${baseUrl}/api/friends/${uFriend.id}/badges`, { headers: authHeaders });
    assert.equal(badgesVisible.status, 200);
    const bvJson = (await badgesVisible.json()) as { hidden: boolean; badges: unknown[] };
    assert.equal(bvJson.hidden, false);
    assert.equal(bvJson.badges.length, 6);

    uFriend.preferences.hideBadgesFromFriends = true;
    const badgesHidden = await origFetch(`${baseUrl}/api/friends/${uFriend.id}/badges`, { headers: authHeaders });
    assert.equal(badgesHidden.status, 200);
    const bhJson = (await badgesHidden.json()) as { hidden: boolean; badges: unknown[] };
    assert.equal(bhJson.hidden, true);
    assert.equal(bhJson.badges.length, 0);

    // 3. Persistent queue round-trip
    const putQ = await origFetch(`${baseUrl}/api/queue`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ queue: [t1, t2], currentIndex: 1 }),
    });
    assert.equal(putQ.status, 200);
    const getQ = await origFetch(`${baseUrl}/api/queue`, { headers: authHeaders });
    assert.equal(getQ.status, 200);
    const qJson = (await getQ.json()) as { queue: Track[]; currentIndex: number };
    assert.equal(qJson.queue.length, 2);
    assert.equal(qJson.currentIndex, 1);

    // 4. Playlist import link validation + preview contract (exact ImportedPlaylistPreview shape & 0 search.list)
    const badMix = await origFetch(`${baseUrl}/api/playlists/import/preview`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ url: 'https://music.youtube.com/watch?v=abc&list=RDAMVM123456789' }),
    });
    assert.equal(badMix.status, 400);

    const previewRes = await origFetch(`${baseUrl}/api/playlists/import/preview`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ url: 'https://music.youtube.com/playlist?list=PLabcdef1234567890' }),
    });
    assert.equal(previewRes.status, 200);
    const previewJson = (await previewRes.json()) as {
      preview: {
        title: string;
        sourceUrl: string;
        totalItemsFound: number;
        tracks: Track[];
        remainingDailyImports: number;
      };
    };
    assert.equal(previewJson.preview.title, 'Roadtrip Playlist');
    assert.equal(previewJson.preview.totalItemsFound, 1);
    assert.equal(previewJson.preview.tracks.length, 1);
    assert.equal(previewJson.preview.remainingDailyImports, 4);
    assert.equal(
      youtubeUrlsCalled.some((u) => u.includes('/youtube/v3/search')),
      false,
      'Import playlist must NEVER call YouTube search.list'
    );

    const commitRes = await origFetch(`${baseUrl}/api/playlists/import/commit`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: 'My Imported Mix',
        tracks: [t1, t2],
      }),
    });
    assert.equal(commitRes.status, 201);
    const commitJson = (await commitRes.json()) as { playlist: Playlist; importedCount: number };
    assert.equal(commitJson.importedCount, 2);
    assert.equal(commitJson.playlist.title, 'My Imported Mix');
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    globalThis.fetch = origFetch;
    if (prevYtKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = prevYtKey;
    aurixDb.state.users = usersBackup;
    aurixDb.state.friendships = friendshipsBackup;
    aurixDb.state.playlists = playlistsBackup;
    aurixDb.state.tracks = tracksBackup;
    aurixDb.state.listeningHistory = historyBackup;
    aurixDb.state.userQueues = queuesBackup;
    aurixDb.state.playlistImportUsage = playlistImportUsageBackup;
    aurixDb.state.friendBlends = friendBlendsBackup;
    aurixDb.state.userAchievements = userAchievementsBackup;
    aurixDb.save();
  }
});

test('Rebelwood chip config, film-to-soundtrack matching, dub/remix/BGM filtering, sorting, and movie grouping work cleanly', () => {
  assert.deepEqual(FOUR_INDUSTRIES, ['tollywood', 'bollywood', 'kollywood', 'sandalwood']);
  assert.equal(INDUSTRY_OPTIONS.length, 8);
  assert.equal(INDUSTRY_OPTIONS[4]?.id, 'sandalwood');
  assert.equal(INDUSTRY_OPTIONS[5]?.id, 'rebelwood');
  assert.equal(INDUSTRY_OPTIONS[5]?.sectionTitle, 'Trending in Rebelwood');
  assert.equal(INDUSTRY_OPTIONS[6]?.id, 'bhaai');
  assert.equal(INDUSTRY_OPTIONS[6]?.label, 'bhAAi');
  assert.equal(INDUSTRY_OPTIONS[6]?.sectionTitle, 'Trending in bhAAi');
  assert.equal(INDUSTRY_OPTIONS[7]?.id, 'bob');
  assert.equal(normalizeIndustryFilter('rebelwood'), 'rebelwood');
  assert.equal(normalizeIndustryFilter('bhAAi'), 'bhaai');

  const billaFilm = PRABHAS_SEED_FILMS.find((f) => f.canonicalTitle === 'Billa')!;
  const bestBilla = selectBestAlbumForSeedFilm(
    [
      {
        collectionId: 101,
        collectionName: 'Billa (Tamil)',
        artistName: 'Yuvan Shankar Raja',
        primaryGenreName: 'Tamil',
        releaseDate: '2007-11-01T00:00:00Z',
        trackCount: 6,
      },
      {
        collectionId: 102,
        collectionName: 'Billa (Original Motion Picture Soundtrack)',
        artistName: 'Mani Sharma',
        primaryGenreName: 'Telugu',
        releaseDate: '2009-03-20T00:00:00Z',
        trackCount: 6,
      },
    ],
    billaFilm
  );
  assert.equal(bestBilla?.collectionId, 102);

  const kalkiFilm = PRABHAS_SEED_FILMS.find((f) => f.canonicalTitle === 'Kalki 2898 AD')!;
  const bestKalki = selectBestAlbumForSeedFilm(
    [
      {
        collectionId: 201,
        collectionName: 'Kalki 2898 AD (Hindi)',
        artistName: 'Santhosh Narayanan',
        primaryGenreName: 'Bollywood',
        releaseDate: '2024-06-20T00:00:00Z',
        trackCount: 5,
      },
      {
        collectionId: 202,
        collectionName: 'Kalki 2898 AD (Telugu)',
        artistName: 'Santhosh Narayanan',
        primaryGenreName: 'Telugu',
        releaseDate: '2024-06-20T00:00:00Z',
        trackCount: 5,
      },
    ],
    kalkiFilm
  );
  assert.equal(bestKalki?.collectionId, 202);

  const salaarFilm = PRABHAS_SEED_FILMS.find((f) => f.canonicalTitle === 'Salaar: Part 1')!;
  const bestSalaar = selectBestAlbumForSeedFilm(
    [
      {
        collectionId: 251,
        collectionName: 'Salaar Pt. 1 - Ceasefire (Original Backgroud Score)',
        artistName: 'Ravi Basrur',
        primaryGenreName: 'Soundtrack',
        releaseDate: '2024-05-02T07:00:00Z',
        trackCount: 65,
      },
      {
        collectionId: 252,
        collectionName: 'Salaar Cease Fire - Telugu (Original Motion Picture Soundtrack)',
        artistName: 'Ravi Basrur & Krishna Kanth',
        primaryGenreName: 'Telugu',
        releaseDate: '2024-01-03T08:00:00Z',
        trackCount: 7,
      },
    ],
    salaarFilm
  );
  assert.equal(bestSalaar?.collectionId, 252);

  const rajaSaabFilm = PRABHAS_SEED_FILMS.find((f) => f.canonicalTitle === 'The Raja Saab')!;
  const bestRajaSaab = selectBestAlbumForSeedFilm(
    [
      {
        collectionId: 261,
        collectionName: 'The Rajasaab (Original Motion Picture Soundtrack) - TELUGU - EP',
        artistName: 'S.S. Thaman, Ramajogayya Sastry, Krishna Kanth & Kasarla Shyam',
        primaryGenreName: 'Telugu',
        releaseDate: '2026-01-09T08:00:00Z',
        trackCount: 5,
      },
    ],
    rajaSaabFilm
  );
  assert.equal(bestRajaSaab?.collectionId, 261);

  // Auto-discovery picks up new Prabhas Telugu soundtrack while rejecting dubs, compilations & known films
  const knownNorms = new Set(['kalki 2898 ad', 'varsham']);
  assert.equal(
    isDiscoverablePrabhasTeluguAlbum(
      {
        collectionId: 301,
        collectionName: 'New Prabhas Epic (Original Motion Picture Soundtrack)',
        artistName: 'Prabhas & S. Thaman',
        primaryGenreName: 'Telugu',
        releaseDate: '2026-08-15T00:00:00Z',
      },
      knownNorms
    ).accepted,
    true
  );
  assert.equal(
    isDiscoverablePrabhasTeluguAlbum(
      {
        collectionId: 302,
        collectionName: 'New Prabhas Epic (Hindi)',
        artistName: 'Prabhas',
        primaryGenreName: 'Hindi',
        releaseDate: '2026-08-15T00:00:00Z',
      },
      knownNorms
    ).accepted,
    false
  );
  assert.equal(
    isDiscoverablePrabhasTeluguAlbum(
      {
        collectionId: 303,
        collectionName: 'Darling Prabhas',
        artistName: 'Various Artists',
        primaryGenreName: 'Telugu',
        releaseDate: '2012-01-01T00:00:00Z',
      },
      knownNorms
    ).accepted,
    false
  );

  // Title formatting, remix/karaoke rejection, BGM detection, and cross-version dedupe
  assert.equal(
    formatRebelwoodSongTitle('Bhairava Anthem (From "Kalki 2898 AD") [Telugu]', 'Kalki 2898 AD'),
    'Bhairava Anthem (From "Kalki 2898 AD")'
  );
  assert.equal(isBgmOrScoreTrack('Salaar Climax BGM', 'Salaar'), true);
  assert.equal(isBgmOrScoreTrack('Sooreede', 'Salaar: Part 1'), false);

  const vocalTrack = normalizeRebelwoodTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 9001,
      collectionId: 202,
      trackName: 'Bhairava Anthem',
      artistName: 'Diljit Dosanjh & Santhosh Narayanan',
      collectionName: 'Kalki 2898 AD (Telugu)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
      releaseDate: '2024-06-20T00:00:00Z',
      trackTimeMillis: 195_000,
    },
    movieTitle: 'Kalki 2898 AD',
    movieYear: 2024,
    fallbackComposers: ['Santhosh Narayanan'],
    itunesRank: 1,
  });
  const bgmTrack = normalizeRebelwoodTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 9002,
      collectionId: 202,
      trackName: 'Theme of Kalki (Original Background Score)',
      artistName: 'Santhosh Narayanan',
      collectionName: 'Kalki 2898 AD (Telugu)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
      releaseDate: '2024-06-20T00:00:00Z',
      trackTimeMillis: 110_000,
    },
    movieTitle: 'Kalki 2898 AD',
    movieYear: 2024,
    fallbackComposers: ['Santhosh Narayanan'],
    itunesRank: 2,
  });
  const remixRejected = normalizeRebelwoodTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 9003,
      collectionId: 202,
      trackName: 'Bhairava Anthem (DJ Remix)',
      artistName: 'DJ Mix',
      collectionName: 'Kalki 2898 AD (Telugu)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
      releaseDate: '2024-06-20T00:00:00Z',
      trackTimeMillis: 195_000,
    },
    movieTitle: 'Kalki 2898 AD',
    movieYear: 2024,
    fallbackComposers: ['Santhosh Narayanan'],
    itunesRank: 3,
  });
  const duplicateSong = normalizeRebelwoodTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 9004,
      collectionId: 202,
      trackName: 'Bhairava Anthem (Telugu)',
      artistName: 'Santhosh Narayanan',
      collectionName: 'Kalki 2898 AD',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
      releaseDate: '2024-06-20T00:00:00Z',
      trackTimeMillis: 195_000,
    },
    movieTitle: 'Kalki 2898 AD',
    movieYear: 2024,
    fallbackComposers: ['Santhosh Narayanan'],
    itunesRank: 5,
  });

  assert.ok(vocalTrack);
  assert.equal(vocalTrack.isBgm, false);
  assert.equal(vocalTrack.needsVideoResolution, true);
  assert.equal(vocalTrack.title, 'Bhairava Anthem (From "Kalki 2898 AD")');
  assert.ok(bgmTrack);
  assert.equal(bgmTrack.isBgm, true);
  assert.equal(remixRejected, null);
  assert.ok(duplicateSong);

  const olderMegaHit = normalizeRebelwoodTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 8001,
      collectionId: 109,
      trackName: 'Saahore Baahubali',
      artistName: 'Daler Mehndi & M. M. Keeravani',
      collectionName: 'Baahubali 2: The Conclusion',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
      releaseDate: '2017-03-26T00:00:00Z',
      trackTimeMillis: 205_000,
    },
    movieTitle: 'Baahubali 2: The Conclusion',
    movieYear: 2017,
    fallbackComposers: ['M. M. Keeravani'],
    itunesRank: 1,
  })!;
  olderMegaHit.playCount = 950_000;

  const deduped = dedupeRebelwoodTracks([vocalTrack, duplicateSong, olderMegaHit]);
  assert.equal(deduped.length, 2);

  const byLatest = sortRebelwoodTracks(deduped, 'latest');
  assert.equal(byLatest[0].movieTitle, 'Kalki 2898 AD');
  const byPopular = sortRebelwoodTracks(deduped, 'popular');
  assert.equal(byPopular[0].movieTitle, 'Baahubali 2: The Conclusion');

  const movieGroups = groupRebelwoodByMovie(deduped, 'latest');
  assert.equal(movieGroups.length, 2);
  assert.equal(movieGroups[0].movieTitle, 'Kalki 2898 AD');
  assert.equal(movieGroups[0].movieYear, 2024);
  assert.equal(movieGroups[1].movieTitle, 'Baahubali 2: The Conclusion');
});

test('Rebelwood server cache uses 24h TTL, 0 YouTube search calls, stale fallback, BGM toggle, and blocked-content filtering', async () => {
  clearIndustryTrendingCacheForTest();
  const origFetch = globalThis.fetch;
  const prevYtKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'rebelwood-test-yt-key';
  const youtubeCalls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    if (urlStr.includes('googleapis.com/youtube')) {
      youtubeCalls.push(urlStr);
    }
    return origFetch(input, init);
  }) as typeof fetch;

  let albumSearches = 0;
  let shouldFailItunes = false;
  const mockSearchAlbums = async (term: string) => {
    albumSearches += 1;
    if (shouldFailItunes) throw new Error('iTunes offline');
    const lower = term.toLowerCase();
    if (lower.includes('kalki')) {
      return [
        {
          collectionId: 5001,
          collectionName: 'Kalki 2898 AD (Telugu)',
          artistName: 'Santhosh Narayanan',
          primaryGenreName: 'Telugu',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/kalki/100x100bb.jpg',
          releaseDate: '2024-06-20T00:00:00Z',
          trackCount: 4,
        },
      ];
    }
    if (lower.includes('mirchi')) {
      return [
        {
          collectionId: 5002,
          collectionName: 'Mirchi (Original Motion Picture Soundtrack)',
          artistName: 'Devi Sri Prasad',
          primaryGenreName: 'Telugu',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/mirchi/100x100bb.jpg',
          releaseDate: '2013-01-05T00:00:00Z',
          trackCount: 5,
        },
      ];
    }
    // Unreleased movies return empty (skipped gracefully)
    return [];
  };

  const mockLookupTracks = async (collectionId: number) => {
    if (shouldFailItunes) throw new Error('iTunes offline');
    if (collectionId === 5001) {
      return [
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 7101,
          collectionId: 5001,
          trackName: 'Bhairava Anthem',
          artistName: 'Santhosh Narayanan',
          collectionName: 'Kalki 2898 AD (Telugu)',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/kalki/100x100bb.jpg',
          releaseDate: '2024-06-20T00:00:00Z',
          trackTimeMillis: 195_000,
        },
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 7102,
          collectionId: 5001,
          trackName: 'Kalki Theme (BGM)',
          artistName: 'Santhosh Narayanan',
          collectionName: 'Kalki 2898 AD (Telugu)',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/kalki/100x100bb.jpg',
          releaseDate: '2024-06-20T00:00:00Z',
          trackTimeMillis: 115_000,
        },
      ];
    }
    if (collectionId === 5002) {
      return [
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 7201,
          collectionId: 5002,
          trackName: 'Mirchi',
          artistName: 'Devi Sri Prasad',
          collectionName: 'Mirchi (Original Motion Picture Soundtrack)',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/mirchi/100x100bb.jpg',
          releaseDate: '2013-01-05T00:00:00Z',
          trackTimeMillis: 245_000,
        },
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 7202,
          collectionId: 5002,
          trackName: 'Mirchi (Karaoke)',
          artistName: 'Karaoke Band',
          collectionName: 'Mirchi',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/mirchi/100x100bb.jpg',
          releaseDate: '2013-01-05T00:00:00Z',
          trackTimeMillis: 245_000,
        },
      ];
    }
    return [];
  };

  try {
    const t0 = 1_700_000_000_000;
    // 1. Initial fetch (BGM excluded by default)
    const first = await fetchIndustryTrendingFeed('rebelwood', {
      nowMs: t0,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(first.industry, 'rebelwood');
    assert.equal(first.tracks.length, 2); // Bhairava Anthem + Mirchi (BGM & Karaoke excluded)
    assert.equal(first.tracks.some((t) => t.isBgm), false);
    assert.equal(first.tracks[0].movieTitle, 'Kalki 2898 AD');
    assert.equal(youtubeCalls.length, 0, 'Rebelwood must make ZERO YouTube API calls');

    // 2. Within 24h TTL: serves from cache with zero new iTunes calls, and Include BGM returns BGM tracks
    const searchesBeforeCacheHit = albumSearches;
    const withBgm = await fetchIndustryTrendingFeed('rebelwood', {
      nowMs: t0 + REBELWOOD_CACHE_TTL_MS - 60_000,
      includeBgm: true,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(withBgm.fromCache, true);
    assert.equal(withBgm.stale, false);
    assert.equal(albumSearches, searchesBeforeCacheHit);
    assert.equal(withBgm.tracks.length, 3);
    assert.equal(withBgm.tracks.some((t) => t.isBgm), true);

    // 3. Export & hydrate round-trips Rebelwood in persisted cache
    const snapshot = exportIndustryTrendingCache();
    assert.ok(snapshot.rebelwood && snapshot.rebelwood.tracks.length === 3);
    clearIndustryTrendingCacheForTest();
    assert.equal(hydrateIndustryTrendingCache(snapshot), 1);

    // 4. Stale fallback if force refresh fails when >24h expired
    shouldFailItunes = true;
    const staleRes = await fetchIndustryTrendingFeed('rebelwood', {
      nowMs: t0 + REBELWOOD_CACHE_TTL_MS + 10_000,
      forceRefresh: true,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(staleRes.tracks.length, 2);

    // 5. Blocked-content rule covers Rebelwood formatted song title ("Bhairava Anthem (From \"Kalki 2898 AD\")")
    const afterBlock = filterBlockedTracks(staleRes.tracks, [
      {
        id: 'blk-1',
        kind: 'song',
        targetKey: 'song:meta:bhairava anthem',
        title: 'Bhairava Anthem',
        artistName: null,
        blockedBy: 'admin',
        createdAt: new Date().toISOString(),
      },
    ]);
    assert.equal(afterBlock.length, 1);
    assert.equal(afterBlock[0].movieTitle, 'Mirchi');

    // 6. Verify /api/home/trending?industry=rebelwood serves >20 tracks without truncating to 20
    const manyTracks: Track[] = Array.from({ length: 28 }, (_, idx) => ({
      id: `it-rw-${8000 + idx}`,
      externalId: `itunes:rebelwood:${8000 + idx}`,
      source: 'itunes',
      needsVideoResolution: true,
      albumId: `it-alb-${idx}`,
      albumTitle: idx % 2 === 0 ? 'Salaar: Part 1' : 'Darling',
      artistId: 'yt-art-ravi-basrur',
      artistName: idx % 2 === 0 ? 'Ravi Basrur' : 'G. V. Prakash Kumar',
      title: `Song ${idx + 1} (From "${idx % 2 === 0 ? 'Salaar: Part 1' : 'Darling'}")`,
      durationSeconds: 210,
      audioUrl: '',
      coverUrl: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
      genre: 'Tollywood',
      moods: ['rebelwood', 'prabhas', 'tollywood'],
      region: 'India',
      industry: 'tollywood',
      movieTitle: idx % 2 === 0 ? 'Salaar: Part 1' : 'Darling',
      movieYear: idx % 2 === 0 ? 2023 : 2010,
      isBgm: false,
      itunesRank: idx + 1,
      playCount: 50_000 - idx * 1000,
      isTrending: true,
      approvalStatus: 'approved',
      isExternal: true,
      externalSource: 'iTunes Catalog',
      rights: {
        licenseType: 'Official Music Catalog',
        rightsHolder: 'Ravi Basrur',
        territories: ['WORLDWIDE'],
        verified: true,
      },
      createdAt: idx % 2 === 0 ? '2023-12-01T00:00:00Z' : '2010-04-23T00:00:00Z',
    }));
    hydrateIndustryTrendingCache({
      rebelwood: {
        tracks: manyTracks,
        fetchedAtMs: Date.now(),
        expiresAtMs: Date.now() + REBELWOOD_CACHE_TTL_MS,
      },
    });
    const app = express();
    registerHomeRoutes(app, {
      attachOptionalAuth: (_req, _res, next) => next(),
      rateLimit: () => (_req, _res, next) => next(),
    });
    const httpSrv = http.createServer(app);
    await new Promise<void>((resolve) => httpSrv.listen(0, '127.0.0.1', resolve));
    try {
      const port = (httpSrv.address() as { port: number }).port;
      const resp = await origFetch(`http://127.0.0.1:${port}/api/home/trending?industry=rebelwood`);
      assert.equal(resp.status, 200);
      const json = (await resp.json()) as { industry: string; tracks: Track[] };
      assert.equal(json.industry, 'rebelwood');
      assert.equal(json.tracks.length, 28, 'Rebelwood must return full catalog (>20 tracks)');
      assert.equal(json.tracks[0].movieYear, 2023, 'Default Rebelwood sort is latest movies first');
    } finally {
      await new Promise<void>((resolve) => httpSrv.close(() => resolve()));
    }
  } finally {
    globalThis.fetch = origFetch;
    if (prevYtKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = prevYtKey;
    clearIndustryTrendingCacheForTest();
  }
});

test('bhAAi Allu Arjun filmography matching, Telugu original priority, composer attribution, and deduplication work cleanly', () => {
  const requiredFilms = [
    'Pushpa: The Rise',
    'Pushpa 2: The Rule',
    'Ala Vaikunthapurramuloo',
    'Sarrainodu',
    'DJ (Duvvada Jagannadham)',
    'Race Gurram',
    'S/O Satyamurthy',
    'Julayi',
    'Arya',
    'Arya 2',
    'Desamuduru',
    'Parugu',
    'Vedam',
    'Rudhramadevi',
  ];
  for (const title of requiredFilms) {
    assert.ok(
      ALLU_ARJUN_SEED_FILMS.some((f) => f.canonicalTitle === title),
      `Missing Allu Arjun seed film: ${title}`
    );
  }

  const pushpaFilm = ALLU_ARJUN_SEED_FILMS.find((f) => f.canonicalTitle === 'Pushpa: The Rise')!;
  const bestPushpa = selectBestAlbumForAlluArjunFilm(
    [
      {
        collectionId: 9101,
        collectionName: 'Pushpa: The Rise (Hindi)',
        artistName: 'Devi Sri Prasad',
        primaryGenreName: 'Bollywood',
        releaseDate: '2021-12-16T00:00:00Z',
        trackCount: 5,
      },
      {
        collectionId: 9102,
        collectionName: 'Pushpa - The Rise (Telugu) [Original Motion Picture Soundtrack]',
        artistName: 'Devi Sri Prasad',
        primaryGenreName: 'Telugu',
        releaseDate: '2021-12-16T00:00:00Z',
        trackCount: 5,
      },
    ],
    pushpaFilm
  );
  assert.equal(bestPushpa?.collectionId, 9102);

  // Reject Arya collision with unrelated Tamil film Arya when composer/year mismatch
  const aryaFilm = ALLU_ARJUN_SEED_FILMS.find((f) => f.canonicalTitle === 'Arya')!;
  const bestArya = selectBestAlbumForAlluArjunFilm(
    [
      {
        collectionId: 9103,
        collectionName: 'Arya (Tamil)',
        artistName: 'Mani Sharma',
        primaryGenreName: 'Tamil',
        releaseDate: '2007-07-01T00:00:00Z',
        trackCount: 6,
      },
      {
        collectionId: 9104,
        collectionName: 'Arya (Original Motion Picture Soundtrack)',
        artistName: 'Devi Sri Prasad',
        primaryGenreName: 'Telugu',
        releaseDate: '2004-05-07T00:00:00Z',
        trackCount: 6,
      },
    ],
    aryaFilm
  );
  assert.equal(bestArya?.collectionId, 9104);

  assert.equal(
    isDiscoverableAlluArjunTeluguAlbum(
      {
        collectionId: 9105,
        collectionName: 'AA22xA6 (Original Motion Picture Soundtrack)',
        artistName: 'Allu Arjun & Sai Abhyankkar',
        primaryGenreName: 'Telugu',
        releaseDate: '2026-06-15T00:00:00Z',
      },
      new Set(['pushpa: the rise'])
    ).accepted,
    true
  );
  assert.equal(
    isDiscoverableAlluArjunTeluguAlbum(
      {
        collectionId: 9106,
        collectionName: 'Allu Arjun Hindi Hits',
        artistName: 'Various Artists',
        primaryGenreName: 'Hindi',
        releaseDate: '2024-01-01T00:00:00Z',
      },
      new Set()
    ).accepted,
    false
  );
  assert.equal(
    isDiscoverableAlluArjunTeluguAlbum(
      {
        collectionId: 9107,
        collectionName: "Allu Arjun's Alluring Ladies (Original Motion Picture Soundtrack)",
        artistName: 'Various Artists',
        primaryGenreName: 'Telugu',
        releaseDate: '2019-01-01T00:00:00Z',
      },
      new Set()
    ).accepted,
    false
  );

  assert.equal(
    formatBhaaiSongTitle('Oo Antava Oo Oo Antava (From "Pushpa: The Rise") [Telugu]', 'Pushpa: The Rise'),
    'Oo Antava Oo Oo Antava (From "Pushpa: The Rise")'
  );

  const dspTrack = normalizeBhaaiTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 12001,
      collectionId: 9102,
      trackName: 'Srivalli',
      artistName: 'Sid Sriram & Devi Sri Prasad',
      collectionName: 'Pushpa - The Rise (Telugu)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pushpa/100x100bb.jpg',
      releaseDate: '2021-12-16T00:00:00Z',
      trackTimeMillis: 221_000,
    },
    movieTitle: 'Pushpa: The Rise',
    movieYear: 2021,
    fallbackComposers: ['Devi Sri Prasad'],
    itunesRank: 1,
  });
  const dupSrivalli = normalizeBhaaiTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 12002,
      collectionId: 9102,
      trackName: 'Srivalli (Telugu)',
      artistName: 'Sid Sriram',
      collectionName: 'Pushpa: The Rise',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pushpa/100x100bb.jpg',
      releaseDate: '2021-12-16T00:00:00Z',
      trackTimeMillis: 221_000,
    },
    movieTitle: 'Pushpa: The Rise',
    movieYear: 2021,
    fallbackComposers: ['Devi Sri Prasad'],
    itunesRank: 2,
  });
  const rejectedRemix = normalizeBhaaiTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 12003,
      collectionId: 9102,
      trackName: 'Srivalli (8D LoFi Remix)',
      artistName: 'Remix DJ',
      collectionName: 'Pushpa: The Rise',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pushpa/100x100bb.jpg',
      releaseDate: '2021-12-16T00:00:00Z',
      trackTimeMillis: 221_000,
    },
    movieTitle: 'Pushpa: The Rise',
    movieYear: 2021,
    fallbackComposers: ['Devi Sri Prasad'],
    itunesRank: 3,
  });
  const thamanTrack = normalizeBhaaiTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 12004,
      collectionId: 9108,
      trackName: 'Butta Bomma',
      artistName: 'Armaan Malik',
      collectionName: 'Ala Vaikunthapurramuloo',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/ala/100x100bb.jpg',
      releaseDate: '2020-01-10T00:00:00Z',
      trackTimeMillis: 198_000,
    },
    movieTitle: 'Ala Vaikunthapurramuloo',
    movieYear: 2020,
    fallbackComposers: ['Thaman S'],
    itunesRank: 1,
  });

  assert.ok(dspTrack);
  assert.equal(dspTrack.composer, 'Devi Sri Prasad');
  assert.equal(dspTrack.movieTitle, 'Pushpa: The Rise');
  assert.equal(rejectedRemix, null);
  assert.ok(dupSrivalli);
  assert.ok(thamanTrack);
  assert.equal(thamanTrack.composer, 'Thaman S');

  const deduped = dedupeBhaaiTracks([dspTrack, dupSrivalli, thamanTrack]);
  assert.equal(deduped.length, 2);
  const sorted = sortBhaaiTracks(deduped, 'latest');
  assert.equal(sorted[0].movieTitle, 'Pushpa: The Rise');
  assert.equal(sorted[1].movieTitle, 'Ala Vaikunthapurramuloo');

  // Popular sort ranks higher-playCount tracks ahead of newer releases
  const boostedAla: Track = { ...thamanTrack, playCount: 950_000 };
  const sortedPop = sortBhaaiTracks([dspTrack, boostedAla], 'popular');
  assert.equal(sortedPop[0].movieTitle, 'Ala Vaikunthapurramuloo');
  assert.equal(sortedPop[1].movieTitle, 'Pushpa: The Rise');

  // By Movie grouping creates separate soundtrack cards sorted by latest or popular
  const latestGroups = groupBhaaiByMovie([dspTrack, boostedAla], 'latest');
  assert.equal(latestGroups.length, 2);
  assert.equal(latestGroups[0].movieTitle, 'Pushpa: The Rise');
  assert.equal(latestGroups[0].composer, 'Devi Sri Prasad');
  assert.equal(latestGroups[1].movieTitle, 'Ala Vaikunthapurramuloo');
  assert.equal(latestGroups[1].composer, 'Thaman S');

  const popularGroups = groupBhaaiByMovie([dspTrack, boostedAla], 'popular');
  assert.equal(popularGroups[0].movieTitle, 'Ala Vaikunthapurramuloo');
  assert.equal(popularGroups[1].movieTitle, 'Pushpa: The Rise');
});

test('bhAAi server cache uses 24h TTL, 0 YouTube search calls, stale fallback, blocked filtering, and /api/home/trending?industry=bhaai', async () => {
  clearIndustryTrendingCacheForTest();
  const origFetch = globalThis.fetch;
  const prevYtKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'bhaai-test-yt-key';
  const youtubeCalls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    if (urlStr.includes('googleapis.com/youtube')) {
      youtubeCalls.push(urlStr);
    }
    return origFetch(input, init);
  }) as typeof fetch;

  let albumSearches = 0;
  let shouldFailItunes = false;
  const mockSearchAlbums = async (term: string) => {
    albumSearches += 1;
    if (shouldFailItunes) throw new Error('iTunes offline');
    const lower = term.toLowerCase();
    if (lower.includes('pushpa 2')) {
      return [
        {
          collectionId: 6101,
          collectionName: 'Pushpa 2 The Rule (Original Motion Picture Soundtrack)',
          artistName: 'Devi Sri Prasad',
          primaryGenreName: 'Telugu',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pushpa2/100x100bb.jpg',
          releaseDate: '2024-12-05T00:00:00Z',
          trackCount: 6,
        },
      ];
    }
    if (lower.includes('ala vaikunthapurramuloo')) {
      return [
        {
          collectionId: 6102,
          collectionName: 'Ala Vaikunthapurramuloo (Original Motion Picture Soundtrack)',
          artistName: 'Thaman S',
          primaryGenreName: 'Telugu',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/ala/100x100bb.jpg',
          releaseDate: '2020-01-10T00:00:00Z',
          trackCount: 7,
        },
      ];
    }
    return [];
  };

  const mockLookupTracks = async (collectionId: number) => {
    if (shouldFailItunes) throw new Error('iTunes offline');
    if (collectionId === 6101) {
      return [
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 8101,
          collectionId: 6101,
          trackName: 'Kissik',
          artistName: 'Sublahshini & Devi Sri Prasad',
          collectionName: 'Pushpa 2 The Rule (Telugu)',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pushpa2/100x100bb.jpg',
          releaseDate: '2024-12-05T00:00:00Z',
          trackTimeMillis: 245_000,
        },
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 8102,
          collectionId: 6101,
          trackName: 'Pushpa 2 Climax (Original Background Score)',
          artistName: 'Sam CS',
          collectionName: 'Pushpa 2 The Rule',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pushpa2/100x100bb.jpg',
          releaseDate: '2024-12-05T00:00:00Z',
          trackTimeMillis: 120_000,
        },
      ];
    }
    if (collectionId === 6102) {
      return [
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 8201,
          collectionId: 6102,
          trackName: 'Ramuloo Ramulaa',
          artistName: 'Anurag Kulkarni & Mangli',
          collectionName: 'Ala Vaikunthapurramuloo',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/ala/100x100bb.jpg',
          releaseDate: '2020-01-10T00:00:00Z',
          trackTimeMillis: 252_000,
        },
      ];
    }
    return [];
  };

  try {
    const t0 = 1_750_000_000_000;
    const first = await fetchIndustryTrendingFeed('bhaai', {
      nowMs: t0,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(first.industry, 'bhaai');
    assert.equal(first.tracks.length, 2);
    assert.equal(first.tracks[0].movieTitle, 'Pushpa 2: The Rule');
    assert.equal(first.tracks[0].composer, 'Devi Sri Prasad');
    assert.equal(first.tracks[1].movieTitle, 'Ala Vaikunthapurramuloo');
    assert.equal(first.tracks[1].composer, 'Thaman S');
    assert.equal(youtubeCalls.length, 0, 'bhAAi must make ZERO YouTube search calls');

    const searchesBeforeHit = albumSearches;
    const cached = await fetchIndustryTrendingFeed('bhaai', {
      nowMs: t0 + REBELWOOD_CACHE_TTL_MS - 60_000,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(cached.fromCache, true);
    assert.equal(albumSearches, searchesBeforeHit);
    assert.equal(cached.tracks.length, 2);

    const snapshot = exportIndustryTrendingCache();
    assert.ok(snapshot.bhaai && snapshot.bhaai.tracks.length === 3);
    clearIndustryTrendingCacheForTest();
    assert.equal(hydrateIndustryTrendingCache(snapshot), 1);

    shouldFailItunes = true;
    const staleRes = await fetchIndustryTrendingFeed('bhaai', {
      nowMs: t0 + REBELWOOD_CACHE_TTL_MS + 10_000,
      forceRefresh: true,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(staleRes.tracks.length, 2);

    const filtered = filterBlockedTracks(staleRes.tracks, [
      {
        id: 'blk-bhaai-1',
        kind: 'song',
        targetKey: 'song:meta:kissik',
        title: 'Kissik',
        artistName: null,
        blockedBy: 'admin',
        createdAt: new Date().toISOString(),
      },
    ]);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].movieTitle, 'Ala Vaikunthapurramuloo');

    // Verify HTTP endpoint /api/home/trending?industry=bhaai
    const app = express();
    registerHomeRoutes(app, {
      attachOptionalAuth: (_req, _res, next) => next(),
      rateLimit: () => (_req, _res, next) => next(),
    });
    const httpSrv = http.createServer(app);
    await new Promise<void>((resolve) => httpSrv.listen(0, '127.0.0.1', resolve));
    try {
      const port = (httpSrv.address() as { port: number }).port;
      const resp = await origFetch(`http://127.0.0.1:${port}/api/home/trending?industry=bhaai`);
      assert.equal(resp.status, 200);
      const json = (await resp.json()) as { industry: string; tracks: Track[] };
      assert.equal(json.industry, 'bhaai');
      assert.equal(json.tracks.length, 2);
      assert.equal(json.tracks[0].composer, 'Devi Sri Prasad');

      const respBgm = await origFetch(
        `http://127.0.0.1:${port}/api/home/trending?industry=bhaai&includeBgm=1&sort=popular`
      );
      assert.equal(respBgm.status, 200);
      const jsonBgm = (await respBgm.json()) as { industry: string; tracks: Track[] };
      assert.equal(jsonBgm.industry, 'bhaai');
      assert.equal(jsonBgm.tracks.length, 3);
      assert.equal(jsonBgm.tracks.some((t) => Boolean(t.isBgm)), true);
    } finally {
      await new Promise<void>((resolve) => httpSrv.close(() => resolve()));
    }
  } finally {
    globalThis.fetch = origFetch;
    if (prevYtKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = prevYtKey;
    clearIndustryTrendingCacheForTest();
  }
});

test('Private Playlists, User Ownership, Jam WebSocket Security, and RLS Migration enforce strict isolation', async () => {
  // 1. Verify RLS migration enforces private-by-default and strict owner_id checks
  const migrationSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/migrations/0014_private_playlists_jam_security.sql'),
    'utf8'
  );
  assert.match(migrationSql, /alter table if exists public\.playlists\s+alter column is_public set default false/i);
  assert.match(migrationSql, /alter table if exists public\.user_preferences\s+alter column public_playlists_default set default false/i);
  assert.match(migrationSql, /CREATE POLICY "Owner reads own private playlists"[\s\S]*owner_id::text = auth\.uid\(\)::text/i);
  assert.match(migrationSql, /CREATE POLICY "Owner updates own private playlists"[\s\S]*is_public = FALSE/i);
  assert.match(migrationSql, /CREATE POLICY "Owner manages playlist collaborators"[\s\S]*role = 'owner'/i);
  assert.match(migrationSql, /CREATE POLICY "Active jam members read and send messages"/i);

  // 2. Verify sanitizePersistedCatalog & strict owner helper
  const sanitized = sanitizePersistedCatalog({
    ...createEmptyDatabase(),
    users: [
      {
        id: 'u-a',
        email: 'ua@aurix.local',
        username: 'ua',
        displayName: 'User A',
        passwordHash: 'hash-a',
        roles: ['listener'],
        isAdmin: false,
        isSuspended: false,
        isOnline: true,
        favouriteGenres: [],
        avatarUrl: '',
        bio: '',
        preferences: {
          appearOnline: true,
          showListeningActivity: 'friends',
          allowFriendRequests: 'everyone',
          allowJamInvites: 'friends',
          publicPlaylistsDefault: false,
          privateSession: false,
          hideBadgesFromFriends: false,
          keepScreenOn: false,
          pushEnabled: false,
          notifyFriendRequests: true,
          notifyJamInvites: true,
          notifyArtistReleases: true,
        },
        preferredArtists: [],
        notInterestedTrackIds: [],
        notInterestedArtists: [],
        tasteOnboardingCompleted: true,
        currentTrackId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    playlists: [
      {
        id: 'pl-legacy',
        title: 'Legacy Shared',
        description: '',
        ownerId: 'u-a',
        ownerName: 'User A',
        coverUrl: '',
        trackIds: [],
        isPublic: true,
        isCollaborative: true,
        inviteCode: 'secret-code',
        collaborators: [{ userId: 'u-b', username: 'userb', displayName: 'User B', avatarUrl: '', joinedAt: '2026-01-01T00:00:00Z', role: 'collaborator' }],
        likeCount: 0,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
  });
  assert.equal(sanitized.cleaned.playlists[0].isPublic, false);
  assert.equal(sanitized.cleaned.playlists[0].isCollaborative, false);
  assert.equal(sanitized.cleaned.playlists[0].inviteCode, null);
  assert.equal(isStrictPlaylistOwner(sanitized.cleaned.playlists[0], 'u-a'), true);
  assert.equal(isStrictPlaylistOwner(sanitized.cleaned.playlists[0], 'u-b'), false);
  assert.equal(isStrictPlaylistOwner(sanitized.cleaned.playlists[0], undefined), false);

  // 3. Full HTTP + WebSocket security verification between User A and User B
  const usersBackup = aurixDb.state.users;
  const playlistsBackup = aurixDb.state.playlists;
  const jamRoomsBackup = aurixDb.state.jamRooms;
  const tracksBackup = aurixDb.state.tracks;
  const friendshipsBackup = aurixDb.state.friendships;

  let srv: http.Server | null = null;
  let wsA: WebSocket | null = null;
  let wsB: WebSocket | null = null;
  let wsAnon: WebSocket | null = null;

  try {
    const pwHash = await hashPasswordBcrypt('AurixSecure123!');
    const uA: StoredUser = {
      id: 'usr-sec-a',
      email: 'usera@aurix.local',
      username: 'usera_sec',
      displayName: 'User A',
      passwordHash: pwHash,
      roles: ['listener'],
      isAdmin: false,
      isSuspended: false,
      isOnline: true,
      favouriteGenres: [],
      avatarUrl: '',
      bio: '',
      preferences: {
        appearOnline: true,
        showListeningActivity: 'friends',
        allowFriendRequests: 'everyone',
        allowJamInvites: 'friends',
        publicPlaylistsDefault: false,
        privateSession: false,
        hideBadgesFromFriends: false,
        keepScreenOn: false,
        pushEnabled: false,
        notifyFriendRequests: true,
        notifyJamInvites: true,
        notifyArtistReleases: true,
      },
      preferredArtists: [],
      notInterestedTrackIds: [],
      notInterestedArtists: [],
      tasteOnboardingCompleted: true,
      currentTrackId: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const uB: StoredUser = {
      ...uA,
      id: 'usr-sec-b',
      email: 'userb@aurix.local',
      username: 'userb_sec',
      displayName: 'User B',
    };
    const sampleTrack: Track = {
      id: 'trk-sec-1',
      title: 'Private Test Track',
      artistId: 'art-1',
      artistName: 'Test Artist',
      albumId: 'alb-1',
      albumTitle: 'Test Album',
      durationSeconds: 180,
      audioUrl: '',
      youtubeVideoId: 'dQw4w9WgXcQ',
      coverUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      genre: 'Indie',
      moods: [],
      region: 'India',
      playCount: 10,
      isTrending: false,
      approvalStatus: 'approved',
      isExternal: false,
      externalSource: 'AURIX',
      rights: { licenseType: 'Licensed', rightsHolder: 'Test', territories: ['ALL'], verified: true },
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const playlistA: Playlist = {
      id: 'pl-sec-a',
      title: 'User A Private Mix',
      description: 'Secret personal songs',
      ownerId: uA.id,
      ownerName: uA.displayName,
      coverUrl: sampleTrack.coverUrl,
      trackIds: [sampleTrack.id],
      isPublic: false,
      isCollaborative: false,
      inviteCode: null,
      collaborators: [],
      revision: 1,
      likeCount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const privateJamRoom: JamRoom = {
      id: 'jam-sec-1',
      roomCode: 'PRIV-99',
      name: 'User A Invite Jam',
      hostId: uA.id,
      hostName: uA.displayName,
      isPublic: false,
      allowParticipantControls: false,
      isActive: true,
      playback: {
        currentTrackId: sampleTrack.id,
        isPlaying: false,
        positionSeconds: 0,
        startedAtMs: Date.now(),
        serverTimeMs: Date.now(),
      },
      activeTrack: sampleTrack,
      participants: [
        {
          userId: uA.id,
          username: uA.username,
          displayName: uA.displayName,
          avatarUrl: '',
          isHost: true,
          joinedAt: new Date().toISOString(),
        },
      ],
      queue: [],
      messages: [],
      skipVotes: [],
      createdAt: new Date().toISOString(),
    };

    aurixDb.state.users = [uA, uB];
    aurixDb.state.tracks = [sampleTrack];
    aurixDb.state.playlists = [playlistA];
    aurixDb.state.jamRooms = [privateJamRoom];
    aurixDb.state.friendships = [];

    const app = express();
    app.use(express.json());
    const auth = createAuthManager({
      sessionSecret: 'sec-test-secret-0123456789abcdef',
      allowedOrigins: new Set(),
      isProduction: false,
    });
    registerAuthRoutes(app, auth);
    registerFeatureRoutes(app, {
      auth,
      rateLimit: () => (_req, _res, next) => next(),
      resolvePublicOrigin: () => 'http://127.0.0.1:3000',
      invalidateHomeFeedForUser: () => {},
    });

    srv = http.createServer(app);
    attachJamWebSocketServer(srv, { auth });
    await new Promise<void>((resolve) => srv!.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const wsUrl = `ws://127.0.0.1:${port}/ws/jam`;

    const sessA = await auth.issueSessionToken(uA.id, 'bearer', { deviceName: 'A', ipAddress: '127.0.0.1' });
    const sessB = await auth.issueSessionToken(uB.id, 'bearer', { deviceName: 'B', ipAddress: '127.0.0.1' });
    const headersB = {
      Authorization: `Bearer ${sessB.token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'AURIX-App',
    };
    const headersA = {
      Authorization: `Bearer ${sessA.token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'AURIX-App',
    };

    // HTTP isolation checks
    const bEditA = await fetch(`${baseUrl}/api/playlists/${playlistA.id}/tracks`, {
      method: 'PUT',
      headers: headersB,
      body: JSON.stringify({ trackIds: [] }),
    });
    assert.equal(bEditA.status, 403);

    const collabForbidden = await fetch(`${baseUrl}/api/playlists/${playlistA.id}/invite-link`, {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({}),
    });
    assert.equal(collabForbidden.status, 403);

    // Buffered WebSocket message queues so concurrent broadcasts are never missed
    const createMsgQueue = (ws: WebSocket) => {
      const queue: Array<Record<string, unknown>> = [];
      const waiters: Array<(msg: Record<string, unknown>) => void> = [];
      ws.on('message', (raw) => {
        const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (parsed.type === 'jam:connected') return;
        const waiter = waiters.shift();
        if (waiter) waiter(parsed);
        else queue.push(parsed);
      });
      return () =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          const queued = queue.shift();
          if (queued) {
            resolve(queued);
            return;
          }
          const timer = setTimeout(() => {
            const idx = waiters.indexOf(onMsg);
            if (idx >= 0) waiters.splice(idx, 1);
            reject(new Error('WS timeout'));
          }, 3000);
          const onMsg = (msg: Record<string, unknown>) => {
            clearTimeout(timer);
            resolve(msg);
          };
          waiters.push(onMsg);
        });
    };

    // Unauthenticated WS rejected on playlist:subscribe and jam:join
    wsAnon = new WebSocket(wsUrl);
    const nextAnon = createMsgQueue(wsAnon);
    await new Promise<void>((r) => wsAnon!.once('open', r));
    wsAnon.send(JSON.stringify({ type: 'playlist:subscribe', playlistId: playlistA.id, userId: uA.id }));
    const anonPlErr = await nextAnon();
    assert.equal(anonPlErr.type, 'jam:error');
    assert.match(String(anonPlErr.error), /authentication required|sign in/i);

    wsAnon.send(JSON.stringify({ type: 'jam:join', roomId: privateJamRoom.id, userId: uA.id }));
    const anonJamErr = await nextAnon();
    assert.equal(anonJamErr.type, 'jam:error');
    assert.match(String(anonJamErr.error), /authentication required|sign in/i);

    // Authenticated User B cannot subscribe to User A's private playlist
    wsB = new WebSocket(wsUrl, { headers: { Authorization: `Bearer ${sessB.token}` } });
    const nextB = createMsgQueue(wsB);
    await new Promise<void>((r) => wsB!.once('open', r));
    wsB.send(JSON.stringify({ type: 'playlist:subscribe', playlistId: playlistA.id, userId: uA.id }));
    const bPlErr = await nextB();
    assert.equal(bPlErr.type, 'jam:error');
    assert.match(String(bPlErr.error), /private playlists can only be accessed|access denied/i);

    // User B spoofing userId: uA.id is rejected immediately
    wsB.send(JSON.stringify({ type: 'jam:join', roomId: privateJamRoom.id, userId: uA.id }));
    const bSpoofErr = await nextB();
    assert.equal(bSpoofErr.type, 'jam:error');
    assert.match(String(bSpoofErr.error), /session user mismatch/i);

    // User B with own userId cannot join private Jam Room without valid roomCode
    wsB.send(JSON.stringify({ type: 'jam:join', roomId: privateJamRoom.id, userId: uB.id }));
    const bNoCodeErr = await nextB();
    assert.equal(bNoCodeErr.type, 'jam:error');
    assert.match(String(bNoCodeErr.error), /invite code|private|not authorized/i);

    // User B joins private Jam Room with valid roomCode -> authorized as uB.id
    wsB.send(
      JSON.stringify({
        type: 'jam:join',
        roomId: privateJamRoom.id,
        roomCode: privateJamRoom.roomCode,
        userId: uB.id,
      })
    );
    const bJoinedState = await nextB();
    assert.equal(bJoinedState.type, 'jam:state');
    const joinedRoom = bJoinedState.room as JamRoom;
    assert.ok(joinedRoom.participants.some((p) => p.userId === uB.id && !p.isHost));

    // User A joins and removes User B -> User B receives jam:ended and loses room access immediately
    wsA = new WebSocket(wsUrl, { headers: { Authorization: `Bearer ${sessA.token}` } });
    const nextA = createMsgQueue(wsA);
    await new Promise<void>((r) => wsA!.once('open', r));
    wsA.send(JSON.stringify({ type: 'jam:join', roomId: privateJamRoom.id }));
    await nextA(); // jam:state for A
    await nextB(); // jam:state broadcast to B

    wsA.send(JSON.stringify({ type: 'jam:remove-participant', targetUserId: uB.id }));
    const bEndedMsg = await nextB();
    assert.equal(bEndedMsg.type, 'jam:ended');

    // User B sends chat after removal -> rejected
    wsB.send(JSON.stringify({ type: 'jam:chat', content: 'Should fail after kick' }));
    const bAfterKickErr = await nextB();
    assert.equal(bAfterKickErr.type, 'jam:error');

    // User B tries to rejoin private room without roomCode -> rejected
    wsB.send(JSON.stringify({ type: 'jam:join', roomId: privateJamRoom.id }));
    const bRejoinDenied = await nextB();
    assert.equal(bRejoinDenied.type, 'jam:error');
  } finally {
    wsA?.close();
    wsB?.close();
    wsAnon?.close();
    if (srv) await new Promise<void>((resolve) => srv!.close(() => resolve()));
    aurixDb.state.users = usersBackup;
    aurixDb.state.playlists = playlistsBackup;
    aurixDb.state.jamRooms = jamRoomsBackup;
    aurixDb.state.tracks = tracksBackup;
    aurixDb.state.friendships = friendshipsBackup;
    aurixDb.save();
  }
});

test('Bob (Mahesh Babu) helpers select Telugu OSTs only, block dubs/collisions/compilations, sort, group, and preserve Rebelwood/bhAAi', () => {
  // 1. Industry options include Rebelwood, bhAAi, and Bob independently
  const labels = INDUSTRY_OPTIONS.map((o) => o.id);
  assert.deepEqual(labels, [
    'all',
    'tollywood',
    'bollywood',
    'kollywood',
    'sandalwood',
    'rebelwood',
    'bhaai',
    'bob',
  ]);
  const bobOpt = INDUSTRY_OPTIONS.find((o) => o.id === 'bob');
  assert.equal(bobOpt?.label, 'Bob');
  assert.equal(bobOpt?.sectionTitle, 'Trending in Bob');

  // 2. All requested Mahesh Babu films exist in seed catalog
  const requiredMovies = [
    'Pokiri',
    'Okkadu',
    'Athadu',
    'Dookudu',
    'Businessman',
    'Srimanthudu',
    '1: Nenokkadine',
    'Aagadu',
    'Seethamma Vakitlo Sirimalle Chettu',
    'Bharat Ane Nenu',
    'Maharshi',
    'Sarileru Neekevvaru',
    'Sarkaru Vaari Paata',
    'Guntur Kaaram',
  ];
  const seedTitles = new Set(MAHESH_BABU_SEED_FILMS.map((f) => f.canonicalTitle));
  for (const movie of requiredMovies) {
    assert.ok(seedTitles.has(movie), `Expected ${movie} in MAHESH_BABU_SEED_FILMS`);
  }

  // 3. Reject Hindi/Tamil dubs and unrelated collision artists; select original Telugu OST
  const pokiriFilm = MAHESH_BABU_SEED_FILMS.find((f) => f.canonicalTitle === 'Pokiri')!;
  const chosenPokiri = selectBestAlbumForMaheshBabuFilm(
    [
      {
        collectionId: 9101,
        collectionName: 'Pokiri (Hindi) (Original Motion Picture Soundtrack)',
        artistName: 'Mani Sharma',
        primaryGenreName: 'Bollywood',
        releaseDate: '2006-05-01T00:00:00Z',
        trackCount: 6,
      },
      {
        collectionId: 9102,
        collectionName: 'Pokkiri (Tamil Original Motion Picture Soundtrack)',
        artistName: 'Mani Sharma',
        primaryGenreName: 'Tamil',
        releaseDate: '2007-01-12T00:00:00Z',
        trackCount: 6,
      },
      {
        collectionId: 9103,
        collectionName: 'Pokiri (Original Motion Picture Soundtrack)',
        artistName: 'Mani Sharma',
        primaryGenreName: 'Telugu',
        releaseDate: '2006-04-28T00:00:00Z',
        trackCount: 6,
      },
    ],
    pokiriFilm
  );
  assert.equal(chosenPokiri?.collectionId, 9103);

  const arjunFilm = MAHESH_BABU_SEED_FILMS.find((f) => f.canonicalTitle === 'Arjun')!;
  assert.equal(
    selectBestAlbumForMaheshBabuFilm(
      [
        {
          collectionId: 9104,
          collectionName: 'Arjun Reddy',
          artistName: 'Allu Arjun',
          primaryGenreName: 'Telugu',
          releaseDate: '2017-08-01T00:00:00Z',
          trackCount: 7,
        },
      ],
      arjunFilm
    ),
    null
  );

  // 4. Discovery guard rejects compilations/dubs and accepts new Telugu Mahesh Babu OST
  assert.equal(isBobCompilationTitle('Superstar Mahesh Babu Hits'), true);
  assert.equal(isBobCompilationTitle("Mahesh Babu's Melodies"), true);
  const known = new Set(MAHESH_BABU_SEED_FILMS.map((f) => f.canonicalTitle.toLowerCase()));
  assert.equal(
    isDiscoverableMaheshBabuTeluguAlbum(
      {
        collectionId: 9105,
        collectionName: 'Superstar Mahesh Babu Greatest Hits',
        artistName: 'Mahesh Babu',
        primaryGenreName: 'Telugu',
        releaseDate: '2025-01-01T00:00:00Z',
      },
      known
    ).accepted,
    false
  );
  const discoveredNew = isDiscoverableMaheshBabuTeluguAlbum(
    {
      collectionId: 9106,
      collectionName: 'Varanasi (Original Motion Picture Soundtrack)',
      artistName: 'M. M. Keeravani & Mahesh Babu',
      primaryGenreName: 'Telugu',
      releaseDate: '2027-03-01T00:00:00Z',
      trackCount: 5,
    },
    known
  );
  assert.equal(discoveredNew.accepted, true);
  assert.equal(discoveredNew.canonicalTitle, 'Varanasi');

  // 5. Track normalization preserves composer + singer + BGM classification + dedupe/sort/group
  const t1 = normalizeBobTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 10001,
      collectionId: 9201,
      trackName: 'Kurchi Madathapetti',
      artistName: 'Sahithi Chaganti & Sri Krishna',
      collectionName: 'Guntur Kaaram (Original Motion Picture Soundtrack)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/gk/100x100bb.jpg',
      releaseDate: '2024-01-12T00:00:00Z',
      trackTimeMillis: 215_000,
    },
    movieTitle: 'Guntur Kaaram',
    movieYear: 2024,
    fallbackComposers: ['Thaman S'],
    itunesRank: 1,
  })!;
  const t1Dup = normalizeBobTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 10002,
      collectionId: 9201,
      trackName: 'Kurchi Madathapetti (Lyrical)',
      artistName: 'Sahithi Chaganti & Sri Krishna',
      collectionName: 'Guntur Kaaram',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/gk/100x100bb.jpg',
      releaseDate: '2024-01-12T00:00:00Z',
      trackTimeMillis: 215_000,
    },
    movieTitle: 'Guntur Kaaram',
    movieYear: 2024,
    fallbackComposers: ['Thaman S'],
    itunesRank: 8,
  })!;
  const tBgm = normalizeBobTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 10003,
      collectionId: 9202,
      trackName: 'Athadu Theme (Original Background Score)',
      artistName: 'Mani Sharma',
      collectionName: 'Athadu (Original Score)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/athadu/100x100bb.jpg',
      releaseDate: '2005-08-10T00:00:00Z',
      trackTimeMillis: 140_000,
    },
    movieTitle: 'Athadu',
    movieYear: 2005,
    fallbackComposers: ['Mani Sharma'],
    itunesRank: 4,
  })!;
  const tOldHit = normalizeBobTrackFromLookup({
    item: {
      wrapperType: 'track',
      kind: 'song',
      trackId: 10004,
      collectionId: 9103,
      trackName: 'Dole Dole',
      artistName: 'Ranjith & Suchitra',
      collectionName: 'Pokiri (Original Motion Picture Soundtrack)',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pokiri/100x100bb.jpg',
      releaseDate: '2006-04-28T00:00:00Z',
      trackTimeMillis: 260_000,
    },
    movieTitle: 'Pokiri',
    movieYear: 2006,
    fallbackComposers: ['Mani Sharma'],
    itunesRank: 1,
  })!;
  tOldHit.playCount = 250_000;

  assert.equal(t1.composer, 'Thaman S');
  assert.equal(t1.isBgm, false);
  assert.equal(tBgm.isBgm, true);

  const deduped = dedupeBobTracks([t1, t1Dup, tBgm, tOldHit]);
  assert.equal(deduped.length, 3);

  const latestSorted = sortBobTracks(deduped, 'latest');
  assert.equal(latestSorted[0].movieTitle, 'Guntur Kaaram');
  assert.equal(latestSorted[2].movieTitle, 'Athadu');

  const popularSorted = sortBobTracks(deduped, 'popular');
  assert.equal(popularSorted[0].movieTitle, 'Pokiri');

  const grouped = groupBobByMovie([t1, tOldHit], 'latest');
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].movieTitle, 'Guntur Kaaram');
  assert.equal(grouped[0].composer, 'Thaman S');
  assert.equal(grouped[1].composer, 'Mani Sharma');
});

test('Bob trending pipeline builds Mahesh Babu Telugu catalog with zero YouTube search, caches 24h, toggles BGM, sorts popular, and serves HTTP endpoint', async () => {
  clearIndustryTrendingCacheForTest();
  const prevYtKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'fake-key-for-bob-unit-test';
  const origFetch = globalThis.fetch;
  const youtubeCalls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.includes('googleapis.com/youtube')) {
      youtubeCalls.push(urlStr);
      throw new Error(`YouTube Search must NOT be called for Bob: ${urlStr}`);
    }
    return origFetch(input, init);
  }) as typeof fetch;

  let albumSearches = 0;
  let shouldFailItunes = false;

  const mockSearchAlbums = async (term: string): Promise<Array<{
    collectionId: number;
    collectionName: string;
    artistName: string;
    primaryGenreName?: string;
    releaseDate?: string;
    artworkUrl100?: string;
    trackCount?: number;
  }>> => {
    albumSearches += 1;
    if (shouldFailItunes) throw new Error('Simulated iTunes failure');
    if (/guntur kaaram/i.test(term)) {
      return [
        {
          collectionId: 7101,
          collectionName: 'Guntur Kaaram (Original Motion Picture Soundtrack)',
          artistName: 'Thaman S',
          primaryGenreName: 'Telugu',
          releaseDate: '2024-01-12T00:00:00Z',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/gk/100x100bb.jpg',
          trackCount: 5,
        },
        {
          collectionId: 7199,
          collectionName: 'Guntur Kaaram (Hindi)',
          artistName: 'Thaman S',
          primaryGenreName: 'Bollywood',
          releaseDate: '2024-01-12T00:00:00Z',
          trackCount: 5,
        },
      ];
    }
    if (/pokiri/i.test(term)) {
      return [
        {
          collectionId: 7102,
          collectionName: 'Pokiri',
          artistName: 'Mani Sharma',
          primaryGenreName: 'Telugu',
          releaseDate: '2006-04-28T00:00:00Z',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pokiri/100x100bb.jpg',
          trackCount: 6,
        },
      ];
    }
    if (/mahesh babu/i.test(term)) {
      return [
        {
          collectionId: 7188,
          collectionName: "Mahesh Babu's All-Time Hits",
          artistName: 'Mahesh Babu',
          primaryGenreName: 'Telugu',
          releaseDate: '2023-05-01T00:00:00Z',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/hits/100x100bb.jpg',
          trackCount: 10,
        },
      ];
    }
    return [];
  };

  const mockLookupTracks = async (collectionId: number) => {
    if (shouldFailItunes) throw new Error('Simulated iTunes lookup failure');
    if (collectionId === 7101) {
      return [
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 9101,
          collectionId: 7101,
          trackName: 'Kurchi Madathapetti',
          artistName: 'Sahithi Chaganti & Sri Krishna',
          collectionName: 'Guntur Kaaram',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/gk/100x100bb.jpg',
          releaseDate: '2024-01-12T00:00:00Z',
          trackTimeMillis: 215_000,
        },
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 9102,
          collectionId: 7101,
          trackName: 'Ramana Aei (Original Background Score)',
          artistName: 'Thaman S',
          collectionName: 'Guntur Kaaram',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/gk/100x100bb.jpg',
          releaseDate: '2024-01-12T00:00:00Z',
          trackTimeMillis: 120_000,
        },
      ];
    }
    if (collectionId === 7102) {
      return [
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 9201,
          collectionId: 7102,
          trackName: 'Gala Gala Paruthunna',
          artistName: 'Nihal',
          collectionName: 'Pokiri',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/pokiri/100x100bb.jpg',
          releaseDate: '2006-04-28T00:00:00Z',
          trackTimeMillis: 256_000,
        },
      ];
    }
    return [];
  };

  try {
    assert.equal(normalizeIndustryFilter('Bob'), 'bob');
    assert.equal(normalizeIndustryFilter('Mahesh Babu'), 'bob');

    const t0 = 1_750_500_000_000;
    const first = await fetchIndustryTrendingFeed('bob', {
      nowMs: t0,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(first.industry, 'bob');
    assert.equal(first.tracks.length, 2);
    assert.equal(first.tracks[0].movieTitle, 'Guntur Kaaram');
    assert.equal(first.tracks[0].composer, 'Thaman S');
    assert.equal(first.tracks[1].movieTitle, 'Pokiri');
    assert.equal(first.tracks[1].composer, 'Mani Sharma');
    assert.equal(youtubeCalls.length, 0, 'Bob must make ZERO YouTube search calls');

    const searchesBeforeHit = albumSearches;
    const cached = await fetchIndustryTrendingFeed('bob', {
      nowMs: t0 + REBELWOOD_CACHE_TTL_MS - 60_000,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(cached.fromCache, true);
    assert.equal(albumSearches, searchesBeforeHit);
    assert.equal(cached.tracks.length, 2);

    const snapshot = exportIndustryTrendingCache();
    assert.ok(snapshot.bob && snapshot.bob.tracks.length === 3);
    clearIndustryTrendingCacheForTest();
    assert.equal(hydrateIndustryTrendingCache(snapshot), 1);

    shouldFailItunes = true;
    const staleRes = await fetchIndustryTrendingFeed('bob', {
      nowMs: t0 + REBELWOOD_CACHE_TTL_MS + 10_000,
      forceRefresh: true,
      fetchItunesAlbums: mockSearchAlbums,
      fetchItunesAlbumTracks: mockLookupTracks,
    });
    assert.equal(staleRes.tracks.length, 2);

    const filtered = filterBlockedTracks(staleRes.tracks, [
      {
        id: 'blk-bob-1',
        kind: 'song',
        targetKey: 'song:meta:kurchi-madathapetti',
        title: 'Kurchi Madathapetti',
        artistName: null,
        blockedBy: 'admin',
        createdAt: new Date().toISOString(),
      },
    ]);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].movieTitle, 'Pokiri');

    // Verify HTTP endpoints /api/home/trending?industry=bob and ?includeBgm=1&sort=popular
    const app = express();
    registerHomeRoutes(app, {
      attachOptionalAuth: (_req, _res, next) => next(),
      rateLimit: () => (_req, _res, next) => next(),
    });
    const httpSrv = http.createServer(app);
    await new Promise<void>((resolve) => httpSrv.listen(0, '127.0.0.1', resolve));
    try {
      const port = (httpSrv.address() as { port: number }).port;
      const resp = await origFetch(`http://127.0.0.1:${port}/api/home/trending?industry=bob`);
      assert.equal(resp.status, 200);
      const json = (await resp.json()) as { industry: string; tracks: Track[] };
      assert.equal(json.industry, 'bob');
      assert.equal(json.tracks.length, 2);
      assert.equal(json.tracks[0].composer, 'Thaman S');

      const respBgm = await origFetch(
        `http://127.0.0.1:${port}/api/home/trending?industry=bob&includeBgm=1&sort=popular`
      );
      assert.equal(respBgm.status, 200);
      const jsonBgm = (await respBgm.json()) as { industry: string; tracks: Track[] };
      assert.equal(jsonBgm.industry, 'bob');
      assert.equal(jsonBgm.tracks.length, 3);
      assert.equal(jsonBgm.tracks.some((t) => Boolean(t.isBgm)), true);
    } finally {
      await new Promise<void>((resolve) => httpSrv.close(() => resolve()));
    }
  } finally {
    globalThis.fetch = origFetch;
    if (prevYtKey === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = prevYtKey;
    clearIndustryTrendingCacheForTest();
  }
});






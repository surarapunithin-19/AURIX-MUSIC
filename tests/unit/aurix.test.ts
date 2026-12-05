import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExpectedJamPosition,
  computeFallbackRecommendations,
  formatCreativeCommonsLicense,
  formatDuration,
  getActiveLyricIndex,
  getNextQueueIndex,
  isFullLengthAudioTrack,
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
import { sanitizeYouTubeErrorMessage } from '../../server/youtube';
import {
  evaluateAdminClaim,
  hashSessionToken,
  signSessionToken,
  verifyInviteCode,
  verifySessionTokenSignature,
} from '../../server/security';
import { toStableUuid } from '../../server/supabaseSync';
import { resolveApiUrl, resolveJamWebSocketUrl } from '../../src/utils/endpoints';
import type { Album, Artist, Track } from '../../src/types/aurix';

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
      albumTitle: 'Nocturne',
      artistId: 'art-1',
      artistName: 'Kaito Sorel',
      title: 'Midnight Glass',
      durationSeconds: 180,
      audioUrl: '/audio/nocturne-in-glass.mp3',
      coverUrl: '/cover.jpg',
      genre: 'Modern Classical',
      moods: ['calm evening', 'focus', 'relaxing'],
      region: 'Global',
      playCount: 4000,
      approvalStatus: 'approved',
      rights: { licenseType: 'CC-BY-4.0', rightsHolder: 'AURIX', territories: ['WORLDWIDE'], verified: true },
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
      audioUrl: '/audio/silver-frequency.mp3',
      coverUrl: '/cover2.jpg',
      genre: 'Minimal Electronic',
      moods: ['workout', 'party'],
      region: 'Europe',
      playCount: 6000,
      approvalStatus: 'approved',
      rights: { licenseType: 'CC-BY-4.0', rightsHolder: 'AURIX', territories: ['WORLDWIDE'], verified: true },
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
      audioUrl: '/audio/basalt-mist.mp3',
      coverUrl: '/cover2.jpg',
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
      durationSeconds: 36,
      isExternal: false,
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
    { region: 'India', language: 'Tamil', genre: 'Tamil Film' }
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
    resolveJamWebSocketUrl(
      { protocol: 'https:', host: 'aurix.netlify.app' },
      'https://aurix-api.onrender.com/'
    ),
    'wss://aurix-api.onrender.com/ws/jam'
  );
});

test('verifyInviteCode enforces private INVITE_CODE when configured', () => {
  assert.equal(verifyInviteCode(undefined, '').ok, true);
  assert.equal(verifyInviteCode('', 'FRIENDS-2026').ok, false);
  assert.equal(verifyInviteCode('WRONG-CODE', 'FRIENDS-2026').ok, false);
  assert.equal(verifyInviteCode('FRIENDS-2026', 'FRIENDS-2026').ok, true);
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





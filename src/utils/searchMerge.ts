import type { Album, Artist, Track } from '../types/aurix.ts';
import { isFullLengthAudioTrack, rankTrackSearchMatches } from './audioSync.ts';

export interface GlobalSearchInput {
  query: string;
  localTracks: Track[];
  supabaseTracks?: Track[];
  youtubeTracks?: Track[];
  localArtists: Artist[];
  youtubeArtists?: Artist[];
  localAlbums: Album[];
  youtubeAlbums?: Album[];
}

export interface GlobalSearchResult {
  songs: Track[];
  artists: Artist[];
  albums: Album[];
}

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function matchesTrackPartial(track: Track, qLower: string): boolean {
  if (!qLower) return false;
  const qNorm = normalizeKey(qLower);
  const directMatch =
    track.title.toLowerCase().includes(qLower) ||
    track.artistName.toLowerCase().includes(qLower) ||
    track.albumTitle.toLowerCase().includes(qLower) ||
    track.genre.toLowerCase().includes(qLower) ||
    (track.industry?.toLowerCase().includes(qLower) ?? false) ||
    track.moods.some((m) => m.toLowerCase().includes(qLower));
  if (directMatch) return true;
  if (!qNorm) return false;
  return (
    normalizeKey(track.title).includes(qNorm) ||
    normalizeKey(track.artistName).includes(qNorm) ||
    normalizeKey(track.albumTitle).includes(qNorm)
  );
}

function matchesArtistPartial(artist: Artist, qLower: string): boolean {
  if (!qLower) return false;
  const qNorm = normalizeKey(qLower);
  return (
    artist.name.toLowerCase().includes(qLower) ||
    (Boolean(qNorm) && normalizeKey(artist.name).includes(qNorm)) ||
    artist.region.toLowerCase().includes(qLower) ||
    (artist.industries?.some((ind) => ind.toLowerCase().includes(qLower)) ?? false) ||
    artist.genres.some((g) => g.toLowerCase().includes(qLower))
  );
}

function matchesAlbumPartial(album: Album, qLower: string): boolean {
  if (!qLower) return false;
  const qNorm = normalizeKey(qLower);
  return (
    album.title.toLowerCase().includes(qLower) ||
    album.artistName.toLowerCase().includes(qLower) ||
    (Boolean(qNorm) &&
      (normalizeKey(album.title).includes(qNorm) ||
        normalizeKey(album.artistName).includes(qNorm))) ||
    album.genre.toLowerCase().includes(qLower)
  );
}

/**
 * Merges and de-duplicates live YouTube Data API v3, Supabase tracks, and local catalog matches
 * into case-insensitive partial-match Songs, Artists, and Albums groups.
 * Never invents or falls back to unrelated tracks.
 */
export function mergeAndDedupeGlobalSearch(input: GlobalSearchInput): GlobalSearchResult {
  const qLower = input.query.trim().toLowerCase();
  if (!qLower) {
    return { songs: [], artists: [], albums: [] };
  }

  // 1. Merge & de-duplicate full-length Songs
  // YouTube tracks are retrieved live from YouTube Data API v3 for this query
  const verifiedYouTubeTracks = (input.youtubeTracks ?? []).filter((t) =>
    isFullLengthAudioTrack(t)
  );
  const trackCandidates: Track[] = [
    ...verifiedYouTubeTracks,
    ...(input.supabaseTracks ?? []).filter(
      (t) => isFullLengthAudioTrack(t) && matchesTrackPartial(t, qLower)
    ),
    ...input.localTracks.filter((t) => isFullLengthAudioTrack(t) && matchesTrackPartial(t, qLower)),
  ];

  const seenTrackIds = new Set<string>();
  const seenExternalIds = new Set<string>();
  const seenTitleArtist = new Map<string, Track>();

  for (const track of trackCandidates) {
    const extKey = track.externalId ? track.externalId.toLowerCase() : '';
    const sigKey = `${normalizeKey(track.title)}::${normalizeKey(track.artistName)}`;

    if (seenTrackIds.has(track.id)) continue;
    if (extKey && seenExternalIds.has(extKey)) continue;

    const existing = seenTitleArtist.get(sigKey);
    if (existing) {
      if (track.playCount > existing.playCount) {
        seenTitleArtist.set(sigKey, track);
      }
      continue;
    }

    seenTrackIds.add(track.id);
    if (extKey) seenExternalIds.add(extKey);
    seenTitleArtist.set(sigKey, track);
  }

  const allUniqueSongs = Array.from(seenTitleArtist.values());
  const rankedMatched = rankTrackSearchMatches(allUniqueSongs, qLower);
  const rankedIds = new Set(rankedMatched.map((t) => t.id));
  // Preserve verified YouTube API results even when artist/film name lives in YouTube metadata
  const remainingYouTube = allUniqueSongs.filter(
    (t) => t.source === 'youtube' && !rankedIds.has(t.id)
  );
  const dedupedSongs = [...rankedMatched, ...remainingYouTube];

  // 2. Merge & de-duplicate Artists
  const derivedArtistsFromSongs: Artist[] = dedupedSongs
    .filter((t) => t.source === 'youtube' || t.artistName.toLowerCase().includes(qLower))
    .map((t) => ({
      id: t.artistId,
      name: t.artistName,
      slug: normalizeKey(t.artistName).replace(/\s+/g, '-') || t.artistId,
      avatarUrl: t.coverUrl,
      bio:
        t.source === 'youtube'
          ? 'Official full-length music streaming on AURIX via YouTube IFrame Player.'
          : `Artist streaming full-length ${t.rights.licenseType} music on AURIX.`,
      verified: true,
      region: t.region || 'India',
      genres: [t.genre],
      followerCount: Math.max(240, Math.round(t.playCount / 4)),
      monthlyListeners: Math.max(1200, t.playCount),
    }));

  const artistCandidates: Artist[] = [
    ...input.localArtists.filter((a) => matchesArtistPartial(a, qLower)),
    ...(input.youtubeArtists ?? []),
    ...derivedArtistsFromSongs,
  ];

  const artistByKey = new Map<string, Artist>();
  const seenArtistIds = new Set<string>();
  for (const artist of artistCandidates) {
    const nameKey = normalizeKey(artist.name);
    if (!nameKey || seenArtistIds.has(artist.id) || artistByKey.has(nameKey)) continue;
    seenArtistIds.add(artist.id);
    artistByKey.set(nameKey, artist);
  }

  const dedupedArtists = Array.from(artistByKey.values()).sort((a, b) => {
    const aExact =
      a.name.toLowerCase() === qLower ? 2 : a.name.toLowerCase().startsWith(qLower) ? 1 : 0;
    const bExact =
      b.name.toLowerCase() === qLower ? 2 : b.name.toLowerCase().startsWith(qLower) ? 1 : 0;
    return bExact - aExact || b.followerCount - a.followerCount;
  });

  // 3. Merge & de-duplicate Albums
  const derivedAlbumsFromSongs: Album[] = dedupedSongs
    .filter(
      (t) =>
        t.source === 'youtube' ||
        t.albumTitle.toLowerCase().includes(qLower) ||
        t.artistName.toLowerCase().includes(qLower)
    )
    .map((t) => ({
      id: t.albumId,
      artistId: t.artistId,
      artistName: t.artistName,
      title: t.albumTitle,
      coverUrl: t.coverUrl,
      releaseYear: Number.parseInt(t.createdAt.slice(0, 4), 10) || new Date().getFullYear(),
      releaseType: 'album',
      genre: t.genre,
    }));

  const albumCandidates: Album[] = [
    ...input.localAlbums.filter((a) => matchesAlbumPartial(a, qLower)),
    ...(input.youtubeAlbums ?? []),
    ...derivedAlbumsFromSongs,
  ];

  const albumByKey = new Map<string, Album>();
  const seenAlbumIds = new Set<string>();
  for (const album of albumCandidates) {
    const albKey = `${normalizeKey(album.title)}::${normalizeKey(album.artistName)}`;
    if (!normalizeKey(album.title) || seenAlbumIds.has(album.id) || albumByKey.has(albKey)) continue;
    seenAlbumIds.add(album.id);
    albumByKey.set(albKey, album);
  }

  const dedupedAlbums = Array.from(albumByKey.values()).sort((a, b) => {
    const aExact =
      a.title.toLowerCase() === qLower ? 2 : a.title.toLowerCase().startsWith(qLower) ? 1 : 0;
    const bExact =
      b.title.toLowerCase() === qLower ? 2 : b.title.toLowerCase().startsWith(qLower) ? 1 : 0;
    return bExact - aExact || b.releaseYear - a.releaseYear;
  });

  return {
    songs: dedupedSongs,
    artists: dedupedArtists,
    albums: dedupedAlbums,
  };
}

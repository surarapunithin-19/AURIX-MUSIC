import type { Album, Artist, Track } from '../types/aurix.ts';

export type SearchSuggestionKind = 'artist' | 'song' | 'album';

export interface SearchSuggestion {
  id: string;
  kind: SearchSuggestionKind;
  label: string;
  subtitle: string;
  imageUrl: string;
  queryText: string;
}

export interface SearchSuggestionInput {
  query: string;
  artists: Artist[];
  tracks: Track[];
  albums: Album[];
  liveArtists?: Artist[];
  liveTracks?: Track[];
  liveAlbums?: Album[];
  limit?: number;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function scoreMatch(candidateText: string, qLower: string, qNorm: string): number {
  const lower = candidateText.toLowerCase().trim();
  const norm = normalizeText(candidateText);
  if (!lower) return 0;

  if (lower === qLower || (qNorm && norm === qNorm)) return 400;
  if (lower.startsWith(qLower) || (qNorm && norm.startsWith(qNorm))) return 300;

  const words = norm.split(' ').filter(Boolean);
  if (qNorm && words.some((w) => w.startsWith(qNorm))) return 200;

  if (lower.includes(qLower) || (qNorm && norm.includes(qNorm))) return 100;
  return 0;
}

/**
 * Builds up to `limit` (default 6) autocomplete suggestions once the user types 2+ characters.
 * Prioritizes matching Artists first, followed by Songs and Albums, with strict deduplication.
 */
export function buildSearchSuggestions(input: SearchSuggestionInput): SearchSuggestion[] {
  const trimmed = input.query.trim();
  const limit = input.limit ?? 6;
  if (trimmed.length < 2 || limit <= 0) {
    return [];
  }

  const qLower = trimmed.toLowerCase();
  const qNorm = normalizeText(trimmed);

  // 1. Score and rank unique Artists (merged catalog + live results)
  const mergedArtists = [...(input.artists ?? []), ...(input.liveArtists ?? [])];
  const artistMap = new Map<string, { artist: Artist; score: number }>();

  for (const artist of mergedArtists) {
    if (!artist?.name) continue;
    const nameScore = scoreMatch(artist.name, qLower, qNorm);
    const metaMatch =
      nameScore > 0 ||
      (artist.genres ?? []).some((g) => g.toLowerCase().includes(qLower)) ||
      (artist.industries ?? []).some((ind) => ind.toLowerCase().includes(qLower));
    if (!metaMatch) continue;

    const score = nameScore > 0 ? nameScore : 60;
    const key = normalizeText(artist.name);
    if (!key) continue;

    const existing = artistMap.get(key);
    if (
      !existing ||
      score > existing.score ||
      (score === existing.score && artist.followerCount > existing.artist.followerCount)
    ) {
      artistMap.set(key, { artist, score });
    }
  }

  const rankedArtists = Array.from(artistMap.values())
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (Boolean(b.artist.verified) !== Boolean(a.artist.verified)) {
        return Number(Boolean(b.artist.verified)) - Number(Boolean(a.artist.verified));
      }
      return b.artist.followerCount - a.artist.followerCount;
    })
    .map(({ artist }): SearchSuggestion => {
      const detail = artist.industries?.length
        ? artist.industries
            .slice(0, 2)
            .map((ind) => ind.charAt(0).toUpperCase() + ind.slice(1))
            .join(' · ')
        : artist.genres?.[0] || artist.region;
      return {
        id: `suggest-artist-${artist.id}`,
        kind: 'artist',
        label: artist.name,
        subtitle: detail ? `Artist · ${detail}` : 'Artist',
        imageUrl: artist.avatarUrl,
        queryText: artist.name,
      };
    });

  // 2. Score and rank unique Songs (merged live + local catalog)
  const mergedTracks = [...(input.liveTracks ?? []), ...(input.tracks ?? [])];
  const songMap = new Map<string, { track: Track; score: number }>();

  for (const track of mergedTracks) {
    if (!track?.title) continue;
    const titleScore = scoreMatch(track.title, qLower, qNorm);
    const artistScore = scoreMatch(track.artistName || '', qLower, qNorm);
    const albumScore = scoreMatch(track.albumTitle || '', qLower, qNorm);
    const best = Math.max(titleScore, artistScore > 0 ? artistScore - 25 : 0, albumScore > 0 ? 50 : 0);
    if (best <= 0) continue;

    const key = `${normalizeText(track.title)}::${normalizeText(track.artistName || '')}`;
    const existing = songMap.get(key);
    if (
      !existing ||
      best > existing.score ||
      (best === existing.score && track.playCount > existing.track.playCount)
    ) {
      songMap.set(key, { track, score: best });
    }
  }

  const rankedSongs = Array.from(songMap.values())
    .sort((a, b) => b.score - a.score || b.track.playCount - a.track.playCount)
    .map(({ track }): SearchSuggestion => ({
      id: `suggest-song-${track.id}`,
      kind: 'song',
      label: track.title,
      subtitle: `Song · ${track.artistName}`,
      imageUrl: track.coverUrl,
      queryText: track.title,
    }));

  // 3. Score and rank unique Albums
  const mergedAlbums = [...(input.albums ?? []), ...(input.liveAlbums ?? [])];
  const albumMap = new Map<string, { album: Album; score: number }>();

  for (const album of mergedAlbums) {
    if (!album?.title) continue;
    const titleScore = scoreMatch(album.title, qLower, qNorm);
    const artistScore = scoreMatch(album.artistName || '', qLower, qNorm);
    const best = Math.max(titleScore, artistScore > 0 ? artistScore - 35 : 0);
    if (best <= 0) continue;

    const key = `${normalizeText(album.title)}::${normalizeText(album.artistName || '')}`;
    const existing = albumMap.get(key);
    if (!existing || best > existing.score) {
      albumMap.set(key, { album, score: best });
    }
  }

  const rankedAlbums = Array.from(albumMap.values())
    .sort((a, b) => b.score - a.score || b.album.releaseYear - a.album.releaseYear)
    .map(({ album }): SearchSuggestion => ({
      id: `suggest-album-${album.id}`,
      kind: 'album',
      label: album.title,
      subtitle: `Album · ${album.artistName}`,
      imageUrl: album.coverUrl,
      queryText: album.title,
    }));

  // Put Artists first, reserving room for Songs/Albums when available, up to `limit` (6)
  const secondaryCount = rankedSongs.length + rankedAlbums.length;
  const maxArtists = secondaryCount > 0 ? Math.min(limit, 4) : limit;
  const selectedArtists = rankedArtists.slice(0, maxArtists);

  const remainingSlots = Math.max(0, limit - selectedArtists.length);
  const selectedSongs = rankedSongs.slice(0, remainingSlots);
  const afterSongsSlots = Math.max(0, remainingSlots - selectedSongs.length);
  const selectedAlbums = rankedAlbums.slice(0, afterSongsSlots);

  // If secondary slots went unused, fill remaining room with any overflow artists
  const combined = [...selectedArtists, ...selectedSongs, ...selectedAlbums];
  if (combined.length < limit && rankedArtists.length > selectedArtists.length) {
    const extraArtists = rankedArtists.slice(
      selectedArtists.length,
      selectedArtists.length + (limit - combined.length)
    );
    return [...selectedArtists, ...extraArtists, ...selectedSongs, ...selectedAlbums].slice(0, limit);
  }

  return combined.slice(0, limit);
}

import type { Album, Artist, Track } from '../types/aurix.ts';

export type SearchSuggestionKind = 'artist' | 'song';

export type SearchViewMode = 'typing' | 'results' | 'discover';

export const SEARCH_Z_INDEX = {
  results: 10,
  bottomScrim: 15,
  miniPlayer: 20,
  bottomNav: 30,
  suggestions: 40,
} as const;

export const SUGGESTION_ROW_HEIGHT_PX = 56;
export const SUGGESTION_MAX_ROWS = 6;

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
  albums?: Album[];
  liveArtists?: Artist[];
  liveTracks?: Track[];
  liveAlbums?: Album[];
  limit?: number;
}

/**
 * Strictly separates Search page states so suggestions and results NEVER render simultaneously:
 * - While the Search input is focused and the user has typed at least 1 char -> 'typing' (suggestions ONLY)
 * - When blurred with a non-empty query -> 'results' (tabs + results ONLY)
 * - When query is empty -> 'discover' (recent / popular discovery state)
 */
export function getSearchViewMode(params: {
  isFocused: boolean;
  query: string;
}): SearchViewMode {
  const hasQuery = params.query.trim().length > 0;
  if (params.isFocused && hasQuery) {
    return 'typing';
  }
  if (hasQuery) {
    return 'results';
  }
  return 'discover';
}

/**
 * Computes the max-height in pixels for the in-flow suggestions panel so it fits cleanly
 * above the mobile on-screen keyboard (`window.visualViewport.height`) and scrolls internally.
 */
export function computeSuggestionsMaxHeight(params: {
  visualViewportHeight: number;
  panelTop: number;
  bottomMargin?: number;
  minHeight?: number;
  maxCap?: number;
}): number {
  const bottomMargin = params.bottomMargin ?? 16;
  const minHeight = params.minHeight ?? 140;
  const maxCap = params.maxCap ?? SUGGESTION_ROW_HEIGHT_PX * SUGGESTION_MAX_ROWS + 16;

  if (!Number.isFinite(params.visualViewportHeight) || params.visualViewportHeight <= 0) {
    return maxCap;
  }

  const safeTop = Number.isFinite(params.panelTop) ? Math.max(0, params.panelTop) : 0;
  const available = Math.floor(params.visualViewportHeight - safeTop - bottomMargin);

  if (available <= 0) {
    return minHeight;
  }

  // Never exceed the space above the keyboard when the viewport is compressed by a keyboard
  return Math.max(Math.min(minHeight, available), Math.min(maxCap, available));
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Strips common soundtrack/release suffix noise when building a deduplication key for songs
 * so variants like "Fear Song" and "Fear Song (From \"Devara\")" by the same artist collapse to 1 row.
 */
function normalizeSongTitleForDedupe(title: string): string {
  const cleaned = title
    .replace(/\s*[\(\[]\s*(?:from\s+[^)\]]+|official\s*(?:audio|video|lyric(?:al)?)|lyric(?:al)?\s*video|full\s*(?:audio|song|video)|audio|music\s*video|hd|4k)\s*[\)\]]/gi, '')
    .replace(/\s*[-|–—]\s*(?:official\s*(?:audio|video|lyric(?:al)?)|lyric(?:al)?|full\s*song|audio).*$/i, '')
    .trim();
  return normalizeText(cleaned || title);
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
 * Strictly orders Artists first (round avatar, subtitle "Artist"), then Songs (square art,
 * subtitle "Song · <artist>"), maximum 6 rows, with strict deduplication on title + artist.
 */
export function buildSearchSuggestions(input: SearchSuggestionInput): SearchSuggestion[] {
  const trimmed = input.query.trim();
  const limit = Math.min(SUGGESTION_MAX_ROWS, Math.max(0, input.limit ?? SUGGESTION_MAX_ROWS));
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
      (score === existing.score && artist.followerCount > existing.artist.followerCount) ||
      (score === existing.score && !existing.artist.avatarUrl && Boolean(artist.avatarUrl))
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
    .map(
      ({ artist }): SearchSuggestion => ({
        id: `suggest-artist-${artist.id}`,
        kind: 'artist',
        label: artist.name.trim(),
        subtitle: 'Artist',
        imageUrl: artist.avatarUrl || '',
        queryText: artist.name.trim(),
      })
    );

  // 2. Score and rank unique Songs (merged live + local catalog), strictly deduping same title + artist
  const mergedTracks = [...(input.liveTracks ?? []), ...(input.tracks ?? [])];
  const songMap = new Map<string, { track: Track; score: number }>();

  for (const track of mergedTracks) {
    if (!track?.title) continue;
    const titleScore = scoreMatch(track.title, qLower, qNorm);
    const artistScore = scoreMatch(track.artistName || '', qLower, qNorm);
    const albumScore = scoreMatch(track.albumTitle || '', qLower, qNorm);
    const best = Math.max(
      titleScore,
      artistScore > 0 ? artistScore - 25 : 0,
      albumScore > 0 ? 50 : 0
    );
    if (best <= 0) continue;

    const titleKey = normalizeSongTitleForDedupe(track.title);
    const artistKey = normalizeText(track.artistName || '');
    const key = `${titleKey}::${artistKey}`;
    if (!titleKey) continue;

    const existing = songMap.get(key);
    if (
      !existing ||
      best > existing.score ||
      (best === existing.score &&
        Boolean(track.coverUrl) &&
        !Boolean(existing.track.coverUrl)) ||
      (best === existing.score && track.playCount > existing.track.playCount)
    ) {
      songMap.set(key, { track, score: best });
    }
  }

  const rankedSongs = Array.from(songMap.values())
    .sort((a, b) => b.score - a.score || b.track.playCount - a.track.playCount)
    .map(
      ({ track }): SearchSuggestion => ({
        id: `suggest-song-${track.id}`,
        kind: 'song',
        label: track.title.trim(),
        subtitle: track.artistName?.trim() ? `Song · ${track.artistName.trim()}` : 'Song',
        imageUrl: track.coverUrl || '',
        queryText: track.title.trim(),
      })
    );

  // Put Artists first, reserving slots for Songs when available, strictly capped at `limit` (max 6)
  const maxArtists = rankedSongs.length > 0 ? Math.min(limit, 3) : limit;
  const selectedArtists = rankedArtists.slice(0, maxArtists);

  const remainingSlots = Math.max(0, limit - selectedArtists.length);
  const selectedSongs = rankedSongs.slice(0, remainingSlots);

  const combined = [...selectedArtists, ...selectedSongs];
  if (combined.length < limit && rankedArtists.length > selectedArtists.length) {
    const extraArtists = rankedArtists.slice(
      selectedArtists.length,
      selectedArtists.length + (limit - combined.length)
    );
    return [...selectedArtists, ...extraArtists, ...selectedSongs].slice(0, limit);
  }

  return combined.slice(0, limit);
}

import type { Album, Artist, FilmIndustry, Track } from '../src/types/aurix.ts';
import {
  classifyTrackIndustry,
  cleanYouTubeSongTitle,
  isExcludedRegionText,
} from '../src/utils/industryTrending.ts';

interface ItunesSearchRow {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  collectionId?: number;
  artistId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  primaryGenreName?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  collectionType?: string;
  trackCount?: number;
}

export interface ItunesSearchOptions {
  country?: string;
  limit?: number;
  hintIndustry?: FilmIndustry;
  filterExcludedRegions?: boolean;
  getCachedVideoMatch?: (title: string, artist: string) => Track | null;
  fetchFn?: typeof fetch;
}

export interface ItunesCatalogSearchResult {
  songs: Track[];
  artists: Artist[];
  albums: Album[];
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 56) || 'unknown'
  );
}

export function upscaleItunesArtwork(url?: string): string {
  if (!url) return '';
  return url
    .replace(/\/\d+x\d+bb\./, '/600x600bb.')
    .replace(/^http:\/\//i, 'https://');
}

function expandIndianArtistQuery(query: string): string {
  const trimmed = query.trim();
  if (/anirudh\s+ravichandran/i.test(trimmed)) {
    return trimmed.replace(/anirudh\s+ravichandran/gi, 'Anirudh Ravichander');
  }
  return trimmed;
}

function mapItunesSongRowToTrack(
  row: ItunesSearchRow,
  options: {
    hintIndustry?: FilmIndustry;
    getCachedVideoMatch?: (title: string, artist: string) => Track | null;
  }
): Track | null {
  const rawTitle = String(row.trackName || '').trim();
  const artistName = String(row.artistName || '').trim();
  if (!rawTitle || !artistName) return null;

  const title = cleanYouTubeSongTitle(rawTitle) || rawTitle;
  const durationSeconds = row.trackTimeMillis
    ? Math.round(row.trackTimeMillis / 1000)
    : 210;
  if (durationSeconds < 45 || durationSeconds > 2400) return null;

  const albumTitle = String(row.collectionName || '').trim() || `${title} — Single`;
  const genre = String(row.primaryGenreName || 'Music').trim();
  const coverUrl = upscaleItunesArtwork(row.artworkUrl100 || row.artworkUrl60);
  const industry = classifyTrackIndustry({
    title,
    artistName,
    albumTitle,
    genre,
    hintIndustry: options.hintIndustry,
  });

  const itunesTrackId = row.trackId ? String(row.trackId) : undefined;
  const itunesCollectionId = row.collectionId ? String(row.collectionId) : undefined;
  const artistSlug = slugify(artistName);
  const albumSlug = itunesCollectionId ? `it-${itunesCollectionId}` : slugify(albumTitle);

  // Zero-quota hydration: if we ALREADY cached a verified YouTube video ID for this song,
  // return it ready to play immediately with zero YouTube API calls!
  const cachedMatch = options.getCachedVideoMatch?.(title, artistName) ?? null;
  if (cachedMatch && cachedMatch.youtubeVideoId) {
    return {
      ...cachedMatch,
      title,
      artistName,
      albumTitle,
      albumId: itunesCollectionId ? `it-alb-${itunesCollectionId}` : cachedMatch.albumId,
      coverUrl: coverUrl || cachedMatch.coverUrl,
      durationSeconds: cachedMatch.durationSeconds || durationSeconds,
      industry: industry || cachedMatch.industry,
      itunesTrackId,
      itunesCollectionId,
      needsVideoResolution: false,
    };
  }

  return {
    id: itunesTrackId ? `it-${itunesTrackId}` : `it-${slugify(`${title}-${artistName}`)}`,
    externalId: itunesTrackId ? `itunes:${itunesTrackId}` : undefined,
    source: 'itunes',
    youtubeVideoId: undefined,
    needsVideoResolution: true,
    itunesTrackId,
    itunesCollectionId,
    albumId: `it-alb-${albumSlug}`,
    albumTitle,
    artistId: `yt-art-${artistSlug}`,
    artistName,
    title,
    durationSeconds,
    // Never use iTunes 30-second preview URLs; playback resolves full-length YouTube audio on tap
    audioUrl: '',
    coverUrl,
    genre,
    moods: industry ? ['full-length', industry] : ['full-length'],
    region: industry ? 'India' : 'Global',
    industry: industry || undefined,
    playCount: 15000,
    isTrending: false,
    approvalStatus: 'approved',
    isExternal: true,
    externalSource: 'iTunes Catalog',
    rights: {
      licenseType: 'Official Music Catalog',
      rightsHolder: artistName,
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: row.releaseDate || new Date().toISOString(),
  };
}

/**
 * Queries the iTunes Search API (0 YouTube quota) for songs, artists, and albums.
 * Hydrates any song that already has a permanently cached YouTube video ID.
 */
export async function searchItunesCatalog(
  query: string,
  options: ItunesSearchOptions = {}
): Promise<ItunesCatalogSearchResult> {
  const cleanQuery = expandIndianArtistQuery(String(query || '').trim().slice(0, 90));
  if (!cleanQuery) {
    return { songs: [], artists: [], albums: [] };
  }

  const fetchFn = options.fetchFn ?? fetch;
  const country = options.country || 'in';
  const limit = Math.max(5, Math.min(options.limit ?? 20, 35));

  const fetchEntity = async (entity: 'song' | 'album', entityLimit: number) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const url = new URL('https://itunes.apple.com/search');
      url.searchParams.set('term', cleanQuery);
      url.searchParams.set('country', country);
      url.searchParams.set('media', 'music');
      url.searchParams.set('entity', entity);
      url.searchParams.set('limit', String(entityLimit));

      const resp = await fetchFn(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) return [] as ItunesSearchRow[];
      const json = (await resp.json()) as { results?: ItunesSearchRow[] };
      return Array.isArray(json.results) ? json.results : [];
    } catch {
      return [] as ItunesSearchRow[];
    } finally {
      clearTimeout(timer);
    }
  };

  const [songRows, albumRows] = await Promise.all([
    fetchEntity('song', limit),
    fetchEntity('album', Math.min(10, Math.max(6, Math.ceil(limit / 2)))),
  ]);

  const songs: Track[] = [];
  const seenSongKey = new Set<string>();
  const artistMap = new Map<string, Artist>();
  const albumMap = new Map<string, Album>();

  for (const row of songRows) {
    if (options.filterExcludedRegions) {
      const meta = `${row.trackName || ''} ${row.artistName || ''} ${row.collectionName || ''} ${row.primaryGenreName || ''}`;
      if (isExcludedRegionText(meta)) continue;
    }

    const mapped = mapItunesSongRowToTrack(row, {
      hintIndustry: options.hintIndustry,
      getCachedVideoMatch: options.getCachedVideoMatch,
    });
    if (!mapped) continue;

    const dedupeKey = `${mapped.title.toLowerCase()}::${mapped.artistName.toLowerCase()}`;
    if (seenSongKey.has(dedupeKey)) continue;
    seenSongKey.add(dedupeKey);
    songs.push(mapped);

    if (!artistMap.has(mapped.artistId)) {
      artistMap.set(mapped.artistId, {
        id: mapped.artistId,
        name: mapped.artistName,
        slug: mapped.artistId.replace(/^yt-art-/, ''),
        avatarUrl: mapped.coverUrl,
        bio: `Official releases by ${mapped.artistName} on AURIX.`,
        verified: true,
        region: mapped.region,
        industries: mapped.industry ? [mapped.industry] : undefined,
        genres: [mapped.genre],
        followerCount: 120000,
        monthlyListeners: 450000,
      });
    }

    if (!albumMap.has(mapped.albumId)) {
      albumMap.set(mapped.albumId, {
        id: mapped.albumId,
        artistId: mapped.artistId,
        artistName: mapped.artistName,
        title: mapped.albumTitle,
        coverUrl: mapped.coverUrl,
        releaseYear: Number.parseInt(mapped.createdAt.slice(0, 4), 10) || new Date().getFullYear(),
        releaseType: 'single',
        genre: mapped.genre,
      });
    }
  }

  for (const row of albumRows) {
    const title = String(row.collectionName || '').trim();
    const artistName = String(row.artistName || '').trim();
    if (!title || !artistName) continue;
    if (options.filterExcludedRegions) {
      const meta = `${title} ${artistName} ${row.primaryGenreName || ''}`;
      if (isExcludedRegionText(meta)) continue;
    }

    const artistSlug = slugify(artistName);
    const artistId = `yt-art-${artistSlug}`;
    const collectionId = row.collectionId ? String(row.collectionId) : slugify(title);
    const albumId = `it-alb-${collectionId}`;
    const coverUrl = upscaleItunesArtwork(row.artworkUrl100 || row.artworkUrl60);
    const genre = String(row.primaryGenreName || 'Music').trim();
    const trackCount = Number(row.trackCount || 0);
    const releaseType: Album['releaseType'] =
      trackCount >= 7 ? 'album' : trackCount >= 3 ? 'ep' : 'single';

    albumMap.set(albumId, {
      id: albumId,
      artistId,
      artistName,
      title,
      coverUrl,
      releaseYear:
        Number.parseInt(String(row.releaseDate || '').slice(0, 4), 10) ||
        new Date().getFullYear(),
      releaseType,
      genre,
    });

    if (!artistMap.has(artistId)) {
      artistMap.set(artistId, {
        id: artistId,
        name: artistName,
        slug: artistSlug,
        avatarUrl: coverUrl,
        bio: `Official releases by ${artistName} on AURIX.`,
        verified: true,
        region: 'India',
        genres: [genre],
        followerCount: 150000,
        monthlyListeners: 520000,
      });
    }
  }

  return {
    songs,
    artists: Array.from(artistMap.values()),
    albums: Array.from(albumMap.values()),
  };
}

/**
 * Fetches an artist's top songs from iTunes Search API (0 YouTube quota).
 */
export async function fetchItunesArtistTracks(
  artistName: string,
  options: Omit<ItunesSearchOptions, 'limit'> & { limit?: number } = {}
): Promise<Track[]> {
  const result = await searchItunesCatalog(artistName, {
    ...options,
    limit: options.limit ?? 20,
  });
  const normArtist = artistName.trim().toLowerCase();
  const matched = result.songs.filter(
    (s) =>
      s.artistName.toLowerCase().includes(normArtist) ||
      normArtist.includes(s.artistName.toLowerCase())
  );
  return matched.length >= 4 ? matched : result.songs;
}

/**
 * Fetches an album's tracks via iTunes Lookup API (when collectionId is known) or Search API.
 * Zero YouTube API quota used.
 */
export async function fetchItunesAlbumTracks(params: {
  collectionId?: string;
  albumTitle?: string;
  artistName?: string;
  getCachedVideoMatch?: (title: string, artist: string) => Track | null;
  fetchFn?: typeof fetch;
}): Promise<Track[]> {
  const fetchFn = params.fetchFn ?? fetch;

  if (params.collectionId && /^\d+$/.test(params.collectionId)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const url = new URL('https://itunes.apple.com/lookup');
      url.searchParams.set('id', params.collectionId);
      url.searchParams.set('entity', 'song');
      url.searchParams.set('country', 'in');
      const resp = await fetchFn(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (resp.ok) {
        const json = (await resp.json()) as { results?: ItunesSearchRow[] };
        const tracks = (json.results ?? [])
          .filter((r) => r.wrapperType === 'track' && r.kind === 'song')
          .map((r) =>
            mapItunesSongRowToTrack(r, {
              getCachedVideoMatch: params.getCachedVideoMatch,
            })
          )
          .filter((t): t is Track => Boolean(t));
        if (tracks.length > 0) return tracks;
      }
    } catch {
      // Fallback to search below
    } finally {
      clearTimeout(timer);
    }
  }

  const query = `${params.albumTitle || ''} ${params.artistName || ''}`.trim();
  if (!query) return [];
  const searchRes = await searchItunesCatalog(query, {
    limit: 16,
    getCachedVideoMatch: params.getCachedVideoMatch,
    fetchFn,
  });
  return searchRes.songs;
}

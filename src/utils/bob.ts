import type { Track } from '../types/aurix.ts';
import {
  cleanYouTubeSongTitle,
  extractRealArtistName,
  isGenericOrLabelName,
  normalizeMatchText,
} from './industryTrending.ts';
import {
  extractReleaseYear,
  isBgmOrScoreTrack,
  isNonTeluguDubText,
  isNonTeluguLanguageGenre,
  isScoreOnlyAlbumTitle,
  stripSongSubtitleNoise,
  type ItunesAlbumSearchItem,
  type ItunesLookupSongItem,
  type RebelwoodMovieGroup,
  type RebelwoodSortMode,
  type RebelwoodViewMode,
} from './rebelwood.ts';

export type BobSortMode = RebelwoodSortMode;
export type BobViewMode = RebelwoodViewMode;
export interface BobMovieGroup extends RebelwoodMovieGroup {
  composer?: string;
}

export interface MaheshBabuSeedFilm {
  canonicalTitle: string;
  year: number;
  aliases: readonly string[];
  composers: readonly string[];
  searchTerms: readonly string[];
}

export const MAHESH_BABU_SEED_FILMS: readonly MaheshBabuSeedFilm[] = [
  {
    canonicalTitle: 'Guntur Kaaram',
    year: 2024,
    aliases: ['Guntur Kaaram', 'Guntur Karam'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Guntur Kaaram Thaman', 'Guntur Kaaram Telugu'],
  },
  {
    canonicalTitle: 'Sarkaru Vaari Paata',
    year: 2022,
    aliases: ['Sarkaru Vaari Paata', 'Sarkaru Vari Pata'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Sarkaru Vaari Paata Thaman', 'Sarkaru Vaari Paata Telugu'],
  },
  {
    canonicalTitle: 'Sarileru Neekevvaru',
    year: 2020,
    aliases: ['Sarileru Neekevvaru', 'Sarileru Nekevvaru'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Sarileru Neekevvaru Devi Sri Prasad', 'Sarileru Neekevvaru Telugu'],
  },
  {
    canonicalTitle: 'Maharshi',
    year: 2019,
    aliases: ['Maharshi'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Maharshi Devi Sri Prasad', 'Maharshi Mahesh Babu Telugu'],
  },
  {
    canonicalTitle: 'Bharat Ane Nenu',
    year: 2018,
    aliases: ['Bharat Ane Nenu', 'Bharath Ane Nenu'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Bharat Ane Nenu Devi Sri Prasad', 'Bharat Ane Nenu Telugu'],
  },
  {
    canonicalTitle: 'Spyder',
    year: 2017,
    aliases: ['Spyder'],
    composers: ['Harris Jayaraj'],
    searchTerms: ['Spyder Harris Jayaraj Telugu', 'Spyder Telugu Mahesh Babu'],
  },
  {
    canonicalTitle: 'Brahmotsavam',
    year: 2016,
    aliases: ['Brahmotsavam'],
    composers: ['Mickey J. Meyer', 'Mickey J Meyer'],
    searchTerms: ['Brahmotsavam Mickey J. Meyer', 'Brahmotsavam Telugu'],
  },
  {
    canonicalTitle: 'Srimanthudu',
    year: 2015,
    aliases: ['Srimanthudu'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Srimanthudu Devi Sri Prasad', 'Srimanthudu Telugu'],
  },
  {
    canonicalTitle: 'Aagadu',
    year: 2014,
    aliases: ['Aagadu'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Aagadu Thaman', 'Aagadu Telugu'],
  },
  {
    canonicalTitle: '1: Nenokkadine',
    year: 2014,
    aliases: [
      '1: Nenokkadine',
      '1 - Nenokkadine',
      '1 Nenokkadine',
      'One Nenokkadine',
      'Nenokkadine',
    ],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['1 Nenokkadine Devi Sri Prasad', 'Nenokkadine Telugu'],
  },
  {
    canonicalTitle: 'Seethamma Vakitlo Sirimalle Chettu',
    year: 2013,
    aliases: ['Seethamma Vakitlo Sirimalle Chettu', 'SVSC'],
    composers: ['Mickey J. Meyer', 'Mickey J Meyer', 'Mani Sharma'],
    searchTerms: [
      'Seethamma Vakitlo Sirimalle Chettu',
      'Seethamma Vakitlo Sirimalle Chettu Telugu',
    ],
  },
  {
    canonicalTitle: 'Businessman',
    year: 2012,
    aliases: ['Businessman', 'Business Man'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Businessman Thaman Telugu', 'Businessman Mahesh Babu'],
  },
  {
    canonicalTitle: 'Dookudu',
    year: 2011,
    aliases: ['Dookudu'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Dookudu Thaman', 'Dookudu Telugu'],
  },
  {
    canonicalTitle: 'Khaleja',
    year: 2010,
    aliases: ['Khaleja', 'Mahesh Khaleja'],
    composers: ['Mani Sharma'],
    searchTerms: ['Khaleja Mani Sharma', 'Khaleja Telugu'],
  },
  {
    canonicalTitle: 'Athidhi',
    year: 2007,
    aliases: ['Athidhi', 'Atidhi'],
    composers: ['Mani Sharma'],
    searchTerms: ['Athidhi Mani Sharma', 'Athidhi Telugu'],
  },
  {
    canonicalTitle: 'Sainikudu',
    year: 2006,
    aliases: ['Sainikudu'],
    composers: ['Harris Jayaraj'],
    searchTerms: ['Sainikudu Harris Jayaraj', 'Sainikudu Telugu'],
  },
  {
    canonicalTitle: 'Pokiri',
    year: 2006,
    aliases: ['Pokiri'],
    composers: ['Mani Sharma'],
    searchTerms: ['Pokiri Mani Sharma', 'Pokiri Mahesh Babu Telugu'],
  },
  {
    canonicalTitle: 'Athadu',
    year: 2005,
    aliases: ['Athadu'],
    composers: ['Mani Sharma'],
    searchTerms: ['Athadu Mani Sharma', 'Athadu Telugu'],
  },
  {
    canonicalTitle: 'Arjun',
    year: 2004,
    aliases: ['Arjun'],
    composers: ['Mani Sharma'],
    searchTerms: ['Arjun Mani Sharma Telugu', 'Arjun Mahesh Babu'],
  },
  {
    canonicalTitle: 'Nijam',
    year: 2003,
    aliases: ['Nijam'],
    composers: ['R. P. Patnaik', 'R.P. Patnaik', 'RP Patnaik'],
    searchTerms: ['Nijam R. P. Patnaik Telugu', 'Nijam Mahesh Babu'],
  },
  {
    canonicalTitle: 'Okkadu',
    year: 2003,
    aliases: ['Okkadu'],
    composers: ['Mani Sharma'],
    searchTerms: ['Okkadu Mani Sharma', 'Okkadu Telugu'],
  },
  {
    canonicalTitle: 'Takkari Donga',
    year: 2002,
    aliases: ['Takkari Donga'],
    composers: ['Mani Sharma'],
    searchTerms: ['Takkari Donga Mani Sharma', 'Takkari Donga Telugu'],
  },
  {
    canonicalTitle: 'Murari',
    year: 2001,
    aliases: ['Murari'],
    composers: ['Mani Sharma'],
    searchTerms: ['Murari Mani Sharma Telugu', 'Murari Mahesh Babu'],
  },
  {
    canonicalTitle: 'Yuvaraju',
    year: 2000,
    aliases: ['Yuvaraju'],
    composers: ['Ramana Gogula'],
    searchTerms: ['Yuvaraju Ramana Gogula Telugu', 'Yuvaraju Mahesh Babu'],
  },
  {
    canonicalTitle: 'Raja Kumarudu',
    year: 1999,
    aliases: ['Raja Kumarudu', 'Rajakumarudu'],
    composers: ['Mani Sharma'],
    searchTerms: ['Raja Kumarudu Mani Sharma', 'Raja Kumarudu Telugu'],
  },
];

const BOB_EXCLUDED_DERIVATIVE_REGEX =
  /(?:\bkaraoke\b|\btribute\b|\bcover\s*(?:song|version|by)?\b|\bremix\b|\bmashup\b|\blofi\b|\blo-fi\b|\bslowed\s*(?:&|and|\+)?\s*reverb\b|\bsped\s*up\b|\b8d\s*audio\b|\btrailer\b|\bteaser\b|\bpromo\b|\bglimpse\b|\bringtone\b|\bwhatsapp\s*status\b|\breels?\b|\bdj\s*(?:mix|remix)\b|\bjukebox\b|\bdialogue\b|\bspoken\b|\bin\s*the\s*style\s*of\b|\bmade\s*famous\s*by\b)/i;

const BOB_COMPILATION_REGEX =
  /(?:\b(?:super\s*hits?|best\s+of|all[\s-]*time\s*hits?|musical\s+hits?|collections?|evergreen|jukebox|non[\s-]*stop|back\s+to\s+back|birthday\s+special|mega\s+hits?|golden\s+hits?|superstar\s+mahesh|prince\s+mahesh|mahesh\s+babu['’]s|mahesh\s+babu\s+(?:hits|special|classics|favorites|favourites|melodies|songs))\b|^mahesh\s+babu$)/i;

// Unrelated artists/actors whose tracks collide with short Mahesh Babu titles like "Arjun", "Spyder", "Businessman", "Maharshi", "Pokiri"
const NON_MAHESH_BABU_COLLISION_ARTISTS = [
  'vijay antony',
  'vijay sethupathi',
  'allu arjun',
  'prabhas',
  'ram charan',
  'jr ntr',
  'pawan kalyan',
  'nani',
  'dhanush',
  'karthi',
  'ajay-atul',
  'a. r. rahman',
  'ar rahman',
  'anu malik',
  'pritam',
  'vishal-shekhar',
  'himesh reshammiya',
  'yuvan shankar raja',
  'gv prakash',
  'g. v. prakash',
  'anirudh',
  's. thaman tam',
];

function normalizeBobFilmBaseName(raw: string): string {
  return normalizeMatchText(
    String(raw || '')
      .replace(/[\(\[]\s*original\s+motion\s+picture\s+(?:soundtrack|score)\s*[\)\]]/gi, ' ')
      .replace(/[\(\[]\s*original\s+backgro[u]?nd\s+score\s*[\)\]]/gi, ' ')
      .replace(/[\(\[]\s*from\s+["'“][^"'”]+["'”]\s*[\)\]]/gi, ' ')
      .replace(/[\(\[]\s*(?:telugu|hindi|tamil|kannada|malayalam|ost)\s*[\)\]]/gi, ' ')
      .replace(/(?:\s*[-–—]\s*(?:single|ep|telugu|hindi|tamil|kannada|malayalam|ost))+\s*$/gi, ' ')
  );
}

function composerMatches(artistName: string, composers: readonly string[]): boolean {
  const normArtist = ` ${normalizeMatchText(artistName)} `;
  if (!normArtist.trim()) return false;
  for (const c of composers) {
    const normComp = normalizeMatchText(c);
    if (!normComp) continue;
    if (normArtist.includes(` ${normComp} `)) return true;
    const compactA = normArtist.replace(/\s+/g, '');
    const compactC = normComp.replace(/\s+/g, '');
    if (compactC.length >= 5 && compactA.includes(compactC)) return true;
  }
  return false;
}

export function isExcludedBobDerivative(text?: string | null): boolean {
  const val = String(text || '');
  if (!val.trim()) return false;
  return BOB_EXCLUDED_DERIVATIVE_REGEX.test(val);
}

export function isBobCompilationTitle(text?: string | null): boolean {
  const val = String(text || '').trim();
  if (!val) return false;
  return BOB_COMPILATION_REGEX.test(val);
}

export function formatBobSongTitle(rawTrackTitle: string, movieTitle: string): string {
  const cleanSong = stripSongSubtitleNoise(cleanYouTubeSongTitle(rawTrackTitle));
  const cleanMovie = String(movieTitle || '').trim();
  if (!cleanMovie) return cleanSong;
  return `${cleanSong} (From "${cleanMovie}")`;
}

/**
 * Scores an iTunes album candidate against a Mahesh Babu Telugu seed film.
 * Strictly rejects Hindi/Tamil/Kannada/Malayalam dubs, unrelated artists/actors, and compilations.
 */
export function scoreAlbumForMaheshBabuFilm(
  album: ItunesAlbumSearchItem,
  film: MaheshBabuSeedFilm
): number {
  const coll = String(album.collectionName || '').trim();
  const artist = String(album.artistName || '').trim();
  const genre = String(album.primaryGenreName || '').trim();
  if (!coll || !album.collectionId) return -1;

  const combined = `${coll} ${artist} ${genre}`;
  if (isNonTeluguDubText(coll) || isNonTeluguDubText(artist)) return -1;
  if (isNonTeluguLanguageGenre(genre)) return -1;
  if (isExcludedBobDerivative(combined)) return -1;

  const normArtist = normalizeMatchText(artist);
  if (NON_MAHESH_BABU_COLLISION_ARTISTS.some((bad) => normArtist.includes(bad))) {
    return -1;
  }

  const normCollBase = normalizeBobFilmBaseName(coll);
  const normCanonical = normalizeMatchText(film.canonicalTitle);
  const aliasNorms = [normCanonical, ...film.aliases.map((a) => normalizeMatchText(a))].filter(Boolean);

  const exactMatch = aliasNorms.some((alias) => normCollBase === alias);
  const startsOrContainsMatch =
    exactMatch ||
    aliasNorms.some((alias) => {
      if (alias.length <= 4) return normCollBase === alias || normCollBase.startsWith(`${alias} `);
      return normCollBase.startsWith(`${alias} `) || normCollBase.includes(alias);
    });
  if (!startsOrContainsMatch) return -1;

  const albumYear = extractReleaseYear(album.releaseDate, film.year);
  const yearDiff = albumYear > 0 ? Math.abs(albumYear - film.year) : 0;
  const hasComposer = composerMatches(artist, film.composers);
  const hasTeluguTag = /\btelugu\b|\btollywood\b/i.test(`${coll} ${genre}`);
  const mentionsMahesh = /\bmahesh\s+babu\b|\bssmb\b/i.test(`${coll} ${artist}`);

  const isAmbiguousShortTitle = normCanonical.split(' ').length <= 1;
  if (isAmbiguousShortTitle && !hasComposer && !hasTeluguTag && !mentionsMahesh) {
    return -1;
  }
  if (yearDiff > 4 && !hasComposer && !mentionsMahesh) {
    return -1;
  }

  let score = 0;
  if (exactMatch) score += 80;
  else score += 45;

  if (hasComposer) score += 75;
  if (hasTeluguTag) score += 40;
  if (mentionsMahesh) score += 35;
  if (/\boriginal\s+motion\s+picture\s+soundtrack\b/i.test(coll)) score += 25;
  if ((album.trackCount ?? 0) >= 3) score += 15;
  if ((album.trackCount ?? 0) === 1 && !hasComposer && !hasTeluguTag) score -= 25;
  if (yearDiff === 0) score += 25;
  else if (yearDiff <= 1) score += 15;
  else if (yearDiff > 2) score -= yearDiff * 8;

  if (isScoreOnlyAlbumTitle(coll)) {
    score -= 95;
  }
  if (BOB_COMPILATION_REGEX.test(coll) && !aliasNorms.some((a) => a.includes('mahesh babu'))) {
    score -= 120;
  }

  return score;
}

export function selectBestAlbumForMaheshBabuFilm(
  albums: readonly ItunesAlbumSearchItem[],
  film: MaheshBabuSeedFilm
): ItunesAlbumSearchItem | null {
  let best: ItunesAlbumSearchItem | null = null;
  let bestScore = -1;
  for (const album of albums) {
    const sc = scoreAlbumForMaheshBabuFilm(album, film);
    if (sc > bestScore) {
      bestScore = sc;
      best = album;
    }
  }
  return bestScore >= 60 ? best : null;
}

/**
 * Evaluates albums returned by a general "Mahesh Babu" iTunes search to pick up newer
 * Telugu Mahesh Babu film soundtracks automatically while rejecting dubs & compilations.
 */
export function isDiscoverableMaheshBabuTeluguAlbum(
  album: ItunesAlbumSearchItem,
  knownMovieNorms: ReadonlySet<string>
): { accepted: boolean; canonicalTitle: string; year: number } {
  const coll = String(album.collectionName || '').trim();
  const artist = String(album.artistName || '').trim();
  const genre = String(album.primaryGenreName || '').trim();
  if (!coll || !album.collectionId) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  const combined = `${coll} ${artist} ${genre}`;
  if (isNonTeluguDubText(coll) || isNonTeluguDubText(artist)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (isNonTeluguLanguageGenre(genre)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (isExcludedBobDerivative(combined)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (isScoreOnlyAlbumTitle(coll) || BOB_COMPILATION_REGEX.test(coll)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (NON_MAHESH_BABU_COLLISION_ARTISTS.some((bad) => normalizeMatchText(artist).includes(bad))) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  const hasMahesh = /\bmahesh\s+babu\b|\bssmb\b/i.test(`${coll} ${artist}`);
  const hasTeluguOrOmp =
    /\btelugu\b|\btollywood\b|\boriginal\s+motion\s+picture\s+soundtrack\b/i.test(
      `${coll} ${genre}`
    );
  if (!hasMahesh || !hasTeluguOrOmp) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  const year = extractReleaseYear(album.releaseDate, 0);
  if (year > 0 && year < 1999) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  const fromMovieMatch = coll.match(/from\s+["'“]([^"'”]+)["'”]/i);
  const rawFilmTitle = (
    fromMovieMatch
      ? fromMovieMatch[1].trim()
      : coll
          .replace(/[\(\[]\s*original\s+motion\s+picture\s+(?:soundtrack|score)\s*[\)\]]/gi, '')
          .replace(/[\(\[]\s*(?:telugu|ost)\s*[\)\]]/gi, '')
          .replace(/[\(\[]\s*from\s+["'“][^"'”]+["'”]\s*[\)\]]/gi, '')
          .replace(/(?:\s*[-–—]\s*(?:single|ep|telugu|ost))+\s*$/gi, '')
  ).trim();

  const filmNorm = normalizeBobFilmBaseName(rawFilmTitle);
  const filmCompact = filmNorm.replace(/\s+/g, '');
  const matchesKnown =
    !filmNorm ||
    filmNorm === 'mahesh babu' ||
    knownMovieNorms.has(filmNorm) ||
    Array.from(knownMovieNorms).some(
      (k) => k === filmNorm || k.replace(/\s+/g, '') === filmCompact || filmNorm.startsWith(`${k} `)
    );
  if (matchesKnown) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  return {
    accepted: true,
    canonicalTitle: rawFilmTitle || coll,
    year: year || new Date().getUTCFullYear(),
  };
}

export function normalizeBobTrackFromLookup(params: {
  item: ItunesLookupSongItem;
  movieTitle: string;
  movieYear: number;
  fallbackComposers: readonly string[];
  albumArtUrl?: string;
  itunesRank: number;
  cachedMatch?: Track | null;
  isComposerOnlyScoreCue?: boolean;
}): Track | null {
  const {
    item,
    movieTitle,
    movieYear,
    fallbackComposers,
    albumArtUrl,
    itunesRank,
    cachedMatch,
    isComposerOnlyScoreCue,
  } = params;
  if (item.wrapperType && item.wrapperType !== 'track') return null;
  if (item.kind && item.kind !== 'song') return null;

  const rawTrackName = String(item.trackName || '').trim();
  if (!rawTrackName) return null;

  const durationSec = item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 210;
  if (!Number.isFinite(durationSec) || durationSec < 45 || durationSec > 900) return null;

  if (
    isNonTeluguDubText(rawTrackName) ||
    isNonTeluguDubText(item.collectionName) ||
    isExcludedBobDerivative(`${rawTrackName} ${item.collectionName || ''}`)
  ) {
    return null;
  }

  const isBgm = Boolean(isComposerOnlyScoreCue) || isBgmOrScoreTrack(rawTrackName, item.collectionName);
  if (!isBgm && durationSec < 75) return null;

  const cleanTitle = formatBobSongTitle(rawTrackName, movieTitle);
  const primaryComposer = fallbackComposers[0] || 'Mani Sharma';
  const rawArtist = String(item.artistName || '').trim();
  const realArtist = extractRealArtistName({
    itunesArtist: isGenericOrLabelName(rawArtist) ? undefined : rawArtist,
    rawTitle: rawTrackName,
    fallbackArtist: primaryComposer,
  });
  const artistName =
    realArtist && !isGenericOrLabelName(realArtist) ? realArtist : primaryComposer;

  const artRaw = item.artworkUrl100 || albumArtUrl || '';
  const coverUrl = artRaw
    ? artRaw.replace(/\/\d+x\d+bb\./, '/600x600bb.').replace(/^http:\/\//i, 'https://')
    : '';
  if (!coverUrl) return null;

  const movieSlug =
    normalizeMatchText(movieTitle).replace(/\s+/g, '-').slice(0, 32) || 'movie';
  const songSlug =
    normalizeMatchText(stripSongSubtitleNoise(rawTrackName)).replace(/\s+/g, '-').slice(0, 36) ||
    'song';
  const stableItunesId = item.trackId ? String(item.trackId) : `${movieSlug}-${songSlug}`;
  const artistSlug = normalizeMatchText(artistName).replace(/\s+/g, '-').slice(0, 36) || 'artist';

  const hasValidCachedVideo =
    cachedMatch?.youtubeVideoId &&
    /^[a-zA-Z0-9_-]{6,20}$/.test(cachedMatch.youtubeVideoId.trim());

  const popularityEstimate = Math.max(12_000, (40 - Math.min(35, itunesRank)) * 2_500);
  const playCount = cachedMatch?.playCount
    ? Math.max(cachedMatch.playCount, popularityEstimate)
    : popularityEstimate;

  const resolvedYear =
    movieYear >= 1995 ? movieYear : extractReleaseYear(item.releaseDate, 0);

  return {
    id: hasValidCachedVideo ? cachedMatch!.id : `it-mb-${stableItunesId}`,
    externalId: hasValidCachedVideo ? cachedMatch!.externalId : `itunes:bob:${stableItunesId}`,
    source: hasValidCachedVideo ? 'youtube' : 'itunes',
    youtubeVideoId: hasValidCachedVideo ? cachedMatch!.youtubeVideoId : undefined,
    needsVideoResolution: !hasValidCachedVideo,
    itunesTrackId: item.trackId ? String(item.trackId) : undefined,
    itunesCollectionId: item.collectionId ? String(item.collectionId) : undefined,
    audioMatchTier: hasValidCachedVideo ? cachedMatch!.audioMatchTier : undefined,
    isAudioFallback: hasValidCachedVideo ? cachedMatch!.isAudioFallback : undefined,
    albumId: item.collectionId ? `it-alb-${item.collectionId}` : `it-alb-${movieSlug}`,
    albumTitle: item.collectionName || movieTitle,
    artistId: `yt-art-${artistSlug}`,
    artistName,
    composer: primaryComposer,
    title: cleanTitle,
    durationSeconds: durationSec,
    audioUrl: hasValidCachedVideo
      ? `https://www.youtube.com/watch?v=${cachedMatch!.youtubeVideoId}`
      : '',
    coverUrl,
    genre: 'Tollywood',
    moods: ['bob', 'mahesh-babu', 'tollywood', ...(isBgm ? ['bgm'] : [])],
    region: 'India',
    industry: 'tollywood',
    movieTitle,
    movieYear: resolvedYear,
    isBgm,
    itunesRank,
    playCount,
    isTrending: true,
    approvalStatus: 'approved',
    isExternal: true,
    externalSource: hasValidCachedVideo
      ? cachedMatch!.externalSource || 'YouTube Official Embed'
      : 'iTunes Catalog',
    rights: {
      licenseType: 'Official Music Catalog',
      rightsHolder: artistName,
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt:
      item.releaseDate ||
      (resolvedYear > 0 ? `${resolvedYear}-01-01T00:00:00.000Z` : new Date().toISOString()),
  };
}

export function dedupeBobTracks(tracks: readonly Track[]): Track[] {
  const bestByKey = new Map<string, Track>();
  for (const track of tracks) {
    const movieKey = normalizeMatchText(track.movieTitle || track.albumTitle || '');
    const coreSong = normalizeMatchText(stripSongSubtitleNoise(track.title));
    if (!coreSong) continue;
    const dedupeKey = `${movieKey}::${coreSong}`;
    const existing = bestByKey.get(dedupeKey);
    if (!existing) {
      bestByKey.set(dedupeKey, track);
      continue;
    }
    const existingScore =
      (existing.isBgm ? 0 : 100) +
      (existing.youtubeVideoId ? 25 : 0) +
      Math.min(50, existing.playCount / 5000);
    const candidateScore =
      (track.isBgm ? 0 : 100) +
      (track.youtubeVideoId ? 25 : 0) +
      Math.min(50, track.playCount / 5000);
    if (candidateScore > existingScore) {
      bestByKey.set(dedupeKey, track);
    }
  }
  return Array.from(bestByKey.values());
}

export function inferBobMovieTitle(
  track: Pick<Track, 'movieTitle' | 'title' | 'albumTitle'>
): string {
  if (track.movieTitle?.trim()) return track.movieTitle.trim();
  const m = track.title.match(/\(\s*From\s+["'“]([^"'”]+)["'”]\s*\)/i);
  if (m && m[1].trim()) return m[1].trim();
  return (
    String(track.albumTitle || 'Mahesh Babu Soundtrack')
      .replace(/\(\s*original\s+motion\s+picture\s+(?:soundtrack|score)\s*\)/gi, '')
      .replace(/\(\s*telugu\s*\)/gi, '')
      .trim() || 'Mahesh Babu Soundtrack'
  );
}

export function inferBobMovieYear(track: Pick<Track, 'movieYear' | 'createdAt'>): number {
  if (typeof track.movieYear === 'number' && track.movieYear >= 1995) {
    return track.movieYear;
  }
  return extractReleaseYear(track.createdAt, 0);
}

export function sortBobTracks(
  tracks: readonly Track[],
  sortBy: BobSortMode = 'latest'
): Track[] {
  const list = [...tracks];
  if (sortBy === 'popular') {
    return list.sort((a, b) => {
      const aRankScore =
        typeof a.itunesRank === 'number' && a.itunesRank > 0
          ? Math.max(0, 60 - a.itunesRank) * 2000
          : 0;
      const bRankScore =
        typeof b.itunesRank === 'number' && b.itunesRank > 0
          ? Math.max(0, 60 - b.itunesRank) * 2000
          : 0;
      const aScore = (a.playCount || 0) + aRankScore + (a.isBgm ? -15000 : 0);
      const bScore = (b.playCount || 0) + bRankScore + (b.isBgm ? -15000 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return inferBobMovieYear(b) - inferBobMovieYear(a);
    });
  }

  return list.sort((a, b) => {
    const yearDiff = inferBobMovieYear(b) - inferBobMovieYear(a);
    if (yearDiff !== 0) return yearDiff;
    const movieCmp = inferBobMovieTitle(a).localeCompare(inferBobMovieTitle(b));
    if (movieCmp !== 0) return movieCmp;
    const aRank = a.itunesRank ?? 999;
    const bRank = b.itunesRank ?? 999;
    if (aRank !== bRank) return aRank - bRank;
    return (b.playCount || 0) - (a.playCount || 0);
  });
}

export function groupBobByMovie(
  tracks: readonly Track[],
  sortBy: BobSortMode = 'latest'
): BobMovieGroup[] {
  const groups = new Map<string, BobMovieGroup>();

  for (const track of tracks) {
    const movieTitle = inferBobMovieTitle(track);
    const movieYear = inferBobMovieYear(track);
    const key = normalizeMatchText(movieTitle);
    const existing = groups.get(key);
    if (existing) {
      existing.tracks.push(track);
      existing.totalPlayCount += track.playCount || 0;
      if (movieYear > existing.movieYear) existing.movieYear = movieYear;
      if (!existing.posterUrl && track.coverUrl) existing.posterUrl = track.coverUrl;
      if (!existing.composer && track.composer) existing.composer = track.composer;
    } else {
      groups.set(key, {
        movieTitle,
        movieYear,
        posterUrl: track.coverUrl || '',
        composer: track.composer,
        tracks: [track],
        totalPlayCount: track.playCount || 0,
      });
    }
  }

  const out = Array.from(groups.values()).map((g) => ({
    ...g,
    tracks: sortBobTracks(g.tracks, sortBy === 'popular' ? 'popular' : 'latest'),
  }));

  if (sortBy === 'popular') {
    return out.sort(
      (a, b) =>
        b.totalPlayCount - a.totalPlayCount ||
        b.movieYear - a.movieYear ||
        a.movieTitle.localeCompare(b.movieTitle)
    );
  }

  return out.sort(
    (a, b) => b.movieYear - a.movieYear || a.movieTitle.localeCompare(b.movieTitle)
  );
}

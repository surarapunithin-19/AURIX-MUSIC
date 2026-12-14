import type { Track } from '../types/aurix.ts';
import {
  cleanYouTubeSongTitle,
  extractRealArtistName,
  isGenericOrLabelName,
  normalizeMatchText,
} from './industryTrending.ts';

export type RebelwoodSortMode = 'latest' | 'popular';
export type RebelwoodViewMode = 'list' | 'by-movie';

export interface PrabhasSeedFilm {
  canonicalTitle: string;
  year: number;
  aliases: readonly string[];
  composers: readonly string[];
  searchTerms: readonly string[];
  allowRecentPanIndiaMatch?: boolean;
}

export const PRABHAS_SEED_FILMS: readonly PrabhasSeedFilm[] = [
  {
    canonicalTitle: 'Varsham',
    year: 2004,
    aliases: ['Varsham', 'Varsham (Original Motion Picture Soundtrack)'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Varsham Devi Sri Prasad', 'Varsham Telugu'],
  },
  {
    canonicalTitle: 'Chatrapathi',
    year: 2005,
    aliases: ['Chatrapathi', 'Chatrapati', 'Chhatrapati'],
    composers: ['M. M. Keeravani', 'M.M. Keeravaani', 'Keeravani', 'Keeravaani'],
    searchTerms: ['Chatrapathi Keeravani', 'Chatrapathi Telugu'],
  },
  {
    canonicalTitle: 'Pournami',
    year: 2006,
    aliases: ['Pournami'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Pournami Devi Sri Prasad', 'Pournami Telugu'],
  },
  {
    canonicalTitle: 'Yogi',
    year: 2007,
    aliases: ['Yogi', 'Yogi (Original Motion Picture Soundtrack)'],
    composers: ['Ramana Gogula'],
    searchTerms: ['Yogi Ramana Gogula', 'Yogi Prabhas Telugu'],
  },
  {
    canonicalTitle: 'Munna',
    year: 2007,
    aliases: ['Munna', 'Munna (Original Motion Picture Soundtrack)'],
    composers: ['Harris Jayaraj'],
    searchTerms: ['Munna Harris Jayaraj', 'Munna Telugu'],
  },
  {
    canonicalTitle: 'Bujjigadu',
    year: 2008,
    aliases: ['Bujjigadu', 'Bujjigadu Made in Chennai', 'Bujjigadu: Made in Chennai'],
    composers: ['Sandeep Chowta'],
    searchTerms: ['Bujjigadu Sandeep Chowta', 'Bujjigadu Telugu'],
  },
  {
    canonicalTitle: 'Billa',
    year: 2009,
    aliases: ['Billa', 'Billa (Telugu)'],
    composers: ['Mani Sharma'],
    searchTerms: ['Billa Mani Sharma', 'Billa Prabhas Telugu'],
  },
  {
    canonicalTitle: 'Darling',
    year: 2010,
    aliases: ['Darling', 'Darling (Original Motion Picture Soundtrack)'],
    composers: ['G. V. Prakash Kumar', 'GV Prakash', 'G.V. Prakash Kumar'],
    searchTerms: ['Darling GV Prakash Telugu', 'Darling Prabhas'],
  },
  {
    canonicalTitle: 'Mr. Perfect',
    year: 2011,
    aliases: ['Mr. Perfect', 'Mr Perfect'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Mr. Perfect Devi Sri Prasad', 'Mr Perfect Telugu'],
  },
  {
    canonicalTitle: 'Rebel',
    year: 2012,
    aliases: ['Rebel', 'Rebel (Original Motion Picture Soundtrack)'],
    composers: ['Raghava Lawrence', 'Lawrence'],
    searchTerms: ['Rebel Raghava Lawrence', 'Rebel Prabhas Telugu'],
  },
  {
    canonicalTitle: 'Mirchi',
    year: 2013,
    aliases: ['Mirchi', 'Mirchi (Original Motion Picture Soundtrack)'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Mirchi Devi Sri Prasad', 'Mirchi Telugu'],
  },
  {
    canonicalTitle: 'Baahubali: The Beginning',
    year: 2015,
    aliases: [
      'Baahubali: The Beginning',
      'Baahubali - The Beginning',
      'Bahubali: The Beginning',
      'Bahubali - The Beginning',
      'Baahubali',
      'Bahubali',
    ],
    composers: ['M. M. Keeravani', 'M.M. Keeravaani', 'Keeravani', 'Keeravaani'],
    searchTerms: ['Baahubali The Beginning Telugu', 'Bahubali The Beginning Keeravani'],
  },
  {
    canonicalTitle: 'Baahubali 2: The Conclusion',
    year: 2017,
    aliases: [
      'Baahubali 2: The Conclusion',
      'Baahubali 2 - The Conclusion',
      'Bahubali 2: The Conclusion',
      'Bahubali 2 - The Conclusion',
      'Baahubali 2',
      'Bahubali 2',
    ],
    composers: ['M. M. Keeravani', 'M.M. Keeravaani', 'Keeravani', 'Keeravaani'],
    searchTerms: ['Baahubali 2 The Conclusion Telugu', 'Baahubali 2 Keeravani'],
  },
  {
    canonicalTitle: 'Saaho',
    year: 2019,
    aliases: ['Saaho', 'Saaho (Telugu)'],
    composers: [
      'Tanishk Bagchi',
      'Guru Randhawa',
      'Ghibran',
      'Shankar Ehsaan Loy',
      'Shankar-Ehsaan-Loy',
      'Badshah',
    ],
    searchTerms: ['Saaho Telugu', 'Saaho Prabhas Telugu'],
    allowRecentPanIndiaMatch: true,
  },
  {
    canonicalTitle: 'Radhe Shyam',
    year: 2022,
    aliases: ['Radhe Shyam', 'Radhe Shyam (Telugu)'],
    composers: ['Justin Prabhakaran', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman S'],
    searchTerms: ['Radhe Shyam Justin Prabhakaran', 'Radhe Shyam Telugu'],
    allowRecentPanIndiaMatch: true,
  },
  {
    canonicalTitle: 'Adipurush',
    year: 2023,
    aliases: ['Adipurush', 'Adipurush (Telugu)'],
    composers: ['Ajay-Atul', 'Ajay Atul', 'Sachet-Parampara', 'Sachet Tandon'],
    searchTerms: ['Adipurush Telugu', 'Adipurush Ajay Atul Telugu'],
    allowRecentPanIndiaMatch: true,
  },
  {
    canonicalTitle: 'Salaar: Part 1',
    year: 2023,
    aliases: [
      'Salaar: Part 1',
      'Salaar Part 1 Ceasefire',
      'Salaar: Part 1 - Ceasefire',
      'Salaar: Part 1 – Ceasefire',
      'Salaar Cease Fire',
      'Salaar Ceasefire',
      'Salaar: Cease Fire',
      'Salaar',
    ],
    composers: ['Ravi Basrur'],
    searchTerms: ['Salaar Telugu', 'Salaar Cease Fire Telugu', 'Salaar Part 1 Ceasefire Telugu'],
    allowRecentPanIndiaMatch: true,
  },
  {
    canonicalTitle: 'Kalki 2898 AD',
    year: 2024,
    aliases: ['Kalki 2898 AD', 'Kalki 2898 A.D.', 'Kalki'],
    composers: ['Santhosh Narayanan'],
    searchTerms: ['Kalki 2898 AD Telugu', 'Kalki 2898 AD Santhosh Narayanan'],
    allowRecentPanIndiaMatch: true,
  },
  {
    canonicalTitle: 'The Raja Saab',
    year: 2025,
    aliases: ['The Raja Saab', 'The Rajasaab', 'Raja Saab', 'Rajasaab'],
    composers: ['S.S. Thaman', 'SS Thaman', 'S. Thaman', 'Thaman S', 'Thaman'],
    searchTerms: ['The Rajasaab Telugu', 'The Raja Saab Thaman'],
    allowRecentPanIndiaMatch: true,
  },
  {
    canonicalTitle: 'Fauji',
    year: 2025,
    aliases: ['Fauji'],
    composers: ['Vishal Chandrashekhar', 'Vishal Chandrasekhar'],
    searchTerms: ['Fauji Prabhas Telugu', 'Fauji Vishal Chandrashekhar'],
    allowRecentPanIndiaMatch: true,
  },
  {
    canonicalTitle: 'Spirit',
    year: 2026,
    aliases: ['Spirit'],
    composers: ['Harshavardhan Rameshwar'],
    searchTerms: ['Spirit Prabhas Telugu', 'Spirit Harshavardhan Rameshwar'],
    allowRecentPanIndiaMatch: true,
  },
];

export interface ItunesAlbumSearchItem {
  collectionId: number;
  collectionName: string;
  artistName: string;
  artworkUrl100?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  trackCount?: number;
  country?: string;
}

export interface ItunesLookupSongItem {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  collectionId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  trackTimeMillis?: number;
  trackNumber?: number;
  discNumber?: number;
}

export interface RebelwoodMovieGroup {
  movieTitle: string;
  movieYear: number;
  posterUrl: string;
  tracks: Track[];
  totalPlayCount: number;
}

const NON_TELUGU_DUB_REGEX =
  /(?:\(\s*(?:hindi|tamil|kannada|malayalam|marathi|bengali|bhojpuri|punjabi)\s*(?:version|dub(?:bed)?)?\s*\)|\[\s*(?:hindi|tamil|kannada|malayalam)\s*\]|\b(?:hindi|tamil|kannada|malayalam)\s*(?:version|dub(?:bed)?|soundtrack|ost)\b|[-–—]\s*(?:hindi|tamil|kannada|malayalam)\b)/i;

const NON_TELUGU_GENRE_REGEX =
  /\b(bollywood|hindi|kollywood|tamil|sandalwood|kannada|mollywood|malayalam|punjabi|marathi|bengali|bhojpuri|english|pop|rock|country|christian|gospel|latin)\b/i;

const REBELWOOD_EXCLUDED_DERIVATIVE_REGEX =
  /(?:\bkaraoke\b|\btribute\b|\bcover\s*(?:song|version|by)?\b|\bremix\b|\bmashup\b|\blofi\b|\blo-fi\b|\bslowed\s*(?:&|and|\+)?\s*reverb\b|\bsped\s*up\b|\b8d\s*audio\b|\btrailer\b|\bteaser\b|\bpromo\b|\bglimpse\b|\bringtone\b|\bwhatsapp\s*status\b|\breels?\b|\bdj\s*(?:mix|remix)\b|\bjukebox\b|\bdialogue\b|\bspoken\b|\bin\s*the\s*style\s*of\b|\bmade\s*famous\s*by\b)/i;

const REBELWOOD_BGM_REGEX =
  /(?:\bbgm\b|\bbackgro[u]?nd\s*score\b|\boriginal\s*(?:motion\s*picture\s*)?score\b|\boriginal\s*soundtrack\s*score\b|\binstrumental\b|\borchestral\b|\bsoundtrack\s*suite\b|\btheme\s*(?:of|music|score)?\b|\bmain\s*title\b|\bopening\s*titles?\b|\bend\s*credits\b|\bclimax\s*(?:bgm|score|theme)\b|\bmotion\s*poster\b|\bfirst\s*look\b|\btitles\s*bgm\b|\baction\s*(?:score|theme|block)\b|\belevation\s*(?:bgm|theme)\b|\bsuite\b|\bscore\s*\d*\b|\bost\s*[-–—]?\s*vol)/i;

const REBELWOOD_SCORE_ALBUM_REGEX =
  /(?:\boriginal\s*(?:motion\s*picture\s*)?(?:backgro[u]?nd\s*)?score\b|\bbackgro[u]?nd\s*score\b|\bost\s*[-–—]?\s*vol(?:ume)?\b|\[?\bbgm\b\]?)/i;

const REBELWOOD_COMPILATION_REGEX =
  /(?:\b(?:super\s*hits?|best\s+of|all[\s-]*time\s*hits?|musical\s+hits?|collections?|evergreen|jukebox|non[\s-]*stop|back\s+to\s+back|birthday\s+special|mega\s+hits?|golden\s+hits?|darling\s+prabhas|rebel\s+star\s+prabhas|prabhas\s+(?:hits|special|classics|favorites|favourites|melodies|songs))\b|^prabhas$)/i;

const NON_PRABHAS_COLLISION_ARTISTS = [
  'yuvan shankar raja',
  'anirudh',
  'ajith',
  'bryan adams',
  'beyonce',
  'snoop dogg',
  'tiger shroff',
  'nawazuddin',
  'honey singh',
  'yo yo',
  'darshan',
  'loose maada',
  'yogesh',
  'nkdaddy',
  'arkid zane',
];

export function isNonTeluguDubText(text?: string | null): boolean {
  const val = String(text || '');
  if (!val.trim()) return false;
  return NON_TELUGU_DUB_REGEX.test(val);
}

export function isNonTeluguLanguageGenre(genre?: string | null): boolean {
  const g = String(genre || '').trim();
  if (!g) return false;
  if (/\btelugu\b|\btollywood\b/i.test(g)) return false;
  return NON_TELUGU_GENRE_REGEX.test(g);
}

export function isExcludedRebelwoodDerivative(text?: string | null): boolean {
  const val = String(text || '');
  if (!val.trim()) return false;
  return REBELWOOD_EXCLUDED_DERIVATIVE_REGEX.test(val);
}

export function isScoreOnlyAlbumTitle(albumTitle?: string | null): boolean {
  const s = String(albumTitle || '').trim();
  if (!s) return false;
  return REBELWOOD_SCORE_ALBUM_REGEX.test(s);
}

export function isBgmOrScoreTrack(title?: string | null, albumTitle?: string | null): boolean {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return false;
  if (REBELWOOD_BGM_REGEX.test(cleanTitle)) return true;
  if (albumTitle && isScoreOnlyAlbumTitle(albumTitle)) {
    return true;
  }
  return false;
}

export function extractReleaseYear(releaseDate?: string | null, fallbackYear?: number): number {
  if (releaseDate) {
    const match = String(releaseDate).match(/^(\d{4})/);
    if (match) {
      const parsed = Number(match[1]);
      if (parsed >= 1995 && parsed <= 2030) return parsed;
    }
    const ts = Date.parse(releaseDate);
    if (Number.isFinite(ts)) {
      return new Date(ts).getUTCFullYear();
    }
  }
  return fallbackYear ?? 0;
}

function normalizeFilmBaseName(raw: string): string {
  return normalizeMatchText(
    String(raw || '')
      .replace(/[\(\[]\s*original\s+motion\s+picture\s+(?:soundtrack|score)\s*[\)\]]/gi, ' ')
      .replace(/[\(\[]\s*original\s+backgro[u]?nd\s+score\s*[\)\]]/gi, ' ')
      .replace(/[\(\[]\s*from\s+["'“][^"'”]+["'”]\s*[\)\]]/gi, ' ')
      .replace(/[\(\[]\s*(?:telugu|hindi|tamil|kannada|malayalam|ost)\s*[\)\]]/gi, ' ')
      .replace(/(?:\s*[-–—]\s*(?:single|ep|telugu|hindi|tamil|kannada|malayalam|ost))+\s*$/gi, ' ')
  );
}

export function stripSongSubtitleNoise(rawTitle: string): string {
  let s = cleanYouTubeSongTitle(rawTitle || '');
  // Remove any existing "(From \"...\")" or "(From ...)" so we format cleanly as Song name (From "Movie")
  s = s
    .replace(/\s*[\(\[]\s*From\s+["'“]?[^"'”\)\]]+["'”]?\s*[\)\]]/gi, ' ')
    .replace(/\s*[\(\[]\s*(?:telugu|original\s+motion\s+picture\s+(?:soundtrack|score)|ost)\s*[\)\]]/gi, ' ')
    .replace(/\s*[-–—]\s*(?:telugu|single|soundtrack)\s*$/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s || 'Untitled Track';
}

export function formatRebelwoodSongTitle(rawTrackTitle: string, movieTitle: string): string {
  const cleanSong = stripSongSubtitleNoise(rawTrackTitle);
  const cleanMovie = String(movieTitle || '').trim();
  if (!cleanMovie) return cleanSong;
  return `${cleanSong} (From "${cleanMovie}")`;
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
    if (compactC.length >= 6 && compactA.includes(compactC)) return true;
  }
  return false;
}

/**
 * Scores an iTunes album candidate against one Prabhas seed film.
 * Rejects non-Telugu dubs, unrelated language soundtracks, cover/karaoke tributes, and wrong-film collisions.
 */
export function scoreAlbumForPrabhasFilm(
  album: ItunesAlbumSearchItem,
  film: PrabhasSeedFilm
): number {
  const coll = String(album.collectionName || '').trim();
  const artist = String(album.artistName || '').trim();
  const genre = String(album.primaryGenreName || '').trim();
  if (!coll || !album.collectionId) return -1;

  const combined = `${coll} ${artist} ${genre}`;
  if (isNonTeluguDubText(coll) || isNonTeluguDubText(artist)) return -1;
  if (isNonTeluguLanguageGenre(genre)) return -1;
  if (isExcludedRebelwoodDerivative(combined)) return -1;

  const normArtist = normalizeMatchText(artist);
  if (NON_PRABHAS_COLLISION_ARTISTS.some((bad) => normArtist.includes(bad))) {
    return -1;
  }

  const normCollBase = normalizeFilmBaseName(coll);
  const normCanonical = normalizeMatchText(film.canonicalTitle);
  const aliasNorms = [normCanonical, ...film.aliases.map((a) => normalizeMatchText(a))].filter(Boolean);

  const exactMatch = aliasNorms.some((alias) => normCollBase === alias);
  const startsOrContainsMatch =
    exactMatch ||
    aliasNorms.some((alias) => normCollBase.startsWith(`${alias} `) || normCollBase.includes(alias));
  if (!startsOrContainsMatch) return -1;

  // Reject single-word sequel/other-movie mismatches unless composer or Prabhas matches
  const albumYear = extractReleaseYear(album.releaseDate, film.year);
  const yearDiff = albumYear > 0 ? Math.abs(albumYear - film.year) : 0;
  const hasComposer = composerMatches(artist, film.composers);
  const hasTeluguTag = /\btelugu\b|\btollywood\b/i.test(`${coll} ${genre}`);
  const mentionsPrabhas = /\bprabhas\b/i.test(`${coll} ${artist}`);

  // Single-token film names like "Yogi", "Munna", "Billa", "Darling", "Rebel", "Spirit", "Fauji", "Varsham"
  // collide easily with other languages/artists -> require either composer, Telugu marker, Prabhas mention, or close year
  const isAmbiguousShortTitle = normCanonical.split(' ').length <= 1 || normCanonical === 'the raja saab';
  if (isAmbiguousShortTitle && !hasComposer && !hasTeluguTag && !mentionsPrabhas) {
    return -1;
  }
  if (yearDiff > 4 && !hasComposer && !mentionsPrabhas) {
    return -1;
  }

  let score = 0;
  if (exactMatch) score += 80;
  else score += 45;

  if (hasComposer) score += 70;
  if (hasTeluguTag) score += 40;
  if (mentionsPrabhas) score += 35;
  if (/\boriginal\s+motion\s+picture\s+soundtrack\b/i.test(coll)) score += 25;
  if ((album.trackCount ?? 0) >= 3) score += 15;
  if ((album.trackCount ?? 0) === 1 && !hasComposer && !hasTeluguTag) score -= 25;
  if (yearDiff === 0) score += 25;
  else if (yearDiff <= 1) score += 15;
  else if (yearDiff > 2) score -= yearDiff * 8;

  // Strongly penalize score-only / OST volume / compilation albums so primary song soundtrack wins cleanly
  if (isScoreOnlyAlbumTitle(coll)) {
    score -= 95;
  }
  if (REBELWOOD_COMPILATION_REGEX.test(coll) && !aliasNorms.some((a) => a.includes('prabhas'))) {
    score -= 120;
  }

  return score;
}

export function selectBestAlbumForSeedFilm(
  albums: readonly ItunesAlbumSearchItem[],
  film: PrabhasSeedFilm
): ItunesAlbumSearchItem | null {
  let best: ItunesAlbumSearchItem | null = null;
  let bestScore = -1;
  for (const album of albums) {
    const sc = scoreAlbumForPrabhasFilm(album, film);
    if (sc > bestScore) {
      bestScore = sc;
      best = album;
    }
  }
  return bestScore >= 60 ? best : null;
}

/**
 * Evaluates albums returned by a general "Prabhas" iTunes search to auto-discover
 * newer Prabhas Telugu movies not in `PRABHAS_SEED_FILMS` (or unmatched upcoming releases).
 */
export function isDiscoverablePrabhasTeluguAlbum(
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
  if (isExcludedRebelwoodDerivative(combined)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (isScoreOnlyAlbumTitle(coll) || REBELWOOD_COMPILATION_REGEX.test(coll)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (NON_PRABHAS_COLLISION_ARTISTS.some((bad) => normalizeMatchText(artist).includes(bad))) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  const hasPrabhasOrTelugu =
    /\bprabhas\b/i.test(`${coll} ${artist}`) ||
    (/\btelugu\b|\btollywood\b/i.test(`${coll} ${genre}`) && /\bprabhas\b/i.test(combined));
  if (!hasPrabhasOrTelugu) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  // Must look like a soundtrack/movie album or single from a film
  const year = extractReleaseYear(album.releaseDate, 0);
  if (year > 0 && year < 2002) {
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

  const filmNorm = normalizeFilmBaseName(rawFilmTitle);
  const filmCompact = filmNorm.replace(/\s+/g, '');
  const matchesKnown =
    !filmNorm ||
    filmNorm === 'prabhas' ||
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

export function normalizeRebelwoodTrackFromLookup(params: {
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
    isExcludedRebelwoodDerivative(`${rawTrackName} ${item.collectionName || ''}`)
  ) {
    return null;
  }

  const isBgm = Boolean(isComposerOnlyScoreCue) || isBgmOrScoreTrack(rawTrackName, item.collectionName);
  // Require reasonable duration for real vocal songs (>= 75s) while allowing shorter dramatic BGM themes (>= 45s)
  if (!isBgm && durationSec < 75) return null;

  const cleanTitle = formatRebelwoodSongTitle(rawTrackName, movieTitle);
  const rawArtist = String(item.artistName || '').trim();
  const realArtist = extractRealArtistName({
    itunesArtist: isGenericOrLabelName(rawArtist) ? undefined : rawArtist,
    rawTitle: rawTrackName,
    fallbackArtist: fallbackComposers[0] || 'Devi Sri Prasad',
  });
  const artistName = realArtist && !isGenericOrLabelName(realArtist)
    ? realArtist
    : fallbackComposers[0] || 'Devi Sri Prasad';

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
    id: hasValidCachedVideo ? cachedMatch!.id : `it-rw-${stableItunesId}`,
    externalId: hasValidCachedVideo ? cachedMatch!.externalId : `itunes:rebelwood:${stableItunesId}`,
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
    title: cleanTitle,
    durationSeconds: durationSec,
    audioUrl: hasValidCachedVideo
      ? `https://www.youtube.com/watch?v=${cachedMatch!.youtubeVideoId}`
      : '',
    coverUrl,
    genre: 'Tollywood',
    moods: ['rebelwood', 'prabhas', 'tollywood', ...(isBgm ? ['bgm'] : [])],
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
    externalSource: hasValidCachedVideo ? cachedMatch!.externalSource || 'YouTube Official Embed' : 'iTunes Catalog',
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

/**
 * Deduplicates songs across alternate soundtrack releases or language spellings for the same film.
 */
export function dedupeRebelwoodTracks(tracks: readonly Track[]): Track[] {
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

export function inferRebelwoodMovieTitle(track: Pick<Track, 'movieTitle' | 'title' | 'albumTitle'>): string {
  if (track.movieTitle?.trim()) return track.movieTitle.trim();
  const m = track.title.match(/\(\s*From\s+["'“]([^"'”]+)["'”]\s*\)/i);
  if (m && m[1].trim()) return m[1].trim();
  return (
    String(track.albumTitle || 'Prabhas Soundtrack')
      .replace(/\(\s*original\s+motion\s+picture\s+(?:soundtrack|score)\s*\)/gi, '')
      .replace(/\(\s*telugu\s*\)/gi, '')
      .trim() || 'Prabhas Soundtrack'
  );
}

export function inferRebelwoodMovieYear(track: Pick<Track, 'movieYear' | 'createdAt'>): number {
  if (typeof track.movieYear === 'number' && track.movieYear >= 1995) {
    return track.movieYear;
  }
  return extractReleaseYear(track.createdAt, 0);
}

export function sortRebelwoodTracks(
  tracks: readonly Track[],
  sortBy: RebelwoodSortMode = 'latest'
): Track[] {
  const list = [...tracks];
  if (sortBy === 'popular') {
    return list.sort((a, b) => {
      const aRankScore = typeof a.itunesRank === 'number' && a.itunesRank > 0
        ? Math.max(0, 60 - a.itunesRank) * 2000
        : 0;
      const bRankScore = typeof b.itunesRank === 'number' && b.itunesRank > 0
        ? Math.max(0, 60 - b.itunesRank) * 2000
        : 0;
      const aScore = (a.playCount || 0) + aRankScore + (a.isBgm ? -15000 : 0);
      const bScore = (b.playCount || 0) + bRankScore + (b.isBgm ? -15000 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return inferRebelwoodMovieYear(b) - inferRebelwoodMovieYear(a);
    });
  }

  // Default: Latest movies first, preserving track order within the film
  return list.sort((a, b) => {
    const yearDiff = inferRebelwoodMovieYear(b) - inferRebelwoodMovieYear(a);
    if (yearDiff !== 0) return yearDiff;
    const movieCmp = inferRebelwoodMovieTitle(a).localeCompare(inferRebelwoodMovieTitle(b));
    if (movieCmp !== 0) return movieCmp;
    const aRank = a.itunesRank ?? 999;
    const bRank = b.itunesRank ?? 999;
    if (aRank !== bRank) return aRank - bRank;
    return (b.playCount || 0) - (a.playCount || 0);
  });
}

export function groupRebelwoodByMovie(
  tracks: readonly Track[],
  sortBy: RebelwoodSortMode = 'latest'
): RebelwoodMovieGroup[] {
  const groups = new Map<string, RebelwoodMovieGroup>();

  for (const track of tracks) {
    const movieTitle = inferRebelwoodMovieTitle(track);
    const movieYear = inferRebelwoodMovieYear(track);
    const key = normalizeMatchText(movieTitle);
    const existing = groups.get(key);
    if (existing) {
      existing.tracks.push(track);
      existing.totalPlayCount += track.playCount || 0;
      if (movieYear > existing.movieYear) existing.movieYear = movieYear;
      if (!existing.posterUrl && track.coverUrl) existing.posterUrl = track.coverUrl;
    } else {
      groups.set(key, {
        movieTitle,
        movieYear,
        posterUrl: track.coverUrl || '',
        tracks: [track],
        totalPlayCount: track.playCount || 0,
      });
    }
  }

  const out = Array.from(groups.values()).map((g) => ({
    ...g,
    tracks: sortRebelwoodTracks(g.tracks, sortBy === 'popular' ? 'popular' : 'latest'),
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

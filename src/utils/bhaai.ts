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

export type BhaaiSortMode = RebelwoodSortMode;
export type BhaaiViewMode = RebelwoodViewMode;
export interface BhaaiMovieGroup extends RebelwoodMovieGroup {
  composer?: string;
}

export interface AlluArjunSeedFilm {
  canonicalTitle: string;
  year: number;
  aliases: readonly string[];
  composers: readonly string[];
  searchTerms: readonly string[];
}

export const ALLU_ARJUN_SEED_FILMS: readonly AlluArjunSeedFilm[] = [
  {
    canonicalTitle: 'Pushpa 2: The Rule',
    year: 2024,
    aliases: [
      'Pushpa 2: The Rule',
      'Pushpa 2 The Rule',
      'Pushpa 2 - The Rule',
      'Pushpa 2',
      'Pushpa The Rule',
    ],
    composers: ['Devi Sri Prasad', 'Thaman S', 'Sam C. S.'],
    searchTerms: ['Pushpa 2 The Rule Telugu', 'Pushpa 2 Devi Sri Prasad'],
  },
  {
    canonicalTitle: 'Pushpa: The Rise',
    year: 2021,
    aliases: [
      'Pushpa: The Rise',
      'Pushpa - The Rise',
      'Pushpa The Rise',
      'Pushpa The Rise Part 1',
      'Pushpa',
    ],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Pushpa The Rise Telugu', 'Pushpa Devi Sri Prasad Telugu'],
  },
  {
    canonicalTitle: 'Ala Vaikunthapurramuloo',
    year: 2020,
    aliases: ['Ala Vaikunthapurramuloo', 'Ala Vaikunthapurramulo'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Ala Vaikunthapurramuloo Thaman', 'Ala Vaikunthapurramuloo Telugu'],
  },
  {
    canonicalTitle: 'Naa Peru Surya, Naa Illu India',
    year: 2018,
    aliases: [
      'Naa Peru Surya, Naa Illu India',
      'Naa Peru Surya Naa Illu India',
      'Naa Peru Surya',
    ],
    composers: ['Vishal-Shekhar', 'Vishal & Shekhar', 'Vishal Dadlani', 'Shekhar Ravjiani'],
    searchTerms: ['Naa Peru Surya Naa Illu India Telugu', 'Naa Peru Surya Vishal Shekhar'],
  },
  {
    canonicalTitle: 'DJ (Duvvada Jagannadham)',
    year: 2017,
    aliases: [
      'DJ (Duvvada Jagannadham)',
      'Duvvada Jagannadham',
      'Duvvada Jagannatham',
      'DJ Duvvada Jagannadham',
      'DJ',
    ],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Duvvada Jagannadham Devi Sri Prasad', 'DJ Duvvada Jagannadham Telugu'],
  },
  {
    canonicalTitle: 'Sarrainodu',
    year: 2016,
    aliases: ['Sarrainodu', 'Sarainodu'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Sarrainodu Thaman', 'Sarrainodu Telugu'],
  },
  {
    canonicalTitle: 'Rudhramadevi',
    year: 2015,
    aliases: ['Rudhramadevi', 'Rudramadevi'],
    composers: ['Ilaiyaraaja', 'Ilayaraja'],
    searchTerms: ['Rudhramadevi Ilaiyaraaja Telugu', 'Rudhramadevi Telugu'],
  },
  {
    canonicalTitle: 'S/O Satyamurthy',
    year: 2015,
    aliases: [
      'S/O Satyamurthy',
      'Son of Satyamurthy',
      'S O Satyamurthy',
      'S/o Satyamurthy',
    ],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['S/O Satyamurthy Devi Sri Prasad', 'Son of Satyamurthy Telugu'],
  },
  {
    canonicalTitle: 'Race Gurram',
    year: 2014,
    aliases: ['Race Gurram'],
    composers: ['Thaman S', 'S. Thaman', 'S.S. Thaman', 'SS Thaman', 'Thaman'],
    searchTerms: ['Race Gurram Thaman', 'Race Gurram Telugu'],
  },
  {
    canonicalTitle: 'Iddarammayilatho',
    year: 2013,
    aliases: ['Iddarammayilatho'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Iddarammayilatho Devi Sri Prasad', 'Iddarammayilatho Telugu'],
  },
  {
    canonicalTitle: 'Julayi',
    year: 2012,
    aliases: ['Julayi', 'Julai'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Julayi Devi Sri Prasad', 'Julayi Telugu'],
  },
  {
    canonicalTitle: 'Badrinath',
    year: 2011,
    aliases: ['Badrinath'],
    composers: ['M. M. Keeravani', 'M.M. Keeravaani', 'Keeravani', 'Keeravaani'],
    searchTerms: ['Badrinath Keeravani Telugu', 'Badrinath Allu Arjun'],
  },
  {
    canonicalTitle: 'Vedam',
    year: 2010,
    aliases: ['Vedam'],
    composers: ['M. M. Keeravani', 'M.M. Keeravaani', 'Keeravani', 'Keeravaani'],
    searchTerms: ['Vedam Keeravani Telugu', 'Vedam Allu Arjun'],
  },
  {
    canonicalTitle: 'Varudu',
    year: 2010,
    aliases: ['Varudu'],
    composers: ['Mani Sharma'],
    searchTerms: ['Varudu Mani Sharma Telugu', 'Varudu Allu Arjun'],
  },
  {
    canonicalTitle: 'Arya 2',
    year: 2009,
    aliases: ['Arya 2', 'Arya-2'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Arya 2 Devi Sri Prasad', 'Arya 2 Telugu'],
  },
  {
    canonicalTitle: 'Parugu',
    year: 2008,
    aliases: ['Parugu'],
    composers: ['Mani Sharma'],
    searchTerms: ['Parugu Mani Sharma', 'Parugu Telugu'],
  },
  {
    canonicalTitle: 'Desamuduru',
    year: 2007,
    aliases: ['Desamuduru'],
    composers: ['Chakri'],
    searchTerms: ['Desamuduru Chakri', 'Desamuduru Telugu'],
  },
  {
    canonicalTitle: 'Happy',
    year: 2006,
    aliases: ['Happy'],
    composers: ['Yuvan Shankar Raja'],
    searchTerms: ['Happy Yuvan Shankar Raja Telugu', 'Happy Allu Arjun Telugu'],
  },
  {
    canonicalTitle: 'Bunny',
    year: 2005,
    aliases: ['Bunny'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Bunny Devi Sri Prasad Telugu', 'Bunny Allu Arjun'],
  },
  {
    canonicalTitle: 'Arya',
    year: 2004,
    aliases: ['Arya'],
    composers: ['Devi Sri Prasad'],
    searchTerms: ['Arya Devi Sri Prasad Telugu', 'Arya Allu Arjun Telugu'],
  },
  {
    canonicalTitle: 'Gangotri',
    year: 2003,
    aliases: ['Gangotri'],
    composers: ['M. M. Keeravani', 'M.M. Keeravaani', 'Keeravani', 'Keeravaani'],
    searchTerms: ['Gangotri Keeravani Telugu', 'Gangotri Allu Arjun'],
  },
];

const BHAAI_EXCLUDED_DERIVATIVE_REGEX =
  /(?:\bkaraoke\b|\btribute\b|\bcover\s*(?:song|version|by)?\b|\bremix\b|\bmashup\b|\blofi\b|\blo-fi\b|\bslowed\s*(?:&|and|\+)?\s*reverb\b|\bsped\s*up\b|\b8d\s*audio\b|\btrailer\b|\bteaser\b|\bpromo\b|\bglimpse\b|\bringtone\b|\bwhatsapp\s*status\b|\breels?\b|\bdj\s*(?:mix|remix)\b|\bjukebox\b|\bdialogue\b|\bspoken\b|\bin\s*the\s*style\s*of\b|\bmade\s*famous\s*by\b)/i;

const BHAAI_COMPILATION_REGEX =
  /(?:\b(?:super\s*hits?|best\s+of|all[\s-]*time\s*hits?|musical\s+hits?|collections?|evergreen|jukebox|non[\s-]*stop|back\s+to\s+back|birthday\s+special|mega\s+hits?|golden\s+hits?|stylish\s+star|icon\s+star|alluring\s+ladies|allu\s+arjun['’]s|allu\s+arjun\s+(?:hits|special|classics|favorites|favourites|melodies|songs))\b|^allu\s+arjun$)/i;

// Unrelated artists/releases that collide on titles like "Happy", "Arya", "Bunny", "DJ", "Vedam", "Badrinath"
const NON_ALLU_ARJUN_COLLISION_ARTISTS = [
  'pharrell williams',
  'harris jayaraj',
  'gv prakash',
  'g. v. prakash',
  'd. imman',
  'ajay-atul',
  'a. r. rahman',
  'ar rahman',
  'marshmello',
  'dj snake',
  'alan walker',
  'bad bunny',
  'honey singh',
  'darshan raval',
  'shankar mahadevan',
  'prabhas',
  'mahesh babu',
  'ram charan',
  'jr ntr',
  'pawan kalyan',
];

function normalizeBhaaiFilmBaseName(raw: string): string {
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

export function isExcludedBhaaiDerivative(text?: string | null): boolean {
  const val = String(text || '');
  if (!val.trim()) return false;
  return BHAAI_EXCLUDED_DERIVATIVE_REGEX.test(val);
}

export function isBhaaiCompilationTitle(text?: string | null): boolean {
  const val = String(text || '').trim();
  if (!val) return false;
  return BHAAI_COMPILATION_REGEX.test(val);
}

export function formatBhaaiSongTitle(rawTrackTitle: string, movieTitle: string): string {
  const cleanSong = stripSongSubtitleNoise(cleanYouTubeSongTitle(rawTrackTitle));
  const cleanMovie = String(movieTitle || '').trim();
  if (!cleanMovie) return cleanSong;
  return `${cleanSong} (From "${cleanMovie}")`;
}

/**
 * Scores an iTunes album candidate against an Allu Arjun Telugu seed film.
 * Strictly rejects Hindi/Tamil/Kannada/Malayalam dubs, unrelated artists/actors, and non-soundtrack compilations.
 */
export function scoreAlbumForAlluArjunFilm(
  album: ItunesAlbumSearchItem,
  film: AlluArjunSeedFilm
): number {
  const coll = String(album.collectionName || '').trim();
  const artist = String(album.artistName || '').trim();
  const genre = String(album.primaryGenreName || '').trim();
  if (!coll || !album.collectionId) return -1;

  const combined = `${coll} ${artist} ${genre}`;
  if (isNonTeluguDubText(coll) || isNonTeluguDubText(artist)) return -1;
  if (isNonTeluguLanguageGenre(genre)) return -1;
  if (isExcludedBhaaiDerivative(combined)) return -1;

  const normArtist = normalizeMatchText(artist);
  if (NON_ALLU_ARJUN_COLLISION_ARTISTS.some((bad) => normArtist.includes(bad))) {
    return -1;
  }

  const normCollBase = normalizeBhaaiFilmBaseName(coll);
  const normCanonical = normalizeMatchText(film.canonicalTitle);
  const aliasNorms = [normCanonical, ...film.aliases.map((a) => normalizeMatchText(a))].filter(Boolean);

  const exactMatch = aliasNorms.some((alias) => normCollBase === alias);
  const startsOrContainsMatch =
    exactMatch ||
    aliasNorms.some((alias) => {
      if (alias.length <= 2) return normCollBase === alias || normCollBase.startsWith(`${alias} `);
      return normCollBase.startsWith(`${alias} `) || normCollBase.includes(alias);
    });
  if (!startsOrContainsMatch) return -1;

  const albumYear = extractReleaseYear(album.releaseDate, film.year);
  const yearDiff = albumYear > 0 ? Math.abs(albumYear - film.year) : 0;
  const hasComposer = composerMatches(artist, film.composers);
  const hasTeluguTag = /\btelugu\b|\btollywood\b/i.test(`${coll} ${genre}`);
  const mentionsAlluArjun = /\ballu\s+arjun\b/i.test(`${coll} ${artist}`);

  const isAmbiguousShortTitle =
    normCanonical.split(' ').length <= 1 ||
    normCanonical === 'arya 2' ||
    normCanonical === 'dj duvvada jagannadham';
  if (isAmbiguousShortTitle && !hasComposer && !hasTeluguTag && !mentionsAlluArjun) {
    return -1;
  }
  if (yearDiff > 4 && !hasComposer && !mentionsAlluArjun) {
    return -1;
  }

  let score = 0;
  if (exactMatch) score += 80;
  else score += 45;

  if (hasComposer) score += 75;
  if (hasTeluguTag) score += 40;
  if (mentionsAlluArjun) score += 35;
  if (/\boriginal\s+motion\s+picture\s+soundtrack\b/i.test(coll)) score += 25;
  if ((album.trackCount ?? 0) >= 3) score += 15;
  if ((album.trackCount ?? 0) === 1 && !hasComposer && !hasTeluguTag) score -= 25;
  if (yearDiff === 0) score += 25;
  else if (yearDiff <= 1) score += 15;
  else if (yearDiff > 2) score -= yearDiff * 8;

  if (isScoreOnlyAlbumTitle(coll)) {
    score -= 95;
  }
  if (BHAAI_COMPILATION_REGEX.test(coll) && !aliasNorms.some((a) => a.includes('allu arjun'))) {
    score -= 120;
  }

  return score;
}

export function selectBestAlbumForAlluArjunFilm(
  albums: readonly ItunesAlbumSearchItem[],
  film: AlluArjunSeedFilm
): ItunesAlbumSearchItem | null {
  let best: ItunesAlbumSearchItem | null = null;
  let bestScore = -1;
  for (const album of albums) {
    const sc = scoreAlbumForAlluArjunFilm(album, film);
    if (sc > bestScore) {
      bestScore = sc;
      best = album;
    }
  }
  return bestScore >= 60 ? best : null;
}

/**
 * Evaluates albums returned by a general "Allu Arjun" iTunes search to pick up newer
 * Telugu Allu Arjun film soundtracks automatically while rejecting dubs & compilations.
 */
export function isDiscoverableAlluArjunTeluguAlbum(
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
  if (isExcludedBhaaiDerivative(combined)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (isScoreOnlyAlbumTitle(coll) || BHAAI_COMPILATION_REGEX.test(coll)) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }
  if (NON_ALLU_ARJUN_COLLISION_ARTISTS.some((bad) => normalizeMatchText(artist).includes(bad))) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

  const hasAlluArjun = /\ballu\s+arjun\b/i.test(`${coll} ${artist}`);
  const hasTeluguOrOmp =
    /\btelugu\b|\btollywood\b|\boriginal\s+motion\s+picture\s+soundtrack\b/i.test(
      `${coll} ${genre}`
    );
  if (!hasAlluArjun || !hasTeluguOrOmp) {
    return { accepted: false, canonicalTitle: '', year: 0 };
  }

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

  const filmNorm = normalizeBhaaiFilmBaseName(rawFilmTitle);
  const filmCompact = filmNorm.replace(/\s+/g, '');
  const matchesKnown =
    !filmNorm ||
    filmNorm === 'allu arjun' ||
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

export function normalizeBhaaiTrackFromLookup(params: {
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
    isExcludedBhaaiDerivative(`${rawTrackName} ${item.collectionName || ''}`)
  ) {
    return null;
  }

  const isBgm = Boolean(isComposerOnlyScoreCue) || isBgmOrScoreTrack(rawTrackName, item.collectionName);
  if (!isBgm && durationSec < 75) return null;

  const cleanTitle = formatBhaaiSongTitle(rawTrackName, movieTitle);
  const primaryComposer = fallbackComposers[0] || 'Devi Sri Prasad';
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
    id: hasValidCachedVideo ? cachedMatch!.id : `it-aa-${stableItunesId}`,
    externalId: hasValidCachedVideo ? cachedMatch!.externalId : `itunes:bhaai:${stableItunesId}`,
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
    moods: ['bhaai', 'allu-arjun', 'tollywood', ...(isBgm ? ['bgm'] : [])],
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

export function dedupeBhaaiTracks(tracks: readonly Track[]): Track[] {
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

export function inferBhaaiMovieTitle(
  track: Pick<Track, 'movieTitle' | 'title' | 'albumTitle'>
): string {
  if (track.movieTitle?.trim()) return track.movieTitle.trim();
  const m = track.title.match(/\(\s*From\s+["'“]([^"'”]+)["'”]\s*\)/i);
  if (m && m[1].trim()) return m[1].trim();
  return (
    String(track.albumTitle || 'Allu Arjun Soundtrack')
      .replace(/\(\s*original\s+motion\s+picture\s+(?:soundtrack|score)\s*\)/gi, '')
      .replace(/\(\s*telugu\s*\)/gi, '')
      .trim() || 'Allu Arjun Soundtrack'
  );
}

export function inferBhaaiMovieYear(track: Pick<Track, 'movieYear' | 'createdAt'>): number {
  if (typeof track.movieYear === 'number' && track.movieYear >= 1995) {
    return track.movieYear;
  }
  return extractReleaseYear(track.createdAt, 0);
}

export function sortBhaaiTracks(
  tracks: readonly Track[],
  sortBy: BhaaiSortMode = 'latest'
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
      return inferBhaaiMovieYear(b) - inferBhaaiMovieYear(a);
    });
  }

  return list.sort((a, b) => {
    const yearDiff = inferBhaaiMovieYear(b) - inferBhaaiMovieYear(a);
    if (yearDiff !== 0) return yearDiff;
    const movieCmp = inferBhaaiMovieTitle(a).localeCompare(inferBhaaiMovieTitle(b));
    if (movieCmp !== 0) return movieCmp;
    const aRank = a.itunesRank ?? 999;
    const bRank = b.itunesRank ?? 999;
    if (aRank !== bRank) return aRank - bRank;
    return (b.playCount || 0) - (a.playCount || 0);
  });
}

export function groupBhaaiByMovie(
  tracks: readonly Track[],
  sortBy: BhaaiSortMode = 'latest'
): BhaaiMovieGroup[] {
  const groups = new Map<string, BhaaiMovieGroup>();

  for (const track of tracks) {
    const movieTitle = inferBhaaiMovieTitle(track);
    const movieYear = inferBhaaiMovieYear(track);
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
    tracks: sortBhaaiTracks(g.tracks, sortBy === 'popular' ? 'popular' : 'latest'),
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

import type { FilmIndustry, IndustryFilter, Track } from '../types/aurix.ts';
import {
  HARD_DERIVATIVE_OR_PROMO_REGEX,
  isExcludedAudioTitle,
  isTopicChannelTitle,
} from './audioMatching.ts';
import { isPlayableYouTubeTrack, isResolvableCatalogTrack } from './audioSync.ts';

export const INDUSTRY_OPTIONS: ReadonlyArray<{
  id: IndustryFilter;
  label: string;
  sectionTitle: string;
  languageLabel?: string;
}> = [
  { id: 'all', label: 'All', sectionTitle: 'Trending in India' },
  { id: 'tollywood', label: 'Tollywood', sectionTitle: 'Trending in Tollywood', languageLabel: 'Telugu' },
  { id: 'bollywood', label: 'Bollywood', sectionTitle: 'Trending in Bollywood', languageLabel: 'Hindi' },
  { id: 'kollywood', label: 'Kollywood', sectionTitle: 'Trending in Kollywood', languageLabel: 'Tamil' },
  { id: 'sandalwood', label: 'Sandalwood', sectionTitle: 'Trending in Sandalwood', languageLabel: 'Kannada' },
  { id: 'rebelwood', label: 'Rebelwood', sectionTitle: 'Trending in Rebelwood', languageLabel: 'Telugu' },
  { id: 'bhaai', label: 'bhAAi', sectionTitle: 'Trending in bhAAi', languageLabel: 'Telugu' },
  { id: 'bob', label: 'Bob', sectionTitle: 'Trending in Bob', languageLabel: 'Telugu' },
];

export const FOUR_INDUSTRIES: readonly FilmIndustry[] = [
  'tollywood',
  'bollywood',
  'kollywood',
  'sandalwood',
];

export const CURATED_INDUSTRY_ARTISTS: Record<FilmIndustry, readonly string[]> = {
  tollywood: [
    'Anirudh Ravichander',
    'Devi Sri Prasad',
    'S. Thaman',
    'Sid Sriram',
    'Anurag Kulkarni',
    'M. M. Keeravani',
    'Ram Miriyala',
    'Sri Krishna',
    'Chinmayi',
  ],
  bollywood: [
    'Arijit Singh',
    'Pritam',
    'Shreya Ghoshal',
    'Sonu Nigam',
    'Vishal-Shekhar',
    'Neha Kakkar',
    'Badshah',
    'Jubin Nautiyal',
    'Sachin-Jigar',
  ],
  kollywood: [
    'A. R. Rahman',
    'Anirudh Ravichander',
    'Yuvan Shankar Raja',
    'Harris Jayaraj',
    'Sam C. S.',
    'G. V. Prakash Kumar',
    'D. Imman',
    'Santhosh Narayanan',
  ],
  sandalwood: [
    'Arjun Janya',
    'Charan Raj',
    'Ravi Basrur',
    'Vijay Prakash',
    'Sanjith Hegde',
    'V. Harikrishna',
  ],
};

export const TASTE_FOUR_INDUSTRY_ARTISTS = [
  'Anirudh Ravichander',
  'A. R. Rahman',
  'Arijit Singh',
  'Shreya Ghoshal',
  'Sid Sriram',
  'Devi Sri Prasad',
  'S. Thaman',
  'Pritam',
  'Yuvan Shankar Raja',
  'Arjun Janya',
  'Vijay Prakash',
  'Jubin Nautiyal',
] as const;

export const OFFICIAL_INDIAN_LABEL_PATTERNS: readonly RegExp[] = [
  /t-series/i,
  /aditya\s*music/i,
  /lahari/i,
  /sony\s*music\s*(south|india)/i,
  /saregama/i,
  /think\s*music/i,
  /mango\s*music/i,
  /anand\s*audio/i,
  /zee\s*music/i,
  /prk\s*audio/i,
  /tips\s*(official|music)?/i,
  /\byrf\b/i,
  /sun\s*(pictures|tv)/i,
  /junglee\s*music/i,
  /times\s*music/i,
  /-\s*topic$/i,
  /vevo$/i,
];

const GENERIC_OR_LABEL_NAMES: readonly RegExp[] = [
  /^india\s*music\s*chart$/i,
  /^music\s*chart$/i,
  /^unknown(\s*artist|\s*singer)?$/i,
  /^independent\s*artist$/i,
  /^various\s*artists$/i,
  /^youtube(\s*official(\s*release)?)?$/i,
  /^top\s*(indian\s*)?songs$/i,
  /^(telugu|hindi|tamil|kannada|bollywood|tollywood|kollywood|sandalwood)\s*(top\s*)?(songs|hits|music|charts?)$/i,
  /^t-series(\s*(telugu|tamil|kannada|apna\s*punjab|bhakti|regional|india))?$/i,
  /^aditya\s*music(\s*india|\s*telugu)?$/i,
  /^lahari\s*(music|audio)(\s*\|\s*t-series)?$/i,
  /^sony\s*music(\s*(south|india|vevo))?$/i,
  /^saregama(\s*(music|telugu|tamil|kannada|hindi|south))?$/i,
  /^think\s*music(\s*india)?$/i,
  /^mango\s*music$/i,
  /^anand\s*audio$/i,
  /^zee\s*music(\s*company|\s*south)?$/i,
  /^prk\s*audio$/i,
  /^tips\s*(official|music|telugu|tamil|hindi)?$/i,
  /^yrf(\s*music)?$/i,
  /^sun\s*(pictures|tv|nxt)$/i,
  /^junglee\s*music(\s*(telugu|tamil|kannada|south))?$/i,
  /^times\s*music(\s*south)?$/i,
  /^divo\s*music$/i,
  /^silly\s*monks(\s*music)?$/i,
  /^ashwini\s*audio$/i,
  /^dboss\s*audio$/i,
  /\bplaylist\b/i,
  /\bvlogs?\b/i,
  /\bmashup\b/i,
  /\bcreations?\b/i,
  /\bwhatsapp\s*status\b/i,
  /\bdjs?\b/i,
];

const EXCLUDED_CONTENT_REGEX =
  /(?:#video\b|#shorts?\b|\bshorts?\b|\bdj\b|\bdjs\b|\bremix\b|\bmashup\b|\breels?\b|\bkaraoke\b|\bcover\b|\bstatus\s*video\b|\bwhatsapp\s*status\b|\blyrical\s*status\b|\breupload\b|\bre-upload\b|\bslowed\s*(?:&|and|\+)?\s*reverb\b|\b8d\s*audio\b|\blofi\s*flip\b|\bparody\b|\bspoof\b|\bringtone\b|\bfull\s*(?:album|jukebox)\b|\breaction\b|\bmaking\b|\bbehind\s+the\s+scenes\b|\bteaser\b|\btrailer\b|\bpromo\b|\bglimpse\b|\blive\b|\bdance\s*(?:performance|choreography)\b|\bplaylist\b|\bvlogs?\b|\bcompilation\b|\bnon[-\s]?stop\b|\bmixtape\b|\bbass\s*boosted\b|\bspe(?:d|ed)\s*up\b)/i;

const EXCLUDED_REGION_REGEX =
  /\b(bhojpuri|haryanvi|rajasthani|punjabi|malayalam|bengali|marathi|gujarati|odia|oriya|assamese|maithili|kumaoni|garhwali|chhattisgarhi|kashmiri|sindhi|konkani|tulu|bhangra|garba|lavani|mollywood|pollywood|tollygunge|diljit\s*dosanjh|sushin\s*shyam|shilpi\s*raj|pawan\s*singh|khesari\s*lal|sapna\s*choudhary|mc\s*square|sidhu\s*moose\s*wala|ap\s*dhillon|karan\s*aujla|shubh|gurdas\s*maan|arijit\s*bengali)\b/i;

const INDUSTRY_KEYWORDS: Record<FilmIndustry, readonly RegExp[]> = {
  tollywood: [
    /\btollywood\b/i,
    /\btelugu\b/i,
    /aditya\s*music/i,
    /mango\s*music/i,
    /\bguntur\s*kaaram\b/i,
    /\bpushpa\b/i,
    /\bdevara\b/i,
    /\bkalki\b/i,
    /\bhi\s*nanna\b/i,
    /\bhuman\b|\bhanu[-\s]?man\b/i,
    /\bsalaar\b/i,
    /\brrr\b/i,
    /\bgame\s*changer\b/i,
    /\btillu\b/i,
    /\bgeetha\s*govindam\b/i,
    /\bala\s*vaikunthapurramuloo\b/i,
  ],
  bollywood: [
    /\bbollywood\b/i,
    /\bhindi\b/i,
    /zee\s*music/i,
    /\byrf\b/i,
    /\btips\s*official\b/i,
    /\bstree\s*2\b/i,
    /\baashiqui\b/i,
    /\braanjhanaa\b/i,
    /\bbrahmastra\b/i,
    /\bjawan\b/i,
    /\bpathaan\b/i,
    /\banimal\b/i,
    /\btauba\s*tauba\b/i,
    /\bkesariya\b/i,
    /\bbhul\s*bhulaiyaa\b/i,
    /\bsingham\b/i,
  ],
  kollywood: [
    /\bkollywood\b/i,
    /\btamil\b/i,
    /think\s*music/i,
    /sun\s*pictures/i,
    /sony\s*music\s*south/i,
    /\bjailer\b/i,
    /\bhukum\b/i,
    /\bvikram\b/i,
    /\bamaran\b/i,
    /\bvettaiyan\b/i,
    /\bmaster\b/i,
    /\bleo\b/i,
    /\bponniyin\s*selvan\b/i,
    /\bkaavaalaa\b/i,
    /\braayan\b/i,
    /\bviduathalai\b|\bviduthalai\b/i,
  ],
  sandalwood: [
    /\bsandalwood\b/i,
    /\bkannada\b/i,
    /anand\s*audio/i,
    /prk\s*audio/i,
    /\bkgf\b/i,
    /\bkantara\b/i,
    /\bmax\b.*kannada/i,
    /\byuva\b.*kannada/i,
    /\bkaatera\b/i,
    /\bkranti\b/i,
    /\bsapta\s*sagaradaache\b/i,
    /\btagaru\b/i,
    /\bmungaru\s*male\b/i,
    /\bdwapara\b/i,
    /\bkrishnam\s*pranaya\s*sakhi\b/i,
  ],
};

const ALL_CURATED_ARTISTS: string[] = Array.from(
  new Set(FOUR_INDUSTRIES.flatMap((ind) => CURATED_INDUSTRY_ARTISTS[ind]))
);

export function normalizeMatchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function artistTokensMatch(haystack: string, artistName: string): boolean {
  const normHay = ` ${normalizeMatchText(haystack)} `;
  const normArt = normalizeMatchText(artistName);
  if (!normArt) return false;
  if (normHay.includes(` ${normArt} `)) return true;
  // Common variants without dots/spaces (e.g., "AR Rahman", "MM Keeravani", "S Thaman", "GV Prakash")
  const compactHay = normHay.replace(/\s+/g, '');
  const compactArt = normArt.replace(/\s+/g, '');
  if (compactArt.length >= 6 && compactHay.includes(compactArt)) return true;
  if (normArt === 's thaman' && (normHay.includes(' thaman s ') || normHay.includes(' thaman '))) {
    return true;
  }
  if (normArt === 'sam c s' && normHay.includes(' sam cs ')) return true;
  if (normArt === 'd imman' && normHay.includes(' imman ')) return true;
  if (normArt === 'm m keeravani' && normHay.includes(' keeravaani ')) return true;
  if (normArt === 'g v prakash kumar' && normHay.includes(' gv prakash ')) return true;
  return false;
}

export function isOfficialLabelChannel(channelTitle: string): boolean {
  return OFFICIAL_INDIAN_LABEL_PATTERNS.some((re) => re.test(channelTitle));
}

export function isGenericOrLabelName(name?: string | null): boolean {
  const clean = (name || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();
  if (!clean || clean.length < 2) return true;
  return GENERIC_OR_LABEL_NAMES.some((re) => re.test(clean));
}

/**
 * Cleans noisy YouTube titles (Official Video/Audio, Lyrical, #Video, hashtags, emojis, labels)
 * while preserving "(From \"Movie\")" subtitles intact.
 */
export function cleanYouTubeSongTitle(rawTitle: string): string {
  let text = String(rawTitle || '')
    .replace(/&(amp|quot|#39|apos|lt|gt);/gi, (m) => {
      const map: Record<string, string> = {
        '&amp;': '&',
        '&quot;': '"',
        '&#39;': "'",
        '&apos;': "'",
        '&lt;': '<',
        '&gt;': '>',
      };
      return map[m.toLowerCase()] ?? m;
    })
    .trim();

  // Extract "(From \"...\")" / "[From \"...\"]" before stripping decorative brackets/pipes
  const fromMatch = text.match(/[\(\[]\s*(From\s+["'“][^"'”\)\]]+["'”])\s*[\)\]]/i);
  const preservedFrom = fromMatch
    ? `(${fromMatch[1].replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()})`
    : '';

  if (fromMatch) {
    text = text.replace(fromMatch[0], ' ');
  }

  // Strip emojis, variation selectors, and hashtags (#Video, #Trending, etc.)
  text = text
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/(^|\s)#[^\s|()\[\]]+/g, ' ');

  // Keep primary segment before pipe labels/movie credits
  const pipeSegments = text
    .split(/\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  text = pipeSegments[0] || text;

  // Remove noise in parentheses or brackets
  const noisePhrase =
    '(?:official\\s*(?:music\\s*)?(?:video|audio|lyric(?:al)?(?:\\s*video)?|song)|full\\s*(?:video|audio)?\\s*song|full\\s*video|full\\s*audio|video\\s*song|audio\\s*song|lyrical(?:\\s*video|\\s*song)?|lyric\\s*video|(?:4k|8k|hd|uhd)(?:\\s*(?:video|song|audio|remaster(?:ed)?))?|with\\s*lyrics|song\\s*promo|teaser|trailer|theme\\s*video)';

  text = text
    .replace(new RegExp(`\\s*[\\(\\[]\\s*${noisePhrase}\\s*[\\)\\]]`, 'gi'), ' ')
    .replace(new RegExp(`\\s*[-–—:,]?\\s*\\b${noisePhrase}\\b`, 'gi'), ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s*[-–—|/:]+\s*$/g, '')
    .replace(/^\s*[-–—|/:]+\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (preservedFrom && !text.toLowerCase().includes(preservedFrom.toLowerCase())) {
    text = text ? `${text} ${preservedFrom}` : preservedFrom;
  }

  return text || 'Untitled Track';
}

export function findCuratedArtistInText(text: string): string | null {
  for (const artist of ALL_CURATED_ARTISTS) {
    if (artistTokensMatch(text, artist)) {
      return artist;
    }
  }
  return null;
}

/**
 * Extracts the real singer or music director:
 * 1) iTunes metadata first
 * 2) Clean title patterns ("Artist - Song" or known artist match)
 * 3) Non-label/non-chart YouTube channel only as a last resort
 * Never returns "India Music Chart" or record label names as the artist.
 */
export function extractRealArtistName(params: {
  itunesArtist?: string | null;
  rawTitle: string;
  rawChannelTitle?: string | null;
  fallbackArtist?: string | null;
}): string {
  const cleanChannel = String(params.rawChannelTitle || '')
    .replace(/&(amp|quot|#39|apos|lt|gt);/gi, (m) => ({ '&amp;': '&', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&lt;': '<', '&gt;': '>' }[m.toLowerCase()] ?? m))
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s+Official$/i, '')
    .trim();

  // 1. iTunes metadata first
  const itunesCandidate = (params.itunesArtist || '').trim();
  if (itunesCandidate && !isGenericOrLabelName(itunesCandidate)) {
    return itunesCandidate;
  }

  // 2. Fallback artist if provided and non-generic
  const explicitFallback = (params.fallbackArtist || '').trim();
  if (explicitFallback && !isGenericOrLabelName(explicitFallback)) {
    return explicitFallback;
  }

  // 3. Title pattern ("Artist - Song" or "Song - Artist")
  const primaryTitlePart = cleanYouTubeSongTitle(params.rawTitle);
  const dashSplit = primaryTitlePart.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const left = dashSplit[0].trim();
    const right = dashSplit.slice(1).join(' - ').trim();
    if (left.length >= 2 && !isGenericOrLabelName(left)) {
      // If right looks like a known artist while left is song, prefer right; else left
      const rightCurated = findCuratedArtistInText(right);
      const leftCurated = findCuratedArtistInText(left);
      if (rightCurated && !leftCurated) {
        return rightCurated;
      }
      if (!isOfficialLabelChannel(cleanChannel) || leftCurated) {
        return leftCurated || left;
      }
    }
  }

  // 4. Known curated singer/composer anywhere in full raw title
  const fromRawTitle = findCuratedArtistInText(params.rawTitle);
  if (fromRawTitle) {
    return fromRawTitle;
  }

  // 5. Auto-generated "Artist - Topic" channel is authoritative for that artist
  if (isTopicChannelTitle(params.rawChannelTitle) && cleanChannel && !isGenericOrLabelName(cleanChannel)) {
    return cleanChannel;
  }

  // 6. Channel name ONLY as last resort and NEVER if generic/chart/label
  if (cleanChannel && !isGenericOrLabelName(cleanChannel) && !isOfficialLabelChannel(cleanChannel)) {
    return cleanChannel;
  }

  return '';
}

export function isExcludedTrendingCandidate(params: {
  title?: string;
  rawTitle?: string;
  channelTitle?: string;
  artistName?: string;
  albumTitle?: string;
  rightsHolder?: string;
  durationSeconds?: number;
  youtubeVideoId?: string | null;
  genre?: string;
  allowVideoFallback?: boolean;
}): { excluded: boolean; reason?: string; isAudioFallback?: boolean } {
  if (!params.youtubeVideoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(params.youtubeVideoId.trim())) {
    return { excluded: true, reason: 'invalid_video_id' };
  }
  const dur = Number(params.durationSeconds ?? 0);
  if (!Number.isFinite(dur) || dur < 90 || dur > 480) {
    return { excluded: true, reason: 'duration_out_of_range' };
  }

  const combinedMeta = [params.rawTitle, params.title, params.channelTitle, params.albumTitle]
    .filter(Boolean)
    .join(' ');
  const rawOrTitle = [params.rawTitle, params.title].filter(Boolean).join(' ');

  if (EXCLUDED_CONTENT_REGEX.test(combinedMeta) || HARD_DERIVATIVE_OR_PROMO_REGEX.test(rawOrTitle)) {
    return { excluded: true, reason: 'excluded_content_type' };
  }

  const isVideoTitle = isExcludedAudioTitle(rawOrTitle);
  if (isVideoTitle && !params.allowVideoFallback) {
    return { excluded: true, reason: 'excluded_video_title', isAudioFallback: true };
  }

  const combinedRegion = [
    params.rawTitle,
    params.title,
    params.channelTitle,
    params.artistName,
    params.albumTitle,
    params.rightsHolder,
    params.genre,
  ]
    .filter(Boolean)
    .join(' ');
  if (EXCLUDED_REGION_REGEX.test(combinedRegion)) {
    return { excluded: true, reason: 'excluded_region' };
  }

  if (!params.artistName || isGenericOrLabelName(params.artistName)) {
    return { excluded: true, reason: 'missing_or_generic_artist' };
  }

  return { excluded: false, isAudioFallback: isVideoTitle };
}

export function isExcludedRegionText(text: string): boolean {
  return EXCLUDED_REGION_REGEX.test(text);
}

/**
 * Classifies a track into one of the four permitted Indian film industries:
 * Tollywood, Bollywood, Kollywood, or Sandalwood. Returns null for excluded regions or unknown.
 */
export function classifyTrackIndustry(params: {
  title?: string;
  rawTitle?: string;
  artistName?: string;
  albumTitle?: string;
  genre?: string;
  channelTitle?: string;
  industry?: FilmIndustry;
  hintIndustry?: FilmIndustry;
}): FilmIndustry | null {
  const haystack = [
    params.rawTitle,
    params.title,
    params.artistName,
    params.albumTitle,
    params.genre,
    params.channelTitle,
  ]
    .filter(Boolean)
    .join(' ');

  if (EXCLUDED_REGION_REGEX.test(haystack)) {
    return null;
  }

  if (params.industry && FOUR_INDUSTRIES.includes(params.industry)) {
    return params.industry;
  }

  // Score keyword matches first
  let bestIndustry: FilmIndustry | null = null;
  let bestHits = 0;

  for (const ind of FOUR_INDUSTRIES) {
    let hits = 0;
    for (const re of INDUSTRY_KEYWORDS[ind]) {
      if (re.test(haystack)) hits += 2;
    }
    for (const art of CURATED_INDUSTRY_ARTISTS[ind]) {
      if (artistTokensMatch(params.artistName || '', art)) hits += 2;
      else if (artistTokensMatch(haystack, art)) hits += 1;
    }
    if (params.hintIndustry === ind && hits > 0) {
      hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestIndustry = ind;
    }
  }

  if (bestIndustry) return bestIndustry;
  return params.hintIndustry ?? null;
}

export function isFourIndustryTrack(track: Track): boolean {
  if (!isResolvableCatalogTrack(track)) return false;
  if (isPlayableYouTubeTrack(track)) {
    const check = isExcludedTrendingCandidate({
      title: track.title,
      artistName: track.artistName,
      albumTitle: track.albumTitle,
      rightsHolder: track.rights?.rightsHolder,
      durationSeconds: track.durationSeconds,
      youtubeVideoId: track.youtubeVideoId,
      genre: track.genre,
    });
    if (check.excluded) return false;
  } else {
    const combined = `${track.title} ${track.artistName} ${track.albumTitle} ${track.genre}`;
    if (EXCLUDED_REGION_REGEX.test(combined) || EXCLUDED_CONTENT_REGEX.test(combined)) {
      return false;
    }
    if (!track.artistName || isGenericOrLabelName(track.artistName)) {
      return false;
    }
  }
  return (
    classifyTrackIndustry({
      title: track.title,
      artistName: track.artistName,
      albumTitle: track.albumTitle,
      genre: track.genre,
      channelTitle: track.rights?.rightsHolder,
      industry: track.industry,
    }) !== null
  );
}

export function scoreIndustryTrack(params: {
  chartRank?: number;
  viewCount: number;
  publishedAt?: string;
  nowMs?: number;
  artistName: string;
  channelTitle?: string;
  industry: FilmIndustry;
  userTopArtists?: string[];
}): number {
  const nowMs = params.nowMs ?? Date.now();
  const parsedTs = params.publishedAt ? Date.parse(params.publishedAt) : NaN;
  const ageDays = Number.isFinite(parsedTs)
    ? Math.max(1, (nowMs - parsedTs) / (24 * 60 * 60 * 1000))
    : 120;

  // 1. iTunes / Apple Music chart rank score
  const chartScore =
    params.chartRank && params.chartRank > 0
      ? Math.max(0, 55 - Math.min(50, params.chartRank)) * 1.6
      : 0;

  // 2. YouTube view velocity
  const viewsPerDay = Math.max(0, params.viewCount) / ageDays;
  const velocityScore = Math.min(40, Math.log10(1 + viewsPerDay) * 8);

  // 3. Recency score
  const recencyScore = ageDays <= 30 ? 18 : ageDays <= 180 ? 12 : ageDays <= 365 ? 7 : 2;

  // 4. Curated industry artist bonus
  const isCurated = CURATED_INDUSTRY_ARTISTS[params.industry].some((a) =>
    artistTokensMatch(params.artistName, a)
  );
  const curatedBonus = isCurated ? 16 : 0;

  // 5. Official Indian label bonus
  const labelBonus = params.channelTitle && isOfficialLabelChannel(params.channelTitle) ? 10 : 0;

  // 6. User taste affinity bonus
  const userTasteBonus = (params.userTopArtists ?? []).some((ua) =>
    artistTokensMatch(params.artistName, ua)
  )
    ? 14
    : 0;

  return chartScore + velocityScore + recencyScore + curatedBonus + labelBonus + userTasteBonus;
}

export function buildBalancedAllIndustriesTop20(
  byIndustry: Record<FilmIndustry, Track[]>,
  targetTotal = 20
): Track[] {
  const perIndustryQuota = Math.ceil(targetTotal / FOUR_INDUSTRIES.length);
  const seenVid = new Set<string>();
  const seenTitleArtist = new Set<string>();
  const buckets: Record<FilmIndustry, Track[]> = {
    tollywood: [...(byIndustry.tollywood ?? [])],
    bollywood: [...(byIndustry.bollywood ?? [])],
    kollywood: [...(byIndustry.kollywood ?? [])],
    sandalwood: [...(byIndustry.sandalwood ?? [])],
  };

  const result: Track[] = [];
  const takeUniqueFrom = (list: Track[]): Track | null => {
    while (list.length > 0) {
      const candidate = list.shift()!;
      const vidKey = candidate.youtubeVideoId || candidate.id;
      const taKey = `${normalizeMatchText(candidate.title)}::${normalizeMatchText(candidate.artistName)}`;
      if (seenVid.has(vidKey) || seenTitleArtist.has(taKey)) continue;
      seenVid.add(vidKey);
      seenTitleArtist.add(taKey);
      return candidate;
    }
    return null;
  };

  // First pass: round-robin up to perIndustryQuota (5) from each of the 4 industries
  for (let round = 0; round < perIndustryQuota && result.length < targetTotal; round++) {
    for (const ind of FOUR_INDUSTRIES) {
      if (result.length >= targetTotal) break;
      const next = takeUniqueFrom(buckets[ind]);
      if (next) result.push(next);
    }
  }

  // Second pass: if any industry returned < 5 tracks, backfill evenly up to targetTotal
  let progressed = true;
  while (result.length < targetTotal && progressed) {
    progressed = false;
    for (const ind of FOUR_INDUSTRIES) {
      if (result.length >= targetTotal) break;
      const next = takeUniqueFrom(buckets[ind]);
      if (next) {
        result.push(next);
        progressed = true;
      }
    }
  }

  return result;
}

export function matchesNotInterested(
  track: Pick<Track, 'id' | 'title' | 'artistName' | 'youtubeVideoId'>,
  notInterestedTrackIds: string[] = [],
  notInterestedArtists: string[] = []
): boolean {
  if (notInterestedTrackIds.includes(track.id)) return true;
  if (track.youtubeVideoId && notInterestedTrackIds.includes(`yt-${track.youtubeVideoId}`)) {
    return true;
  }
  const normTrackArtist = normalizeMatchText(track.artistName);
  if (
    normTrackArtist &&
    notInterestedArtists.some((a) => {
      const na = normalizeMatchText(a);
      return na && (normTrackArtist === na || normTrackArtist.includes(na) || na.includes(normTrackArtist));
    })
  ) {
    return true;
  }
  return false;
}

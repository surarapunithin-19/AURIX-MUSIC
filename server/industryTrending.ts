import type { FilmIndustry, IndustryFilter, Track } from '../src/types/aurix.ts';
import {
  buildBalancedAllIndustriesTop20,
  classifyTrackIndustry,
  cleanYouTubeSongTitle,
  CURATED_INDUSTRY_ARTISTS,
  extractRealArtistName,
  FOUR_INDUSTRIES,
  isExcludedRegionText,
  isExcludedTrendingCandidate,
  isOfficialLabelChannel,
  normalizeMatchText,
  scoreIndustryTrack,
} from '../src/utils/industryTrending.ts';
import {
  dedupeRebelwoodTracks,
  isDiscoverablePrabhasTeluguAlbum,
  isScoreOnlyAlbumTitle,
  normalizeRebelwoodTrackFromLookup,
  PRABHAS_SEED_FILMS,
  selectBestAlbumForSeedFilm,
  sortRebelwoodTracks,
  type ItunesAlbumSearchItem,
  type ItunesLookupSongItem,
} from '../src/utils/rebelwood.ts';
import {
  ALLU_ARJUN_SEED_FILMS,
  dedupeBhaaiTracks,
  isBhaaiCompilationTitle,
  isDiscoverableAlluArjunTeluguAlbum,
  normalizeBhaaiTrackFromLookup,
  selectBestAlbumForAlluArjunFilm,
  sortBhaaiTracks,
} from '../src/utils/bhaai.ts';
import {
  dedupeBobTracks,
  isBobCompilationTitle,
  isDiscoverableMaheshBabuTeluguAlbum,
  MAHESH_BABU_SEED_FILMS,
  normalizeBobTrackFromLookup,
  selectBestAlbumForMaheshBabuFilm,
  sortBobTracks,
} from '../src/utils/bob.ts';
import {
  classifyYouTubeAudioCandidate,
  scoreDurationMatch,
} from '../src/utils/audioMatching.ts';
import {
  decodeYouTubeEntities,
  isSafeYouTubeThumbnail,
} from '../src/utils/youtubeParsing.ts';
import { isPlayableYouTubeTrack } from '../src/utils/audioSync.ts';
import {
  fetchYouTubePlaylistVideos,
  getYouTubeApiKeys,
  OFFICIAL_LABEL_UPLOAD_PLAYLISTS,
  type YouTubeVideoItemDetails,
} from './youtube.ts';
import { QUOTA_LIMITED_USER_MESSAGE, youtubeQuota } from './youtubeQuota.ts';

export const INDUSTRY_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const REBELWOOD_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface ItunesChartCandidate {
  title: string;
  artistName: string;
  albumTitle: string;
  artworkUrl: string;
  durationSeconds: number;
  genre: string;
  publishedAt?: string;
  chartRank?: number;
  industry: FilmIndustry;
}

export type YouTubeVideoCandidate = YouTubeVideoItemDetails;

export interface CachedIndustryEntry {
  tracks: Track[];
  fetchedAtMs: number;
  expiresAtMs: number;
  quotaLimited?: boolean;
  notice?: string | null;
}

export type PersistedIndustryCacheSnapshot = Partial<Record<IndustryFilter, CachedIndustryEntry>>;

const industryCache = new Map<IndustryFilter, CachedIndustryEntry>();
const inFlightRefresh = new Map<IndustryFilter, Promise<unknown>>();
let industryPersistHandler: ((snapshot: PersistedIndustryCacheSnapshot) => void) | null = null;

export function setIndustryTrendingPersistHandler(
  handler: ((snapshot: PersistedIndustryCacheSnapshot) => void) | null
): void {
  industryPersistHandler = handler;
}

export function exportIndustryTrendingCache(): PersistedIndustryCacheSnapshot {
  const out: PersistedIndustryCacheSnapshot = {};
  for (const [key, entry] of industryCache.entries()) {
    if (entry && Array.isArray(entry.tracks) && entry.tracks.length > 0) {
      out[key] = entry;
    }
  }
  return out;
}

export function hydrateIndustryTrendingCache(
  snapshot?: PersistedIndustryCacheSnapshot | null
): number {
  if (!snapshot || typeof snapshot !== 'object') return 0;
  let loaded = 0;
  for (const key of ['all', ...FOUR_INDUSTRIES, 'rebelwood', 'bhaai', 'bob'] as const) {
    const entry = snapshot[key];
    if (
      entry &&
      Array.isArray(entry.tracks) &&
      entry.tracks.length > 0 &&
      Number.isFinite(entry.fetchedAtMs) &&
      Number.isFinite(entry.expiresAtMs)
    ) {
      industryCache.set(key, entry);
      loaded += 1;
    }
  }
  return loaded;
}

function notifyIndustryCachePersisted(): void {
  if (!industryPersistHandler) return;
  try {
    industryPersistHandler(exportIndustryTrendingCache());
  } catch {
    // Non-fatal persistence hook failure
  }
}

export function clearIndustryTrendingCacheForTest(): void {
  industryCache.clear();
  inFlightRefresh.clear();
}

export function normalizeIndustryFilter(raw?: string | null): IndustryFilter {
  const clean = String(raw || 'all').trim().toLowerCase();
  if (clean === 'tollywood' || clean === 'telugu') return 'tollywood';
  if (clean === 'bollywood' || clean === 'hindi') return 'bollywood';
  if (clean === 'kollywood' || clean === 'tamil') return 'kollywood';
  if (clean === 'sandalwood' || clean === 'kannada') return 'sandalwood';
  if (clean === 'rebelwood' || clean === 'rebel wood' || clean === 'prabhas') return 'rebelwood';
  if (clean === 'bhaai' || clean === 'allu arjun' || clean === 'icon star') return 'bhaai';
  if (clean === 'bob' || clean === 'mahesh babu' || clean === 'ssmb' || clean === 'superstar') return 'bob';
  return 'all';
}

function upscaleItunesArt(url?: string): string {
  if (!url) return '';
  return url
    .replace(/\/\d+x\d+bb\./, '/600x600bb.')
    .replace(/^http:\/\//i, 'https://');
}

function slugifyId(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'track'
  );
}

function isCleanItunesCandidate(
  title: string,
  artistName: string,
  genre: string,
  durationSeconds: number
): boolean {
  if (!title.trim() || !artistName.trim()) return false;
  if (durationSeconds > 0 && (durationSeconds < 90 || durationSeconds > 480)) return false;
  const combined = `${title} ${artistName} ${genre}`;
  if (isExcludedRegionText(combined)) return false;
  if (
    /(?:#video\b|#shorts?\b|\bdj\s*remix\b|\bremix\b|\bmashup\b|\bkaraoke\b|\bcover\s*(?:song|version|by)\b|\bslowed\s*(?:&|and)?\s*reverb\b|\b8d\s*audio\b|\bringtone\b|\bjukebox\b)/i.test(
      combined
    )
  ) {
    return false;
  }
  return true;
}

/**
 * Fetches Apple Music / iTunes India RSS top 50 songs chart (zero YouTube quota).
 */
export async function fetchAppleMusicIndiaRssCandidates(
  fetchFn: typeof fetch = fetch
): Promise<ItunesChartCandidate[]> {
  const results: ItunesChartCandidate[] = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const resp = await fetchFn(
      'https://rss.applemarketingtools.com/api/v2/in/music/most-played/50/songs.json',
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        feed?: {
          results?: Array<{
            name?: string;
            artistName?: string;
            collectionName?: string;
            artworkUrl100?: string;
            releaseDate?: string;
            genres?: Array<{ name?: string }>;
          }>;
        };
      };
      const items = data.feed?.results ?? [];
      items.forEach((item, idx) => {
        const title = cleanYouTubeSongTitle(item.name || '');
        const artistName = (item.artistName || '').trim();
        const genre = item.genres?.[0]?.name || '';
        if (!isCleanItunesCandidate(title, artistName, genre, 210)) return;
        const industry = classifyTrackIndustry({
          title,
          artistName,
          albumTitle: item.collectionName,
          genre,
        });
        if (!industry) return;
        results.push({
          title,
          artistName,
          albumTitle: item.collectionName || `${title} — Single`,
          artworkUrl: upscaleItunesArt(item.artworkUrl100),
          durationSeconds: 210,
          genre,
          publishedAt: item.releaseDate,
          chartRank: idx + 1,
          industry,
        });
      });
      if (results.length > 0) return results;
    }

    const fallbackResp = await fetchFn(
      'https://itunes.apple.com/in/rss/topsongs/limit=50/json',
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    if (fallbackResp.ok) {
      const json = (await fallbackResp.json()) as {
        feed?: {
          entry?: Array<{
            'im:name'?: { label?: string };
            'im:artist'?: { label?: string };
            'im:collection'?: { 'im:name'?: { label?: string } };
            'im:image'?: Array<{ label?: string }>;
            'im:releaseDate'?: { label?: string };
            category?: { attributes?: { label?: string } };
          }>;
        };
      };
      (json.feed?.entry ?? []).forEach((entry, idx) => {
        const title = cleanYouTubeSongTitle(entry['im:name']?.label || '');
        const artistName = (entry['im:artist']?.label || '').trim();
        const albumTitle = entry['im:collection']?.['im:name']?.label || `${title} — Single`;
        const genre = entry.category?.attributes?.label || '';
        if (!isCleanItunesCandidate(title, artistName, genre, 210)) return;
        const industry = classifyTrackIndustry({ title, artistName, albumTitle, genre });
        if (!industry) return;
        const images = entry['im:image'] ?? [];
        const rawArt = images[images.length - 1]?.label || '';
        results.push({
          title,
          artistName,
          albumTitle,
          artworkUrl: upscaleItunesArt(rawArt),
          durationSeconds: 210,
          genre,
          publishedAt: entry['im:releaseDate']?.label,
          chartRank: idx + 1,
          industry,
        });
      });
    }
  } catch {
    // Soft fallback to iTunes Search queries below
  } finally {
    clearTimeout(timer);
  }

  return results;
}

const INDUSTRY_ITUNES_QUERIES: Record<FilmIndustry, readonly string[]> = {
  tollywood: [
    'Telugu top songs',
    'Tollywood latest hits',
    ...CURATED_INDUSTRY_ARTISTS.tollywood.slice(0, 6).map((a) => `${a} Telugu`),
  ],
  bollywood: [
    'Hindi top songs',
    'Bollywood latest hits',
    ...CURATED_INDUSTRY_ARTISTS.bollywood.slice(0, 6),
  ],
  kollywood: [
    'Tamil top songs',
    'Kollywood latest hits',
    ...CURATED_INDUSTRY_ARTISTS.kollywood.slice(0, 6).map((a) => `${a} Tamil`),
  ],
  sandalwood: [
    'Kannada top songs',
    'Sandalwood latest hits',
    ...CURATED_INDUSTRY_ARTISTS.sandalwood.slice(0, 6).map((a) => `${a} Kannada`),
  ],
};

/**
 * Fetches rich original-artist candidates from iTunes Search API (country=IN) for one industry.
 * Zero YouTube API quota used.
 */
export async function fetchItunesIndustryCandidates(
  industry: FilmIndustry,
  rssCandidates: ItunesChartCandidate[] = [],
  fetchFn: typeof fetch = fetch
): Promise<ItunesChartCandidate[]> {
  const deduped = new Map<string, ItunesChartCandidate>();

  for (const rssItem of rssCandidates) {
    if (rssItem.industry !== industry) continue;
    const key = `${normalizeMatchText(rssItem.title)}::${normalizeMatchText(rssItem.artistName)}`;
    if (!deduped.has(key)) deduped.set(key, rssItem);
  }

  const queries = INDUSTRY_ITUNES_QUERIES[industry];
  await Promise.all(
    queries.map(async (term) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const url = new URL('https://itunes.apple.com/search');
        url.searchParams.set('term', term);
        url.searchParams.set('country', 'in');
        url.searchParams.set('media', 'music');
        url.searchParams.set('entity', 'song');
        url.searchParams.set('limit', '12');

        const resp = await fetchFn(url.toString(), {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) return;
        const payload = (await resp.json()) as {
          results?: Array<{
            trackName?: string;
            artistName?: string;
            collectionName?: string;
            artworkUrl100?: string;
            primaryGenreName?: string;
            trackTimeMillis?: number;
            releaseDate?: string;
          }>;
        };

        for (const r of payload.results ?? []) {
          const title = cleanYouTubeSongTitle(r.trackName || '');
          const artistName = (r.artistName || '').trim();
          const genre = r.primaryGenreName || '';
          const durationSeconds = r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : 210;
          if (!isCleanItunesCandidate(title, artistName, genre, durationSeconds)) continue;

          const detected = classifyTrackIndustry({
            title,
            artistName,
            albumTitle: r.collectionName,
            genre,
            hintIndustry: industry,
          });
          if (detected !== industry) continue;

          const key = `${normalizeMatchText(title)}::${normalizeMatchText(artistName)}`;
          if (!deduped.has(key)) {
            deduped.set(key, {
              title,
              artistName,
              albumTitle: r.collectionName || `${title} — Single`,
              artworkUrl: upscaleItunesArt(r.artworkUrl100),
              durationSeconds,
              genre,
              publishedAt: r.releaseDate,
              industry,
            });
          }
        }
      } catch {
        // Ignore single iTunes query failure
      } finally {
        clearTimeout(timer);
      }
    })
  );

  const curated = CURATED_INDUSTRY_ARTISTS[industry];
  return Array.from(deduped.values()).sort((a, b) => {
    const aChart = a.chartRank ? 100 - a.chartRank : 0;
    const bChart = b.chartRank ? 100 - b.chartRank : 0;
    if (bChart !== aChart) return bChart - aChart;

    const aCurated = curated.some((c) => normalizeMatchText(a.artistName).includes(normalizeMatchText(c)))
      ? 20
      : 0;
    const bCurated = curated.some((c) => normalizeMatchText(b.artistName).includes(normalizeMatchText(c)))
      ? 20
      : 0;
    if (bCurated !== aCurated) return bCurated - aCurated;

    return (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0);
  });
}

function findCachedTrackForCandidate(
  candidate: ItunesChartCandidate,
  cachedCatalog: Track[]
): Track | null {
  const targetTitle = normalizeMatchText(candidate.title);
  const targetArtist = normalizeMatchText(candidate.artistName);
  if (!targetTitle) return null;

  let bestMatch: Track | null = null;
  let bestScore = -1000;

  for (const track of cachedCatalog) {
    if (track.approvalStatus !== 'approved' || !isPlayableYouTubeTrack(track)) continue;
    if (track.durationSeconds < 90 || track.durationSeconds > 480) continue;
    const tTitle = normalizeMatchText(track.title);
    const tArtist = normalizeMatchText(track.artistName);
    const titleOk = tTitle === targetTitle || tTitle.includes(targetTitle) || targetTitle.includes(tTitle);
    const artistOk = !targetArtist || tArtist.includes(targetArtist) || targetArtist.includes(tArtist);
    if (!titleOk || !artistOk) continue;

    const audioBonus = track.isAudioFallback ? -150 : track.audioMatchTier === 'topic' ? 200 : 120;
    const durBonus = scoreDurationMatch(track.durationSeconds, candidate.durationSeconds);
    const total = audioBonus + durBonus;
    if (total > bestScore) {
      bestScore = total;
      bestMatch = {
        ...track,
        title: candidate.title,
        artistName: candidate.artistName,
        albumTitle: candidate.albumTitle || track.albumTitle,
        coverUrl: candidate.artworkUrl || track.coverUrl,
        industry: candidate.industry,
        isTrending: true,
        needsVideoResolution: false,
      };
    }
  }
  return bestMatch;
}

function matchYouTubeVideoToItunesCandidate(
  video: YouTubeVideoCandidate,
  itunesList: ItunesChartCandidate[]
): ItunesChartCandidate | null {
  const cleanTitle = normalizeMatchText(cleanYouTubeSongTitle(video.title));
  const fullMeta = normalizeMatchText(`${video.title} ${video.channelTitle}`);
  if (!cleanTitle) return null;

  for (const cand of itunesList) {
    const cTitle = normalizeMatchText(cand.title);
    const cTitleCore = normalizeMatchText(cand.title.replace(/\([^)]*\)/g, ''));
    const cArtist = normalizeMatchText(cand.artistName);
    if (!cTitleCore || cTitleCore.length < 3) continue;

    const titleMatched =
      cleanTitle.includes(cTitle) ||
      (cTitleCore.length >= 4 && cleanTitle.includes(cTitleCore));
    if (!titleMatched) continue;

    const artistMatched =
      !cArtist ||
      fullMeta.includes(cArtist) ||
      isOfficialLabelChannel(video.channelTitle);
    if (artistMatched) return cand;
  }
  return null;
}

function industryDisplayName(industry: FilmIndustry): string {
  if (industry === 'tollywood') return 'Tollywood';
  if (industry === 'bollywood') return 'Bollywood';
  if (industry === 'kollywood') return 'Kollywood';
  return 'Sandalwood';
}

function buildItunesResolvableTrendingTrack(cand: ItunesChartCandidate): { track: Track; score: number } {
  const artistSlug = slugifyId(cand.artistName);
  const trackSlug = slugifyId(`${cand.title}-${cand.artistName}`);
  const track: Track = {
    id: `it-tr-${cand.industry}-${trackSlug}`,
    externalId: `itunes:${cand.industry}:${trackSlug}`,
    source: 'itunes',
    youtubeVideoId: undefined,
    needsVideoResolution: true,
    albumId: `it-alb-${slugifyId(cand.albumTitle)}`,
    albumTitle: cand.albumTitle || `${cand.title} — Single`,
    artistId: `yt-art-${artistSlug}`,
    artistName: cand.artistName,
    title: cand.title,
    durationSeconds: cand.durationSeconds || 210,
    audioUrl: '',
    coverUrl: cand.artworkUrl,
    genre: industryDisplayName(cand.industry),
    moods: ['full-length', cand.industry],
    region: 'India',
    industry: cand.industry,
    playCount: cand.chartRank ? Math.max(15000, (60 - cand.chartRank) * 2500) : 25000,
    isTrending: true,
    approvalStatus: 'approved',
    isExternal: true,
    externalSource: 'iTunes Catalog',
    rights: {
      licenseType: 'Official Music Catalog',
      rightsHolder: cand.artistName,
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: cand.publishedAt || new Date().toISOString(),
  };

  const score =
    scoreIndustryTrack({
      chartRank: cand.chartRank,
      viewCount: track.playCount,
      publishedAt: cand.publishedAt,
      artistName: cand.artistName,
      industry: cand.industry,
    }) - 15; // Slightly below already-cached YouTube matches so cached tracks float up

  return { track, score };
}

function buildResolvedIndustryTrack(params: {
  video: YouTubeVideoCandidate;
  itunes?: ItunesChartCandidate | null;
  industry: FilmIndustry;
  allowVideoFallback?: boolean;
}): { track: Track; score: number } | null {
  const { video, itunes, industry, allowVideoFallback } = params;
  if (!video.embeddable) return null;

  const cleanTitle = itunes?.title || cleanYouTubeSongTitle(video.title);
  const artistName = extractRealArtistName({
    itunesArtist: itunes?.artistName,
    rawTitle: video.title,
    rawChannelTitle: video.channelTitle,
  });

  const check = isExcludedTrendingCandidate({
    title: cleanTitle,
    rawTitle: video.title,
    channelTitle: video.channelTitle,
    artistName,
    durationSeconds: video.durationSeconds,
    youtubeVideoId: video.id,
    genre: itunes?.genre || industry,
    allowVideoFallback,
  });
  if (check.excluded) return null;

  const detectedIndustry = classifyTrackIndustry({
    title: cleanTitle,
    rawTitle: video.title,
    artistName,
    albumTitle: itunes?.albumTitle,
    genre: itunes?.genre,
    channelTitle: video.channelTitle,
    hintIndustry: industry,
  });
  if (detectedIndustry !== industry) return null;

  const audioClass = classifyYouTubeAudioCandidate(video.title, video.channelTitle);
  const artistSlug = slugifyId(artistName);

  const coverUrl =
    itunes?.artworkUrl && isSafeYouTubeThumbnail(itunes.artworkUrl)
      ? itunes.artworkUrl
      : isSafeYouTubeThumbnail(video.thumbnailUrl)
        ? video.thumbnailUrl!
        : `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;

  const track: Track = {
    id: `yt-${video.id}`,
    externalId: `youtube:${video.id}`,
    source: 'youtube',
    youtubeVideoId: video.id,
    needsVideoResolution: false,
    albumId: `yt-alb-${video.id}`,
    albumTitle: itunes?.albumTitle || `${cleanTitle} — Single`,
    artistId: `yt-art-${artistSlug}`,
    artistName,
    title: cleanTitle,
    durationSeconds: video.durationSeconds,
    audioUrl: `https://www.youtube.com/watch?v=${video.id}`,
    coverUrl,
    genre: industryDisplayName(industry),
    moods: ['full-length', industry],
    region: 'India',
    industry,
    audioMatchTier: audioClass.tier,
    isAudioFallback: Boolean(audioClass.isAudioFallback || check.isAudioFallback),
    playCount: Math.max(1000, video.viewCount || 25000),
    isTrending: true,
    approvalStatus: 'approved',
    isExternal: true,
    externalSource: 'YouTube Official Embed',
    rights: {
      licenseType: 'YouTube Official Embed',
      licenseUrl: `https://www.youtube.com/watch?v=${video.id}`,
      rightsHolder: decodeYouTubeEntities(video.channelTitle || artistName),
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: video.publishedAt || itunes?.publishedAt || new Date().toISOString(),
  };

  const baseScore = scoreIndustryTrack({
    chartRank: itunes?.chartRank,
    viewCount: video.viewCount,
    publishedAt: video.publishedAt || itunes?.publishedAt,
    artistName,
    channelTitle: video.channelTitle,
    industry,
  });

  const audioTierScore = audioClass.tierPriority * 0.25;
  const durationScore = itunes?.durationSeconds
    ? scoreDurationMatch(video.durationSeconds, itunes.durationSeconds) * 0.35
    : 0;

  return { track, score: baseScore + audioTierScore + durationScore };
}

export interface IndustryTrendingDeps {
  apiKey?: string | null;
  cachedCatalog?: Track[];
  getCachedMatch?: (title: string, artist: string) => Track | null;
  onMatchedVideo?: (title: string, artist: string, track: Track) => void;
  fetchAppleRss?: () => Promise<ItunesChartCandidate[]>;
  fetchItunesIndustry?: (
    industry: FilmIndustry,
    rssCandidates: ItunesChartCandidate[]
  ) => Promise<ItunesChartCandidate[]>;
  fetchItunesAlbums?: (term: string, limit?: number) => Promise<ItunesAlbumSearchItem[]>;
  fetchItunesAlbumTracks?: (collectionId: number) => Promise<ItunesLookupSongItem[]>;
  includeBgm?: boolean;
  /**
   * Low-cost label playlist loader (playlistItems.list 1 unit + videos.list 1 unit).
   * Trending NEVER calls YouTube search.list (100 units).
   */
  fetchLabelPlaylist?: (
    playlistId: string
  ) => Promise<{ videos: YouTubeVideoCandidate[]; quotaLimited?: boolean }>;
  onResolvedTracks?: (tracks: Track[]) => void;
  nowMs?: number;
  forceRefresh?: boolean;
}

async function refreshSingleIndustryTop20(
  industry: FilmIndustry,
  rssCandidates: ItunesChartCandidate[],
  deps: IndustryTrendingDeps
): Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null }> {
  const nowMs = deps.nowMs ?? Date.now();
  const cached = industryCache.get(industry);
  if (!deps.forceRefresh && cached && cached.expiresAtMs > nowMs && cached.tracks.length > 0) {
    return {
      tracks: cached.tracks,
      quotaLimited: Boolean(cached.quotaLimited),
      notice: cached.notice ?? null,
    };
  }

  const itunesCandidates = await (deps.fetchItunesIndustry
    ? deps.fetchItunesIndustry(industry, rssCandidates)
    : fetchItunesIndustryCandidates(industry, rssCandidates));

  const catalog = deps.cachedCatalog ?? [];
  const scoredByKey = new Map<string, { track: Track; score: number }>();
  const seenSongArtist = new Set<string>();

  const registerResolved = (resolved: { track: Track; score: number } | null) => {
    if (!resolved) return;
    const songKey = `${normalizeMatchText(resolved.track.title)}::${normalizeMatchText(resolved.track.artistName)}`;
    if (!songKey || songKey === '::') return;
    const dedupeKey = resolved.track.youtubeVideoId || songKey;
    if (seenSongArtist.has(songKey)) return;
    const existing = scoredByKey.get(dedupeKey);
    if (!existing || resolved.score > existing.score) {
      scoredByKey.set(dedupeKey, resolved);
      seenSongArtist.add(songKey);
    }
  };

  // Step 1: Zero-quota permanent video-ID match cache & catalog lookup for iTunes chart songs
  const unresolvedItunes: ItunesChartCandidate[] = [];
  for (const cand of itunesCandidates) {
    const persistentMatch = deps.getCachedMatch?.(cand.title, cand.artistName) ?? null;
    const matched =
      persistentMatch && !persistentMatch.isAudioFallback
        ? {
            ...persistentMatch,
            title: cand.title,
            artistName: cand.artistName,
            albumTitle: cand.albumTitle || persistentMatch.albumTitle,
            coverUrl: cand.artworkUrl || persistentMatch.coverUrl,
            industry: cand.industry,
            isTrending: true,
            needsVideoResolution: false,
          }
        : findCachedTrackForCandidate(cand, catalog) || persistentMatch;

    if (matched) {
      const check = isExcludedTrendingCandidate({
        title: matched.title,
        artistName: matched.artistName,
        durationSeconds: matched.durationSeconds,
        youtubeVideoId: matched.youtubeVideoId,
        genre: matched.genre,
        allowVideoFallback: matched.isAudioFallback,
      });
      if (!check.excluded) {
        registerResolved({
          track: matched,
          score:
            scoreIndustryTrack({
              chartRank: cand.chartRank,
              viewCount: matched.playCount,
              publishedAt: matched.createdAt,
              nowMs,
              artistName: matched.artistName,
              industry,
            }) +
            (matched.isAudioFallback ? -60 : 25) +
            scoreDurationMatch(matched.durationSeconds, cand.durationSeconds) * 0.35,
        });
        continue;
      }
    }
    unresolvedItunes.push(cand);
  }

  // Include pre-cached verified catalog tracks for this industry (0 quota)
  for (const t of catalog) {
    if (!isPlayableYouTubeTrack(t)) continue;
    const check = isExcludedTrendingCandidate({
      title: t.title,
      artistName: t.artistName,
      durationSeconds: t.durationSeconds,
      youtubeVideoId: t.youtubeVideoId,
      genre: t.genre,
      allowVideoFallback: t.isAudioFallback,
    });
    if (check.excluded) continue;
    const cls = classifyTrackIndustry({
      title: t.title,
      artistName: t.artistName,
      albumTitle: t.albumTitle,
      genre: t.genre,
      industry: t.industry,
    });
    if (cls === industry) {
      registerResolved({
        track: { ...t, industry, isTrending: true, needsVideoResolution: false },
        score:
          scoreIndustryTrack({
            viewCount: t.playCount,
            publishedAt: t.createdAt,
            nowMs,
            artistName: t.artistName,
            industry,
          }) + (t.isAudioFallback ? -60 : 15),
      });
    }
  }

  // Step 2: Low-cost official label uploads via `playlistItems.list` (1 unit) + `videos.list` (1 unit).
  // ZERO `search.list` calls are ever made for trending!
  const configuredKeys =
    deps.apiKey !== undefined
      ? deps.apiKey
        ? [deps.apiKey]
        : []
      : getYouTubeApiKeys();
  let quotaLimited = youtubeQuota.getStatus(nowMs).quotaLimited;

  if ((configuredKeys.length > 0 || deps.fetchLabelPlaylist) && scoredByKey.size < 20) {
    const labelPlaylists = OFFICIAL_LABEL_UPLOAD_PLAYLISTS[industry] ?? [];
    const fetchPlaylistFn =
      deps.fetchLabelPlaylist ??
      ((plId: string) =>
        fetchYouTubePlaylistVideos(plId, {
          maxResults: 25,
          apiKeys: configuredKeys,
          nowMs,
        }));

    for (const label of labelPlaylists) {
      if (scoredByKey.size >= 24) break;
      const res = await fetchPlaylistFn(label.uploadsPlaylistId);
      if (res.quotaLimited) {
        quotaLimited = true;
        break;
      }
      for (const vid of res.videos) {
        const itunesMatch = matchYouTubeVideoToItunesCandidate(vid, itunesCandidates);
        const resolved = buildResolvedIndustryTrack({
          video: vid,
          itunes: itunesMatch,
          industry,
          allowVideoFallback: false,
        });
        if (resolved) {
          deps.onMatchedVideo?.(resolved.track.title, resolved.track.artistName, resolved.track);
          registerResolved(resolved);
        }
      }
    }
  }

  // Step 3: Fill remaining Top-20 slots from iTunes chart songs (0 YouTube quota; resolves lazily on tap)
  for (const cand of unresolvedItunes) {
    if (scoredByKey.size >= 20) break;
    const songKey = `${normalizeMatchText(cand.title)}::${normalizeMatchText(cand.artistName)}`;
    if (seenSongArtist.has(songKey)) continue;
    registerResolved(buildItunesResolvableTrendingTrack(cand));
  }

  const sortedTop20 = Array.from(scoredByKey.values())
    .sort((a, b) => b.score - a.score || b.track.playCount - a.track.playCount)
    .map((entry) => entry.track)
    .slice(0, 20);

  const playableResolved = sortedTop20.filter((t) => isPlayableYouTubeTrack(t));
  const notice = quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null;

  if (sortedTop20.length > 0) {
    if (playableResolved.length > 0) {
      deps.onResolvedTracks?.(playableResolved);
    }
    industryCache.set(industry, {
      tracks: sortedTop20,
      fetchedAtMs: nowMs,
      expiresAtMs: nowMs + INDUSTRY_CACHE_TTL_MS,
      quotaLimited,
      notice,
    });
    notifyIndustryCachePersisted();
    return { tracks: sortedTop20, quotaLimited, notice };
  }

  // Refresh failed or returned nothing -> serve last cached list if available
  if (cached && cached.tracks.length > 0) {
    return { tracks: cached.tracks, quotaLimited, notice };
  }

  return { tracks: [], quotaLimited, notice };
}

async function searchItunesAlbumsDefault(
  term: string,
  limit = 10,
  fetchFn: typeof fetch = fetch
): Promise<ItunesAlbumSearchItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', term);
    url.searchParams.set('country', 'in');
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'album');
    url.searchParams.set('limit', String(limit));

    const resp = await fetchFn(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return [];
    const payload = (await resp.json()) as { results?: ItunesAlbumSearchItem[] };
    return Array.isArray(payload.results) ? payload.results : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function lookupItunesAlbumSongsDefault(
  collectionId: number,
  fetchFn: typeof fetch = fetch
): Promise<ItunesLookupSongItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL('https://itunes.apple.com/lookup');
    url.searchParams.set('id', String(collectionId));
    url.searchParams.set('entity', 'song');
    url.searchParams.set('country', 'in');

    const resp = await fetchFn(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) return [];
    const payload = (await resp.json()) as { results?: ItunesLookupSongItem[] };
    return Array.isArray(payload.results) ? payload.results : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function runInBatches<T, R>(
  items: readonly T[],
  batchSize: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const settled = await Promise.all(chunk.map(worker));
    out.push(...settled);
  }
  return out;
}

/**
 * Builds the Prabhas Telugu ("Rebelwood") soundtrack catalog strictly from iTunes Search + Album Lookup.
 * ZERO YouTube Search API calls are made; tracks resolve lazily on playback tap via /api/tracks/resolve.
 */
async function buildFreshRebelwood(
  deps: IndustryTrendingDeps
): Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }> {
  const existing = inFlightRefresh.get('rebelwood') as
    | Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }>
    | undefined;
  if (existing) return existing;

  const task = (async () => {
    const nowMs = deps.nowMs ?? Date.now();
    const cached = industryCache.get('rebelwood');
    if (!deps.forceRefresh && cached && cached.expiresAtMs > nowMs && cached.tracks.length > 0) {
      return {
        tracks: cached.tracks,
        quotaLimited: false,
        notice: null,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
      };
    }

    const searchAlbums = deps.fetchItunesAlbums ?? ((term, limit) => searchItunesAlbumsDefault(term, limit));
    const lookupAlbumTracks =
      deps.fetchItunesAlbumTracks ?? ((id) => lookupItunesAlbumSongsDefault(id));

    interface MatchedFilmAlbum {
      collectionId: number;
      movieTitle: string;
      movieYear: number;
      composers: readonly string[];
      artworkUrl?: string;
    }

    const matchedByCollectionId = new Map<number, MatchedFilmAlbum>();
    const knownMovieNorms = new Set<string>();
    for (const film of PRABHAS_SEED_FILMS) {
      knownMovieNorms.add(normalizeMatchText(film.canonicalTitle));
      for (const alias of film.aliases) {
        knownMovieNorms.add(normalizeMatchText(alias));
      }
    }

    // 1. Verify each film in the seed list against iTunes album search (skip films without a soundtrack)
    await runInBatches(PRABHAS_SEED_FILMS, 5, async (film) => {
      const candidates: ItunesAlbumSearchItem[] = [];
      for (const term of film.searchTerms) {
        const res = await searchAlbums(term, 8);
        candidates.push(...res);
        const matchInRes = selectBestAlbumForSeedFilm(res, film);
        if (matchInRes && !isScoreOnlyAlbumTitle(matchInRes.collectionName)) break;
      }
      const best = selectBestAlbumForSeedFilm(candidates, film);
      if (best && !matchedByCollectionId.has(best.collectionId)) {
        matchedByCollectionId.set(best.collectionId, {
          collectionId: best.collectionId,
          movieTitle: film.canonicalTitle,
          movieYear: film.year,
          composers: film.composers,
          artworkUrl: best.artworkUrl100,
        });
      }
    });

    // 2. Automatically pick up newer Prabhas releases by searching for his name on iTunes
    const [prabhasDirect, prabhasTelugu] = await Promise.all([
      searchAlbums('Prabhas', 25),
      searchAlbums('Prabhas Telugu', 25),
    ]);
    for (const album of [...prabhasTelugu, ...prabhasDirect]) {
      if (matchedByCollectionId.has(album.collectionId)) continue;
      const discovered = isDiscoverablePrabhasTeluguAlbum(album, knownMovieNorms);
      if (!discovered.accepted) continue;
      knownMovieNorms.add(normalizeMatchText(discovered.canonicalTitle));
      matchedByCollectionId.set(album.collectionId, {
        collectionId: album.collectionId,
        movieTitle: discovered.canonicalTitle,
        movieYear: discovered.year,
        composers: [album.artistName].filter(Boolean),
        artworkUrl: album.artworkUrl100,
      });
    }

    // 3. Look up album tracks via iTunes Album Lookup API (zero YouTube API calls)
    const catalog = deps.cachedCatalog ?? [];
    const rawTracks: Track[] = [];
    const matchedAlbums = Array.from(matchedByCollectionId.values());

    await runInBatches(matchedAlbums, 5, async (filmAlbum) => {
      const items = await lookupAlbumTracks(filmAlbum.collectionId);
      const songItems = items.filter(
        (it) => (!it.wrapperType || it.wrapperType === 'track') && (!it.kind || it.kind === 'song')
      );

      // Detect bundled instrumental OST score cues inside mixed soundtrack albums (e.g. Kalki 2898 AD):
      // when >= 4 tracks on the album are credited SOLELY to the film's music composer (no co-singer/lyricist).
      const soloComposerNorms = new Set(filmAlbum.composers.map((c) => normalizeMatchText(c)).filter(Boolean));
      const soloComposerCounts = new Map<string, number>();
      for (const song of songItems) {
        const rawArt = String(song.artistName || '').trim();
        if (!rawArt || /[&,]|\bfeat\.?\b/i.test(rawArt)) continue;
        const normArt = normalizeMatchText(rawArt);
        const matchesComposer =
          soloComposerNorms.size === 0 ||
          Array.from(soloComposerNorms).some(
            (comp) => normArt === comp || normArt.replace(/\s+/g, '') === comp.replace(/\s+/g, '')
          );
        if (matchesComposer) {
          soloComposerCounts.set(normArt, (soloComposerCounts.get(normArt) ?? 0) + 1);
        }
      }

      songItems.forEach((song, idx) => {
        const cleanSongTitle = `${song.trackName || ''}`.trim();
        const rawArt = String(song.artistName || '').trim();
        const normArt = normalizeMatchText(rawArt);
        const isComposerOnlyScoreCue =
          Boolean(normArt) &&
          !/[&,]|\bfeat\.?\b/i.test(rawArt) &&
          (soloComposerCounts.get(normArt) ?? 0) >= 4;

        const cachedVideo =
          (cleanSongTitle ? deps.getCachedMatch?.(cleanSongTitle, song.artistName || '') : null) ??
          catalog.find(
            (c) =>
              isPlayableYouTubeTrack(c) &&
              normalizeMatchText(c.title).includes(normalizeMatchText(cleanSongTitle)) &&
              (!c.movieTitle ||
                normalizeMatchText(c.movieTitle) === normalizeMatchText(filmAlbum.movieTitle))
          ) ??
          null;

        const normalized = normalizeRebelwoodTrackFromLookup({
          item: song,
          movieTitle: filmAlbum.movieTitle,
          movieYear: filmAlbum.movieYear,
          fallbackComposers: filmAlbum.composers,
          albumArtUrl: filmAlbum.artworkUrl,
          itunesRank: idx + 1,
          cachedMatch: cachedVideo,
          isComposerOnlyScoreCue,
        });
        if (normalized) {
          rawTracks.push(normalized);
        }
      });
    });

    const deduped = sortRebelwoodTracks(dedupeRebelwoodTracks(rawTracks), 'latest');

    if (deduped.length > 0) {
      industryCache.set('rebelwood', {
        tracks: deduped,
        fetchedAtMs: nowMs,
        expiresAtMs: nowMs + REBELWOOD_CACHE_TTL_MS,
        quotaLimited: false,
        notice: null,
      });
      notifyIndustryCachePersisted();
      return {
        tracks: deduped,
        quotaLimited: false,
        notice: null,
        cachedAt: new Date(nowMs).toISOString(),
      };
    }

    // Refresh failed or returned empty -> serve last cached list if available
    if (cached && cached.tracks.length > 0) {
      return {
        tracks: cached.tracks,
        quotaLimited: Boolean(cached.quotaLimited),
        notice: cached.notice ?? null,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
      };
    }

    return {
      tracks: [],
      quotaLimited: false,
      notice: null,
      cachedAt: new Date(nowMs).toISOString(),
    };
  })().finally(() => {
    if (inFlightRefresh.get('rebelwood') === task) {
      inFlightRefresh.delete('rebelwood');
    }
  });

  inFlightRefresh.set('rebelwood', task);
  return task;
}

/**
 * Builds the Allu Arjun Telugu ("bhAAi") soundtrack catalog strictly from iTunes Search + Album Lookup.
 * ZERO YouTube Search API calls are made; tracks resolve lazily on playback tap via /api/tracks/resolve.
 */
async function buildFreshBhaai(
  deps: IndustryTrendingDeps
): Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }> {
  const existing = inFlightRefresh.get('bhaai') as
    | Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }>
    | undefined;
  if (existing) return existing;

  const task = (async () => {
    const nowMs = deps.nowMs ?? Date.now();
    const cached = industryCache.get('bhaai');
    if (!deps.forceRefresh && cached && cached.expiresAtMs > nowMs && cached.tracks.length > 0) {
      return {
        tracks: cached.tracks,
        quotaLimited: false,
        notice: null,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
      };
    }

    const searchAlbums = deps.fetchItunesAlbums ?? ((term, limit) => searchItunesAlbumsDefault(term, limit));
    const lookupAlbumTracks =
      deps.fetchItunesAlbumTracks ?? ((id) => lookupItunesAlbumSongsDefault(id));

    interface MatchedFilmAlbum {
      collectionId: number;
      movieTitle: string;
      movieYear: number;
      composers: readonly string[];
      artworkUrl?: string;
    }

    const matchedByCollectionId = new Map<number, MatchedFilmAlbum>();
    const knownMovieNorms = new Set<string>();
    for (const film of ALLU_ARJUN_SEED_FILMS) {
      knownMovieNorms.add(normalizeMatchText(film.canonicalTitle));
      for (const alias of film.aliases) {
        knownMovieNorms.add(normalizeMatchText(alias));
      }
    }

    // 1. Verify each seed Allu Arjun Telugu film against iTunes Search
    await runInBatches(ALLU_ARJUN_SEED_FILMS, 5, async (film) => {
      const candidates: ItunesAlbumSearchItem[] = [];
      for (const term of film.searchTerms) {
        const res = await searchAlbums(term, 8);
        candidates.push(...res);
        const matchInRes = selectBestAlbumForAlluArjunFilm(res, film);
        if (matchInRes && !isScoreOnlyAlbumTitle(matchInRes.collectionName)) break;
      }
      const best = selectBestAlbumForAlluArjunFilm(candidates, film);
      if (best && !matchedByCollectionId.has(best.collectionId)) {
        matchedByCollectionId.set(best.collectionId, {
          collectionId: best.collectionId,
          movieTitle: film.canonicalTitle,
          movieYear: film.year,
          composers: film.composers,
          artworkUrl: best.artworkUrl100,
        });
      }
    });

    // 2. Auto-discover any newer Allu Arjun Telugu soundtracks via iTunes Search
    const [aaDirect, aaTelugu] = await Promise.all([
      searchAlbums('Allu Arjun', 25),
      searchAlbums('Allu Arjun Telugu', 25),
    ]);
    for (const album of [...aaTelugu, ...aaDirect]) {
      if (matchedByCollectionId.has(album.collectionId)) continue;
      const discovered = isDiscoverableAlluArjunTeluguAlbum(album, knownMovieNorms);
      if (!discovered.accepted) continue;
      knownMovieNorms.add(normalizeMatchText(discovered.canonicalTitle));
      matchedByCollectionId.set(album.collectionId, {
        collectionId: album.collectionId,
        movieTitle: discovered.canonicalTitle,
        movieYear: discovered.year,
        composers: [album.artistName].filter(Boolean),
        artworkUrl: album.artworkUrl100,
      });
    }

    // 3. Look up album tracks via iTunes Album Lookup API (zero YouTube Search calls)
    const catalog = deps.cachedCatalog ?? [];
    const rawTracks: Track[] = [];
    const matchedAlbums = Array.from(matchedByCollectionId.values());

    await runInBatches(matchedAlbums, 5, async (filmAlbum) => {
      const items = await lookupAlbumTracks(filmAlbum.collectionId);
      const songItems = items.filter(
        (it) => (!it.wrapperType || it.wrapperType === 'track') && (!it.kind || it.kind === 'song')
      );

      const soloComposerNorms = new Set(filmAlbum.composers.map((c) => normalizeMatchText(c)).filter(Boolean));
      const soloComposerCounts = new Map<string, number>();
      for (const song of songItems) {
        const rawArt = String(song.artistName || '').trim();
        if (!rawArt || /[&,]|\bfeat\.?\b/i.test(rawArt)) continue;
        const normArt = normalizeMatchText(rawArt);
        const matchesComposer =
          soloComposerNorms.size === 0 ||
          Array.from(soloComposerNorms).some(
            (comp) => normArt === comp || normArt.replace(/\s+/g, '') === comp.replace(/\s+/g, '')
          );
        if (matchesComposer) {
          soloComposerCounts.set(normArt, (soloComposerCounts.get(normArt) ?? 0) + 1);
        }
      }

      songItems.forEach((song, idx) => {
        const cleanSongTitle = `${song.trackName || ''}`.trim();
        const rawArt = String(song.artistName || '').trim();
        const normArt = normalizeMatchText(rawArt);
        const isComposerOnlyScoreCue =
          Boolean(normArt) &&
          !/[&,]|\bfeat\.?\b/i.test(rawArt) &&
          (soloComposerCounts.get(normArt) ?? 0) >= 4;

        const cachedVideo =
          (cleanSongTitle ? deps.getCachedMatch?.(cleanSongTitle, song.artistName || '') : null) ??
          catalog.find(
            (c) =>
              isPlayableYouTubeTrack(c) &&
              normalizeMatchText(c.title).includes(normalizeMatchText(cleanSongTitle)) &&
              (!c.movieTitle ||
                normalizeMatchText(c.movieTitle) === normalizeMatchText(filmAlbum.movieTitle))
          ) ??
          null;

        const normalized = normalizeBhaaiTrackFromLookup({
          item: song,
          movieTitle: filmAlbum.movieTitle,
          movieYear: filmAlbum.movieYear,
          fallbackComposers: filmAlbum.composers,
          albumArtUrl: filmAlbum.artworkUrl,
          itunesRank: idx + 1,
          cachedMatch: cachedVideo,
          isComposerOnlyScoreCue,
        });
        if (normalized) {
          rawTracks.push(normalized);
        }
      });
    });

    const deduped = sortBhaaiTracks(dedupeBhaaiTracks(rawTracks), 'latest');

    if (deduped.length > 0) {
      industryCache.set('bhaai', {
        tracks: deduped,
        fetchedAtMs: nowMs,
        expiresAtMs: nowMs + REBELWOOD_CACHE_TTL_MS,
        quotaLimited: false,
        notice: null,
      });
      notifyIndustryCachePersisted();
      return {
        tracks: deduped,
        quotaLimited: false,
        notice: null,
        cachedAt: new Date(nowMs).toISOString(),
      };
    }

    if (cached && cached.tracks.length > 0) {
      return {
        tracks: cached.tracks,
        quotaLimited: Boolean(cached.quotaLimited),
        notice: cached.notice ?? null,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
      };
    }

    return {
      tracks: [],
      quotaLimited: false,
      notice: null,
      cachedAt: new Date(nowMs).toISOString(),
    };
  })().finally(() => {
    if (inFlightRefresh.get('bhaai') === task) {
      inFlightRefresh.delete('bhaai');
    }
  });

  inFlightRefresh.set('bhaai', task);
  return task;
}

/**
 * Builds the Mahesh Babu Telugu ("Bob") soundtrack catalog strictly from iTunes Search + Album Lookup.
 * ZERO YouTube Search API calls are made; tracks resolve lazily on playback tap via /api/tracks/resolve.
 */
async function buildFreshBob(
  deps: IndustryTrendingDeps
): Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }> {
  const existing = inFlightRefresh.get('bob') as
    | Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }>
    | undefined;
  if (existing) return existing;

  const task = (async () => {
    const nowMs = deps.nowMs ?? Date.now();
    const cached = industryCache.get('bob');
    if (!deps.forceRefresh && cached && cached.expiresAtMs > nowMs && cached.tracks.length > 0) {
      return {
        tracks: cached.tracks,
        quotaLimited: false,
        notice: null,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
      };
    }

    const searchAlbums = deps.fetchItunesAlbums ?? ((term, limit) => searchItunesAlbumsDefault(term, limit));
    const lookupAlbumTracks =
      deps.fetchItunesAlbumTracks ?? ((id) => lookupItunesAlbumSongsDefault(id));

    interface MatchedFilmAlbum {
      collectionId: number;
      movieTitle: string;
      movieYear: number;
      composers: readonly string[];
      artworkUrl?: string;
    }

    const matchedByCollectionId = new Map<number, MatchedFilmAlbum>();
    const knownMovieNorms = new Set<string>();
    for (const film of MAHESH_BABU_SEED_FILMS) {
      knownMovieNorms.add(normalizeMatchText(film.canonicalTitle));
      for (const alias of film.aliases) {
        knownMovieNorms.add(normalizeMatchText(alias));
      }
    }

    // 1. Verify each seed Mahesh Babu Telugu film against iTunes Search
    await runInBatches(MAHESH_BABU_SEED_FILMS, 5, async (film) => {
      const candidates: ItunesAlbumSearchItem[] = [];
      for (const term of film.searchTerms) {
        const res = await searchAlbums(term, 8);
        candidates.push(...res);
        const matchInRes = selectBestAlbumForMaheshBabuFilm(res, film);
        if (matchInRes && !isScoreOnlyAlbumTitle(matchInRes.collectionName)) break;
      }
      const best = selectBestAlbumForMaheshBabuFilm(candidates, film);
      if (best && !matchedByCollectionId.has(best.collectionId)) {
        matchedByCollectionId.set(best.collectionId, {
          collectionId: best.collectionId,
          movieTitle: film.canonicalTitle,
          movieYear: film.year,
          composers: film.composers,
          artworkUrl: best.artworkUrl100,
        });
      }
    });

    // 2. Auto-discover any newer Mahesh Babu Telugu soundtracks via iTunes Search
    const [mbDirect, mbTelugu] = await Promise.all([
      searchAlbums('Mahesh Babu', 25),
      searchAlbums('Mahesh Babu Telugu', 25),
    ]);
    for (const album of [...mbTelugu, ...mbDirect]) {
      if (matchedByCollectionId.has(album.collectionId)) continue;
      const discovered = isDiscoverableMaheshBabuTeluguAlbum(album, knownMovieNorms);
      if (!discovered.accepted) continue;
      knownMovieNorms.add(normalizeMatchText(discovered.canonicalTitle));
      matchedByCollectionId.set(album.collectionId, {
        collectionId: album.collectionId,
        movieTitle: discovered.canonicalTitle,
        movieYear: discovered.year,
        composers: [album.artistName].filter(Boolean),
        artworkUrl: album.artworkUrl100,
      });
    }

    // 3. Look up album tracks via iTunes Album Lookup API (zero YouTube Search calls)
    const catalog = deps.cachedCatalog ?? [];
    const rawTracks: Track[] = [];
    const matchedAlbums = Array.from(matchedByCollectionId.values());

    await runInBatches(matchedAlbums, 5, async (filmAlbum) => {
      const items = await lookupAlbumTracks(filmAlbum.collectionId);
      const songItems = items.filter(
        (it) => (!it.wrapperType || it.wrapperType === 'track') && (!it.kind || it.kind === 'song')
      );

      const soloComposerNorms = new Set(filmAlbum.composers.map((c) => normalizeMatchText(c)).filter(Boolean));
      const soloComposerCounts = new Map<string, number>();
      for (const song of songItems) {
        const rawArt = String(song.artistName || '').trim();
        if (!rawArt || /[&,]|\bfeat\.?\b/i.test(rawArt)) continue;
        const normArt = normalizeMatchText(rawArt);
        const matchesComposer =
          soloComposerNorms.size === 0 ||
          Array.from(soloComposerNorms).some(
            (comp) => normArt === comp || normArt.replace(/\s+/g, '') === comp.replace(/\s+/g, '')
          );
        if (matchesComposer) {
          soloComposerCounts.set(normArt, (soloComposerCounts.get(normArt) ?? 0) + 1);
        }
      }

      songItems.forEach((song, idx) => {
        const cleanSongTitle = `${song.trackName || ''}`.trim();
        const rawArt = String(song.artistName || '').trim();
        const normArt = normalizeMatchText(rawArt);
        const isComposerOnlyScoreCue =
          Boolean(normArt) &&
          !/[&,]|\bfeat\.?\b/i.test(rawArt) &&
          (soloComposerCounts.get(normArt) ?? 0) >= 4;

        const cachedVideo =
          (cleanSongTitle ? deps.getCachedMatch?.(cleanSongTitle, song.artistName || '') : null) ??
          catalog.find(
            (c) =>
              isPlayableYouTubeTrack(c) &&
              normalizeMatchText(c.title).includes(normalizeMatchText(cleanSongTitle)) &&
              (!c.movieTitle ||
                normalizeMatchText(c.movieTitle) === normalizeMatchText(filmAlbum.movieTitle))
          ) ??
          null;

        const normalized = normalizeBobTrackFromLookup({
          item: song,
          movieTitle: filmAlbum.movieTitle,
          movieYear: filmAlbum.movieYear,
          fallbackComposers: filmAlbum.composers,
          albumArtUrl: filmAlbum.artworkUrl,
          itunesRank: idx + 1,
          cachedMatch: cachedVideo,
          isComposerOnlyScoreCue,
        });
        if (normalized) {
          rawTracks.push(normalized);
        }
      });
    });

    const deduped = sortBobTracks(dedupeBobTracks(rawTracks), 'latest');

    if (deduped.length > 0) {
      industryCache.set('bob', {
        tracks: deduped,
        fetchedAtMs: nowMs,
        expiresAtMs: nowMs + REBELWOOD_CACHE_TTL_MS,
        quotaLimited: false,
        notice: null,
      });
      notifyIndustryCachePersisted();
      return {
        tracks: deduped,
        quotaLimited: false,
        notice: null,
        cachedAt: new Date(nowMs).toISOString(),
      };
    }

    if (cached && cached.tracks.length > 0) {
      return {
        tracks: cached.tracks,
        quotaLimited: Boolean(cached.quotaLimited),
        notice: cached.notice ?? null,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
      };
    }

    return {
      tracks: [],
      quotaLimited: false,
      notice: null,
      cachedAt: new Date(nowMs).toISOString(),
    };
  })().finally(() => {
    if (inFlightRefresh.get('bob') === task) {
      inFlightRefresh.delete('bob');
    }
  });

  inFlightRefresh.set('bob', task);
  return task;
}

async function buildFreshSingleIndustry(
  filter: FilmIndustry,
  deps: IndustryTrendingDeps
): Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }> {
  const existing = inFlightRefresh.get(filter) as
    | Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }>
    | undefined;
  if (existing) return existing;

  const task = (async () => {
    const nowMs = deps.nowMs ?? Date.now();
    const rss = await (deps.fetchAppleRss ? deps.fetchAppleRss() : fetchAppleMusicIndiaRssCandidates());
    const single = await refreshSingleIndustryTop20(filter, rss, deps);
    return {
      tracks: single.tracks,
      quotaLimited: single.quotaLimited,
      notice: single.notice,
      cachedAt: new Date(industryCache.get(filter)?.fetchedAtMs ?? nowMs).toISOString(),
    };
  })().finally(() => {
    if (inFlightRefresh.get(filter) === task) {
      inFlightRefresh.delete(filter);
    }
  });

  inFlightRefresh.set(filter, task);
  return task;
}

async function buildFreshAllIndustries(
  deps: IndustryTrendingDeps
): Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }> {
  const existing = inFlightRefresh.get('all') as
    | Promise<{ tracks: Track[]; quotaLimited: boolean; notice: string | null; cachedAt: string }>
    | undefined;
  if (existing) return existing;

  const task = (async () => {
    const nowMs = deps.nowMs ?? Date.now();
    const cachedAll = industryCache.get('all');
    const needsRefresh =
      deps.forceRefresh ||
      FOUR_INDUSTRIES.some((ind) => {
        const c = industryCache.get(ind);
        return !c || c.expiresAtMs <= nowMs || c.tracks.length === 0;
      });

    let rss: ItunesChartCandidate[] = [];
    if (needsRefresh) {
      try {
        rss = await (deps.fetchAppleRss ? deps.fetchAppleRss() : fetchAppleMusicIndiaRssCandidates());
      } catch {
        if (cachedAll && cachedAll.tracks.length > 0 && !deps.forceRefresh) {
          return {
            tracks: cachedAll.tracks,
            cachedAt: new Date(cachedAll.fetchedAtMs).toISOString(),
            quotaLimited: Boolean(cachedAll.quotaLimited),
            notice: cachedAll.notice ?? null,
          };
        }
      }
    }

    const settled = await Promise.all(
      FOUR_INDUSTRIES.map(async (ind) => {
        try {
          const res = await refreshSingleIndustryTop20(ind, rss, deps);
          return [ind, res] as const;
        } catch {
          const prev = industryCache.get(ind);
          return [
            ind,
            {
              tracks: prev?.tracks ?? [],
              quotaLimited: Boolean(prev?.quotaLimited),
              notice: prev?.notice ?? null,
            },
          ] as const;
        }
      })
    );

    const byIndustry = {
      tollywood: [] as Track[],
      bollywood: [] as Track[],
      kollywood: [] as Track[],
      sandalwood: [] as Track[],
    };
    let anyQuotaLimited = false;
    let firstNotice: string | null = null;
    for (const [ind, res] of settled) {
      byIndustry[ind] = res.tracks;
      if (res.quotaLimited) anyQuotaLimited = true;
      if (!firstNotice && res.notice) firstNotice = res.notice;
    }

    const balanced = buildBalancedAllIndustriesTop20(byIndustry, 20);
    if (balanced.length > 0) {
      industryCache.set('all', {
        tracks: balanced,
        fetchedAtMs: nowMs,
        expiresAtMs: nowMs + INDUSTRY_CACHE_TTL_MS,
        quotaLimited: anyQuotaLimited,
        notice: firstNotice,
      });
      notifyIndustryCachePersisted();
      return {
        tracks: balanced,
        cachedAt: new Date(nowMs).toISOString(),
        quotaLimited: anyQuotaLimited,
        notice: firstNotice,
      };
    }

    if (cachedAll && cachedAll.tracks.length > 0) {
      return {
        tracks: cachedAll.tracks,
        cachedAt: new Date(cachedAll.fetchedAtMs).toISOString(),
        quotaLimited: Boolean(cachedAll.quotaLimited),
        notice: cachedAll.notice ?? null,
      };
    }

    return {
      tracks: [],
      cachedAt: new Date(nowMs).toISOString(),
      quotaLimited: anyQuotaLimited,
      notice: firstNotice,
    };
  })().finally(() => {
    if (inFlightRefresh.get('all') === task) {
      inFlightRefresh.delete('all');
    }
  });

  inFlightRefresh.set('all', task);
  return task;
}

/**
 * Fetches Top-20 trending songs for a specific film industry or a balanced mix of all four
 * (Tollywood, Bollywood, Kollywood, Sandalwood). Uses stale-while-revalidate caching (6h TTL)
 * so cached/stale results return immediately (<300 ms) while expired caches refresh in background.
 * Makes ZERO YouTube `search.list` calls.
 */
export async function fetchIndustryTrendingFeed(
  industryFilter: IndustryFilter = 'all',
  deps: IndustryTrendingDeps & { userTopArtists?: string[] } = {}
): Promise<{
  tracks: Track[];
  industry: IndustryFilter;
  cachedAt: string;
  quotaLimited: boolean;
  notice: string | null;
  fromCache?: boolean;
  stale?: boolean;
}> {
  const nowMs = deps.nowMs ?? Date.now();
  const filter = normalizeIndustryFilter(industryFilter);

  const personalizeAndSort = (tracks: Track[]): Track[] => {
    const userTop = deps.userTopArtists ?? [];
    if (userTop.length === 0 || tracks.length <= 1) return tracks;
    return [...tracks].sort((a, b) => {
      const aHit = userTop.some((u) => normalizeMatchText(a.artistName).includes(normalizeMatchText(u)))
        ? 1
        : 0;
      const bHit = userTop.some((u) => normalizeMatchText(b.artistName).includes(normalizeMatchText(u)))
        ? 1
        : 0;
      return bHit - aHit;
    });
  };

  if (filter === 'rebelwood') {
    const filterBgm = (list: Track[]) =>
      deps.includeBgm ? [...list] : list.filter((t) => !t.isBgm);

    const cached = industryCache.get('rebelwood');
    if (cached && cached.tracks.length > 0 && !deps.forceRefresh) {
      const isFresh = cached.expiresAtMs > nowMs;
      if (!isFresh) {
        queueMicrotask(() => {
          void buildFreshRebelwood({
            ...deps,
            nowMs: Date.now(),
            forceRefresh: true,
          }).catch(() => {});
        });
      }
      return {
        tracks: filterBgm(cached.tracks),
        industry: 'rebelwood',
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
        quotaLimited: Boolean(cached.quotaLimited),
        notice: cached.notice ?? null,
        fromCache: true,
        stale: !isFresh,
      };
    }

    try {
      const fresh = await buildFreshRebelwood(deps);
      return {
        tracks: filterBgm(fresh.tracks),
        industry: 'rebelwood',
        cachedAt: fresh.cachedAt,
        quotaLimited: fresh.quotaLimited,
        notice: fresh.notice,
        fromCache: false,
        stale: false,
      };
    } catch {
      if (cached && cached.tracks.length > 0) {
        return {
          tracks: filterBgm(cached.tracks),
          industry: 'rebelwood',
          cachedAt: new Date(cached.fetchedAtMs).toISOString(),
          quotaLimited: Boolean(cached.quotaLimited),
          notice: cached.notice ?? null,
          fromCache: true,
          stale: true,
        };
      }
      return {
        tracks: [],
        industry: 'rebelwood',
        cachedAt: new Date(nowMs).toISOString(),
        quotaLimited: false,
        notice: null,
        fromCache: false,
        stale: false,
      };
    }
  }

  if (filter === 'bhaai') {
    const filterVocalOrBgm = (list: Track[]) =>
      list.filter(
        (t) =>
          (deps.includeBgm || !t.isBgm) &&
          !isBhaaiCompilationTitle(t.movieTitle) &&
          !isBhaaiCompilationTitle(t.albumTitle)
      );

    const cached = industryCache.get('bhaai');
    if (cached && cached.tracks.length > 0 && !deps.forceRefresh) {
      const isFresh = cached.expiresAtMs > nowMs;
      if (!isFresh) {
        queueMicrotask(() => {
          void buildFreshBhaai({
            ...deps,
            nowMs: Date.now(),
            forceRefresh: true,
          }).catch(() => {});
        });
      }
      return {
        tracks: filterVocalOrBgm(cached.tracks),
        industry: 'bhaai',
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
        quotaLimited: Boolean(cached.quotaLimited),
        notice: cached.notice ?? null,
        fromCache: true,
        stale: !isFresh,
      };
    }

    try {
      const fresh = await buildFreshBhaai(deps);
      return {
        tracks: filterVocalOrBgm(fresh.tracks),
        industry: 'bhaai',
        cachedAt: fresh.cachedAt,
        quotaLimited: fresh.quotaLimited,
        notice: fresh.notice,
        fromCache: false,
        stale: false,
      };
    } catch {
      if (cached && cached.tracks.length > 0) {
        return {
          tracks: filterVocalOrBgm(cached.tracks),
          industry: 'bhaai',
          cachedAt: new Date(cached.fetchedAtMs).toISOString(),
          quotaLimited: Boolean(cached.quotaLimited),
          notice: cached.notice ?? null,
          fromCache: true,
          stale: true,
        };
      }
      return {
        tracks: [],
        industry: 'bhaai',
        cachedAt: new Date(nowMs).toISOString(),
        quotaLimited: false,
        notice: null,
        fromCache: false,
        stale: false,
      };
    }
  }

  if (filter === 'bob') {
    const filterVocalOrBgm = (list: Track[]) =>
      list.filter(
        (t) =>
          (deps.includeBgm || !t.isBgm) &&
          !isBobCompilationTitle(t.movieTitle) &&
          !isBobCompilationTitle(t.albumTitle)
      );

    const cached = industryCache.get('bob');
    if (cached && cached.tracks.length > 0 && !deps.forceRefresh) {
      const isFresh = cached.expiresAtMs > nowMs;
      if (!isFresh) {
        queueMicrotask(() => {
          void buildFreshBob({
            ...deps,
            nowMs: Date.now(),
            forceRefresh: true,
          }).catch(() => {});
        });
      }
      return {
        tracks: filterVocalOrBgm(cached.tracks),
        industry: 'bob',
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
        quotaLimited: Boolean(cached.quotaLimited),
        notice: cached.notice ?? null,
        fromCache: true,
        stale: !isFresh,
      };
    }

    try {
      const fresh = await buildFreshBob(deps);
      return {
        tracks: filterVocalOrBgm(fresh.tracks),
        industry: 'bob',
        cachedAt: fresh.cachedAt,
        quotaLimited: fresh.quotaLimited,
        notice: fresh.notice,
        fromCache: false,
        stale: false,
      };
    } catch {
      if (cached && cached.tracks.length > 0) {
        return {
          tracks: filterVocalOrBgm(cached.tracks),
          industry: 'bob',
          cachedAt: new Date(cached.fetchedAtMs).toISOString(),
          quotaLimited: Boolean(cached.quotaLimited),
          notice: cached.notice ?? null,
          fromCache: true,
          stale: true,
        };
      }
      return {
        tracks: [],
        industry: 'bob',
        cachedAt: new Date(nowMs).toISOString(),
        quotaLimited: false,
        notice: null,
        fromCache: false,
        stale: false,
      };
    }
  }

  if (filter !== 'all') {
    const cached = industryCache.get(filter);
    if (cached && cached.tracks.length > 0 && !deps.forceRefresh) {
      const isFresh = cached.expiresAtMs > nowMs;
      if (!isFresh) {
        // Stale-while-revalidate: serve immediately and refresh once in background
        queueMicrotask(() => {
          void buildFreshSingleIndustry(filter, {
            ...deps,
            nowMs: Date.now(),
            forceRefresh: true,
          }).catch(() => {});
        });
      }
      return {
        tracks: personalizeAndSort(cached.tracks),
        industry: filter,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
        quotaLimited: Boolean(cached.quotaLimited),
        notice: cached.notice ?? null,
        fromCache: true,
        stale: !isFresh,
      };
    }

    try {
      const fresh = await buildFreshSingleIndustry(filter, deps);
      return {
        tracks: personalizeAndSort(fresh.tracks),
        industry: filter,
        cachedAt: fresh.cachedAt,
        quotaLimited: fresh.quotaLimited,
        notice: fresh.notice,
        fromCache: false,
        stale: false,
      };
    } catch {
      if (cached && cached.tracks.length > 0) {
        return {
          tracks: personalizeAndSort(cached.tracks),
          industry: filter,
          cachedAt: new Date(cached.fetchedAtMs).toISOString(),
          quotaLimited: Boolean(cached.quotaLimited),
          notice: cached.notice ?? null,
          fromCache: true,
          stale: true,
        };
      }
      return {
        tracks: [],
        industry: filter,
        cachedAt: new Date(nowMs).toISOString(),
        quotaLimited: false,
        notice: null,
        fromCache: false,
        stale: false,
      };
    }
  }

  // "All": mix Tollywood, Bollywood, Kollywood, and Sandalwood evenly
  const cachedAll = industryCache.get('all');
  if (cachedAll && cachedAll.tracks.length > 0 && !deps.forceRefresh) {
    const isFresh = cachedAll.expiresAtMs > nowMs;
    if (!isFresh) {
      queueMicrotask(() => {
        void buildFreshAllIndustries({
          ...deps,
          nowMs: Date.now(),
          forceRefresh: true,
        }).catch(() => {});
      });
    }
    return {
      tracks: personalizeAndSort(cachedAll.tracks),
      industry: 'all',
      cachedAt: new Date(cachedAll.fetchedAtMs).toISOString(),
      quotaLimited: Boolean(cachedAll.quotaLimited),
      notice: cachedAll.notice ?? null,
      fromCache: true,
      stale: !isFresh,
    };
  }

  const built = await buildFreshAllIndustries(deps);
  return {
    tracks: personalizeAndSort(built.tracks),
    industry: 'all',
    cachedAt: built.cachedAt,
    quotaLimited: built.quotaLimited,
    notice: built.notice,
    fromCache: false,
    stale: false,
  };
}

/**
 * Pre-warms trending lists for all four industries + combined 'all' mix + Rebelwood in the background.
 * Safe to invoke on startup; skips fresh (<6h regional / <24h Rebelwood) hydrated entries unless forceRefresh is true.
 */
export async function prewarmIndustryTrending(
  deps: IndustryTrendingDeps & { forceRefreshRegionalOnly?: boolean } = {}
): Promise<{
  industriesWarmed: IndustryFilter[];
  totalTracks: number;
}> {
  const nowMs = deps.nowMs ?? Date.now();
  const forceAll = Boolean(deps.forceRefresh);
  const forceRegional = Boolean(deps.forceRefresh || deps.forceRefreshRegionalOnly);

  const needsRegional =
    forceRegional ||
    (['all', ...FOUR_INDUSTRIES] as const).some((ind) => {
      const entry = industryCache.get(ind);
      return !entry || entry.tracks.length === 0 || entry.expiresAtMs <= nowMs;
    });

  const rebelEntry = industryCache.get('rebelwood');
  const needsRebelwood =
    forceAll || !rebelEntry || rebelEntry.tracks.length === 0 || rebelEntry.expiresAtMs <= nowMs;

  const bhaaiEntry = industryCache.get('bhaai');
  const needsBhaai =
    forceAll || !bhaaiEntry || bhaaiEntry.tracks.length === 0 || bhaaiEntry.expiresAtMs <= nowMs;

  const bobEntry = industryCache.get('bob');
  const needsBob =
    forceAll || !bobEntry || bobEntry.tracks.length === 0 || bobEntry.expiresAtMs <= nowMs;

  await Promise.all([
    needsRegional
      ? buildFreshAllIndustries({ ...deps, forceRefresh: forceRegional })
      : Promise.resolve(null),
    needsRebelwood
      ? buildFreshRebelwood({ ...deps, forceRefresh: forceAll }).catch(() => null)
      : Promise.resolve(null),
    needsBhaai
      ? buildFreshBhaai({ ...deps, forceRefresh: forceAll }).catch(() => null)
      : Promise.resolve(null),
    needsBob
      ? buildFreshBob({ ...deps, forceRefresh: forceAll }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const warmed: IndustryFilter[] = [];
  let totalTracks = 0;
  for (const key of ['all', ...FOUR_INDUSTRIES, 'rebelwood', 'bhaai', 'bob'] as const) {
    const entry = industryCache.get(key);
    if (entry && entry.tracks.length > 0) {
      warmed.push(key);
      totalTracks += entry.tracks.length;
    }
  }
  return { industriesWarmed: warmed, totalTracks };
}

/**
 * Launches background startup pre-warming immediately without blocking HTTP startup,
 * refreshing the 4 regional industries every 6 hours and Rebelwood every 24 hours.
 */
export function startTrendingPrewarmScheduler(
  getDeps: () => IndustryTrendingDeps,
  options: { intervalMs?: number } = {}
): { stop: () => void; initialPromise: Promise<void> } {
  const intervalMs = options.intervalMs ?? INDUSTRY_CACHE_TTL_MS;
  const runWarm = async (forceRefreshRegionalOnly: boolean) => {
    try {
      const summary = await prewarmIndustryTrending({
        ...getDeps(),
        forceRefreshRegionalOnly,
      });
      console.log(
        `[AURIX] Industry trending pre-warm ready (${summary.industriesWarmed.join(', ') || 'none'}, ${summary.totalTracks} tracks).`
      );
    } catch (err) {
      console.warn('[AURIX] Background trending pre-warm warning:', err);
    }
  };

  const initialPromise = new Promise<void>((resolve) => {
    queueMicrotask(() => {
      void runWarm(false).finally(resolve);
    });
  });

  const timer = setInterval(() => {
    // Forces 4-industry refresh every 6h; Rebelwood naturally refreshes when its 24h TTL expires.
    void runWarm(true);
  }, intervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return {
    stop: () => clearInterval(timer),
    initialPromise,
  };
}


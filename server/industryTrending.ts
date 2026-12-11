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
  classifyYouTubeAudioCandidate,
  scoreDurationMatch,
  selectBestYouTubeAudioCandidate,
} from '../src/utils/audioMatching.ts';
import {
  decodeYouTubeEntities,
  isSafeYouTubeThumbnail,
  parseIso8601Duration,
} from '../src/utils/youtubeParsing.ts';
import { isPlayableYouTubeTrack } from '../src/utils/audioSync.ts';
import type { YouTubeApiError } from './youtube.ts';

export const INDUSTRY_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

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

export interface YouTubeVideoCandidate {
  id: string;
  title: string;
  channelTitle: string;
  publishedAt?: string;
  durationSeconds: number;
  thumbnailUrl?: string;
  viewCount: number;
  embeddable: boolean;
}

interface CachedIndustryEntry {
  tracks: Track[];
  fetchedAtMs: number;
  expiresAtMs: number;
  error?: YouTubeApiError | null;
}

const industryCache = new Map<IndustryFilter, CachedIndustryEntry>();

export function clearIndustryTrendingCacheForTest(): void {
  industryCache.clear();
}

export function normalizeIndustryFilter(raw?: string | null): IndustryFilter {
  const clean = String(raw || 'all').trim().toLowerCase();
  if (clean === 'tollywood' || clean === 'telugu') return 'tollywood';
  if (clean === 'bollywood' || clean === 'hindi') return 'bollywood';
  if (clean === 'kollywood' || clean === 'tamil') return 'kollywood';
  if (clean === 'sandalwood' || clean === 'kannada') return 'sandalwood';
  return 'all';
}

function upscaleItunesArt(url?: string): string {
  if (!url) return '';
  return url
    .replace(/\/\d+x\d+bb\./, '/600x600bb.')
    .replace(/^http:\/\//i, 'https://');
}

function isCleanItunesCandidate(title: string, artistName: string, genre: string, durationSeconds: number): boolean {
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
    // Primary Apple Marketing Tools RSS v2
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

    // Fallback to classic iTunes India Top Songs RSS feed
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

  // Rank iTunes candidates: chart items first, then curated artists, then newer releases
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
      };
    }
  }
  return bestMatch;
}

const INDUSTRY_YT_BATCH_QUERIES: Record<FilmIndustry, readonly string[]> = {
  tollywood: [
    'Telugu latest hit songs Topic Official Audio Aditya Music Lahari',
    'Anirudh Devi Sri Prasad S Thaman Telugu Official Audio Lyrical',
  ],
  bollywood: [
    'Bollywood latest hit songs Topic Official Audio T-Series Zee Music Arijit Singh',
    'Pritam Shreya Ghoshal Vishal Shekhar Hindi Full Audio',
  ],
  kollywood: [
    'Tamil latest hit songs Topic Official Audio Sony Music South Think Music Anirudh',
    'A R Rahman Yuvan Shankar Raja Tamil Full Audio Lyrical',
  ],
  sandalwood: [
    'Kannada latest hit songs Topic Official Audio Anand Audio PRK Audio Lahari',
    'Arjun Janya Ravi Basrur Vijay Prakash Kannada Full Audio Lyrical',
  ],
};

async function fetchYouTubeSearchBatch(
  query: string,
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<{ videos: YouTubeVideoCandidate[]; error?: YouTubeApiError }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
    searchUrl.searchParams.set('key', apiKey);
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('type', 'video');
    searchUrl.searchParams.set('videoCategoryId', '10');
    searchUrl.searchParams.set('videoEmbeddable', 'true');
    searchUrl.searchParams.set('regionCode', 'IN');
    searchUrl.searchParams.set('maxResults', '25');
    searchUrl.searchParams.set('q', query);

    const searchResp = await fetchFn(searchUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!searchResp.ok) {
      let message = `YouTube API HTTP ${searchResp.status}`;
      let reason: string | undefined;
      try {
        const j = (await searchResp.json()) as {
          error?: { message?: string; errors?: Array<{ reason?: string }> };
        };
        message = j?.error?.message || message;
        reason = j?.error?.errors?.[0]?.reason;
      } catch {
        // Ignore parse error
      }
      return { videos: [], error: { status: searchResp.status, reason, message } };
    }

    const searchJson = (await searchResp.json()) as {
      items?: Array<{ id?: { videoId?: string } }>;
    };
    const ids = (searchJson.items ?? [])
      .map((i) => i.id?.videoId)
      .filter((id): id is string => Boolean(id));
    if (ids.length === 0) return { videos: [] };

    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('key', apiKey);
    videosUrl.searchParams.set('part', 'contentDetails,snippet,statistics,status');
    videosUrl.searchParams.set('id', ids.join(','));

    const videosResp = await fetchFn(videosUrl.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!videosResp.ok) {
      return { videos: [] };
    }

    const videosJson = (await videosResp.json()) as {
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          publishedAt?: string;
          thumbnails?: {
            maxres?: { url?: string };
            high?: { url?: string };
            medium?: { url?: string };
          };
        };
        contentDetails?: { duration?: string };
        status?: { embeddable?: boolean };
        statistics?: { viewCount?: string };
      }>;
    };

    const videos: YouTubeVideoCandidate[] = [];
    for (const item of videosJson.items ?? []) {
      const id = String(item.id || '').trim();
      if (!id) continue;
      videos.push({
        id,
        title: String(item.snippet?.title || ''),
        channelTitle: String(item.snippet?.channelTitle || ''),
        publishedAt: item.snippet?.publishedAt,
        durationSeconds: parseIso8601Duration(item.contentDetails?.duration),
        thumbnailUrl:
          item.snippet?.thumbnails?.maxres?.url ||
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url,
        viewCount: Number(item.statistics?.viewCount || 0),
        embeddable: item.status?.embeddable !== false,
      });
    }
    return { videos };
  } catch (err) {
    return {
      videos: [],
      error: {
        status: 502,
        reason: 'networkError',
        message: err instanceof Error ? err.message : 'Unable to reach YouTube Data API v3.',
      },
    };
  } finally {
    clearTimeout(timer);
  }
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

  const artistSlug =
    artistName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || video.id;

  const coverUrl =
    itunes?.artworkUrl && isSafeYouTubeThumbnail(itunes.artworkUrl)
      ? itunes.artworkUrl
      : isSafeYouTubeThumbnail(video.thumbnailUrl)
        ? video.thumbnailUrl!
        : `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;

  const industryLabel =
    industry === 'tollywood'
      ? 'Tollywood'
      : industry === 'bollywood'
        ? 'Bollywood'
        : industry === 'kollywood'
          ? 'Kollywood'
          : 'Sandalwood';

  const track: Track = {
    id: `yt-${video.id}`,
    externalId: `youtube:${video.id}`,
    source: 'youtube',
    youtubeVideoId: video.id,
    albumId: `yt-alb-${video.id}`,
    albumTitle: itunes?.albumTitle || `${cleanTitle} — Single`,
    artistId: `yt-art-${artistSlug}`,
    artistName,
    title: cleanTitle,
    durationSeconds: video.durationSeconds,
    audioUrl: `https://www.youtube.com/watch?v=${video.id}`,
    coverUrl,
    genre: industryLabel,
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

  // Strictly reward audio tiers (Topic > Official Audio/Lyrical > Label Audio),
  // match iTunes ±5s duration, and heavily penalize video fallbacks.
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
  searchYouTubeBatch?: (
    query: string
  ) => Promise<{ videos: YouTubeVideoCandidate[]; error?: YouTubeApiError }>;
  onResolvedTracks?: (tracks: Track[]) => void;
  nowMs?: number;
}

async function refreshSingleIndustryTop20(
  industry: FilmIndustry,
  rssCandidates: ItunesChartCandidate[],
  deps: IndustryTrendingDeps
): Promise<{ tracks: Track[]; error?: YouTubeApiError | null }> {
  const nowMs = deps.nowMs ?? Date.now();
  const cached = industryCache.get(industry);
  if (cached && cached.expiresAtMs > nowMs && cached.tracks.length > 0) {
    return { tracks: cached.tracks, error: cached.error ?? null };
  }

  const itunesCandidates = await (deps.fetchItunesIndustry
    ? deps.fetchItunesIndustry(industry, rssCandidates)
    : fetchItunesIndustryCandidates(industry, rssCandidates));

  const catalog = deps.cachedCatalog ?? [];
  const scoredByVid = new Map<string, { track: Track; score: number }>();
  const seenSongArtist = new Set<string>();

  const registerResolved = (resolved: { track: Track; score: number } | null) => {
    if (!resolved) return;
    const vid = resolved.track.youtubeVideoId || resolved.track.id;
    const songKey = `${normalizeMatchText(resolved.track.title)}::${normalizeMatchText(resolved.track.artistName)}`;
    if (seenSongArtist.has(songKey)) return;
    const existing = scoredByVid.get(vid);
    if (!existing || resolved.score > existing.score) {
      scoredByVid.set(vid, resolved);
      seenSongArtist.add(songKey);
    }
  };

  // Step 1: Zero-quota persistent match cache & catalog lookup for iTunes chart songs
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

  // Also include pre-cached verified catalog tracks for this industry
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
        track: { ...t, industry, isTrending: true },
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

  // Step 2: Quota-aware YouTube resolution strictly preferring audio-only uploads
  const apiKey =
    deps.apiKey !== undefined ? deps.apiKey : process.env.YOUTUBE_API_KEY?.trim() || null;
  let lastError: YouTubeApiError | null = null;

  if ((apiKey || deps.searchYouTubeBatch) && scoredByVid.size < 20) {
    const batchFn =
      deps.searchYouTubeBatch ??
      ((q: string) => fetchYouTubeSearchBatch(q, apiKey!));

    // 2a. Up to 2 quota-efficient official audio batch queries (never selects excluded video songs)
    for (const batchQuery of INDUSTRY_YT_BATCH_QUERIES[industry]) {
      if (scoredByVid.size >= 24) break;
      const res = await batchFn(batchQuery);
      if (res.error) lastError = res.error;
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

    // 2b. Targeted individual audio searches for remaining top iTunes chart songs (capped at 6 per industry)
    let singleCalls = 0;
    for (const cand of unresolvedItunes) {
      if (scoredByVid.size >= 20 || singleCalls >= 6) break;
      const alreadyFound = seenSongArtist.has(
        `${normalizeMatchText(cand.title)}::${normalizeMatchText(cand.artistName)}`
      );
      if (alreadyFound) continue;

      singleCalls += 1;
      const cleanQ = `${cand.title.replace(/\(From[^)]+\)/gi, '').trim()} ${cand.artistName} audio`;
      const res = await batchFn(cleanQ);
      if (res.error) {
        lastError = res.error;
        if (res.error.status === 403 || res.error.status === 429) break;
      }

      // First try pure non-excluded audio candidates ranked by Topic > Official Audio > Label Audio + ±5s duration
      const pureAudioMatches = res.videos
        .map((vid) =>
          buildResolvedIndustryTrack({
            video: vid,
            itunes: cand,
            industry,
            allowVideoFallback: false,
          })
        )
        .filter((x): x is { track: Track; score: number } => Boolean(x))
        .sort((a, b) => b.score - a.score);

      if (pureAudioMatches[0]) {
        deps.onMatchedVideo?.(cand.title, cand.artistName, pureAudioMatches[0].track);
        registerResolved(pureAudioMatches[0]);
        continue;
      }

      // Fallback ONLY when zero audio versions exist in search results: pick best match flagged isAudioFallback
      const bestFallback = selectBestYouTubeAudioCandidate(res.videos, {
        targetTitle: cand.title,
        targetArtist: cand.artistName,
        targetDurationSeconds: cand.durationSeconds,
        minDurationSeconds: 90,
        maxDurationSeconds: 480,
      });
      if (bestFallback) {
        const resolvedFallback = buildResolvedIndustryTrack({
          video: bestFallback.candidate,
          itunes: cand,
          industry,
          allowVideoFallback: true,
        });
        if (resolvedFallback) {
          deps.onMatchedVideo?.(cand.title, cand.artistName, resolvedFallback.track);
          registerResolved(resolvedFallback);
        }
      }
    }
  } else if (!apiKey && !deps.searchYouTubeBatch && scoredByVid.size === 0) {
    lastError = {
      status: 503,
      reason: 'missingApiKey',
      message: 'YOUTUBE_API_KEY is not configured in environment Secrets.',
    };
  }

  const sortedTop20 = Array.from(scoredByVid.values())
    .sort((a, b) => b.score - a.score || b.track.playCount - a.track.playCount)
    .map((entry) => entry.track)
    .slice(0, 20);

  if (sortedTop20.length > 0) {
    deps.onResolvedTracks?.(sortedTop20);
    industryCache.set(industry, {
      tracks: sortedTop20,
      fetchedAtMs: nowMs,
      expiresAtMs: nowMs + INDUSTRY_CACHE_TTL_MS,
      error: null,
    });
    return { tracks: sortedTop20, error: null };
  }

  // Refresh failed or returned nothing -> serve last cached list if available!
  if (cached && cached.tracks.length > 0) {
    return { tracks: cached.tracks, error: lastError };
  }

  return { tracks: [], error: lastError };
}

/**
 * Fetches Top-20 trending songs for a specific film industry or a balanced mix of all four
 * (Tollywood, Bollywood, Kollywood, Sandalwood). Cached server-side for 6 hours per chip with
 * stale-cache fallback if a refresh fails.
 */
export async function fetchIndustryTrendingFeed(
  industryFilter: IndustryFilter = 'all',
  deps: IndustryTrendingDeps & { userTopArtists?: string[] } = {}
): Promise<{
  tracks: Track[];
  industry: IndustryFilter;
  cachedAt: string;
  error?: YouTubeApiError | null;
}> {
  const nowMs = deps.nowMs ?? Date.now();
  const filter = normalizeIndustryFilter(industryFilter);

  const personalizeAndSort = (tracks: Track[]): Track[] => {
    const userTop = deps.userTopArtists ?? [];
    if (userTop.length === 0 || tracks.length <= 1) return tracks;
    if (filter === 'all') {
      // Slightly float matching artist tracks within each 4-industry round-robin slot or score boost
      const boosted = [...tracks];
      boosted.sort((a, b) => {
        const aHit = userTop.some((u) => normalizeMatchText(a.artistName).includes(normalizeMatchText(u))) ? 1 : 0;
        const bHit = userTop.some((u) => normalizeMatchText(b.artistName).includes(normalizeMatchText(u))) ? 1 : 0;
        return bHit - aHit;
      });
      return boosted;
    }
    return [...tracks].sort((a, b) => {
      const aHit = userTop.some((u) => normalizeMatchText(a.artistName).includes(normalizeMatchText(u))) ? 1 : 0;
      const bHit = userTop.some((u) => normalizeMatchText(b.artistName).includes(normalizeMatchText(u))) ? 1 : 0;
      return bHit - aHit;
    });
  };

  if (filter !== 'all') {
    const cached = industryCache.get(filter);
    if (cached && cached.expiresAtMs > nowMs && cached.tracks.length > 0) {
      return {
        tracks: personalizeAndSort(cached.tracks),
        industry: filter,
        cachedAt: new Date(cached.fetchedAtMs).toISOString(),
        error: cached.error ?? null,
      };
    }

    try {
      const rss = await (deps.fetchAppleRss ? deps.fetchAppleRss() : fetchAppleMusicIndiaRssCandidates());
      const single = await refreshSingleIndustryTop20(filter, rss, deps);
      return {
        tracks: personalizeAndSort(single.tracks),
        industry: filter,
        cachedAt: new Date(industryCache.get(filter)?.fetchedAtMs ?? nowMs).toISOString(),
        error: single.error ?? null,
      };
    } catch (err) {
      if (cached && cached.tracks.length > 0) {
        return {
          tracks: personalizeAndSort(cached.tracks),
          industry: filter,
          cachedAt: new Date(cached.fetchedAtMs).toISOString(),
          error: {
            reason: 'refreshFailed',
            message: err instanceof Error ? err.message : 'Trending refresh failed.',
          },
        };
      }
      return {
        tracks: [],
        industry: filter,
        cachedAt: new Date(nowMs).toISOString(),
        error: {
          reason: 'refreshFailed',
          message: err instanceof Error ? err.message : 'Trending refresh failed.',
        },
      };
    }
  }

  // "All": mix Tollywood, Bollywood, Kollywood, and Sandalwood evenly
  const cachedAll = industryCache.get('all');
  if (cachedAll && cachedAll.expiresAtMs > nowMs && cachedAll.tracks.length > 0) {
    return {
      tracks: personalizeAndSort(cachedAll.tracks),
      industry: 'all',
      cachedAt: new Date(cachedAll.fetchedAtMs).toISOString(),
      error: cachedAll.error ?? null,
    };
  }

  const needsRefresh = FOUR_INDUSTRIES.some((ind) => {
    const c = industryCache.get(ind);
    return !c || c.expiresAtMs <= nowMs || c.tracks.length === 0;
  });

  let rss: ItunesChartCandidate[] = [];
  let rssError: YouTubeApiError | null = null;
  if (needsRefresh) {
    try {
      rss = await (deps.fetchAppleRss ? deps.fetchAppleRss() : fetchAppleMusicIndiaRssCandidates());
    } catch (err) {
      rssError = {
        reason: 'refreshFailed',
        message: err instanceof Error ? err.message : 'Trending refresh failed.',
      };
      if (cachedAll && cachedAll.tracks.length > 0) {
        return {
          tracks: personalizeAndSort(cachedAll.tracks),
          industry: 'all',
          cachedAt: new Date(cachedAll.fetchedAtMs).toISOString(),
          error: rssError,
        };
      }
    }
  }

  const settled = await Promise.all(
    FOUR_INDUSTRIES.map(async (ind) => {
      try {
        const res = await refreshSingleIndustryTop20(ind, rss, deps);
        return [ind, res] as const;
      } catch (err) {
        const prev = industryCache.get(ind);
        return [
          ind,
          {
            tracks: prev?.tracks ?? [],
            error: {
              reason: 'refreshFailed',
              message: err instanceof Error ? err.message : 'Trending refresh failed.',
            },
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
  let firstError: YouTubeApiError | null = rssError;
  for (const [ind, res] of settled) {
    byIndustry[ind] = res.tracks;
    if (!firstError && res.error) firstError = res.error;
  }

  const balanced = buildBalancedAllIndustriesTop20(byIndustry, 20);
  if (balanced.length > 0) {
    industryCache.set('all', {
      tracks: balanced,
      fetchedAtMs: nowMs,
      expiresAtMs: nowMs + INDUSTRY_CACHE_TTL_MS,
      error: firstError,
    });
    return {
      tracks: personalizeAndSort(balanced),
      industry: 'all',
      cachedAt: new Date(nowMs).toISOString(),
      error: firstError,
    };
  }

  if (cachedAll && cachedAll.tracks.length > 0) {
    return {
      tracks: personalizeAndSort(cachedAll.tracks),
      industry: 'all',
      cachedAt: new Date(cachedAll.fetchedAtMs).toISOString(),
      error: firstError,
    };
  }

  return {
    tracks: [],
    industry: 'all',
    cachedAt: new Date(nowMs).toISOString(),
    error: firstError,
  };
}

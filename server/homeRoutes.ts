import type { Express, RequestHandler } from 'express';
import { explainTasteSuggestionsGemini } from './gemini.ts';
import {
  exportIndustryTrendingCache,
  fetchIndustryTrendingFeed,
  normalizeIndustryFilter,
} from './industryTrending.ts';
import { StaleWhileRevalidateCache, type HomeSuggestionsPayload } from './homeCache.ts';
import { filterBlockedTracks } from './adminMetrics.ts';
import { fetchItunesArtistTracks } from './itunesSearch.ts';
import type { AuthedRequest } from './authRoutes.ts';
import { aurixDb } from './store.ts';
import { isYouTubeConfigured } from './youtube.ts';
import { QUOTA_LIMITED_USER_MESSAGE, youtubeQuota } from './youtubeQuota.ts';
import type { HomeFeedResponse, Track } from '../src/types/aurix.ts';
import {
  isExcludedRegionText,
  isFourIndustryTrack,
  matchesNotInterested,
} from '../src/utils/industryTrending.ts';
import { sortRebelwoodTracks } from '../src/utils/rebelwood.ts';
import { sortBhaaiTracks } from '../src/utils/bhaai.ts';
import { sortBobTracks } from '../src/utils/bob.ts';
import { buildTasteProfile, selectMadeForYouTracks } from '../src/utils/tasteEngine.ts';

export const HOME_SUGGESTIONS_TTL_MS = 30 * 60 * 1000;
export const HOME_FEED_TTL_MS = 30 * 60 * 1000;

export const homeSuggestionsCache = new StaleWhileRevalidateCache<HomeSuggestionsPayload>({
  defaultTtlMs: HOME_SUGGESTIONS_TTL_MS,
  maxEntries: 80,
});

export const homeFeedCache = new StaleWhileRevalidateCache<HomeFeedResponse>({
  defaultTtlMs: HOME_FEED_TTL_MS,
  maxEntries: 80,
});

function parseMultiParam(val: unknown, max = 50): string[] {
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean).slice(0, max);
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
      .slice(0, max);
  }
  return [];
}

async function withSoftTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function hydrateHomeRouteCaches(): void {
  const persisted = aurixDb.getPersistedHomeSuggestionsCache();
  homeSuggestionsCache.hydrate(persisted);
  homeSuggestionsCache.setPersistHandler((snapshot) => {
    aurixDb.persistHomeSuggestionsCache(snapshot);
  });
}

export function invalidateHomeFeedForUser(uid?: string): void {
  const prefix = uid ? `${uid}:` : '';
  homeSuggestionsCache.deleteByPrefix(prefix);
  homeFeedCache.deleteByPrefix(prefix);
}

export function clearHomeTrendingDerivedCaches(): void {
  homeFeedCache.clear();
}

export interface RegisterHomeRoutesOptions {
  attachOptionalAuth: RequestHandler;
  rateLimit: (maxRequests: number, windowMs: number) => RequestHandler;
}

export function registerHomeRoutes(
  app: Express,
  { attachOptionalAuth, rateLimit }: RegisterHomeRoutesOptions
): {
  invalidateHomeFeedForUser: (uid?: string) => void;
  hydrateHomeRouteCaches: () => void;
} {
  hydrateHomeRouteCaches();

  const buildTasteInputs = (req: AuthedRequest) => {
    const uid = req.user?.id || 'guest';
    const rawArtists = parseMultiParam(req.query.artists, 8);
    const queryNotTracks = parseMultiParam(req.query.notInterestedTrack, 100);
    const queryNotArtists = parseMultiParam(req.query.notInterestedArtist, 60);

    const preferredArtists =
      rawArtists.length > 0 ? rawArtists : req.user?.preferredArtists ?? [];
    const notInterestedTrackIds = Array.from(
      new Set([...(req.user?.notInterestedTrackIds ?? []), ...queryNotTracks])
    );
    const notInterestedArtists = Array.from(
      new Set([...(req.user?.notInterestedArtists ?? []), ...queryNotArtists])
    );

    const userHistory = req.user
      ? aurixDb.state.listeningHistory.filter((h) => h.userId === req.user!.id)
      : [];
    const likedTrackIds = req.user ? aurixDb.state.favourites[req.user.id] ?? [] : [];
    const playlistTrackIds = req.user
      ? aurixDb.state.playlists
          .filter((p) => p.ownerId === req.user!.id)
          .flatMap((p) => p.trackIds)
      : [];

    const tasteProfile = buildTasteProfile({
      history: userHistory,
      likedTrackIds,
      playlistTrackIds,
      catalogTracks: aurixDb.state.tracks,
      preferredArtists,
    });

    const blockedContent = aurixDb.getBlockedContent();
    const blockedSig = blockedContent.map((b) => b.id).slice(0, 20).join(',');

    return {
      uid,
      preferredArtists,
      notInterestedTrackIds,
      notInterestedArtists,
      likedTrackIds,
      tasteProfile,
      blockedContent,
      blockedSig,
    };
  };

  const buildFreshSuggestionsPayload = async (
    inputs: ReturnType<typeof buildTasteInputs>,
    extraTrendingTracks: Track[] = []
  ): Promise<HomeSuggestionsPayload> => {
    const {
      preferredArtists,
      notInterestedTrackIds,
      notInterestedArtists,
      tasteProfile,
      blockedContent,
    } = inputs;

    let madeForYou: HomeFeedResponse['madeForYou'] = [];
    const hasSeededTaste = tasteProfile.hasHistory || preferredArtists.length > 0;

    if (hasSeededTaste) {
      const warmTrending = exportIndustryTrendingCache();
      const cachedTrendingTracks = [
        ...(warmTrending.all?.tracks ?? []),
        ...extraTrendingTracks,
      ];

      const candidateMap = new Map<string, Track>();
      for (const t of filterBlockedTracks(
        [...aurixDb.state.tracks, ...cachedTrendingTracks],
        blockedContent
      )) {
        if (
          isFourIndustryTrack(t) &&
          !matchesNotInterested(t, notInterestedTrackIds, notInterestedArtists) &&
          !candidateMap.has(t.id)
        ) {
          candidateMap.set(t.id, t);
        }
      }

      const missingArtists = tasteProfile.topArtists
        .slice(0, 2)
        .filter((art) => {
          if (isExcludedRegionText(art)) return false;
          const cachedMatches = Array.from(candidateMap.values()).filter(
            (t) =>
              t.artistName.toLowerCase().includes(art.toLowerCase()) &&
              !tasteProfile.recentlyPlayedIds24h.includes(t.id)
          );
          return cachedMatches.length < 3;
        });

      if (missingArtists.length > 0) {
        await withSoftTimeout(
          Promise.all(
            missingArtists.map(async (art) => {
              const itunesTracks = await fetchItunesArtistTracks(art, {
                country: 'in',
                limit: 8,
                hintIndustry: tasteProfile.topIndustries[0],
                filterExcludedRegions: true,
                getCachedVideoMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
              });
              for (const t of itunesTracks) {
                if (
                  isFourIndustryTrack(t) &&
                  !matchesNotInterested(t, notInterestedTrackIds, notInterestedArtists) &&
                  !candidateMap.has(t.id)
                ) {
                  candidateMap.set(t.id, t);
                }
              }
            })
          ),
          3500,
          []
        );
      }

      const rawSuggestions = selectMadeForYouTracks({
        candidatePool: Array.from(candidateMap.values()),
        tasteProfile,
        excludedTrackIds: notInterestedTrackIds,
        notInterestedArtists,
        targetCount: 12,
      });

      const deterministicFallback = rawSuggestions.map((s) => ({
        track: s.track,
        reason: s.reason,
      }));
      madeForYou = await withSoftTimeout(
        explainTasteSuggestionsGemini({
          topArtists: tasteProfile.topArtists,
          topIndustries: tasteProfile.topIndustries,
          suggestions: rawSuggestions,
        }),
        1500,
        deterministicFallback
      );
    }

    const quotaStatus = youtubeQuota.getStatus();
    return {
      madeForYou,
      topArtists: tasteProfile.topArtistsByPlays.slice(0, 8),
      tasteProfile,
      hasHistory: tasteProfile.hasHistory,
      cachedAt: new Date().toISOString(),
      youtubeConfigured: isYouTubeConfigured(),
      quotaLimited: quotaStatus.quotaLimited,
      notice: quotaStatus.quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
    };
  };

  // Independent fast trending endpoint (SWR 6h cache / 24h Rebelwood, <300 ms on warm/stale hits)
  app.get(
    '/api/home/trending',
    attachOptionalAuth,
    rateLimit(60, 60_000),
    async (req: AuthedRequest, res) => {
      const industry = normalizeIndustryFilter(
        req.query.industry ? String(req.query.industry) : 'all'
      );
      const includeBgm = req.query.includeBgm === '1' || req.query.includeBgm === 'true';
      const sort = req.query.sort === 'popular' ? 'popular' : 'latest';
      const inputs = buildTasteInputs(req);

      const trendingRes = await fetchIndustryTrendingFeed(industry, {
        cachedCatalog: filterBlockedTracks(aurixDb.state.tracks, inputs.blockedContent),
        userTopArtists: inputs.tasteProfile.topArtists,
        includeBgm,
        getCachedMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
        onMatchedVideo: (title, artist, track) => {
          if (aurixDb.saveCachedVideoMatch(title, artist, track)) {
            aurixDb.save();
          }
        },
        onResolvedTracks: (resolved) => {
          if (aurixDb.ensureTracksCached(resolved) > 0) {
            aurixDb.save();
          }
        },
      });

      const filteredTracks = filterBlockedTracks(trendingRes.tracks, inputs.blockedContent).filter(
        (t) =>
          !matchesNotInterested(t, inputs.notInterestedTrackIds, inputs.notInterestedArtists)
      );
      const tracks =
        industry === 'rebelwood'
          ? sortRebelwoodTracks(filteredTracks, sort).slice(0, 250)
          : industry === 'bhaai'
            ? sortBhaaiTracks(filteredTracks, sort).slice(0, 250)
            : industry === 'bob'
              ? sortBobTracks(filteredTracks, sort).slice(0, 250)
              : filteredTracks.slice(0, 20);

      const quotaStatus = youtubeQuota.getStatus();
      const quotaLimited = Boolean(trendingRes.quotaLimited || quotaStatus.quotaLimited);

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        tracks,
        trendingIndia: tracks,
        industry: trendingRes.industry,
        trendingIndustry: trendingRes.industry,
        cachedAt: trendingRes.cachedAt,
        trendingCachedAt: trendingRes.cachedAt,
        youtubeConfigured: isYouTubeConfigured(),
        quotaLimited,
        notice: quotaLimited ? QUOTA_LIMITED_USER_MESSAGE : trendingRes.notice,
        fromCache: Boolean(trendingRes.fromCache),
        stale: Boolean(trendingRes.stale),
      });
    }
  );

  // Independent personalized Home suggestions endpoint (SWR cache + Supabase backed)
  app.get(
    '/api/home/suggestions',
    attachOptionalAuth,
    rateLimit(60, 60_000),
    async (req: AuthedRequest, res) => {
      const inputs = buildTasteInputs(req);
      const suggestionsSig = [
        inputs.preferredArtists.join('|'),
        inputs.tasteProfile.topArtists.slice(0, 3).join('|'),
        inputs.tasteProfile.topIndustries.slice(0, 3).join('|'),
        inputs.notInterestedTrackIds.slice(0, 12).join('|'),
        inputs.notInterestedArtists.slice(0, 12).join('|'),
        String(inputs.tasteProfile.qualifiedPlays),
        String(inputs.likedTrackIds.length),
        inputs.blockedSig,
      ].join('::');
      const cacheKey = `${inputs.uid}:${suggestionsSig}`;

      const result = await homeSuggestionsCache.getOrRefresh(
        cacheKey,
        () => buildFreshSuggestionsPayload(inputs)
      );

      const visibleMadeForYou = filterBlockedTracks(
        result.value.madeForYou.map((m) => m.track),
        inputs.blockedContent
      )
        .filter(
          (t) =>
            !matchesNotInterested(t, inputs.notInterestedTrackIds, inputs.notInterestedArtists)
        )
        .map((track) => {
          const match = result.value.madeForYou.find((m) => m.track.id === track.id);
          return match ?? { track, reason: 'Recommended for your listening taste' };
        });

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ...result.value,
        madeForYou: visibleMadeForYou,
        fromCache: result.fromCache,
        stale: result.stale,
      });
    }
  );

  // Combined Home feed endpoint (uses same SWR caches + parallel trending & suggestions)
  app.get(
    '/api/home/feed',
    attachOptionalAuth,
    rateLimit(45, 60_000),
    async (req: AuthedRequest, res) => {
      const industry = normalizeIndustryFilter(
        req.query.industry ? String(req.query.industry) : 'all'
      );
      const includeBgm = req.query.includeBgm === '1' || req.query.includeBgm === 'true';
      const sort = req.query.sort === 'popular' ? 'popular' : 'latest';
      const inputs = buildTasteInputs(req);
      const sig = [
        industry,
        industry === 'rebelwood' || industry === 'bhaai' || industry === 'bob'
          ? `${includeBgm ? 'bgm' : 'nobgm'}:${sort}`
          : '',
        inputs.preferredArtists.join('|'),
        inputs.tasteProfile.topArtists.slice(0, 3).join('|'),
        inputs.tasteProfile.topIndustries.slice(0, 3).join('|'),
        inputs.notInterestedTrackIds.slice(0, 12).join('|'),
        inputs.notInterestedArtists.slice(0, 12).join('|'),
        String(inputs.tasteProfile.qualifiedPlays),
        String(inputs.likedTrackIds.length),
        inputs.blockedSig,
      ].join('::');
      const cacheKey = `${inputs.uid}:${sig}`;

      const result = await homeFeedCache.getOrRefresh(cacheKey, async () => {
        const [trendingRes, suggestions] = await Promise.all([
          fetchIndustryTrendingFeed(industry, {
            cachedCatalog: filterBlockedTracks(aurixDb.state.tracks, inputs.blockedContent),
            userTopArtists: inputs.tasteProfile.topArtists,
            includeBgm,
            getCachedMatch: (title, artist) => aurixDb.getCachedVideoMatch(title, artist),
            onMatchedVideo: (title, artist, track) => {
              if (aurixDb.saveCachedVideoMatch(title, artist, track)) {
                aurixDb.save();
              }
            },
            onResolvedTracks: (resolved) => {
              if (aurixDb.ensureTracksCached(resolved) > 0) {
                aurixDb.save();
              }
            },
          }),
          buildFreshSuggestionsPayload(inputs),
        ]);

        const filteredTrending = filterBlockedTracks(trendingRes.tracks, inputs.blockedContent).filter(
          (t) =>
            !matchesNotInterested(t, inputs.notInterestedTrackIds, inputs.notInterestedArtists)
        );
        const trendingIndia =
          industry === 'rebelwood'
            ? sortRebelwoodTracks(filteredTrending, sort).slice(0, 250)
            : industry === 'bhaai'
              ? sortBhaaiTracks(filteredTrending, sort).slice(0, 250)
              : industry === 'bob'
                ? sortBobTracks(filteredTrending, sort).slice(0, 250)
                : filteredTrending.slice(0, 20);

        const quotaStatus = youtubeQuota.getStatus();
        const isQuotaLimited = Boolean(
          trendingRes.quotaLimited || suggestions.quotaLimited || quotaStatus.quotaLimited
        );

        return {
          madeForYou: suggestions.madeForYou,
          trendingIndia,
          trendingIndustry: trendingRes.industry,
          trendingCachedAt: trendingRes.cachedAt,
          topArtists: suggestions.topArtists,
          tasteProfile: suggestions.tasteProfile,
          hasHistory: suggestions.hasHistory,
          youtubeConfigured: isYouTubeConfigured(),
          quotaLimited: isQuotaLimited,
          notice: isQuotaLimited ? QUOTA_LIMITED_USER_MESSAGE : null,
        };
      });

      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ...result.value,
        fromCache: result.fromCache,
        stale: result.stale,
      });
    }
  );

  return {
    invalidateHomeFeedForUser,
    hydrateHomeRouteCaches,
  };
}

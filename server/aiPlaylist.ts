import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AiPlaylistItem, AiPlaylistResult, Track } from '../src/types/aurix.ts';
import {
  rankAndFilterAudioFirstTracks,
  scoreDurationMatch,
} from '../src/utils/audioMatching.ts';
import { isFullLengthAudioTrack } from '../src/utils/audioSync.ts';
import { normalizeSongMatchKey } from '../src/utils/playerHelpers.ts';
import { isYouTubeConfigured } from './youtube.ts';
import { youtubeQuota } from './youtubeQuota.ts';

export interface SuggestedSongSpec {
  title: string;
  artist: string;
}

export interface GeneratedPlaylistDraft {
  title: string;
  description: string;
  suggestions: SuggestedSongSpec[];
}

export interface ItunesSongMatch {
  trackName: string;
  artistName: string;
  collectionName: string;
  artworkUrl: string;
  primaryGenreName: string;
  durationSeconds: number;
}

const DEFAULT_COVER = '';
const itunesCache = new Map<string, { expiresAt: number; match: ItunesSongMatch | null }>();
const ITUNES_CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour

export function parseGeneratedPlaylistJson(rawText: string): GeneratedPlaylistDraft {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as {
    title?: unknown;
    description?: unknown;
    suggestions?: Array<{ title?: unknown; artist?: unknown }>;
  };

  const title =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim().slice(0, 80)
      : 'AI Curated Mix';
  const description =
    typeof parsed.description === 'string' && parsed.description.trim()
      ? parsed.description.trim().slice(0, 240)
      : 'Curated from your prompt with AURIX Intelligence.';

  const seen = new Set<string>();
  const suggestions: SuggestedSongSpec[] = [];
  for (const item of parsed.suggestions ?? []) {
    if (!item || typeof item !== 'object') continue;
    const songTitle = typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '';
    const songArtist = typeof item.artist === 'string' ? item.artist.trim().slice(0, 100) : '';
    if (!songTitle || !songArtist) continue;
    const dedupeKey = `${normalizeSongMatchKey(songTitle)}::${normalizeSongMatchKey(songArtist)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    suggestions.push({ title: songTitle, artist: songArtist });
    if (suggestions.length >= 20) break;
  }

  return { title, description, suggestions };
}

export function matchCatalogTrackForSuggestion(
  catalog: Track[],
  suggestedTitle: string,
  suggestedArtist: string,
  targetDurationSeconds?: number
): Track | null {
  const targetTitle = normalizeSongMatchKey(suggestedTitle);
  const targetArtist = normalizeSongMatchKey(suggestedArtist);
  if (!targetTitle) return null;

  let bestTrack: Track | null = null;
  let bestScore = -1000;

  for (const track of catalog) {
    if (track.approvalStatus !== 'approved' || !isFullLengthAudioTrack(track)) continue;
    const trackTitle = normalizeSongMatchKey(track.title);
    const trackArtist = normalizeSongMatchKey(track.artistName);

    let score = 0;
    if (trackTitle === targetTitle) score += 10;
    else if (trackTitle.includes(targetTitle) || targetTitle.includes(trackTitle)) score += 6;

    if (score === 0) continue;

    if (targetArtist && trackArtist) {
      if (trackArtist === targetArtist) score += 8;
      else if (trackArtist.includes(targetArtist) || targetArtist.includes(trackArtist)) score += 5;
      else {
        const artistTokens = targetArtist.split(/\s+/).filter((w) => w.length >= 3);
        const hits = artistTokens.filter((tok) => trackArtist.includes(tok)).length;
        if (hits > 0) score += 3;
      }
    }

    if (score < 10) continue;

    const tierBonus = track.isAudioFallback ? -8 : track.audioMatchTier === 'topic' ? 6 : 3;
    const durationBonus = targetDurationSeconds
      ? Math.round(scoreDurationMatch(track.durationSeconds, targetDurationSeconds) / 30)
      : 0;
    const total = score + tierBonus + durationBonus;

    if (total > bestScore) {
      bestScore = total;
      bestTrack = track;
    }
  }

  return bestTrack;
}

export async function searchItunesMetadata(
  title: string,
  artist: string,
  fetchFn: typeof fetch = fetch
): Promise<ItunesSongMatch | null> {
  const key = `${normalizeSongMatchKey(title)}::${normalizeSongMatchKey(artist)}`;
  const cached = itunesCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.match;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', `${title} ${artist}`.trim());
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', '3');

    const resp = await fetchFn(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      return null;
    }
    const payload = (await resp.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        artworkUrl60?: string;
        primaryGenreName?: string;
        trackTimeMillis?: number;
      }>;
    };

    const first = (payload.results ?? []).find(
      (r) =>
        Boolean(r.trackName && r.artistName) &&
        (!r.trackTimeMillis || r.trackTimeMillis >= 45_000)
    );
    if (!first || !first.trackName || !first.artistName) {
      itunesCache.set(key, { expiresAt: Date.now() + ITUNES_CACHE_TTL_MS, match: null });
      return null;
    }

    const rawArt = first.artworkUrl100 || first.artworkUrl60 || DEFAULT_COVER;
    const highResArt = rawArt.replace(/\/100x100bb\./, '/600x600bb.');
    const match: ItunesSongMatch = {
      trackName: first.trackName,
      artistName: first.artistName,
      collectionName: first.collectionName || `${first.trackName} — Single`,
      artworkUrl: highResArt,
      primaryGenreName: first.primaryGenreName || 'Music',
      durationSeconds:
        first.trackTimeMillis && first.trackTimeMillis > 30_000
          ? Math.round(first.trackTimeMillis / 1000)
          : 210,
    };
    itunesCache.set(key, { expiresAt: Date.now() + ITUNES_CACHE_TTL_MS, match });
    return match;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface AiPlaylistDependencies {
  askGemini?: (prompt: string) => Promise<GeneratedPlaylistDraft>;
  lookupItunes?: (title: string, artist: string) => Promise<ItunesSongMatch | null>;
  lookupYouTube?: (
    query: string,
    opts?: { targetTitle?: string; targetArtist?: string; targetDurationSeconds?: number }
  ) => Promise<Track | null>;
  getCachedMatch?: (title: string, artist: string) => Track | null;
  isYouTubeAvailable?: () => boolean;
}

async function defaultAskGemini(prompt: string): Promise<GeneratedPlaylistDraft> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: [
      'Generate a real music playlist strictly as JSON matching the schema.',
      'Suggest 15 to 20 well-known, real songs with exact song title and primary artist name tailored to the user request.',
      'Avoid duplicates, remixes unless requested, and non-music clips.',
      `User prompt: ${prompt}`,
    ].join('\n\n'),
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Concise evocative playlist title matching the prompt mood',
          },
          description: {
            type: Type.STRING,
            description: 'Short 1-sentence description of the playlist vibe',
          },
          suggestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, description: 'Real song title' },
                artist: { type: Type.STRING, description: 'Primary artist name' },
              },
            },
          },
        },
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Empty response from Gemini AI.');
  }
  const draft = parseGeneratedPlaylistJson(rawText);
  if (draft.suggestions.length === 0) {
    throw new Error('Gemini returned no valid song suggestions.');
  }
  return draft;
}

export async function generateAiPlaylistFromPrompt(params: {
  prompt: string;
  catalog: Track[];
  onResolvedPlayableTrack?: (track: Track) => void;
  deps?: AiPlaylistDependencies;
}): Promise<AiPlaylistResult> {
  const cleanPrompt = params.prompt.trim().slice(0, 240);
  if (!cleanPrompt) {
    throw new Error('Please describe the playlist mood, industries, or genre.');
  }

  const askGemini = params.deps?.askGemini ?? defaultAskGemini;
  const lookupItunes = params.deps?.lookupItunes ?? ((t, a) => searchItunesMetadata(t, a));
  const isYtReady = params.deps?.isYouTubeAvailable ?? isYouTubeConfigured;
  const hasExplicitYouTubeLookup = Boolean(params.deps?.lookupYouTube);

  const draft = await askGemini(cleanPrompt);

  const items: AiPlaylistItem[] = [];
  const playableTracks: Track[] = [];
  const seenTrackIds = new Set<string>();
  let youtubeCallsUsed = 0;
  // In production, do NOT burn YouTube search.list quota eagerly when building an AI playlist:
  // return cached tracks + resolvable iTunes tracks that resolve lazily when the user taps play.
  const MAX_YOUTUBE_SEARCHES_PER_PLAYLIST = hasExplicitYouTubeLookup ? 4 : 0;

  // First pass: check local catalog + iTunes metadata concurrently (zero YouTube quota)
  const preMatched = await Promise.all(
    draft.suggestions.map(async (suggestion) => {
      const directCatalog =
        params.deps?.getCachedMatch?.(suggestion.title, suggestion.artist) ||
        matchCatalogTrackForSuggestion(params.catalog, suggestion.title, suggestion.artist);
      if (directCatalog) {
        return { suggestion, catalogTrack: directCatalog, itunes: null as ItunesSongMatch | null };
      }

      const itunes = await lookupItunes(suggestion.title, suggestion.artist);
      if (itunes) {
        const canonicalCatalog =
          params.deps?.getCachedMatch?.(itunes.trackName, itunes.artistName) ||
          matchCatalogTrackForSuggestion(
            params.catalog,
            itunes.trackName,
            itunes.artistName,
            itunes.durationSeconds
          );
        if (canonicalCatalog) {
          return { suggestion, catalogTrack: canonicalCatalog, itunes };
        }
      }

      return { suggestion, catalogTrack: null as Track | null, itunes };
    })
  );

  // Second pass: resolve YouTube playback ONLY for items missing from catalog/cache, capped to save quota
  for (const entry of preMatched) {
    const { suggestion, catalogTrack, itunes } = entry;
    if (catalogTrack) {
      if (seenTrackIds.has(catalogTrack.id)) continue;
      seenTrackIds.add(catalogTrack.id);
      playableTracks.push(catalogTrack);
      items.push({
        id: `ai-item-${crypto.randomUUID().slice(0, 8)}`,
        suggestedTitle: catalogTrack.title,
        suggestedArtist: catalogTrack.artistName,
        track: catalogTrack,
        coverUrl: catalogTrack.coverUrl,
        albumTitle: catalogTrack.albumTitle,
        durationSeconds: catalogTrack.durationSeconds,
        matchSource: 'catalog',
        playable: true,
      });
      continue;
    }

    const searchTitle = itunes?.trackName || suggestion.title;
    const searchArtist = itunes?.artistName || suggestion.artist;

    let ytTrack: Track | null = null;
    if (
      hasExplicitYouTubeLookup &&
      params.deps?.lookupYouTube &&
      isYtReady() &&
      youtubeQuota.canCallSearch() &&
      youtubeCallsUsed < MAX_YOUTUBE_SEARCHES_PER_PLAYLIST
    ) {
      youtubeCallsUsed += 1;
      try {
        ytTrack = await params.deps.lookupYouTube(`${searchTitle} ${searchArtist} official audio`, {
          targetTitle: searchTitle,
          targetArtist: searchArtist,
          targetDurationSeconds: itunes?.durationSeconds,
        });
      } catch {
        ytTrack = null;
      }
    }

    if (ytTrack && !seenTrackIds.has(ytTrack.id)) {
      const enrichedTrack: Track = {
        ...ytTrack,
        title: itunes?.trackName || ytTrack.title,
        artistName: itunes?.artistName || ytTrack.artistName,
        albumTitle: itunes?.collectionName || ytTrack.albumTitle,
        coverUrl: itunes?.artworkUrl || ytTrack.coverUrl,
        genre: itunes?.primaryGenreName || ytTrack.genre,
      };
      seenTrackIds.add(enrichedTrack.id);
      params.onResolvedPlayableTrack?.(enrichedTrack);
      playableTracks.push(enrichedTrack);
      items.push({
        id: `ai-item-${crypto.randomUUID().slice(0, 8)}`,
        suggestedTitle: enrichedTrack.title,
        suggestedArtist: enrichedTrack.artistName,
        track: enrichedTrack,
        coverUrl: enrichedTrack.coverUrl,
        albumTitle: enrichedTrack.albumTitle,
        durationSeconds: enrichedTrack.durationSeconds,
        matchSource: 'youtube',
        playable: true,
      });
      continue;
    }

    if (itunes) {
      const slug = `${normalizeSongMatchKey(itunes.trackName)}-${normalizeSongMatchKey(itunes.artistName)}`
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
      const lazyTrack: Track = {
        id: `it-ai-${slug || crypto.randomUUID().slice(0, 8)}`,
        source: 'itunes',
        youtubeVideoId: undefined,
        needsVideoResolution: true,
        albumId: `it-alb-${slug || 'single'}`,
        albumTitle: itunes.collectionName,
        artistId: `yt-art-${normalizeSongMatchKey(itunes.artistName).replace(/[^a-z0-9]+/g, '-') || 'artist'}`,
        artistName: itunes.artistName,
        title: itunes.trackName,
        durationSeconds: itunes.durationSeconds,
        audioUrl: '',
        coverUrl: itunes.artworkUrl,
        genre: itunes.primaryGenreName,
        moods: ['full-length'],
        region: 'India',
        playCount: 15000,
        approvalStatus: 'approved',
        isExternal: true,
        externalSource: 'iTunes Catalog',
        rights: {
          licenseType: 'Official Music Catalog',
          rightsHolder: itunes.artistName,
          territories: ['WORLDWIDE'],
          verified: true,
        },
        createdAt: new Date().toISOString(),
      };
      items.push({
        id: `ai-item-${crypto.randomUUID().slice(0, 8)}`,
        suggestedTitle: itunes.trackName,
        suggestedArtist: itunes.artistName,
        track: lazyTrack,
        coverUrl: itunes.artworkUrl,
        albumTitle: itunes.collectionName,
        durationSeconds: itunes.durationSeconds,
        matchSource: 'itunes-metadata',
        playable: true,
      });
    }
  }

  return {
    title: draft.title,
    description: draft.description,
    prompt: cleanPrompt,
    items,
    tracks: playableTracks,
  };
}

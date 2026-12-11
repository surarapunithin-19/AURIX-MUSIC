import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { MadeForYouSuggestion, RecommendationResult, Track } from '../src/types/aurix.ts';
import { computeFallbackRecommendations, isFullLengthAudioTrack } from '../src/utils/audioSync.ts';

const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

export async function generateAurixRecommendations(params: {
  catalog: Track[];
  mood?: string;
  query?: string;
  smartPlaylistType?: string;
  likedTrackIds?: string[];
  skippedTrackIds?: string[];
  favouriteGenres?: string[];
}): Promise<RecommendationResult> {
  const approvedCatalog = params.catalog.filter(
    (t) => t.approvalStatus === 'approved' && isFullLengthAudioTrack(t)
  );

  if (approvedCatalog.length === 0) {
    return {
      title: 'Catalog Empty',
      summary: 'No approved playable tracks are available yet.',
      source: 'metadata-fallback',
      items: [],
    };
  }

  const catalogById = new Map(approvedCatalog.map((t) => [t.id, t]));
  const minimalCatalogPayload = approvedCatalog.map((t) => ({
    id: t.id,
    title: t.title,
    artist: t.artistName,
    genre: t.genre,
    moods: t.moods,
    region: t.region,
  }));

  const ai = getGeminiClient();
  if (ai) {
    try {
      const promptParts: string[] = [
        'You are AURIX Intelligence, a refined minimalist music curator.',
        'STRICT RULES:',
        '1. Recommend ONLY track IDs that exist verbatim in the provided CATALOG list.',
        '2. NEVER invent track IDs, song titles, or artist names.',
        '3. Return 4 to 6 tracks with concise, thoughtful musical explanations.',
      ];

      if (params.mood) promptParts.push(`Requested mood: ${params.mood}`);
      if (params.smartPlaylistType)
        promptParts.push(`Smart playlist type: ${params.smartPlaylistType}`);
      if (params.query) promptParts.push(`Listener natural-language request: ${params.query}`);
      if (params.favouriteGenres?.length)
        promptParts.push(`Preferred genres: ${params.favouriteGenres.join(', ')}`);
      if (params.likedTrackIds?.length) {
        const likedTitles = params.likedTrackIds
          .map((id) => catalogById.get(id)?.title)
          .filter(Boolean);
        if (likedTitles.length) promptParts.push(`Liked tracks: ${likedTitles.join(', ')}`);
      }
      if (params.skippedTrackIds?.length) {
        promptParts.push(
          `Avoid prioritizing skipped track IDs: ${params.skippedTrackIds.join(', ')}`
        );
      }

      promptParts.push(`CATALOG JSON:\n${JSON.stringify(minimalCatalogPayload)}`);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptParts.join('\n\n'),
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Short minimalist playlist title' },
              summary: {
                type: Type.STRING,
                description: 'One concise sentence explaining the sonic direction',
              },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    trackId: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (rawText) {
        const parsed = JSON.parse(rawText) as {
          title?: string;
          summary?: string;
          recommendations?: Array<{ trackId: string; explanation: string }>;
        };
        const seen = new Set<string>();
        const validatedItems: Array<{ track: Track; explanation: string }> = [];

        for (const rec of parsed.recommendations ?? []) {
          const track = catalogById.get(rec.trackId);
          if (track && !seen.has(track.id)) {
            seen.add(track.id);
            validatedItems.push({
              track,
              explanation:
                rec.explanation?.trim() ||
                `Curated from ${track.genre} by ${track.artistName}.`,
            });
          }
        }

        if (validatedItems.length > 0) {
          return {
            title: parsed.title?.trim() || params.mood || params.smartPlaylistType || 'Curated Selection',
            summary:
              parsed.summary?.trim() ||
              'Personalized selection curated strictly from verified AURIX tracks.',
            source: 'gemini',
            items: validatedItems,
          };
        }
      }
    } catch (error) {
      console.warn('Gemini recommendation call fell back to metadata engine:', error);
    }
  }

  // Deterministic metadata-based fallback (explicitly required when Gemini is unavailable)
  const fallbackRanked = computeFallbackRecommendations({
    catalog: approvedCatalog,
    mood: params.mood || params.smartPlaylistType,
    query: params.query,
    likedTrackIds: params.likedTrackIds,
    skippedTrackIds: params.skippedTrackIds,
    favouriteGenres: params.favouriteGenres,
    limit: 6,
  });

  const label =
    params.smartPlaylistType || params.mood || (params.query ? 'Curated for Your Prompt' : 'Daily Mix');

  return {
    title: label,
    summary:
      'Generated using AURIX metadata affinity scoring across verified catalogue mood, genre, and listening signals.',
    source: 'metadata-fallback',
    items: fallbackRanked.map((entry) => ({
      track: entry.track,
      explanation: entry.explanation,
    })),
  };
}

/**
 * Generates crisp 1-line reasons ("Because you listen to ...") for already-verified
 * Made for you suggestions using Gemini, falling back to deterministic reasons cleanly.
 */
export async function explainTasteSuggestionsGemini(params: {
  topArtists: string[];
  topIndustries: string[];
  suggestions: MadeForYouSuggestion[];
}): Promise<MadeForYouSuggestion[]> {
  if (params.suggestions.length === 0) return [];
  const ai = getGeminiClient();
  if (!ai) return params.suggestions;

  try {
    const itemsPayload = params.suggestions.slice(0, 12).map((s) => ({
      trackId: s.track.id,
      title: s.track.title,
      artist: s.track.artistName,
      industry: s.track.industry || s.track.genre,
      defaultReason: s.reason,
    }));

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        'Write a crisp, natural, 4-to-9-word 1-line explanation for each suggested track.',
        'Format examples: "Because you listen to Anirudh", "Matches your Tollywood mix", "Fresh Bollywood discovery".',
        'Do not mention AI or algorithms. Return one reason per provided trackId.',
        `Listener top artists: ${params.topArtists.slice(0, 4).join(', ') || 'Trending India'}`,
        `Listener top film industries: ${params.topIndustries.slice(0, 4).join(', ') || 'Tollywood, Bollywood, Kollywood, Sandalwood'}`,
        `Tracks JSON: ${JSON.stringify(itemsPayload)}`,
      ].join('\n\n'),
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reasons: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  trackId: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '').trim()) as {
      reasons?: Array<{ trackId?: string; reason?: string }>;
    };
    const reasonMap = new Map<string, string>();
    for (const r of parsed.reasons ?? []) {
      if (r.trackId && r.reason && r.reason.trim()) {
        reasonMap.set(r.trackId, r.reason.trim().slice(0, 80));
      }
    }

    return params.suggestions.map((s) => ({
      track: s.track,
      reason: reasonMap.get(s.track.id) || s.reason,
    }));
  } catch {
    return params.suggestions;
  }
}


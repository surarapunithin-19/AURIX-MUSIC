import { GoogleGenAI, Type } from '@google/genai';
import type {
  LyricLine,
  TransliteratedLyricLine,
  TransliterationCacheRecord,
} from '../src/types/aurix.ts';
import {
  detectIndicScript,
  transliterateLyricLinesRuleBased,
} from '../src/utils/indicTransliteration.ts';

export const MISSING_GEMINI_TRANSLIT_MESSAGE =
  'Automatic transliteration for this script needs GEMINI_API_KEY configured on the server.';

export interface TransliterationPersistence {
  getCached: (trackId: string) => Promise<TransliterationCacheRecord | null>;
  saveCached: (record: TransliterationCacheRecord) => Promise<void>;
}

export interface TransliterationResult {
  available: boolean;
  fromCache: boolean;
  record?: TransliterationCacheRecord;
  message?: string;
}

/**
 * Transliterates track lyrics into easy-to-read English letters (Romanized Latin script),
 * strictly preserving line count and timestamps:
 * 1. Permanent cache lookup per trackId (Supabase + local fallback).
 * 2. Fast deterministic Unicode transliterator for Telugu, Hindi, Tamil, Kannada, or Latin.
 * 3. Gemini (gemini-4-hydrogen) fallback for non-Indic scripts or when preferAi is requested
 *    and GEMINI_API_KEY is configured. Never crashes if GEMINI_API_KEY is unset.
 */
export async function transliterateTrackLyrics(params: {
  trackId: string;
  lines: LyricLine[];
  persistence: TransliterationPersistence;
  geminiApiKey?: string;
  preferAi?: boolean;
  geminiClientOverride?: (lines: LyricLine[], script: string) => Promise<string[] | null>;
}): Promise<TransliterationResult> {
  const trackId = params.trackId.trim();
  const lines = Array.isArray(params.lines) ? params.lines : [];
  if (!trackId || lines.length === 0) {
    return { available: false, fromCache: false, message: 'No lyrics available to transliterate.' };
  }

  // 1. Permanent per-track cache check
  const cached = await params.persistence.getCached(trackId);
  if (cached && cached.lines.length === lines.length) {
    return { available: true, fromCache: true, record: cached };
  }

  const joined = lines.map((l) => l.text).join('\n');
  const script = detectIndicScript(joined);

  // 2. Fast deterministic Unicode rule-based transliteration for Telugu, Hindi, Tamil, Kannada, and Latin
  if (
    !params.preferAi &&
    (script === 'telugu' ||
      script === 'hindi' ||
      script === 'tamil' ||
      script === 'kannada' ||
      script === 'latin')
  ) {
    const ruleResult = transliterateLyricLinesRuleBased(lines);
    const record: TransliterationCacheRecord = {
      trackId,
      sourceScript: ruleResult.sourceScript,
      provider: 'rule',
      lines: ruleResult.lines,
      createdAt: new Date().toISOString(),
    };
    await params.persistence.saveCached(record);
    return { available: true, fromCache: false, record };
  }

  // 3. Gemini fallback (server-side only, strict line-aligned JSON output, preserving timestamps)
  const apiKey = (params.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey && !params.geminiClientOverride) {
    if (script === 'telugu' || script === 'hindi' || script === 'tamil' || script === 'kannada' || script === 'latin') {
      const ruleResult = transliterateLyricLinesRuleBased(lines);
      const record: TransliterationCacheRecord = {
        trackId,
        sourceScript: ruleResult.sourceScript,
        provider: 'rule',
        lines: ruleResult.lines,
        createdAt: new Date().toISOString(),
      };
      await params.persistence.saveCached(record);
      return { available: true, fromCache: false, record };
    }
    return {
      available: false,
      fromCache: false,
      message: MISSING_GEMINI_TRANSLIT_MESSAGE,
    };
  }

  try {
    const aiLines = params.geminiClientOverride
      ? await params.geminiClientOverride(lines, script)
      : await requestGeminiTransliteration(apiKey, lines, script);

    if (aiLines && aiLines.length === lines.length) {
      const aligned: TransliteratedLyricLine[] = lines.map((l, idx) => ({
        timeSeconds: l.timeSeconds,
        original: l.text,
        latin: String(aiLines[idx] ?? l.text).trim() || l.text,
      }));
      const record: TransliterationCacheRecord = {
        trackId,
        sourceScript: script,
        provider: 'gemini',
        lines: aligned,
        createdAt: new Date().toISOString(),
      };
      await params.persistence.saveCached(record);
      return { available: true, fromCache: false, record };
    }
  } catch (err) {
    console.warn('[AURIX transliteration] Gemini fallback failed:', err);
  }

  // Final safe fallback to deterministic rule transliterator if Indic
  if (script !== 'other') {
    const ruleResult = transliterateLyricLinesRuleBased(lines);
    const record: TransliterationCacheRecord = {
      trackId,
      sourceScript: ruleResult.sourceScript,
      provider: 'rule',
      lines: ruleResult.lines,
      createdAt: new Date().toISOString(),
    };
    await params.persistence.saveCached(record);
    return { available: true, fromCache: false, record };
  }

  return {
    available: false,
    fromCache: false,
    message: 'Could not transliterate these lyrics right now. Showing original script.',
  };
}

async function requestGeminiTransliteration(
  apiKey: string,
  lines: LyricLine[],
  script: string
): Promise<string[] | null> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const capped = lines.slice(0, 120);
  const prompt = [
    `Transliterate these ${script} song lyric lines into easy-to-read English letters (phonetic Romanization).`,
    'Do NOT translate the meaning into English. Keep exact pronunciation in Latin letters.',
    `Return a JSON object with a "lines" array of EXACTLY ${capped.length} strings, one per input line in the exact same order.`,
    'Input lines:',
    JSON.stringify(capped.map((l) => l.text)),
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          lines: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['lines'],
      },
    },
  });

  const rawText = response.text?.trim();
  if (!rawText) return null;
  const parsed = JSON.parse(rawText) as { lines?: unknown };
  if (!Array.isArray(parsed.lines) || parsed.lines.length !== capped.length) {
    return null;
  }

  // If song had >120 lines, append rule-based remainder cleanly
  const out = parsed.lines.map((v) => String(v ?? ''));
  if (lines.length > capped.length) {
    const rest = transliterateLyricLinesRuleBased(lines.slice(capped.length)).lines.map((l) => l.latin);
    out.push(...rest);
  }
  return out;
}

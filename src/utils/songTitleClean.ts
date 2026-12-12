/**
 * Title cleaning & text utilities for AURIX Song Options Menu, Share Cards, and Open Graph tags.
 * Pure TypeScript so it can run on both client and server and be unit-tested directly.
 */

const NOISE_BRACKET_PATTERNS: RegExp[] = [
  /\s*[\(\[\{][^)\]\}]*\b(?:official\s*(?:music\s*)?video|official\s*(?:lyric|lyrical)\s*video|official\s*(?:audio|visualizer|song|teaser|trailer)|music\s*video|lyric\s*video|lyrical\s*video|lyrical\s*song|full\s*(?:video\s*)?song|video\s*song|audio\s*song|full\s*audio|4k\s*(?:video|uhd)?|8k|hd\s*video|full\s*hd|1080p|hq\s*audio|320\s*kbps|jukebox|promo|teaser|trailer|status\s*video|whatsapp\s*status|with\s*lyrics|lyrics\s*video|lyrics)\b[^)\]\}]*[\)\]\}]/gi,
  /\s*[\(\[\{]\s*(?:hd|4k|uhd|hq|mv|ost|video|audio|lyrical|lyrics|official)\s*[\)\]\}]/gi,
];

const TRAILING_NOISE_PATTERNS: RegExp[] = [
  /\s*(?:\||–|—|-|\/)\s*(?:official\s*(?:music\s*)?video|official\s*(?:lyric|lyrical)\s*video|official\s*(?:audio|visualizer|song)|music\s*video|lyric\s*video|lyrical\s*(?:video|song)?|full\s*(?:video\s*)?song|video\s*song|audio\s*song|full\s*audio|with\s*lyrics|4k\s*video|4k|hd|full\s*hd|1080p|hq)\b.*$/i,
  /\s+#\S+/g,
];

export function cleanShareTitle(rawTitle: string, artistName?: string): string {
  const input = String(rawTitle || '').trim();
  if (!input) return '';

  let cleaned = input.replace(/\s+/g, ' ');

  // Remove noisy parenthetical/bracketed tags like "(Official Video)", "[Lyrical]", "(Full Song)"
  for (const re of NOISE_BRACKET_PATTERNS) {
    cleaned = cleaned.replace(re, '');
  }

  // Remove trailing pipe/dash sections that announce video/audio noise or label credits
  for (const re of TRAILING_NOISE_PATTERNS) {
    cleaned = cleaned.replace(re, '');
  }

  // Strip trailing pipe segments if there are multiple pipe-delimited promotional clauses
  if (cleaned.includes('|')) {
    const parts = cleaned
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      cleaned = parts[0];
    }
  }

  // If the title begins with "<Artist Name> - <Song Title>", strip the redundant artist prefix
  if (artistName && artistName.trim().length >= 2) {
    const escapedArtist = artistName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRe = new RegExp(`^${escapedArtist}\\s*[-–—:]\\s*`, 'i');
    const stripped = cleaned.replace(prefixRe, '').trim();
    if (stripped.length >= 2) {
      cleaned = stripped;
    }
  }

  // Clean up dangling punctuation and empty brackets
  cleaned = cleaned
    .replace(/\(\s*\)|\[\s*\]|\{\s*\}/g, '')
    .replace(/\s*[-–—|:]\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || input;
}

export function cleanAlbumSubtitle(albumTitle?: string, cleanTitle?: string, artistName?: string): string {
  const raw = String(albumTitle || '').trim();
  if (!raw) return '';
  const cleaned = raw
    .replace(/\s*\(Original Motion Picture Soundtrack\)/i, '')
    .replace(/\s*\(Soundtrack\)/i, '')
    .replace(/\s*-\s*Single$/i, ' — Single')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (
    artistName &&
    cleaned.toLowerCase() === artistName.trim().toLowerCase()
  ) {
    return '';
  }
  if (
    cleanTitle &&
    cleaned.toLowerCase() === cleanTitle.trim().toLowerCase()
  ) {
    return '';
  }
  return cleaned;
}

export function extractReleaseYear(createdAt?: string): string | null {
  if (!createdAt) return null;
  const match = String(createdAt).match(/\b(19\d{2}|20\d{2})\b/);
  return match ? match[1] : null;
}

export function buildTrackShareUrl(origin: string, trackId: string): string {
  const safeOrigin = String(origin || '').replace(/\/+$/, '');
  return `${safeOrigin}/?track=${encodeURIComponent(trackId)}`;
}

import type { FilmIndustry, Track } from '../types/aurix.ts';
import { classifyYouTubeAudioCandidate } from './audioMatching.ts';
import {
  classifyTrackIndustry,
  cleanYouTubeSongTitle,
  extractRealArtistName,
} from './industryTrending.ts';

export interface RawYouTubeVideoInput {
  id: string;
  title: string;
  channelTitle: string;
  publishedAt?: string;
  durationIso?: string;
  thumbnailUrl?: string;
  viewCount?: number;
  embeddable?: boolean;
}

const HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
};

export function decodeYouTubeEntities(value: string): string {
  return value.replace(/&(amp|quot|#39|apos|lt|gt);/gi, (m) => HTML_ENTITIES[m.toLowerCase()] ?? m);
}

/**
 * Parses ISO-8601 YouTube video duration strings (e.g. "PT4M18S", "PT1H2M5S", "PT52S")
 * into whole seconds.
 */
export function parseIso8601Duration(iso?: string): number {
  if (!iso || typeof iso !== 'string') return 0;
  const match = iso.trim().match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;
  const hours = Number.parseInt(match[1] || '0', 10);
  const minutes = Number.parseInt(match[2] || '0', 10);
  const seconds = Number.parseInt(match[3] || '0', 10);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return 0;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Normalizes noisy YouTube video titles & channel names into clean
 * Song Title (preserving `(From "Movie")`), Real Artist Name, and Album/Movie label.
 * Rejects generic chart/label names such as "India Music Chart" or "T-Series" as the artist.
 */
export function parseYouTubeTitleAndArtist(
  rawTitle: string,
  rawChannelTitle: string,
  fallbackArtist?: string,
  itunesArtist?: string
): { title: string; artistName: string; albumTitle: string } {
  const decodedTitle = decodeYouTubeEntities(rawTitle).trim();
  const decodedChannel = decodeYouTubeEntities(rawChannelTitle)
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();

  const cleanedTitle = cleanYouTubeSongTitle(decodedTitle);
  const artistName = extractRealArtistName({
    itunesArtist,
    rawTitle: decodedTitle,
    rawChannelTitle: decodedChannel,
    fallbackArtist,
  });

  // Extract clean song title when formatted as "Artist - Song Title"
  let songTitle = cleanedTitle;
  const dashSplit = cleanedTitle.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const left = dashSplit[0].trim();
    const right = dashSplit.slice(1).join(' — ').trim();
    if (left.length >= 2 && right.length >= 2) {
      if (artistName && left.toLowerCase().includes(artistName.toLowerCase())) {
        songTitle = right;
      } else if (artistName && right.toLowerCase().includes(artistName.toLowerCase())) {
        songTitle = left;
      } else if (!fallbackArtist && !itunesArtist && left.toLowerCase() === artistName.toLowerCase()) {
        songTitle = right;
      }
    }
  }

  // Extract "(From \"Movie\")" or pipe movie segment for albumTitle
  const fromMovieMatch = songTitle.match(/\(From\s+"([^"]+)"\)/i);
  const pipeSegments = decodedTitle
    .split(/\s*\|\s*/)
    .map((s) => cleanYouTubeSongTitle(s))
    .filter((s) => Boolean(s) && s.length >= 2);
  const albumCandidate =
    fromMovieMatch?.[1] ||
    pipeSegments.slice(1).find(
      (seg) =>
        seg.toLowerCase() !== songTitle.toLowerCase() &&
        seg.toLowerCase() !== artistName.toLowerCase() &&
        !/^(official|lyrical|video|audio|t-series|aditya music|lahari|sony music|saregama|think music|zee music|anand audio|mango music|prk audio)/i.test(
          seg
        )
    );

  return {
    title: songTitle || cleanedTitle || 'Untitled Track',
    artistName,
    albumTitle: albumCandidate || `${songTitle || cleanedTitle} — Single`,
  };
}

export function isSafeYouTubeThumbnail(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Maps a raw YouTube Data API v3 video resource into an AURIX full-length Track.
 * Rejects non-embeddable videos, Shorts/clips under 60s, and multi-hour jukeboxes (> 40 min).
 */
export function mapYouTubeVideoToTrack(
  raw: RawYouTubeVideoInput,
  hints: {
    region?: string;
    industry?: FilmIndustry;
    genre?: string;
    fallbackArtist?: string;
    itunesTitle?: string;
    itunesArtist?: string;
    itunesAlbum?: string;
    itunesArtwork?: string;
  } = {}
): Track | null {
  const videoId = String(raw.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
  if (raw.embeddable === false) return null;

  const durationSeconds = parseIso8601Duration(raw.durationIso);
  // Enforce full-length single tracks (reject < 60s shorts/previews and > 40m spam jukeboxes)
  if (durationSeconds < 60 || durationSeconds > 2400) return null;

  const parsed = parseYouTubeTitleAndArtist(
    raw.title,
    raw.channelTitle,
    hints.fallbackArtist,
    hints.itunesArtist
  );

  const finalTitle = hints.itunesTitle ? cleanYouTubeSongTitle(hints.itunesTitle) : parsed.title;
  const finalArtist = parsed.artistName;
  if (!finalArtist) return null;

  const finalAlbum = hints.itunesAlbum?.trim() || parsed.albumTitle;
  const detectedIndustry =
    classifyTrackIndustry({
      title: finalTitle,
      rawTitle: raw.title,
      artistName: finalArtist,
      albumTitle: finalAlbum,
      genre: hints.genre,
      channelTitle: raw.channelTitle,
      industry: hints.industry,
      hintIndustry: hints.industry,
    }) ?? undefined;

  const artistSlug =
    finalArtist
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || videoId;

  const coverUrl = isSafeYouTubeThumbnail(hints.itunesArtwork)
    ? hints.itunesArtwork!
    : isSafeYouTubeThumbnail(raw.thumbnailUrl)
      ? raw.thumbnailUrl!
      : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const genre =
    hints.genre ||
    (detectedIndustry === 'tollywood'
      ? 'Tollywood'
      : detectedIndustry === 'bollywood'
        ? 'Bollywood'
        : detectedIndustry === 'kollywood'
          ? 'Kollywood'
          : detectedIndustry === 'sandalwood'
            ? 'Sandalwood'
            : hints.region === 'India'
              ? 'Indian Film'
              : 'Official Music');

  const audioClass = classifyYouTubeAudioCandidate(raw.title, raw.channelTitle);

  return {
    id: `yt-${videoId}`,
    externalId: `youtube:${videoId}`,
    source: 'youtube',
    youtubeVideoId: videoId,
    audioMatchTier: audioClass.tier,
    isAudioFallback: audioClass.isAudioFallback,
    albumId: `yt-alb-${videoId}`,
    albumTitle: finalAlbum,
    artistId: `yt-art-${artistSlug}`,
    artistName: finalArtist,
    title: finalTitle,
    durationSeconds,
    audioUrl: `https://www.youtube.com/watch?v=${videoId}`,
    coverUrl,
    genre,
    moods: [
      'full-length',
      ...(hints.region ? [hints.region.toLowerCase()] : []),
      ...(detectedIndustry ? [detectedIndustry] : []),
    ],
    region: hints.region || 'India',
    industry: detectedIndustry,
    playCount: Math.max(1000, Number(raw.viewCount || 0) || 15000),
    approvalStatus: 'approved',
    isExternal: true,
    externalSource: 'YouTube Official Embed',
    rights: {
      licenseType: 'YouTube Official Embed',
      licenseUrl: `https://www.youtube.com/watch?v=${videoId}`,
      rightsHolder: decodeYouTubeEntities(raw.channelTitle || finalArtist),
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: raw.publishedAt || new Date().toISOString(),
  };
}

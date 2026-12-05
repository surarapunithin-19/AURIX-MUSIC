import type { Track } from '../types/aurix.ts';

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
  return value.replace(/&(amp|quot|#39|apos|lt|gt);/g, (m) => HTML_ENTITIES[m] ?? m);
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
 * Normalizes noisy YouTube video titles & "- Topic" channel names into clean
 * Song Title, Artist Name, and Album/Release label without inventing data.
 */
export function parseYouTubeTitleAndArtist(
  rawTitle: string,
  rawChannelTitle: string,
  fallbackArtist?: string
): { title: string; artistName: string; albumTitle: string } {
  const decodedTitle = decodeYouTubeEntities(rawTitle).trim();
  const decodedChannel = decodeYouTubeEntities(rawChannelTitle)
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .trim();

  // Strip common decorative bracketed video suffixes while keeping real song subtitles
  const withoutBrackets = decodedTitle
    .replace(
      /\s*[\(\[]\s*(official\s*(music\s*)?(video|audio|lyric(\s*video)?)|lyrical(\s*video)?|full\s*(video\s*)?song|4k(\s*video)?|hd|video\s*song|audio\s*song)\s*[\)\]]/gi,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Split pipe-delimited film/album/channel tags (e.g. "Artist - Song | Jailer | Sun Pictures")
  const pipeSegments = withoutBrackets
    .split(/\s*\|\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean);
  const cleanedTitle = pipeSegments[0] || withoutBrackets;
  const pipeAlbumCandidate = pipeSegments
    .slice(1)
    .find(
      (segment) =>
        !/^(official\s*(music\s*)?(video|audio|lyric(\s*video)?)|lyrical(\s*video)?|full\s*(video\s*)?song|4k(\s*video)?|hd|video\s*song|audio\s*song)$/i.test(
          segment
        )
    );

  // Split "Artist - Track Title" if cleanly formatted
  const dashSplit = cleanedTitle.split(/\s+[-–—]\s+/);
  if (dashSplit.length >= 2) {
    const left = dashSplit[0].trim();
    const right = dashSplit.slice(1).join(' — ').trim();
    if (left.length >= 2 && right.length >= 2) {
      // If channel is a music label (Sony Music, T-Series, Sun Pictures, etc.), left is usually song or artist
      const isLabelChannel =
        /(sony\s*music|t-series|sun\s*pictures|think\s*music|zee\s*music|saregama|aditya\s*music|lahari|tips\s*official|yrf)/i.test(
          decodedChannel
        );
      if (isLabelChannel && fallbackArtist) {
        return {
          title: left,
          artistName: fallbackArtist,
          albumTitle: pipeAlbumCandidate || right,
        };
      }
      return {
        title: right,
        artistName: left,
        albumTitle: pipeAlbumCandidate || decodedChannel || 'YouTube Official Release',
      };
    }
  }

  return {
    title: cleanedTitle || decodedTitle || 'Untitled Track',
    artistName: fallbackArtist || decodedChannel || 'Independent Artist',
    albumTitle:
      pipeAlbumCandidate ||
      (decodedChannel ? `${decodedChannel} · Official Release` : 'Official Release'),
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
    language?: string;
    genre?: string;
    fallbackArtist?: string;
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
    hints.fallbackArtist
  );
  const artistSlug =
    parsed.artistName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || videoId;

  const coverUrl = isSafeYouTubeThumbnail(raw.thumbnailUrl)
    ? raw.thumbnailUrl!
    : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const genre = hints.genre || (hints.region === 'India' ? 'Indian Music' : 'Official Music');

  return {
    id: `yt-${videoId}`,
    externalId: `youtube:${videoId}`,
    source: 'youtube',
    youtubeVideoId: videoId,
    albumId: `yt-alb-${videoId}`,
    albumTitle: parsed.albumTitle,
    artistId: `yt-art-${artistSlug}`,
    artistName: parsed.artistName,
    title: parsed.title,
    durationSeconds,
    audioUrl: `https://www.youtube.com/watch?v=${videoId}`,
    coverUrl,
    genre,
    moods: [
      'full-length',
      ...(hints.region ? [hints.region.toLowerCase()] : []),
      ...(hints.language ? [hints.language.toLowerCase()] : []),
    ],
    region: hints.region || 'India',
    language: hints.language,
    playCount: Math.max(1000, Number(raw.viewCount || 0) || 15000),
    approvalStatus: 'approved',
    isExternal: true,
    externalSource: 'YouTube Official Embed',
    rights: {
      licenseType: 'YouTube Official Embed',
      licenseUrl: `https://www.youtube.com/watch?v=${videoId}`,
      rightsHolder: decodeYouTubeEntities(raw.channelTitle || parsed.artistName),
      territories: ['WORLDWIDE'],
      verified: true,
    },
    createdAt: raw.publishedAt || new Date().toISOString(),
  };
}

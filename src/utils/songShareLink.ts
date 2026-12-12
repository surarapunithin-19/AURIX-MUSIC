/**
 * Client-side pure utilities for AURIX short song links (`/s/<code>`),
 * pending post-auth redirect persistence in sessionStorage, and display formatting.
 */

export const SHARE_CODE_CLIENT_REGEX = /^[A-Za-z0-9_-]{8}$/;
export const PENDING_SHARE_CODE_STORAGE_KEY = 'aurix_pending_share_code_v1';

export interface ParsedSharePath {
  isShareRoute: boolean;
  code: string | null;
  isValid: boolean;
}

/**
 * Parses `/s/<code>` routes from `window.location.pathname`.
 * Distinguishes valid 8-char codes from malformed `/s/...` paths so the app can render
 * the friendly "This song link isn't available" page.
 */
export function parseSongSharePath(pathname: string): ParsedSharePath {
  const cleanPath = String(pathname || '').trim();
  if (!cleanPath.startsWith('/s/')) {
    return { isShareRoute: false, code: null, isValid: false };
  }
  const rest = cleanPath.slice(3).replace(/\/+$/, '');
  if (SHARE_CODE_CLIENT_REGEX.test(rest)) {
    return { isShareRoute: true, code: rest, isValid: true };
  }
  return { isShareRoute: true, code: rest || null, isValid: false };
}

/**
 * Builds the canonical full short URL `https://<domain>/s/<code>`.
 */
export function buildShortSongUrl(origin: string, code: string): string {
  const safeOrigin = String(origin || '').replace(/\/+$/, '');
  return `${safeOrigin}/s/${encodeURIComponent(code)}`;
}

/**
 * Builds the compact human-readable short link printed under the AURIX wordmark on share cards
 * (e.g. `aurix.app/s/Ab3xK9mQ` — real domain plus `/s/<code>`).
 */
export function formatReadableShortLink(originOrUrl: string, code?: string | null): string {
  const cleanCode = String(code || '').trim();
  let host = '';
  try {
    const parsed = new URL(originOrUrl.startsWith('http') ? originOrUrl : `https://${originOrUrl}`);
    host = parsed.host.replace(/^www\./i, '');
  } catch {
    host = String(originOrUrl || '')
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/\/.*$/, '');
  }
  if (!host) host = 'aurix.app';
  if (!cleanCode) return host;
  return `${host}/s/${cleanCode}`;
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

/**
 * Stores a short song code in sessionStorage before opening Sign In / Create Account,
 * so the visitor returns to the exact song and starts playback immediately after auth.
 */
export function savePendingShareCode(
  code: string,
  storage: StorageLike | null = getDefaultSessionStorage()
): void {
  if (!storage || !SHARE_CODE_CLIENT_REGEX.test(code)) return;
  try {
    storage.setItem(PENDING_SHARE_CODE_STORAGE_KEY, code);
  } catch {
    // Ignore quota/privacy errors
  }
}

export function getPendingShareCode(
  storage: StorageLike | null = getDefaultSessionStorage()
): string | null {
  if (!storage) return null;
  try {
    const val = storage.getItem(PENDING_SHARE_CODE_STORAGE_KEY);
    return val && SHARE_CODE_CLIENT_REGEX.test(val) ? val : null;
  } catch {
    return null;
  }
}

export function consumePendingShareCode(
  storage: StorageLike | null = getDefaultSessionStorage()
): string | null {
  const code = getPendingShareCode(storage);
  if (code && storage) {
    try {
      storage.removeItem(PENDING_SHARE_CODE_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return code;
}

export function formatOpenedByFriendsLabel(openCount: number): string {
  const count = Math.max(0, Math.floor(Number(openCount) || 0));
  return count === 1 ? 'Opened by 1 friend' : `Opened by ${count} friends`;
}

/**
 * Pure helper evaluating autoplay outcome for a song link page:
 * - Tries autoplay once; never reports blocked autoplay as an error.
 * - Returns 'needs-tap' so the UI displays a big "Tap to play" button over the album art.
 */
export function resolveAutoplayOutcome(params: {
  attempted: boolean;
  isPlaying: boolean;
  autoplayBlocked: boolean;
}): 'idle' | 'playing' | 'needs-tap' {
  if (params.isPlaying) return 'playing';
  if (params.autoplayBlocked || params.attempted) return 'needs-tap';
  return 'idle';
}

const PENDING_JAM_CODE_KEY = 'aurix_pending_jam_code_v1';
const PENDING_PLAYLIST_INVITE_KEY = 'aurix_pending_playlist_invite_v1';

export interface ParsedDeepLink {
  kind: 'none' | 'jam' | 'playlist';
  code: string | null;
  isValid: boolean;
}

export function isValidJamRouteCode(raw: string): boolean {
  return /^[A-Za-z0-9-]{4,24}$/.test(raw.trim());
}

export function isValidPlaylistInviteCode(raw: string): boolean {
  return /^[A-Za-z0-9]{6,16}$/.test(raw.trim());
}

/**
 * Parses /j/<roomCode> (Jam invite) and /p/<code> (Collaborative playlist invite).
 */
export function parseSocialDeepLinkPath(pathname: string): ParsedDeepLink {
  const clean = (pathname || '').split('?')[0].split('#')[0];

  const jamMatch = clean.match(/^\/j\/([^/]+)\/?$/i);
  if (jamMatch) {
    const raw = decodeURIComponent(jamMatch[1] || '').trim().toUpperCase();
    return {
      kind: 'jam',
      code: raw || null,
      isValid: isValidJamRouteCode(raw),
    };
  }

  const plMatch = clean.match(/^\/p\/([^/]+)\/?$/i);
  if (plMatch) {
    const raw = decodeURIComponent(plMatch[1] || '').trim();
    return {
      kind: 'playlist',
      code: raw || null,
      isValid: isValidPlaylistInviteCode(raw),
    };
  }

  return { kind: 'none', code: null, isValid: false };
}

/**
 * Extracts a Jam room code from a scanned QR string or raw room code input.
 * Supports full URLs (https://aurix.app/j/ABCD1234, ?room=AURX-1234) or bare codes.
 */
export function extractJamCodeFromQrText(rawText: string): string | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const pathRes = parseSocialDeepLinkPath(parsed.pathname);
      if (pathRes.kind === 'jam' && pathRes.isValid && pathRes.code) {
        return pathRes.code;
      }
      const queryRoom = parsed.searchParams.get('room')?.trim().toUpperCase();
      if (queryRoom && isValidJamRouteCode(queryRoom)) {
        return queryRoom;
      }
      return null;
    }
  } catch {
    // Fall through to raw code parsing
  }

  const normalized = trimmed.toUpperCase();
  return isValidJamRouteCode(normalized) ? normalized : null;
}

export function buildJamJoinUrl(origin: string, roomCode: string): string {
  const base = (origin || '').replace(/\/+$/, '');
  return `${base}/j/${encodeURIComponent(roomCode.trim().toUpperCase())}`;
}

export function buildPlaylistInviteUrl(origin: string, inviteCode: string): string {
  const base = (origin || '').replace(/\/+$/, '');
  return `${base}/p/${encodeURIComponent(inviteCode.trim())}`;
}

interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getSessionStorage(): SessionStorageLike | null {
  try {
    const storage = (globalThis as { sessionStorage?: SessionStorageLike }).sessionStorage;
    return storage && typeof storage.getItem === 'function' ? storage : null;
  } catch {
    return null;
  }
}

export function savePendingJamCode(code: string | null): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    if (!code) {
      storage.removeItem(PENDING_JAM_CODE_KEY);
    } else {
      storage.setItem(PENDING_JAM_CODE_KEY, code.trim().toUpperCase());
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function getPendingJamCode(): string | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const val = storage.getItem(PENDING_JAM_CODE_KEY);
    return val && isValidJamRouteCode(val) ? val : null;
  } catch {
    return null;
  }
}

export function savePendingPlaylistInviteCode(code: string | null): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    if (!code) {
      storage.removeItem(PENDING_PLAYLIST_INVITE_KEY);
    } else {
      storage.setItem(PENDING_PLAYLIST_INVITE_KEY, code.trim());
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function getPendingPlaylistInviteCode(): string | null {
  const storage = getSessionStorage();
  if (!storage) return null;
  try {
    const val = storage.getItem(PENDING_PLAYLIST_INVITE_KEY);
    return val && isValidPlaylistInviteCode(val) ? val : null;
  } catch {
    return null;
  }
}

export function clearPendingJamCode(): void {
  savePendingJamCode(null);
}

export function clearPendingPlaylistInviteCode(): void {
  savePendingPlaylistInviteCode(null);
}


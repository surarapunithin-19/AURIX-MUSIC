export const EMBEDDED_SESSION_STORAGE_KEY = 'aurix_embedded_session_v1';

export type FetchCredentialsMode = 'same-origin' | 'include';

export interface StoredEmbeddedSession {
  token: string;
  expiresAt: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface BrowserWindowLike {
  self?: unknown;
  top?: unknown;
  location?: { origin?: string };
  localStorage?: StorageLike;
}

function getGlobalWindow(): BrowserWindowLike | null {
  const g = globalThis as unknown as { window?: BrowserWindowLike };
  return g && typeof g.window === 'object' && g.window !== null ? g.window : null;
}

export function isRunningInIframe(win?: { self?: unknown; top?: unknown } | null): boolean {
  const target = win !== undefined ? win : getGlobalWindow();
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    // Accessing window.top across origins throws SecurityError when embedded in an iframe.
    return true;
  }
}

export function resolveFetchCredentials(
  requestUrl: string,
  currentOrigin?: string
): FetchCredentialsMode {
  if (!requestUrl.startsWith('http://') && !requestUrl.startsWith('https://')) {
    return 'same-origin';
  }
  const baseOrigin = currentOrigin ?? getGlobalWindow()?.location?.origin ?? '';
  if (!baseOrigin) return 'same-origin';
  try {
    return new URL(requestUrl).origin === baseOrigin ? 'same-origin' : 'include';
  } catch {
    return 'same-origin';
  }
}

/**
 * Only a genuine HTTP 401 should clear a client's active session.
 * Network errors (status 0 / undefined) and 5xx server errors must NEVER log the user out.
 */
export function shouldClearSessionOnStatus(status: number | null | undefined): boolean {
  return status === 401;
}

function getSafeStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  const win = getGlobalWindow();
  if (!win) return null;
  try {
    return win.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadEmbeddedSessionToken(
  storage?: StorageLike | null,
  nowMs = Date.now()
): StoredEmbeddedSession | null {
  const store = getSafeStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(EMBEDDED_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredEmbeddedSession>;
    if (
      typeof parsed?.token !== 'string' ||
      !parsed.token.trim() ||
      typeof parsed?.expiresAt !== 'number' ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      store.removeItem(EMBEDDED_SESSION_STORAGE_KEY);
      return null;
    }
    if (parsed.expiresAt <= nowMs) {
      store.removeItem(EMBEDDED_SESSION_STORAGE_KEY);
      return null;
    }
    return { token: parsed.token, expiresAt: parsed.expiresAt };
  } catch {
    return null;
  }
}

export function saveEmbeddedSessionToken(
  token: string,
  expiresAt: number,
  storage?: StorageLike | null
): void {
  const store = getSafeStorage(storage);
  if (!store || !token.trim() || !Number.isFinite(expiresAt)) return;
  try {
    store.setItem(
      EMBEDDED_SESSION_STORAGE_KEY,
      JSON.stringify({ token: token.trim(), expiresAt })
    );
  } catch {
    // Ignore storage quota or blocked storage errors
  }
}

export function clearEmbeddedSessionToken(storage?: StorageLike | null): void {
  const store = getSafeStorage(storage);
  if (!store) return;
  try {
    store.removeItem(EMBEDDED_SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

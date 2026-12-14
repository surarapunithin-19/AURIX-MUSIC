import { EMBEDDED_SESSION_STORAGE_KEY, type StorageLike } from './embeddedSession';
import { HOME_CACHE_STORAGE_KEY } from './homeCache';

export const USER_SCOPED_LOCAL_STORAGE_KEYS = [
  EMBEDDED_SESSION_STORAGE_KEY,
  HOME_CACHE_STORAGE_KEY,
  'aurix_offline_catalog_v1',
  'aurix_library_tracks_v1',
  'aurix_recent_searches_v1',
  'aurix_guest_history_v1',
  'aurix_last_played_v1',
  'aurix_taste_prefs_v1',
  'aurix_not_interested_v1',
  'aurix_player_state_v1',
  'aurix_queue_v1',
] as const;

export const USER_SCOPED_SESSION_STORAGE_KEYS = [
  'aurix_pending_share_code_v1',
  'aurix_pending_jam_code_v1',
  'aurix_pending_playlist_invite_v1',
] as const;

export interface CacheStorageLike {
  keys(): Promise<string[]>;
  delete(cacheName: string): Promise<boolean>;
}

export interface SwControllerLike {
  postMessage(message: unknown): void;
}

export interface ClearUserCachesResult {
  removedStorageKeys: string[];
  deletedSwCaches: string[];
  notifiedServiceWorker: boolean;
}

/**
 * Wipes every user-scoped cache on sign-out, account switch, or genuine 401:
 * - localStorage & sessionStorage user/session/history/taste/library keys
 * - Service Worker runtime caches (preserving static app precache)
 * - Active Service Worker controller notification (`AURIX_CLEAR_USER_CACHE`)
 */
export async function clearAllUserLocalCaches(deps?: {
  localStorage?: StorageLike | null;
  sessionStorage?: StorageLike | null;
  cacheStorage?: CacheStorageLike | null;
  swController?: SwControllerLike | null;
}): Promise<ClearUserCachesResult> {
  const removedStorageKeys: string[] = [];
  const deletedSwCaches: string[] = [];
  let notifiedServiceWorker = false;

  const ls: StorageLike | null =
    deps?.localStorage !== undefined
      ? deps.localStorage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (ls) {
    for (const key of USER_SCOPED_LOCAL_STORAGE_KEYS) {
      try {
        if (ls.getItem(key) !== null) {
          removedStorageKeys.push(key);
        }
        ls.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    }
  }

  const ss: StorageLike | null =
    deps?.sessionStorage !== undefined
      ? deps.sessionStorage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.sessionStorage;
            } catch {
              return null;
            }
          })()
        : null;

  if (ss) {
    for (const key of USER_SCOPED_SESSION_STORAGE_KEYS) {
      try {
        ss.removeItem(key);
      } catch {
        // Ignore
      }
    }
  }

  const cacheStore: CacheStorageLike | null =
    deps?.cacheStorage !== undefined
      ? deps.cacheStorage
      : typeof window !== 'undefined' && 'caches' in window
        ? window.caches
        : null;

  if (cacheStore) {
    try {
      const names = await cacheStore.keys();
      for (const name of names) {
        // Keep static build precache intact; wipe all dynamic/runtime/user caches
        if (name.startsWith('workbox-precache')) continue;
        const ok = await cacheStore.delete(name);
        if (ok) deletedSwCaches.push(name);
      }
    } catch {
      // Ignore CacheStorage errors
    }
  }

  const controller: SwControllerLike | null =
    deps?.swController !== undefined
      ? deps.swController
      : typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker.controller
        : null;

  if (controller) {
    try {
      controller.postMessage({ type: 'AURIX_CLEAR_USER_CACHE' });
      notifiedServiceWorker = true;
    } catch {
      // Ignore SW messaging errors
    }
  }

  return {
    removedStorageKeys,
    deletedSwCaches,
    notifiedServiceWorker,
  };
}

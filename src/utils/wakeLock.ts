export const KEEP_SCREEN_ON_STORAGE_KEY = 'aurix_keep_screen_on_v1';

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export function isWakeLockSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as unknown as NavigatorWithWakeLock).wakeLock?.request);
}

export function loadKeepScreenOnPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(KEEP_SCREEN_ON_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveKeepScreenOnPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEEP_SCREEN_ON_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Builds a clean YouTube watch URL at the listener's current timestamp.
 */
export function buildYouTubeWatchUrl(
  youtubeVideoId: string | undefined | null,
  currentTimeSeconds = 0
): string | null {
  const id = typeof youtubeVideoId === 'string' ? youtubeVideoId.trim() : '';
  if (!id || !/^[a-zA-Z0-9_-]{6,20}$/.test(id)) return null;
  const sec = Math.max(0, Math.floor(Number.isFinite(currentTimeSeconds) ? currentTimeSeconds : 0));
  return sec > 0
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}&t=${sec}s`
    : `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

/**
 * Silent-fail Screen Wake Lock controller that requests a screen lock when playing
 * with keepScreenOn enabled, releases on pause/disable, and re-acquires on visibilitychange.
 */
export class ScreenWakeLockController {
  private sentinel: WakeLockSentinelLike | null = null;
  private shouldHold = false;
  private listeningVisibility = false;

  private onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible' && this.shouldHold) {
      void this.acquire();
    }
  };

  public sync(active: boolean): void {
    this.shouldHold = active;
    if (typeof document !== 'undefined' && !this.listeningVisibility) {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.listeningVisibility = true;
    }
    if (active) {
      void this.acquire();
    } else {
      void this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (!this.shouldHold || !isWakeLockSupported()) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (this.sentinel && !this.sentinel.released) return;
    try {
      const nav = navigator as unknown as NavigatorWithWakeLock;
      const sentinel = await nav.wakeLock!.request('screen');
      this.sentinel = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
        }
      });
    } catch {
      // Fail silently on unsupported devices or low-battery OS restrictions
      this.sentinel = null;
    }
  }

  public async release(): Promise<void> {
    const current = this.sentinel;
    this.sentinel = null;
    if (!current) return;
    try {
      await current.release();
    } catch {
      // Fail silently
    }
  }

  public destroy(): void {
    this.shouldHold = false;
    if (typeof document !== 'undefined' && this.listeningVisibility) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.listeningVisibility = false;
    }
    void this.release();
  }
}

export const screenWakeLock = new ScreenWakeLockController();

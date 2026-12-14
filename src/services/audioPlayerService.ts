import type { PlaybackSpeed, Track } from '../types/aurix';
import { isFullLengthAudioTrack } from '../utils/audioSync';
import { loadYouTubeIframeApi, type YouTubePlayerInstance } from './youtubeIframeLoader';

export interface AudioEngineSnapshot {
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoading: boolean;
  autoplayBlocked: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playbackRate: PlaybackSpeed;
  availablePlaybackRates: PlaybackSpeed[];
  error: string | null;
}

type Listener = (snapshot: AudioEngineSnapshot) => void;

const POSITION_STORAGE_KEY = 'aurix_playback_position_v1';
const PLAYBACK_RATE_STORAGE_KEY = 'aurix_playback_rate_v1';
export const SUPPORTED_PLAYBACK_RATES: PlaybackSpeed[] = [0.75, 1, 1.25, 1.5];

function loadSavedPlaybackRate(): PlaybackSpeed {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = Number(window.localStorage.getItem(PLAYBACK_RATE_STORAGE_KEY));
    if (SUPPORTED_PLAYBACK_RATES.includes(raw as PlaybackSpeed)) {
      return raw as PlaybackSpeed;
    }
  } catch {
    // Ignore storage error
  }
  return 1;
}

/**
 * Central singleton AudioPlayerService.
 * Coordinates both HTML5 Audio (for AURIX & Supabase streams) and the official
 * YouTube IFrame Player API (for full-length YouTube Music embeds), with 60Hz progress sync,
 * cubic-eased volume ramping, and Media Session integration.
 */
class AudioPlayerService {
  private audio: HTMLAudioElement;
  private ytPlayer: YouTubePlayerInstance | null = null;
  private ytHostElement: HTMLElement | null = null;
  private ytReady = false;
  private ytInitializing = false;
  private ytLoadedVideoId: string | null = null;
  private ytPendingVideoId: string | null = null;
  private ytPendingAutoPlay = false;
  private ytPendingStartSeconds = 0;
  private ytActive = false;

  private listeners = new Set<Listener>();
  private onEndedCallback: (() => void) | null = null;
  private onNextAction: (() => void) | null = null;
  private onPrevAction: (() => void) | null = null;
  private onPlaybackErrorCallback: ((track: Track, errorCode?: number) => void) | null = null;
  private rafId: number | null = null;
  private volumeRampRafId: number | null = null;
  private ytAutoplayTimer: number | null = null;
  private lastPersistedAt = 0;
  private sleepFadeFactor = 1;

  private state: AudioEngineSnapshot = {
    currentTrack: null,
    isPlaying: false,
    isLoading: false,
    autoplayBlocked: false,
    currentTime: 0,
    duration: 0,
    volume: 0.85,
    isMuted: false,
    playbackRate: loadSavedPlaybackRate(),
    availablePlaybackRates: [...SUPPORTED_PLAYBACK_RATES],
    error: null,
  };

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
    this.audio.volume = this.state.volume * this.sleepFadeFactor;
    this.audio.playbackRate = this.state.playbackRate;

    this.audio.addEventListener('loadstart', () => {
      if (this.ytActive) return;
      this.patch({ isLoading: true, error: null });
    });

    this.audio.addEventListener('canplay', () => {
      if (this.ytActive) return;
      this.audio.playbackRate = this.state.playbackRate;
      const duration = Number.isFinite(this.audio.duration)
        ? this.audio.duration
        : this.state.currentTrack?.durationSeconds ?? 0;
      this.patch({
        isLoading: false,
        duration,
        availablePlaybackRates: [...SUPPORTED_PLAYBACK_RATES],
      });
      this.updateMediaSessionPosition(this.audio.currentTime || 0, duration);
    });

    this.audio.addEventListener('loadedmetadata', () => {
      if (this.ytActive) return;
      this.audio.playbackRate = this.state.playbackRate;
      const duration = Number.isFinite(this.audio.duration)
        ? this.audio.duration
        : this.state.currentTrack?.durationSeconds ?? 0;
      this.patch({
        duration,
      });
      this.updateMediaSessionPosition(this.audio.currentTime || 0, duration);
    });

    this.audio.addEventListener('timeupdate', () => {
      if (this.ytActive) return;
      const currentTime = this.audio.currentTime || 0;
      if (Math.abs(currentTime - this.state.currentTime) >= 0.015) {
        this.patch({ currentTime });
      }
      this.persistProgressThrottled(currentTime);
    });

    this.audio.addEventListener('play', () => {
      if (this.ytActive) return;
      this.audio.playbackRate = this.state.playbackRate;
      this.patch({ isPlaying: true, isLoading: false, autoplayBlocked: false, error: null });
      this.updateMediaSessionPlaybackState('playing');
      this.updateMediaSessionPosition(this.audio.currentTime || 0);
      this.startHighRefreshLoop();
    });

    this.audio.addEventListener('pause', () => {
      if (this.ytActive) return;
      this.stopHighRefreshLoop();
      const cur = this.audio.currentTime || this.state.currentTime;
      this.patch({ isPlaying: false, currentTime: cur });
      this.updateMediaSessionPlaybackState('paused');
      this.updateMediaSessionPosition(cur);
    });

    this.audio.addEventListener('ended', () => {
      if (this.ytActive) return;
      this.stopHighRefreshLoop();
      this.patch({ isPlaying: false });
      this.onEndedCallback?.();
    });

    this.audio.addEventListener('error', () => {
      if (this.ytActive) return;
      this.stopHighRefreshLoop();
      const code = this.audio.error?.code;
      const msg =
        code === 2
          ? 'Network interrupted while loading audio stream.'
          : code === 4
            ? 'Authorized audio source could not be decoded.'
            : 'Playback error occurred. Please retry or choose another track.';
      this.patch({ isPlaying: false, isLoading: false, error: msg });
    });
  }

  /**
   * Registers the persistent DOM container inside the full-screen Now Playing artwork area
   * that hosts the single shared YouTube IFrame Player instance.
   */
  public attachYouTubeHost(element: HTMLElement | null): void {
    if (!element) {
      this.destroyYouTubePlayer();
      this.ytHostElement = null;
      return;
    }
    if (this.ytHostElement === element) {
      if (this.ytActive && this.ytPendingVideoId && !this.ytPlayer && !this.ytInitializing) {
        void this.ensureYouTubePlayer(
          this.ytPendingVideoId,
          this.ytPendingAutoPlay,
          this.ytPendingStartSeconds
        );
      }
      return;
    }
    this.destroyYouTubePlayer();
    this.ytHostElement = element;
    if (this.ytActive && this.ytPendingVideoId) {
      void this.ensureYouTubePlayer(
        this.ytPendingVideoId,
        this.ytPendingAutoPlay,
        this.ytPendingStartSeconds
      );
    }
  }

  private destroyYouTubePlayer(): void {
    this.ytReady = false;
    this.ytInitializing = false;
    this.ytLoadedVideoId = null;
    try {
      this.ytPlayer?.destroy();
    } catch {
      // Ignore YT teardown errors
    }
    this.ytPlayer = null;
    if (this.ytHostElement) {
      this.ytHostElement.innerHTML = '';
    }
  }

  private async ensureYouTubePlayer(
    videoId: string,
    autoPlay: boolean,
    startSeconds: number
  ): Promise<void> {
    this.ytPendingVideoId = videoId;
    this.ytPendingAutoPlay = autoPlay;
    this.ytPendingStartSeconds = startSeconds;

    if (!this.ytHostElement) {
      // Host mounts right after state patch renders NowPlayingOverlay
      return;
    }

    // Reuse the single shared player instance once ready
    if (this.ytPlayer) {
      if (!this.ytReady) {
        // onReady will immediately pick up the latest ytPending* state
        return;
      }
      this.applyYouTubeVolume(this.state.volume, this.state.isMuted);
      this.ytLoadedVideoId = videoId;
      if (autoPlay) {
        this.ytPlayer.loadVideoById(videoId, startSeconds);
      } else {
        this.ytPlayer.cueVideoById(videoId, startSeconds);
      }
      return;
    }

    if (this.ytInitializing) {
      return;
    }
    this.ytInitializing = true;

    try {
      const YT = await loadYouTubeIframeApi();
      if (!this.ytActive || !this.ytHostElement) {
        this.ytInitializing = false;
        return;
      }

      const targetVideoId = this.ytPendingVideoId || videoId;
      const targetAutoPlay = this.ytPendingAutoPlay;
      const targetStart = this.ytPendingStartSeconds;

      // Mount YT.Player into an imperative child div so YouTube's iframe replacement
      // never conflicts with React's virtual DOM reconciliation.
      this.ytHostElement.innerHTML = '';
      const mountNode = document.createElement('div');
      mountNode.style.width = '100%';
      mountNode.style.height = '100%';
      this.ytHostElement.appendChild(mountNode);

      this.ytLoadedVideoId = targetVideoId;
      this.ytPlayer = new YT.Player(mountNode, {
        width: '100%',
        height: '100%',
        videoId: targetVideoId,
        playerVars: {
          autoplay: targetAutoPlay ? 1 : 0,
          controls: 1,
          enablejsapi: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          start: Math.floor(targetStart),
          origin: typeof window !== 'undefined' ? window.location.origin : '',
        },
        events: {
          onReady: (event) => {
            this.ytInitializing = false;
            this.ytReady = true;
            const iframe = this.ytHostElement?.querySelector('iframe');
            if (iframe) {
              iframe.style.width = '100%';
              iframe.style.height = '100%';
              iframe.style.display = 'block';
              iframe.style.border = '0';
            }
            if (!this.ytActive) {
              try {
                event.target.stopVideo();
              } catch {
                // Ignore
              }
              return;
            }
            this.applyYouTubeVolume(this.state.volume, this.state.isMuted);
            this.syncYouTubePlaybackRate(event.target);
            if (this.ytPendingVideoId && this.ytPendingVideoId !== this.ytLoadedVideoId) {
              this.ytLoadedVideoId = this.ytPendingVideoId;
              if (this.ytPendingAutoPlay) {
                event.target.loadVideoById(this.ytPendingVideoId, this.ytPendingStartSeconds);
              } else {
                event.target.cueVideoById(this.ytPendingVideoId, this.ytPendingStartSeconds);
              }
              return;
            }
            if (this.ytPendingAutoPlay) {
              event.target.playVideo();
            } else {
              event.target.pauseVideo();
            }
          },
          onStateChange: (event) => {
            if (!this.ytActive) return;
            const YTState = window.YT?.PlayerState;
            if (!YTState) return;
            if (event.data === YTState.PLAYING) {
              this.clearYtAutoplayWatchdog();
              this.syncYouTubePlaybackRate(event.target);
              const rawDur = event.target.getDuration();
              const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : this.state.duration;
              const cur = Number(event.target.getCurrentTime?.() || this.state.currentTime || 0);
              this.patch({
                isPlaying: true,
                isLoading: false,
                autoplayBlocked: false,
                error: null,
                duration: dur,
              });
              this.updateMediaSessionPlaybackState('playing');
              this.updateMediaSessionPosition(cur, dur);
              this.startHighRefreshLoop();
            } else if (event.data === YTState.PAUSED) {
              this.stopHighRefreshLoop();
              const cur = Number(event.target.getCurrentTime?.() || this.state.currentTime || 0);
              this.patch({
                isPlaying: false,
                isLoading: false,
                currentTime: Number.isFinite(cur) ? cur : this.state.currentTime,
              });
              this.updateMediaSessionPlaybackState('paused');
              this.updateMediaSessionPosition(cur);
            } else if (event.data === YTState.BUFFERING) {
              this.patch({ isLoading: true });
            } else if (event.data === YTState.ENDED) {
              this.stopHighRefreshLoop();
              this.patch({ isPlaying: false });
              this.onEndedCallback?.();
            }
          },
          onError: (event: { data?: number }) => {
            if (!this.ytActive) return;
            const failedTrack = this.state.currentTrack;
            const errorCode = typeof event?.data === 'number' ? event.data : undefined;
            this.stopHighRefreshLoop();
            this.patch({
              isPlaying: false,
              isLoading: false,
              error: "This song can't be played here",
            });
            if (failedTrack) {
              this.onPlaybackErrorCallback?.(failedTrack, errorCode);
            }
          },
        },
      });
    } catch {
      this.ytInitializing = false;
      this.patch({
        isPlaying: false,
        isLoading: false,
        error: 'Unable to initialize official YouTube player.',
      });
    }
  }

  private syncYouTubePlaybackRate(player: YouTubePlayerInstance): void {
    try {
      const rawSupported = player.getAvailablePlaybackRates?.();
      const filteredSupported = Array.isArray(rawSupported)
        ? SUPPORTED_PLAYBACK_RATES.filter((r) => rawSupported.includes(r))
        : [];
      const availablePlaybackRates =
        filteredSupported.length > 0 ? filteredSupported : [...SUPPORTED_PLAYBACK_RATES];
      const desired = this.state.playbackRate;
      const effectiveRate: PlaybackSpeed = availablePlaybackRates.includes(desired)
        ? desired
        : 1;
      player.setPlaybackRate?.(effectiveRate);
      if (
        effectiveRate !== this.state.playbackRate ||
        availablePlaybackRates.join(',') !== this.state.availablePlaybackRates.join(',')
      ) {
        this.patch({
          playbackRate: effectiveRate,
          availablePlaybackRates,
        });
      }
    } catch {
      // Ignore if YT player hasn't populated rates yet
    }
  }

  private applyYouTubeVolume(volume01: number, muted: boolean): void {
    if (!this.ytPlayer || !this.ytReady) return;
    try {
      const effective01 = volume01 * this.sleepFadeFactor;
      const pct = Math.round(Math.max(0, Math.min(1, effective01)) * 100);
      this.ytPlayer.setVolume(pct);
      if (muted || pct === 0) {
        this.ytPlayer.mute();
      } else {
        this.ytPlayer.unMute();
      }
    } catch {
      // Player may still be initializing
    }
  }

  /**
   * Native display refresh loop (60Hz / 120Hz) while playing so scrubbers,
   * floating glass progress hairlines, and synced lyrics glide with zero stutter.
   */
  private startHighRefreshLoop(): void {
    if (typeof window === 'undefined' || this.rafId !== null) return;
    const tick = () => {
      if (this.ytActive) {
        if (!this.state.isPlaying || !this.ytPlayer || !this.ytReady) {
          this.rafId = null;
          return;
        }
        if (!document.hidden) {
          const currentTime = Number(this.ytPlayer.getCurrentTime?.() || 0);
          const dur = Number(this.ytPlayer.getDuration?.() || 0);
          if (Math.abs(currentTime - this.state.currentTime) >= 0.05) {
            this.patch({
              currentTime,
              duration: Number.isFinite(dur) && dur > 0 ? dur : this.state.duration,
            });
            this.persistProgressThrottled(currentTime);
          }
        }
        this.rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (this.audio.paused || this.audio.ended) {
        this.rafId = null;
        return;
      }
      if (!document.hidden) {
        const currentTime = this.audio.currentTime || 0;
        if (Math.abs(currentTime - this.state.currentTime) >= 0.008) {
          this.patch({ currentTime });
        }
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopHighRefreshLoop(): void {
    if (typeof window !== 'undefined' && this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private persistProgressThrottled(currentTime: number): void {
    const now = Date.now();
    if (now - this.lastPersistedAt < 1500) return;
    this.lastPersistedAt = now;
    if (this.state.currentTrack) {
      try {
        localStorage.setItem(
          POSITION_STORAGE_KEY,
          JSON.stringify({ trackId: this.state.currentTrack.id, position: currentTime })
        );
      } catch {
        // Ignore storage quota errors
      }
    }
    this.updateMediaSessionPosition();
  }

  private patch(next: Partial<AudioEngineSnapshot>): void {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): AudioEngineSnapshot {
    return this.state;
  }

  public setTransportHandlers(handlers: {
    onEnded?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onPlaybackError?: (track: Track, errorCode?: number) => void;
  }): void {
    this.onEndedCallback = handlers.onEnded ?? null;
    this.onNextAction = handlers.onNext ?? null;
    this.onPrevAction = handlers.onPrev ?? null;
    this.onPlaybackErrorCallback = handlers.onPlaybackError ?? null;
    this.registerMediaSessionHandlers();
  }

  public async loadAndPlay(track: Track, startPositionSeconds?: number): Promise<void> {
    if (!isFullLengthAudioTrack(track)) {
      this.patch({
        isPlaying: false,
        isLoading: false,
        error: 'Only full-length licensed audio tracks can be streamed on AURIX.',
      });
      return;
    }

    if (track.source === 'youtube' && track.youtubeVideoId) {
      this.stopHighRefreshLoop();
      this.clearYtAutoplayWatchdog();
      this.audio.pause();
      this.ytActive = true;
      const startPos =
        typeof startPositionSeconds === 'number' && Number.isFinite(startPositionSeconds)
          ? startPositionSeconds
          : 0;
      this.patch({
        currentTrack: track,
        duration: track.durationSeconds,
        currentTime: startPos,
        autoplayBlocked: false,
        error: null,
        isLoading: true,
      });
      this.updateMediaSessionMetadata(track, startPos, track.durationSeconds);
      this.armYtAutoplayWatchdog(track.id);
      await this.ensureYouTubePlayer(track.youtubeVideoId, true, startPos);
      return;
    }

    // Switching back from YouTube to native HTML5 Audio (AURIX / Supabase)
    if (this.ytActive) {
      this.ytActive = false;
      this.ytPendingVideoId = null;
      this.stopHighRefreshLoop();
      if (this.ytPlayer && this.ytReady) {
        try {
          this.ytPlayer.stopVideo();
        } catch {
          // Ignore
        }
      }
    }

    const resolvedHref = new URL(track.audioUrl, window.location.origin).href;
    const isSameSource = this.state.currentTrack?.id === track.id && this.audio.src === resolvedHref;
    const startPos =
      typeof startPositionSeconds === 'number' && Number.isFinite(startPositionSeconds)
        ? Math.max(0, startPositionSeconds)
        : 0;

    this.patch({
      currentTrack: track,
      duration: track.durationSeconds,
      currentTime: startPos,
      error: null,
      isLoading: !isSameSource,
    });

    if (!isSameSource) {
      this.audio.src = track.audioUrl;
    }

    if (typeof startPositionSeconds === 'number' && Number.isFinite(startPositionSeconds)) {
      this.seek(startPositionSeconds);
    } else if (!isSameSource) {
      this.audio.currentTime = 0;
    }

    this.updateMediaSessionMetadata(track, startPos, track.durationSeconds);

    try {
      await this.audio.play();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        // Browsers block autoplay without a user tap — expose autoplayBlocked cleanly with zero error
        this.patch({ isPlaying: false, isLoading: false, autoplayBlocked: true, error: null });
        return;
      }
      this.patch({
        isPlaying: false,
        isLoading: false,
        error: 'Unable to start audio stream. Check connection and try again.',
      });
    }
  }

  private clearYtAutoplayWatchdog(): void {
    if (typeof window !== 'undefined' && this.ytAutoplayTimer !== null) {
      window.clearTimeout(this.ytAutoplayTimer);
      this.ytAutoplayTimer = null;
    }
  }

  private armYtAutoplayWatchdog(expectedTrackId: string): void {
    if (typeof window === 'undefined') return;
    this.clearYtAutoplayWatchdog();
    this.ytAutoplayTimer = window.setTimeout(() => {
      this.ytAutoplayTimer = null;
      if (
        this.ytActive &&
        this.ytReady &&
        this.state.currentTrack?.id === expectedTrackId &&
        !this.state.isPlaying &&
        !this.state.error
      ) {
        const ytState = this.ytPlayer?.getPlayerState?.();
        // Only treat as browser autoplay-blocked when the iframe actually loaded and sits unstarted/cued (-1 or 5),
        // not while still buffering (3) over a slow connection.
        if (ytState === -1 || ytState === 5 || ytState === 2) {
          this.patch({ isLoading: false, autoplayBlocked: true, error: null });
        }
      }
    }, 2800);
  }

  public async loadPaused(track: Track, positionSeconds = 0): Promise<void> {
    if (!isFullLengthAudioTrack(track)) return;
    if (track.source === 'youtube' && track.youtubeVideoId) {
      this.audio.pause();
      this.ytActive = true;
      this.patch({
        currentTrack: track,
        duration: track.durationSeconds,
        currentTime: positionSeconds,
        isPlaying: false,
        error: null,
      });
      this.updateMediaSessionMetadata(track, positionSeconds, track.durationSeconds);
      await this.ensureYouTubePlayer(track.youtubeVideoId, false, positionSeconds);
      return;
    }

    this.ytActive = false;
    const resolvedHref = new URL(track.audioUrl, window.location.origin).href;
    const isSameSource = this.state.currentTrack?.id === track.id && this.audio.src === resolvedHref;
    this.patch({
      currentTrack: track,
      duration: track.durationSeconds,
      currentTime: positionSeconds,
      error: null,
    });
    if (!isSameSource) {
      this.audio.src = track.audioUrl;
      this.audio.load();
    }
    this.audio.pause();
    this.seek(positionSeconds);
    this.updateMediaSessionMetadata(track, positionSeconds, track.durationSeconds);
  }

  public async play(): Promise<void> {
    if (!this.state.currentTrack) return;
    if (this.ytActive) {
      this.ytPendingAutoPlay = true;
      if (!this.ytPlayer || !this.ytReady) {
        if (this.state.currentTrack.youtubeVideoId) {
          void this.ensureYouTubePlayer(
            this.state.currentTrack.youtubeVideoId,
            true,
            this.state.currentTime
          );
        }
        return;
      }
      try {
        this.ytPlayer.playVideo();
      } catch {
        this.patch({ isPlaying: false, error: 'Tap Play to resume playback.' });
      }
      return;
    }
    try {
      await this.audio.play();
    } catch {
      this.patch({ isPlaying: false, error: 'Tap Play to resume audio playback.' });
    }
  }

  public pause(): void {
    if (this.ytActive) {
      this.ytPendingAutoPlay = false;
      if (this.ytPlayer && this.ytReady) {
        try {
          this.ytPlayer.pauseVideo();
        } catch {
          // Ignore
        }
      }
      this.patch({ isPlaying: false });
      return;
    }
    this.audio.pause();
  }

  public async togglePlay(): Promise<void> {
    if (this.state.isPlaying) {
      this.pause();
    } else {
      await this.play();
    }
  }

  public seek(seconds: number): void {
    if (this.ytActive) {
      const dur =
        (this.ytReady ? Number(this.ytPlayer?.getDuration?.() || 0) : 0) ||
        this.state.duration ||
        0;
      const clamped = Math.max(0, dur > 0 ? Math.min(seconds, dur) : seconds);
      this.ytPendingStartSeconds = clamped;
      if (this.ytPlayer && this.ytReady) {
        try {
          this.ytPlayer.seekTo(clamped, true);
        } catch {
          // Ignore
        }
      }
      this.patch({ currentTime: clamped });
      this.updateMediaSessionPosition();
      return;
    }

    const dur = Number.isFinite(this.audio.duration)
      ? this.audio.duration
      : this.state.duration || 0;
    const clamped = Math.max(0, dur > 0 ? Math.min(seconds, dur) : seconds);
    try {
      this.audio.currentTime = clamped;
    } catch {
      // Metadata not ready yet; will reflect once loaded
    }
    this.patch({ currentTime: clamped });
    this.updateMediaSessionPosition();
  }

  public setSleepFadeFactor(factor: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 1));
    if (Math.abs(clamped - this.sleepFadeFactor) < 0.005) return;
    this.sleepFadeFactor = clamped;

    if (this.volumeRampRafId !== null) {
      cancelAnimationFrame(this.volumeRampRafId);
      this.volumeRampRafId = null;
    }

    const effective = this.state.isMuted ? 0 : Math.max(0, Math.min(1, this.state.volume * clamped));
    this.audio.volume = effective;
    this.audio.muted = this.state.isMuted || effective === 0;
    if (this.ytActive) {
      this.applyYouTubeVolume(this.state.volume, this.state.isMuted);
    }
  }

  private rampAudioVolume(targetVolume: number, durationMs: number, muteOnFinish = false): void {
    if (this.volumeRampRafId !== null) {
      cancelAnimationFrame(this.volumeRampRafId);
      this.volumeRampRafId = null;
    }

    const clampedBase = Math.max(0, Math.min(1, targetVolume));
    const clampedTarget = Math.max(0, Math.min(1, clampedBase * this.sleepFadeFactor));
    const startVolume = this.audio.muted ? 0 : this.audio.volume;

    if (durationMs <= 0 || Math.abs(clampedTarget - startVolume) < 0.004 || typeof performance === 'undefined') {
      this.audio.volume = clampedTarget;
      this.audio.muted = muteOnFinish || clampedTarget === 0;
      if (this.ytActive) {
        this.applyYouTubeVolume(clampedBase, muteOnFinish || clampedTarget === 0);
      }
      return;
    }

    this.audio.muted = false;
    const startTime = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      // Cubic ease-out for silky analog-style attenuation
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVol = startVolume + (clampedTarget - startVolume) * eased;
      const bounded = Math.max(0, Math.min(1, nextVol));
      this.audio.volume = bounded;
      if (this.ytActive) {
        this.applyYouTubeVolume(clampedBase, false);
      }

      if (progress < 1) {
        this.volumeRampRafId = requestAnimationFrame(step);
      } else {
        this.audio.volume = clampedTarget;
        const shouldMute = muteOnFinish || clampedTarget === 0;
        this.audio.muted = shouldMute;
        if (this.ytActive) {
          this.applyYouTubeVolume(clampedBase, shouldMute);
        }
        this.volumeRampRafId = null;
      }
    };

    this.volumeRampRafId = requestAnimationFrame(step);
  }

  public setVolume(value: number): void {
    const clamped = Math.max(0, Math.min(1, value));
    const currentAudible = this.audio.muted ? 0 : this.audio.volume;
    const delta = Math.abs(clamped - currentAudible);
    const rampMs = delta > 0.08 ? 130 : 38;
    this.patch({ volume: clamped, isMuted: clamped === 0 });
    this.rampAudioVolume(clamped, rampMs, clamped === 0);
  }

  public toggleMute(): void {
    const nextMuted = !this.state.isMuted;
    const restoreLevel = this.state.volume > 0 ? this.state.volume : 0.75;
    if (!nextMuted && this.state.volume === 0) {
      this.patch({ isMuted: false, volume: restoreLevel });
      this.rampAudioVolume(restoreLevel, 160, false);
      return;
    }
    this.patch({ isMuted: nextMuted });
    if (nextMuted) {
      this.rampAudioVolume(0, 140, true);
    } else {
      this.rampAudioVolume(restoreLevel, 160, false);
    }
  }

  public setPlaybackRate(rate: PlaybackSpeed): void {
    const validRate: PlaybackSpeed = SUPPORTED_PLAYBACK_RATES.includes(rate) ? rate : 1;
    try {
      window.localStorage.setItem(PLAYBACK_RATE_STORAGE_KEY, String(validRate));
    } catch {
      // Ignore storage quota errors
    }
    this.audio.playbackRate = validRate;
    if (this.ytActive && this.ytPlayer && this.ytReady) {
      try {
        this.ytPlayer.setPlaybackRate?.(validRate);
      } catch {
        // Ignore if YT player cannot change rate mid-transition
      }
    }
    this.patch({ playbackRate: validRate });
    this.updateMediaSessionPosition();
  }

  public getSavedPosition(trackId: string): number {
    try {
      const raw = localStorage.getItem(POSITION_STORAGE_KEY);
      if (!raw) return 0;
      const parsed = JSON.parse(raw) as { trackId: string; position: number };
      return parsed.trackId === trackId ? parsed.position : 0;
    } catch {
      return 0;
    }
  }

  private updateMediaSessionMetadata(
    track: Track,
    initialPositionSeconds = 0,
    durationSeconds?: number
  ): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (typeof MediaMetadata === 'undefined') return;
    try {
      const artworkSrc = track.coverUrl.startsWith('http')
        ? track.coverUrl
        : new URL(track.coverUrl, window.location.origin).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artistName,
        album: track.albumTitle,
        artwork: [
          { src: artworkSrc, sizes: '256x256', type: 'image/jpeg' },
          { src: artworkSrc, sizes: '512x512', type: 'image/jpeg' },
        ],
      });
      this.registerMediaSessionHandlers();
      this.updateMediaSessionPosition(
        initialPositionSeconds,
        durationSeconds ?? track.durationSeconds
      );
    } catch {
      // MediaSession not supported in this browser context
    }
  }

  private updateMediaSessionPlaybackState(state: MediaSessionPlaybackState): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // Ignore
    }
  }

  private updateMediaSessionPosition(overridePosition?: number, overrideDuration?: number): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (typeof navigator.mediaSession.setPositionState !== 'function') return;
    const duration =
      overrideDuration ?? (this.state.duration || this.state.currentTrack?.durationSeconds || 0);
    if (!Number.isFinite(duration) || duration <= 0) return;
    const pos = Math.max(0, Math.min(overridePosition ?? this.state.currentTime, duration));
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.state.playbackRate,
        position: pos,
      });
    } catch {
      // Ignore invalid position states
    }
  }

  private registerMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => void this.play()],
      ['pause', () => this.pause()],
      ['nexttrack', () => this.onNextAction?.()],
      ['previoustrack', () => this.onPrevAction?.()],
      [
        'seekto',
        (details) => {
          if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
            this.seek(details.seekTime);
          }
        },
      ],
      [
        'seekbackward',
        (details) => {
          const offset = typeof details.seekOffset === 'number' ? details.seekOffset : 10;
          this.seek(Math.max(0, this.state.currentTime - offset));
        },
      ],
      [
        'seekforward',
        (details) => {
          const offset = typeof details.seekOffset === 'number' ? details.seekOffset : 10;
          const dur = this.state.duration || this.state.currentTrack?.durationSeconds || 0;
          const target = this.state.currentTime + offset;
          this.seek(dur > 0 ? Math.min(dur, target) : target);
        },
      ],
    ];

    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Silently ignore unsupported actions
      }
    }
  }
}

export const audioPlayerService = new AudioPlayerService();

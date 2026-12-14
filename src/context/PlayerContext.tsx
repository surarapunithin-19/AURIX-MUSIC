import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { aurixApi } from '../services/api';
import { audioPlayerService, type AudioEngineSnapshot } from '../services/audioPlayerService';
import { jamSyncService } from '../services/jamSyncService';
import { useAurixStore } from '../store/useAurixStore';
import type {
  ListeningHistoryEntry,
  PlaybackSpeed,
  RepeatMode,
  SleepTimerMode,
  Track,
  TrackLyrics,
} from '../types/aurix';
import {
  getNextQueueIndex,
  isPlayableYouTubeTrack,
  isResolvableCatalogTrack,
  reorderList,
} from '../utils/audioSync';
import { buildYouTubeFallbackUrl, normalizeSongCacheKey } from '../utils/audioMatching';
import {
  classifyYouTubeIframeError,
  decidePlaybackErrorRecovery,
  PLAYBACK_CANT_LOAD_MESSAGE,
  PLAYBACK_LOAD_SLOW_MS,
  PLAYBACK_LOAD_TIMEOUT_MS,
  PLAYBACK_STILL_LOADING_MESSAGE,
  QUEUE_PREFETCH_COUNT,
  selectNextQueuePrefetchTargets,
  type PlaybackLoadStage,
} from '../utils/playbackLoading';
import {
  computeSleepTimerFadeFactor,
  SLEEP_TIMER_FADE_SECONDS,
} from '../utils/playerHelpers';
import { isQualifiedPlay, LAST_PLAYED_STORAGE_KEY } from '../utils/tasteEngine';

const QUEUE_STORAGE_KEY = 'aurix_queue_v1';
const PLAYBACK_LOADING_TOAST_ID = 'aurix-playback-loading';
const QUOTA_EXCEEDED_TOAST_MESSAGE =
  'Search limit reached for today, try again after 1:30 PM IST';
const UNEMBEDDABLE_TOAST_MESSAGE = "This song can't be played here";

interface FallbackCandidateState {
  candidates: Track[];
  triedVideoIds: Set<string>;
  serverRetried: boolean;
  pendingCacheConfirmId: string | null;
}

function pushPlaybackUnavailableToast(
  track: Pick<Track, 'title' | 'artistName' | 'youtubeVideoId'>,
  opts?: {
    quotaLimited?: boolean;
    reason?: 'ok' | 'quota_exceeded' | 'no_embeddable' | 'error';
    notice?: string | null;
    youtubeUrl?: string;
  }
): void {
  const isQuota = Boolean(opts?.quotaLimited || opts?.reason === 'quota_exceeded');
  const message = isQuota
    ? QUOTA_EXCEEDED_TOAST_MESSAGE
    : opts?.notice || UNEMBEDDABLE_TOAST_MESSAGE;
  const href =
    opts?.youtubeUrl && /^https:\/\//i.test(opts.youtubeUrl)
      ? opts.youtubeUrl
      : buildYouTubeFallbackUrl({
          title: track.title,
          artistName: track.artistName,
          youtubeVideoId: track.youtubeVideoId,
          preferSearch: !isQuota,
        });
  useAurixStore.getState().pushToast(message, 'error', {
    action: {
      label: 'Open in YouTube',
      href,
      external: true,
    },
    durationMs: 8500,
  });
}

interface CachedLyricsEntry {
  lyrics: TrackLyrics | null;
  unavailableMessage: string | null;
}

interface ActivePlaySession {
  track: Track;
  qualifiedSent: boolean;
  skipSent: boolean;
  listenedSeconds: number;
  lastTickMs: number;
  isRepeat: boolean;
}

interface PlayerContextValue extends AudioEngineSnapshot {
  queue: Track[];
  currentIndex: number;
  lastPlayedTrack: Track | null;
  resolvingTrackId: string | null;
  playbackLoadStage: PlaybackLoadStage;
  retryCurrentTrack: () => void;
  shuffle: boolean;
  repeatMode: RepeatMode;
  lyrics: TrackLyrics | null;
  lyricsLoading: boolean;
  lyricsUnavailableMessage: string | null;
  isNowPlayingOpen: boolean;
  isQueueOpen: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerRemainingSeconds: number | null;
  isSleepTimerOpen: boolean;
  openSleepTimer: () => void;
  closeSleepTimer: () => void;
  setSleepTimer: (mode: SleepTimerMode) => void;
  openNowPlaying: () => void;
  closeNowPlaying: () => void;
  toggleQueueDrawer: () => void;
  playTrack: (track: Track, newQueue?: Track[]) => void;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: PlaybackSpeed) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  addToQueue: (track: Track) => void;
  playNext: (track: Track) => void;
  addToEnd: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  applyQueueOrder: (nextQueue: Track[], nextCurrentIndex?: number) => void;
  clearQueue: () => void;
  clearLastPlayed: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

function loadInitialQueueState(): { queue: Track[]; currentIndex: number } {
  try {
    const saved = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!saved) return { queue: [], currentIndex: -1 };
    const parsed = JSON.parse(saved) as unknown;
    if (Array.isArray(parsed)) {
      const clean = parsed.filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100);
      return { queue: clean, currentIndex: clean.length > 0 ? 0 : -1 };
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as { queue?: unknown; currentIndex?: unknown };
      const clean = Array.isArray(obj.queue)
        ? obj.queue.filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100)
        : [];
      const rawIdx = typeof obj.currentIndex === 'number' ? Math.trunc(obj.currentIndex) : -1;
      const currentIndex =
        clean.length === 0 ? -1 : Math.max(0, Math.min(rawIdx >= 0 ? rawIdx : 0, clean.length - 1));
      return { queue: clean, currentIndex };
    }
  } catch {
    // Ignore
  }
  return { queue: [], currentIndex: -1 };
}

function loadLastPlayedTrack(): Track | null {
  try {
    const saved = localStorage.getItem(LAST_PLAYED_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Track;
      if (isPlayableYouTubeTrack(parsed)) return parsed;
    }
  } catch {
    // Ignore
  }
  return null;
}

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialQueueState = useMemo(() => loadInitialQueueState(), []);
  const userId = useAurixStore((s) => s.user?.id ?? null);
  const [engine, setEngine] = useState<AudioEngineSnapshot>(() => audioPlayerService.getSnapshot());
  const [queue, setQueue] = useState<Track[]>(initialQueueState.queue);
  const [lastPlayedTrack, setLastPlayedTrack] = useState<Track | null>(loadLastPlayedTrack);
  const [resolvingTrackId, setResolvingTrackId] = useState<string | null>(null);
  const [playbackLoadStage, setPlaybackLoadStage] = useState<PlaybackLoadStage>('idle');
  const [currentIndex, setCurrentIndex] = useState<number>(initialQueueState.currentIndex);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [isNowPlayingOpen, setIsNowPlayingOpen] = useState<boolean>(false);
  const [isQueueOpen, setIsQueueOpen] = useState<boolean>(false);

  const [lyrics, setLyrics] = useState<TrackLyrics | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState<boolean>(false);
  const [lyricsUnavailableMessage, setLyricsUnavailableMessage] = useState<string | null>(null);

  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepTimerRemainingSeconds, setSleepTimerRemainingSeconds] = useState<number | null>(null);
  const [isSleepTimerOpen, setIsSleepTimerOpen] = useState<boolean>(false);

  const queueRef = useRef(queue);
  const indexRef = useRef(currentIndex);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeatMode);
  const sleepModeRef = useRef<SleepTimerMode>(sleepTimerMode);
  const sleepEndsAtRef = useRef<number | null>(null);
  const lyricsCacheRef = useRef<Map<string, CachedLyricsEntry>>(new Map());
  const activeSessionRef = useRef<ActivePlaySession | null>(null);
  const fallbackPoolRef = useRef<Map<string, FallbackCandidateState>>(new Map());
  const prefetchedSongKeysRef = useRef<Set<string>>(new Set());
  const consecutiveAutoSkipsRef = useRef<number>(0);
  const loadAttemptIdRef = useRef<number>(0);
  const queueHydratedUserRef = useRef<string | null>(null);
  const prevAuthUserIdRef = useRef<string | null>(userId);
  const loadWatchdogRef = useRef<{
    attemptId: number;
    track: Track | null;
    slowTimer: number | null;
    timeoutTimer: number | null;
    abortController: AbortController | null;
  }>({
    attemptId: 0,
    track: null,
    slowTimer: null,
    timeoutTimer: null,
    abortController: null,
  });
  const playTrackRef = useRef<(track: Track, newQueue?: Track[]) => void>(() => {});

  queueRef.current = queue;
  indexRef.current = currentIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeatMode;
  sleepModeRef.current = sleepTimerMode;

  const clearPlaybackLoadWatchdog = useCallback((options?: { dismissToast?: boolean }) => {
    const wd = loadWatchdogRef.current;
    if (wd.slowTimer !== null) {
      window.clearTimeout(wd.slowTimer);
      wd.slowTimer = null;
    }
    if (wd.timeoutTimer !== null) {
      window.clearTimeout(wd.timeoutTimer);
      wd.timeoutTimer = null;
    }
    if (wd.abortController) {
      wd.abortController.abort();
      wd.abortController = null;
    }
    setPlaybackLoadStage('idle');
    if (options?.dismissToast !== false) {
      useAurixStore.getState().dismissToast(PLAYBACK_LOADING_TOAST_ID);
    }
  }, []);

  const startPlaybackLoadWatchdog = useCallback(
    (track: Track) => {
      clearPlaybackLoadWatchdog({ dismissToast: true });
      loadAttemptIdRef.current += 1;
      const attemptId = loadAttemptIdRef.current;
      const abortController = new AbortController();

      setPlaybackLoadStage('loading');

      const slowTimer = window.setTimeout(() => {
        if (loadAttemptIdRef.current !== attemptId) return;
        const snap = audioPlayerService.getSnapshot();
        if (snap.isPlaying) {
          clearPlaybackLoadWatchdog({ dismissToast: true });
          return;
        }
        setPlaybackLoadStage('slow');
        useAurixStore.getState().pushToast(PLAYBACK_STILL_LOADING_MESSAGE, 'neutral', {
          replaceId: PLAYBACK_LOADING_TOAST_ID,
          durationMs: 0,
          actions: [
            {
              label: 'Retry',
              onClick: () => playTrackRef.current(track),
              variant: 'primary',
              testId: 'toast-retry-btn',
            },
          ],
        });
      }, PLAYBACK_LOAD_SLOW_MS);

      const timeoutTimer = window.setTimeout(() => {
        if (loadAttemptIdRef.current !== attemptId) return;
        const snap = audioPlayerService.getSnapshot();
        if (snap.isPlaying) {
          clearPlaybackLoadWatchdog({ dismissToast: true });
          return;
        }
        if (loadWatchdogRef.current.abortController === abortController) {
          abortController.abort();
          loadWatchdogRef.current.abortController = null;
        }
        setResolvingTrackId((curr) => (curr === track.id ? null : curr));
        setPlaybackLoadStage('timeout');
        const youtubeHref = buildYouTubeFallbackUrl({
          title: track.title,
          artistName: track.artistName,
          youtubeVideoId: track.youtubeVideoId,
          preferSearch: !track.youtubeVideoId,
        });
        useAurixStore.getState().pushToast(PLAYBACK_CANT_LOAD_MESSAGE, 'error', {
          replaceId: PLAYBACK_LOADING_TOAST_ID,
          durationMs: 0,
          actions: [
            {
              label: 'Retry',
              onClick: () => playTrackRef.current(track),
              variant: 'primary',
              testId: 'toast-retry-btn',
            },
            {
              label: 'Open in YouTube',
              href: youtubeHref,
              external: true,
              variant: 'secondary',
              testId: 'toast-open-youtube-btn',
            },
          ],
        });
      }, PLAYBACK_LOAD_TIMEOUT_MS);

      loadWatchdogRef.current = {
        attemptId,
        track,
        slowTimer,
        timeoutTimer,
        abortController,
      };

      return { attemptId, signal: abortController.signal };
    },
    [clearPlaybackLoadWatchdog]
  );

  useEffect(() => {
    return () => {
      clearPlaybackLoadWatchdog({ dismissToast: true });
    };
  }, [clearPlaybackLoadWatchdog]);

  useEffect(() => {
    return audioPlayerService.subscribe(setEngine);
  }, []);

  // Clear loading timers as soon as playback starts or browser reports autoplay-blocked (loaded & ready)
  useEffect(() => {
    if (engine.isPlaying) {
      consecutiveAutoSkipsRef.current = 0;
      clearPlaybackLoadWatchdog({ dismissToast: true });
    } else if (engine.autoplayBlocked) {
      clearPlaybackLoadWatchdog({ dismissToast: true });
    }
  }, [engine.isPlaying, engine.autoplayBlocked, clearPlaybackLoadWatchdog]);

  // If a runtime fallback candidate (#2 or #3) starts playing cleanly, confirm and persist it
  // in the permanent shared cache so future plays by any user start immediately on the working video.
  useEffect(() => {
    if (!engine.isPlaying || !engine.currentTrack?.youtubeVideoId) return;
    const key = normalizeSongCacheKey(engine.currentTrack.title, engine.currentTrack.artistName);
    const pool = fallbackPoolRef.current.get(key);
    if (pool && pool.pendingCacheConfirmId === engine.currentTrack.youtubeVideoId) {
      pool.pendingCacheConfirmId = null;
      void aurixApi.confirmTrackVideoMatch(engine.currentTrack).catch(() => {});
    }
  }, [engine.isPlaying, engine.currentTrack]);

  // Prefetch and permanently cache YouTube matches for the next 2 songs in the queue
  useEffect(() => {
    if (currentIndex < 0 || queue.length <= 1) return;
    const targets = selectNextQueuePrefetchTargets(queue, currentIndex, {
      repeatMode,
      count: QUEUE_PREFETCH_COUNT,
      alreadyPrefetchedKeys: prefetchedSongKeysRef.current,
    });
    if (targets.length === 0) return;

    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        for (const target of targets) {
          if (cancelled) break;
          const songKey = normalizeSongCacheKey(target.title, target.artistName);
          if (!songKey || prefetchedSongKeysRef.current.has(songKey)) continue;
          prefetchedSongKeysRef.current.add(songKey);

          try {
            const res = await aurixApi.resolveTrackPlayback(target, {
              signal: controller.signal,
            });
            if (cancelled) break;
            if (res.quotaLimited) {
              // Stop background prefetching immediately if daily quota is exhausted
              break;
            }
            if (res.track && isPlayableYouTubeTrack(res.track)) {
              const resolved = res.track;
              const rankedCandidates = (
                Array.isArray(res.candidates) && res.candidates.length > 0
                  ? res.candidates
                  : [resolved]
              ).filter((c) => isPlayableYouTubeTrack(c));

              fallbackPoolRef.current.set(songKey, {
                candidates: rankedCandidates.slice(0, 3),
                triedVideoIds: new Set<string>(),
                serverRetried: false,
                pendingCacheConfirmId: null,
              });

              useAurixStore.getState().mergeCatalogTracks([resolved]);
              setQueue((prev) =>
                prev.map((item) => (item.id === target.id ? resolved : item))
              );
            }
          } catch {
            // Background prefetch failures are silent and never interrupt playback
          }
        }
      })();
    }, 600);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [queue, currentIndex, repeatMode]);

  useEffect(() => {
    try {
      const payload = {
        queue: queue.filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100),
        currentIndex,
      };
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore
    }
  }, [queue, currentIndex]);

  // Hydrate persistent queue from Supabase when user signs in; clear on logout
  useEffect(() => {
    const prevUid = prevAuthUserIdRef.current;
    prevAuthUserIdRef.current = userId;

    if (!userId) {
      queueHydratedUserRef.current = null;
      if (prevUid) {
        setQueue([]);
        setCurrentIndex(-1);
        setLastPlayedTrack(null);
      }
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    queueHydratedUserRef.current = null;

    void aurixApi
      .fetchUserQueue(controller.signal)
      .then((res) => {
        if (cancelled) return;
        const serverQueue = Array.isArray(res.queue)
          ? res.queue.filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100)
          : [];
        if (serverQueue.length > 0) {
          useAurixStore.getState().mergeCatalogTracks(serverQueue);
          const boundedIdx = Math.max(0, Math.min(res.currentIndex, serverQueue.length - 1));
          setQueue(serverQueue);
          setCurrentIndex(boundedIdx);
          if (!audioPlayerService.getSnapshot().currentTrack && serverQueue[boundedIdx]) {
            setLastPlayedTrack(serverQueue[boundedIdx]);
          }
          queueHydratedUserRef.current = userId;
        } else {
          queueHydratedUserRef.current = userId;
          const localPlayable = queueRef.current.filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100);
          if (localPlayable.length > 0) {
            void aurixApi.saveUserQueue(localPlayable, indexRef.current).catch(() => {});
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          queueHydratedUserRef.current = userId;
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [userId]);

  // Sync queue changes to Supabase (debounced) for signed-in users
  useEffect(() => {
    if (!userId || queueHydratedUserRef.current !== userId) return;
    const timer = window.setTimeout(() => {
      const playableQueue = queue.filter((t) => isPlayableYouTubeTrack(t)).slice(0, 100);
      const boundedIdx =
        playableQueue.length === 0
          ? -1
          : Math.max(-1, Math.min(currentIndex, playableQueue.length - 1));
      void aurixApi.saveUserQueue(playableQueue, boundedIdx).catch(() => {});
    }, 650);
    return () => window.clearTimeout(timer);
  }, [userId, queue, currentIndex]);

  const emitHistorySignal = useCallback(
    (
      track: Track,
      progressSeconds: number,
      skipped: boolean,
      qualified: boolean,
      eventType: ListeningHistoryEntry['eventType']
    ) => {
      const store = useAurixStore.getState();
      const userId = store.user?.id || store.guestId;
      const entry: ListeningHistoryEntry = {
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId,
        trackId: track.id,
        progressSeconds: Math.round(progressSeconds),
        durationSeconds: track.durationSeconds,
        eventType,
        qualified,
        skipped,
        playedAt: new Date().toISOString(),
        trackSnapshot: track,
      };
      store.recordListeningEvent(entry);

      void aurixApi
        .recordPlay(track.id, Math.round(progressSeconds), skipped, {
          durationSeconds: track.durationSeconds,
          eventType,
          trackSnapshot: track,
        })
        .then(() => {
          if (qualified || skipped) {
            void useAurixStore.getState().fetchHomeFeed(true);
          }
          if (qualified && useAurixStore.getState().user) {
            void useAurixStore.getState().syncAchievements();
          }
        })
        .catch(() => {});
    },
    []
  );

  // Track active listening progress so a play only qualifies toward taste after 30s or 50% duration
  useEffect(() => {
    const session = activeSessionRef.current;
    if (!engine.isPlaying || !engine.currentTrack || !session) return;
    if (session.track.id !== engine.currentTrack.id) return;

    session.lastTickMs = Date.now();
    const timer = window.setInterval(() => {
      const cur = activeSessionRef.current;
      const snap = audioPlayerService.getSnapshot();
      if (!cur || !snap.isPlaying || !snap.currentTrack || cur.track.id !== snap.currentTrack.id) {
        return;
      }
      const now = Date.now();
      const delta = Math.min(2, Math.max(0, (now - cur.lastTickMs) / 1000));
      cur.lastTickMs = now;
      cur.listenedSeconds += delta;

      const dur = snap.duration || cur.track.durationSeconds || 0;
      const effectiveSeconds = Math.max(cur.listenedSeconds, snap.currentTime);
      if (!cur.qualifiedSent && isQualifiedPlay(effectiveSeconds, dur)) {
        cur.qualifiedSent = true;
        emitHistorySignal(
          cur.track,
          effectiveSeconds,
          false,
          true,
          cur.isRepeat ? 'repeat' : 'play'
        );
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [engine.isPlaying, engine.currentTrack?.id, emitHistorySignal]);

  // Fetch + cache synced/plain lyrics per track
  useEffect(() => {
    const track = engine.currentTrack;
    if (!track) {
      setLyrics(null);
      setLyricsUnavailableMessage(null);
      setLyricsLoading(false);
      return;
    }

    const cached = lyricsCacheRef.current.get(track.id);
    if (cached) {
      setLyrics(cached.lyrics);
      setLyricsUnavailableMessage(cached.unavailableMessage);
      setLyricsLoading(false);
      return;
    }

    let cancelled = false;
    setLyricsLoading(true);
    setLyricsUnavailableMessage(null);

    aurixApi
      .fetchLyrics(track.id, track.title, track.artistName)
      .then((res) => {
        if (cancelled) return;
        if (res.available && res.lyrics) {
          lyricsCacheRef.current.set(track.id, { lyrics: res.lyrics, unavailableMessage: null });
          setLyrics(res.lyrics);
          setLyricsUnavailableMessage(null);
        } else {
          const message = res.message || 'No lyrics found for this track.';
          lyricsCacheRef.current.set(track.id, { lyrics: null, unavailableMessage: message });
          setLyrics(null);
          setLyricsUnavailableMessage(message);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyrics(null);
          setLyricsUnavailableMessage('No lyrics found for this track.');
        }
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [engine.currentTrack?.id]);

  const setSleepTimer = useCallback((mode: SleepTimerMode) => {
    setSleepTimerMode(mode);
    sleepModeRef.current = mode;

    if (mode === 'off') {
      sleepEndsAtRef.current = null;
      setSleepTimerRemainingSeconds(null);
      audioPlayerService.setSleepFadeFactor(1);
      useAurixStore.getState().pushToast('Sleep timer turned off');
      return;
    }

    audioPlayerService.setSleepFadeFactor(1);
    if (mode === 'end-of-song') {
      sleepEndsAtRef.current = null;
      const snap = audioPlayerService.getSnapshot();
      const rem =
        snap.duration > 0 ? Math.max(0, Math.ceil(snap.duration - snap.currentTime)) : null;
      setSleepTimerRemainingSeconds(rem);
      useAurixStore.getState().pushToast('Sleep timer set to end of this song');
      return;
    }

    const minutes = Number(mode);
    const totalSeconds = minutes * 60;
    sleepEndsAtRef.current = Date.now() + totalSeconds * 1000;
    setSleepTimerRemainingSeconds(totalSeconds);
    useAurixStore.getState().pushToast(`Sleep timer set for ${minutes} min`);
  }, []);

  // Sleep timer ticker + final 10-second smooth audio fade
  useEffect(() => {
    if (sleepTimerMode === 'off') {
      audioPlayerService.setSleepFadeFactor(1);
      return;
    }

    const tick = () => {
      const mode = sleepModeRef.current;
      if (mode === 'off') return;

      if (mode === 'end-of-song') {
        const snap = audioPlayerService.getSnapshot();
        if (!snap.currentTrack || snap.duration <= 0) {
          setSleepTimerRemainingSeconds(null);
          audioPlayerService.setSleepFadeFactor(1);
          return;
        }
        const remSec = Math.max(0, snap.duration - snap.currentTime);
        setSleepTimerRemainingSeconds(Math.ceil(remSec));
        if (snap.isPlaying && remSec <= SLEEP_TIMER_FADE_SECONDS) {
          audioPlayerService.setSleepFadeFactor(computeSleepTimerFadeFactor(remSec));
        } else {
          audioPlayerService.setSleepFadeFactor(1);
        }
        return;
      }

      const endsAt = sleepEndsAtRef.current;
      if (!endsAt) return;
      const remSec = Math.max(0, (endsAt - Date.now()) / 1000);
      setSleepTimerRemainingSeconds(Math.ceil(remSec));

      const snap = audioPlayerService.getSnapshot();
      if (snap.isPlaying && remSec <= SLEEP_TIMER_FADE_SECONDS) {
        audioPlayerService.setSleepFadeFactor(computeSleepTimerFadeFactor(remSec));
      } else if (remSec > SLEEP_TIMER_FADE_SECONDS) {
        audioPlayerService.setSleepFadeFactor(1);
      }

      if (remSec <= 0) {
        sleepEndsAtRef.current = null;
        sleepModeRef.current = 'off';
        setSleepTimerMode('off');
        setSleepTimerRemainingSeconds(null);
        audioPlayerService.pause();
        window.setTimeout(() => {
          audioPlayerService.setSleepFadeFactor(1);
        }, 80);
        useAurixStore.getState().pushToast('Sleep timer paused playback');
      }
    };

    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [sleepTimerMode]);

  const startSessionForTrack = useCallback(
    (track: Track) => {
      const prev = activeSessionRef.current;
      if (
        prev &&
        prev.track.id !== track.id &&
        !prev.qualifiedSent &&
        !prev.skipSent &&
        prev.listenedSeconds > 0 &&
        prev.listenedSeconds < 10
      ) {
        prev.skipSent = true;
        emitHistorySignal(prev.track, prev.listenedSeconds, true, false, 'skip');
      }

      const store = useAurixStore.getState();
      const recentList = store.user ? store.listeningHistory : store.guestHistory;
      const isRepeat = recentList
        .slice(0, 10)
        .some((h) => h.trackId === track.id && h.eventType !== 'skip');

      activeSessionRef.current = {
        track,
        qualifiedSent: false,
        skipSent: false,
        listenedSeconds: 0,
        lastTickMs: Date.now(),
        isRepeat,
      };

      setLastPlayedTrack(track);
      try {
        localStorage.setItem(LAST_PLAYED_STORAGE_KEY, JSON.stringify(track));
      } catch {
        // Ignore storage error
      }

      // Record initial play for "Recently played" (qualified=false until >= 30s or 50% duration)
      emitHistorySignal(track, 0, false, false, isRepeat ? 'repeat' : 'play');
    },
    [emitHistorySignal]
  );

  const resolveTrackForPlayback = useCallback(
    async (
      track: Track,
      options?: { signal?: AbortSignal; attemptId?: number }
    ): Promise<Track | null> => {
      if (isPlayableYouTubeTrack(track)) {
        return track;
      }
      if (!isResolvableCatalogTrack(track)) {
        clearPlaybackLoadWatchdog({ dismissToast: true });
        pushPlaybackUnavailableToast(track, { reason: 'no_embeddable' });
        return null;
      }

      setResolvingTrackId(track.id);
      try {
        const res = await aurixApi.resolveTrackPlayback(track, {
          signal: options?.signal,
        });
        if (
          options?.signal?.aborted ||
          (options?.attemptId !== undefined && loadAttemptIdRef.current !== options.attemptId)
        ) {
          return null;
        }
        if (res.track && isPlayableYouTubeTrack(res.track)) {
          const resolved = res.track;
          const rankedCandidates = (
            Array.isArray(res.candidates) && res.candidates.length > 0
              ? res.candidates
              : [resolved]
          ).filter((c) => isPlayableYouTubeTrack(c));

          const songKey = normalizeSongCacheKey(resolved.title, resolved.artistName);
          prefetchedSongKeysRef.current.add(songKey);
          fallbackPoolRef.current.set(songKey, {
            candidates: rankedCandidates.slice(0, 3),
            triedVideoIds: new Set<string>(),
            serverRetried: false,
            pendingCacheConfirmId: null,
          });

          useAurixStore.getState().mergeCatalogTracks([resolved]);
          setQueue((prev) => prev.map((item) => (item.id === track.id ? resolved : item)));
          return resolved;
        }
        clearPlaybackLoadWatchdog({ dismissToast: true });
        pushPlaybackUnavailableToast(track, {
          quotaLimited: res.quotaLimited,
          reason: res.reason,
          notice: res.notice,
          youtubeUrl: res.youtubeUrl,
        });
        return null;
      } catch (err) {
        if (
          options?.signal?.aborted ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (options?.attemptId !== undefined && loadAttemptIdRef.current !== options.attemptId)
        ) {
          return null;
        }
        clearPlaybackLoadWatchdog({ dismissToast: true });
        pushPlaybackUnavailableToast(track, { reason: 'error' });
        return null;
      } finally {
        setResolvingTrackId((curr) => (curr === track.id ? null : curr));
      }
    },
    [clearPlaybackLoadWatchdog]
  );

  const startPlayableTrack = useCallback(
    (resolvedTrack: Track, newQueue?: Track[], originalId?: string) => {
      useAurixStore.getState().mergeCatalogTracks([resolvedTrack]);

      const jamSnap = jamSyncService.getSnapshot();
      if (jamSnap.room) {
        jamSyncService.send({
          type: 'jam:play',
          trackId: resolvedTrack.id,
          positionSeconds: 0,
          track: resolvedTrack,
        });
      }

      if (newQueue && newQueue.length > 0) {
        const cleanQueue = newQueue
          .filter((t) => isResolvableCatalogTrack(t))
          .map((t) => (originalId && t.id === originalId ? resolvedTrack : t));
        const idx = cleanQueue.findIndex((t) => t.id === resolvedTrack.id);
        setQueue(cleanQueue.length > 0 ? cleanQueue : [resolvedTrack]);
        setCurrentIndex(idx >= 0 ? idx : 0);
      } else {
        setQueue((prev) => {
          const cleanPrev = prev
            .filter((t) => isResolvableCatalogTrack(t))
            .map((t) => (originalId && t.id === originalId ? resolvedTrack : t));
          const existingIdx = cleanPrev.findIndex((t) => t.id === resolvedTrack.id);
          if (existingIdx >= 0) {
            setCurrentIndex(existingIdx);
            return cleanPrev;
          }
          const next = [resolvedTrack, ...cleanPrev];
          setCurrentIndex(0);
          return next;
        });
      }

      startSessionForTrack(resolvedTrack);
      void audioPlayerService.loadAndPlay(resolvedTrack, 0);
    },
    [startSessionForTrack]
  );

  const playTrack = useCallback(
    (track: Track, newQueue?: Track[]) => {
      consecutiveAutoSkipsRef.current = 0;

      if (isPlayableYouTubeTrack(track)) {
        startPlaybackLoadWatchdog(track);
        startPlayableTrack(track, newQueue);
        return;
      }

      if (!isResolvableCatalogTrack(track)) {
        clearPlaybackLoadWatchdog({ dismissToast: true });
        pushPlaybackUnavailableToast(track, { reason: 'no_embeddable' });
        return;
      }

      const { attemptId, signal } = startPlaybackLoadWatchdog(track);
      void resolveTrackForPlayback(track, { signal, attemptId }).then((resolved) => {
        if (resolved && loadAttemptIdRef.current === attemptId) {
          startPlayableTrack(resolved, newQueue, track.id);
        }
      });
    },
    [clearPlaybackLoadWatchdog, resolveTrackForPlayback, startPlayableTrack, startPlaybackLoadWatchdog]
  );

  playTrackRef.current = playTrack;

  const retryCurrentTrack = useCallback(() => {
    const target =
      loadWatchdogRef.current.track ||
      audioPlayerService.getSnapshot().currentTrack ||
      queueRef.current[indexRef.current] ||
      null;
    if (target) {
      playTrackRef.current(target);
    }
  }, []);

  const playQueueIndex = useCallback(
    (targetIdx: number, options?: { resetSkipCounter?: boolean }) => {
      const q = queueRef.current.filter((t) => isResolvableCatalogTrack(t));
      const target = q[targetIdx];
      if (!target) return;
      if (options?.resetSkipCounter) {
        consecutiveAutoSkipsRef.current = 0;
      }
      setCurrentIndex(targetIdx);
      if (isPlayableYouTubeTrack(target)) {
        startPlaybackLoadWatchdog(target);
        startSessionForTrack(target);
        void audioPlayerService.loadAndPlay(target, 0);
      } else {
        const { attemptId, signal } = startPlaybackLoadWatchdog(target);
        void resolveTrackForPlayback(target, { signal, attemptId }).then((resolved) => {
          if (resolved && loadAttemptIdRef.current === attemptId) {
            startSessionForTrack(resolved);
            void audioPlayerService.loadAndPlay(resolved, 0);
          }
        });
      }
    },
    [resolveTrackForPlayback, startPlaybackLoadWatchdog, startSessionForTrack]
  );

  const nextTrack = useCallback(() => {
    const jamSnap = jamSyncService.getSnapshot();
    if (jamSnap.room) {
      jamSyncService.send({ type: 'jam:next' });
      return;
    }

    const q = queueRef.current.filter((t) => isResolvableCatalogTrack(t));
    const nextIdx = getNextQueueIndex(
      indexRef.current,
      q.length,
      repeatRef.current,
      shuffleRef.current
    );

    const prevSession = activeSessionRef.current;
    const snap = audioPlayerService.getSnapshot();
    const playedSec = Math.max(prevSession?.listenedSeconds || 0, snap.currentTime || 0);
    if (prevSession && !prevSession.qualifiedSent && !prevSession.skipSent && playedSec < 10) {
      prevSession.skipSent = true;
      emitHistorySignal(prevSession.track, playedSec, true, false, 'skip');
    }

    if (nextIdx >= 0 && q[nextIdx]) {
      playQueueIndex(nextIdx, { resetSkipCounter: true });
    }
  }, [emitHistorySignal, playQueueIndex]);

  const handleTrackEnded = useCallback(() => {
    const prevSession = activeSessionRef.current;
    if (prevSession && !prevSession.qualifiedSent) {
      prevSession.qualifiedSent = true;
      const dur = prevSession.track.durationSeconds;
      emitHistorySignal(
        prevSession.track,
        dur,
        false,
        true,
        prevSession.isRepeat ? 'repeat' : 'play'
      );
    }

    if (sleepModeRef.current === 'end-of-song') {
      sleepModeRef.current = 'off';
      sleepEndsAtRef.current = null;
      setSleepTimerMode('off');
      setSleepTimerRemainingSeconds(null);
      audioPlayerService.pause();
      window.setTimeout(() => {
        audioPlayerService.setSleepFadeFactor(1);
      }, 80);
      useAurixStore.getState().pushToast('Sleep timer paused after current song');
      return;
    }
    nextTrack();
  }, [emitHistorySignal, nextTrack]);

  const prevTrack = useCallback(() => {
    const snap = audioPlayerService.getSnapshot();
    if (snap.currentTime > 3) {
      audioPlayerService.seek(0);
      return;
    }
    const q = queueRef.current.filter((t) => isResolvableCatalogTrack(t));
    if (q.length === 0) return;
    const prevIdx = indexRef.current > 0 ? indexRef.current - 1 : q.length - 1;
    playQueueIndex(prevIdx, { resetSkipCounter: true });
  }, [playQueueIndex]);

  const handlePlaybackError = useCallback(
    (failedTrack: Track, errorCode?: number) => {
      clearPlaybackLoadWatchdog({ dismissToast: true });
      const errInfo = classifyYouTubeIframeError(errorCode);
      const songKey = normalizeSongCacheKey(failedTrack.title, failedTrack.artistName);
      let pool = fallbackPoolRef.current.get(songKey);
      if (!pool) {
        pool = {
          candidates: [],
          triedVideoIds: new Set<string>(),
          serverRetried: false,
          pendingCacheConfirmId: null,
        };
        fallbackPoolRef.current.set(songKey, pool);
      }

      if (failedTrack.youtubeVideoId) {
        pool.triedVideoIds.add(failedTrack.youtubeVideoId);
      }

      const skipOrNotify = (opts?: {
        quotaLimited?: boolean;
        reason?: 'ok' | 'quota_exceeded' | 'no_embeddable' | 'error';
        notice?: string | null;
        youtubeUrl?: string;
      }) => {
        pushPlaybackUnavailableToast(failedTrack, {
          quotaLimited: opts?.quotaLimited,
          reason: opts?.reason ?? 'no_embeddable',
          notice: opts?.notice,
          youtubeUrl:
            opts?.youtubeUrl ||
            buildYouTubeFallbackUrl({
              title: failedTrack.title,
              artistName: failedTrack.artistName,
              youtubeVideoId: failedTrack.youtubeVideoId,
            }),
        });

        const skipDecision = decidePlaybackErrorRecovery({
          triedVideoIds: pool!.triedVideoIds,
          localCandidates: [],
          serverRetried: true,
          queueLength: queueRef.current.length,
          currentIndex: indexRef.current,
          repeatMode: repeatRef.current,
          shuffle: shuffleRef.current,
          consecutiveAutoSkips: consecutiveAutoSkipsRef.current,
        });

        if (skipDecision.action === 'skip_next_song') {
          consecutiveAutoSkipsRef.current += 1;
          playQueueIndex(skipDecision.nextIndex);
        }
      };

      const decision = decidePlaybackErrorRecovery({
        triedVideoIds: pool.triedVideoIds,
        localCandidates: pool.candidates,
        serverRetried: pool.serverRetried,
        queueLength: queueRef.current.length,
        currentIndex: indexRef.current,
        repeatMode: repeatRef.current,
        shuffle: shuffleRef.current,
        consecutiveAutoSkips: consecutiveAutoSkipsRef.current,
      });

      if (errInfo.shouldAutoRecover && decision.action === 'try_local_candidate') {
        const nextLocal = decision.candidate;
        pool.pendingCacheConfirmId = nextLocal.youtubeVideoId ?? null;
        useAurixStore.getState().mergeCatalogTracks([nextLocal]);
        setQueue((prev) => prev.map((item) => (item.id === failedTrack.id ? nextLocal : item)));
        startPlaybackLoadWatchdog(nextLocal);
        startSessionForTrack(nextLocal);
        void audioPlayerService.loadAndPlay(nextLocal, 0);
        return;
      }

      if (errInfo.shouldAutoRecover && decision.action === 'fetch_alternative') {
        pool.serverRetried = true;
        const excludeVideoIds = Array.from(pool.triedVideoIds);
        const { attemptId, signal } = startPlaybackLoadWatchdog(failedTrack);
        void aurixApi
          .resolveTrackPlayback(failedTrack, { excludeVideoIds, signal })
          .then((res) => {
            if (signal.aborted || loadAttemptIdRef.current !== attemptId) return;

            const nextCandidate =
              res.track &&
              isPlayableYouTubeTrack(res.track) &&
              (!res.track.youtubeVideoId || !pool!.triedVideoIds.has(res.track.youtubeVideoId))
                ? res.track
                : (res.candidates ?? []).find(
                    (c) =>
                      isPlayableYouTubeTrack(c) &&
                      c.youtubeVideoId &&
                      !pool!.triedVideoIds.has(c.youtubeVideoId)
                  ) ?? null;

            if (nextCandidate) {
              if (Array.isArray(res.candidates) && res.candidates.length > 0) {
                pool!.candidates = res.candidates.slice(0, 3);
              }
              pool!.pendingCacheConfirmId = nextCandidate.youtubeVideoId ?? null;
              useAurixStore.getState().mergeCatalogTracks([nextCandidate]);
              setQueue((prev) =>
                prev.map((item) => (item.id === failedTrack.id ? nextCandidate : item))
              );
              startSessionForTrack(nextCandidate);
              void audioPlayerService.loadAndPlay(nextCandidate, 0);
              return;
            }

            clearPlaybackLoadWatchdog({ dismissToast: true });
            skipOrNotify({
              quotaLimited: res.quotaLimited,
              reason: res.reason ?? 'no_embeddable',
              notice: res.notice,
              youtubeUrl: res.youtubeUrl,
            });
          })
          .catch(() => {
            if (signal.aborted) return;
            clearPlaybackLoadWatchdog({ dismissToast: true });
            skipOrNotify({ reason: 'no_embeddable' });
          });
        return;
      }

      skipOrNotify({ reason: 'no_embeddable' });
    },
    [clearPlaybackLoadWatchdog, playQueueIndex, startPlaybackLoadWatchdog, startSessionForTrack]
  );

  useEffect(() => {
    audioPlayerService.setTransportHandlers({
      onEnded: handleTrackEnded,
      onNext: nextTrack,
      onPrev: prevTrack,
      onPlaybackError: handlePlaybackError,
    });
  }, [handleTrackEnded, nextTrack, prevTrack, handlePlaybackError]);

  const togglePlay = useCallback(() => {
    const jamSnap = jamSyncService.getSnapshot();
    if (jamSnap.room) {
      if (audioPlayerService.getSnapshot().isPlaying) {
        jamSyncService.send({ type: 'jam:pause' });
      } else {
        jamSyncService.send({ type: 'jam:play' });
      }
      return;
    }
    void audioPlayerService.togglePlay();
  }, []);

  const seek = useCallback((seconds: number) => {
    const jamSnap = jamSyncService.getSnapshot();
    if (jamSnap.room) {
      jamSyncService.send({ type: 'jam:seek', positionSeconds: seconds });
      return;
    }
    audioPlayerService.seek(seconds);
  }, []);

  const setVolume = useCallback((v: number) => {
    audioPlayerService.setVolume(v);
  }, []);

  const toggleMute = useCallback(() => {
    audioPlayerService.toggleMute();
  }, []);

  const setPlaybackRate = useCallback((rate: PlaybackSpeed) => {
    audioPlayerService.setPlaybackRate(rate);
  }, []);

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);

  const addToEnd = useCallback((track: Track) => {
    if (!isResolvableCatalogTrack(track)) {
      useAurixStore.getState().pushToast("This track can't be added to the queue.", 'error');
      return;
    }
    if (isPlayableYouTubeTrack(track)) {
      useAurixStore.getState().mergeCatalogTracks([track]);
    }
    setQueue((prev) => {
      const clean = prev.filter((t) => isResolvableCatalogTrack(t) && t.id !== track.id);
      if (clean.length === 0) {
        setCurrentIndex(0);
        return [track];
      }
      return [...clean, track].slice(0, 100);
    });
    useAurixStore.getState().pushToast(`Added "${track.title}" to end of queue`);
  }, []);

  const playNext = useCallback((track: Track) => {
    if (!isResolvableCatalogTrack(track)) {
      useAurixStore.getState().pushToast("This track can't be queued next.", 'error');
      return;
    }
    if (isPlayableYouTubeTrack(track)) {
      useAurixStore.getState().mergeCatalogTracks([track]);
    }
    setQueue((prev) => {
      const activeTrack = prev[indexRef.current] ?? null;
      const clean = prev.filter((t) => isResolvableCatalogTrack(t));
      const existingAt = clean.findIndex((t) => t.id === track.id);
      let nextCurrentIdx = activeTrack ? clean.findIndex((t) => t.id === activeTrack.id) : indexRef.current;

      if (clean.length === 0) {
        setCurrentIndex(0);
        return [track];
      }

      if (existingAt >= 0 && existingAt !== nextCurrentIdx) {
        clean.splice(existingAt, 1);
        if (existingAt < nextCurrentIdx) {
          nextCurrentIdx = Math.max(0, nextCurrentIdx - 1);
        }
      } else if (existingAt === nextCurrentIdx) {
        return clean;
      }

      const insertAt = nextCurrentIdx >= 0 ? Math.min(clean.length, nextCurrentIdx + 1) : 0;
      clean.splice(insertAt, 0, track);
      setCurrentIndex(nextCurrentIdx >= 0 ? nextCurrentIdx : 0);
      return clean.slice(0, 100);
    });
    useAurixStore.getState().pushToast(`Playing next: ${track.title}`);
  }, []);

  const addToQueue = useCallback((track: Track) => {
    addToEnd(track);
  }, [addToEnd]);

  const removeFromQueue = useCallback((idx: number) => {
    setQueue((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setCurrentIndex((curr) => {
        if (next.length === 0) return -1;
        if (idx < curr) return curr - 1;
        if (idx === curr) return Math.min(curr, next.length - 1);
        return curr;
      });
      return next;
    });
  }, []);

  const reorderQueue = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => reorderList(prev, fromIndex, toIndex));
    setCurrentIndex((curr) => {
      if (curr === fromIndex) return toIndex;
      if (fromIndex < curr && toIndex >= curr) return curr - 1;
      if (fromIndex > curr && toIndex <= curr) return curr + 1;
      return curr;
    });
  }, []);

  const applyQueueOrder = useCallback((nextQueue: Track[], nextCurrentIndex?: number) => {
    const clean = nextQueue.filter((t) => isResolvableCatalogTrack(t)).slice(0, 100);
    setQueue(clean);
    setCurrentIndex((prevIdx) => {
      if (clean.length === 0) return -1;
      if (typeof nextCurrentIndex === 'number') {
        return Math.max(0, Math.min(nextCurrentIndex, clean.length - 1));
      }
      const curTrack = queueRef.current[prevIdx];
      if (curTrack) {
        const found = clean.findIndex((t) => t.id === curTrack.id);
        if (found >= 0) return found;
      }
      return Math.max(0, Math.min(prevIdx, clean.length - 1));
    });
  }, []);

  const clearQueue = useCallback(() => {
    setQueue([]);
    setCurrentIndex(-1);
    useAurixStore.getState().pushToast('Queue cleared');
  }, []);

  const clearLastPlayed = useCallback(() => {
    setLastPlayedTrack(null);
    setQueue([]);
    setCurrentIndex(-1);
    try {
      localStorage.removeItem(LAST_PLAYED_STORAGE_KEY);
      localStorage.removeItem(QUEUE_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const value = useMemo<PlayerContextValue>(
    () => ({
      ...engine,
      queue,
      currentIndex,
      lastPlayedTrack,
      resolvingTrackId,
      playbackLoadStage,
      retryCurrentTrack,
      shuffle,
      repeatMode,
      lyrics,
      lyricsLoading,
      lyricsUnavailableMessage,
      isNowPlayingOpen,
      isQueueOpen,
      sleepTimerMode,
      sleepTimerRemainingSeconds,
      isSleepTimerOpen,
      openSleepTimer: () => setIsSleepTimerOpen(true),
      closeSleepTimer: () => setIsSleepTimerOpen(false),
      setSleepTimer,
      openNowPlaying: () => setIsNowPlayingOpen(true),
      closeNowPlaying: () => setIsNowPlayingOpen(false),
      toggleQueueDrawer: () => setIsQueueOpen((o) => !o),
      playTrack,
      togglePlay,
      nextTrack,
      prevTrack,
      seek,
      setVolume,
      toggleMute,
      setPlaybackRate,
      toggleShuffle,
      cycleRepeat,
      addToQueue,
      playNext,
      addToEnd,
      removeFromQueue,
      reorderQueue,
      applyQueueOrder,
      clearQueue,
      clearLastPlayed,
    }),
    [
      engine,
      queue,
      currentIndex,
      lastPlayedTrack,
      resolvingTrackId,
      playbackLoadStage,
      retryCurrentTrack,
      shuffle,
      repeatMode,
      lyrics,
      lyricsLoading,
      lyricsUnavailableMessage,
      isNowPlayingOpen,
      isQueueOpen,
      sleepTimerMode,
      sleepTimerRemainingSeconds,
      isSleepTimerOpen,
      setSleepTimer,
      playTrack,
      togglePlay,
      nextTrack,
      prevTrack,
      seek,
      setVolume,
      toggleMute,
      setPlaybackRate,
      toggleShuffle,
      cycleRepeat,
      addToQueue,
      playNext,
      addToEnd,
      removeFromQueue,
      reorderQueue,
      applyQueueOrder,
      clearQueue,
      clearLastPlayed,
    ]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}

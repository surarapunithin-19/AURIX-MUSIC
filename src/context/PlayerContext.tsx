import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { aurixApi } from '../services/api';
import { audioPlayerService, type AudioEngineSnapshot } from '../services/audioPlayerService';
import { jamSyncService } from '../services/jamSyncService';
import type { RepeatMode, Track, TrackLyrics } from '../types/aurix';
import { getNextQueueIndex, reorderList } from '../utils/audioSync';

const QUEUE_STORAGE_KEY = 'aurix_queue_v1';

interface PlayerContextValue extends AudioEngineSnapshot {
  queue: Track[];
  currentIndex: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  lyrics: TrackLyrics | null;
  lyricsLoading: boolean;
  lyricsUnavailableMessage: string | null;
  isNowPlayingOpen: boolean;
  isQueueOpen: boolean;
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
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  clearQueue: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [engine, setEngine] = useState<AudioEngineSnapshot>(() => audioPlayerService.getSnapshot());
  const [queue, setQueue] = useState<Track[]>(() => {
    try {
      const saved = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as Track[];
    } catch {
      // Ignore
    }
    return [];
  });
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [shuffle, setShuffle] = useState<boolean>(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [isNowPlayingOpen, setIsNowPlayingOpen] = useState<boolean>(false);
  const [isQueueOpen, setIsQueueOpen] = useState<boolean>(false);

  const [lyrics, setLyrics] = useState<TrackLyrics | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState<boolean>(false);
  const [lyricsUnavailableMessage, setLyricsUnavailableMessage] = useState<string | null>(null);

  const queueRef = useRef(queue);
  const indexRef = useRef(currentIndex);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeatMode);

  queueRef.current = queue;
  indexRef.current = currentIndex;
  shuffleRef.current = shuffle;
  repeatRef.current = repeatMode;

  useEffect(() => {
    return audioPlayerService.subscribe(setEngine);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue.slice(0, 50)));
    } catch {
      // Ignore
    }
  }, [queue]);

  // Fetch synced lyrics whenever current track changes
  useEffect(() => {
    const track = engine.currentTrack;
    if (!track) {
      setLyrics(null);
      setLyricsUnavailableMessage(null);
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
          setLyrics(res.lyrics);
          setLyricsUnavailableMessage(null);
        } else {
          setLyrics(null);
          setLyricsUnavailableMessage(
            res.message || 'Synchronized lyrics are unavailable for this track.'
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyrics(null);
          setLyricsUnavailableMessage('Synchronized lyrics are unavailable right now.');
        }
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [engine.currentTrack?.id]);

  const playTrack = useCallback((track: Track, newQueue?: Track[]) => {
    if (!track.audioUrl && !track.youtubeVideoId) return;
    const jamSnap = jamSyncService.getSnapshot();
    if (jamSnap.room) {
      jamSyncService.send({ type: 'jam:play', trackId: track.id, positionSeconds: 0 });
    }

    if (newQueue && newQueue.length > 0) {
      const idx = newQueue.findIndex((t) => t.id === track.id);
      setQueue(newQueue);
      setCurrentIndex(idx >= 0 ? idx : 0);
    } else {
      setQueue((prev) => {
        const existingIdx = prev.findIndex((t) => t.id === track.id);
        if (existingIdx >= 0) {
          setCurrentIndex(existingIdx);
          return prev;
        }
        const next = [track, ...prev];
        setCurrentIndex(0);
        return next;
      });
    }

    void audioPlayerService.loadAndPlay(track, 0);
    void aurixApi.recordPlay(track.id, 0, false).catch(() => {});
  }, []);

  const nextTrack = useCallback(() => {
    const jamSnap = jamSyncService.getSnapshot();
    if (jamSnap.room) {
      jamSyncService.send({ type: 'jam:next' });
      return;
    }

    const q = queueRef.current;
    const nextIdx = getNextQueueIndex(
      indexRef.current,
      q.length,
      repeatRef.current,
      shuffleRef.current
    );
    if (nextIdx >= 0 && q[nextIdx]) {
      const current = audioPlayerService.getSnapshot();
      if (current.currentTrack && current.currentTime < 10) {
        void aurixApi.recordPlay(current.currentTrack.id, current.currentTime, true).catch(() => {});
      }
      setCurrentIndex(nextIdx);
      void audioPlayerService.loadAndPlay(q[nextIdx], 0);
      void aurixApi.recordPlay(q[nextIdx].id, 0, false).catch(() => {});
    }
  }, []);

  const prevTrack = useCallback(() => {
    const snap = audioPlayerService.getSnapshot();
    if (snap.currentTime > 3) {
      audioPlayerService.seek(0);
      return;
    }
    const q = queueRef.current;
    if (q.length === 0) return;
    const prevIdx = indexRef.current > 0 ? indexRef.current - 1 : q.length - 1;
    setCurrentIndex(prevIdx);
    void audioPlayerService.loadAndPlay(q[prevIdx], 0);
  }, []);

  useEffect(() => {
    audioPlayerService.setTransportHandlers({
      onEnded: nextTrack,
      onNext: nextTrack,
      onPrev: prevTrack,
    });
  }, [nextTrack, prevTrack]);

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

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'));
  }, []);

  const addToQueue = useCallback((track: Track) => {
    if (!track.audioUrl && !track.youtubeVideoId) return;
    setQueue((prev) => [...prev, track]);
  }, []);

  const removeFromQueue = useCallback((idx: number) => {
    setQueue((prev) => prev.filter((_, i) => i !== idx));
    setCurrentIndex((curr) => (idx < curr ? curr - 1 : curr));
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

  const clearQueue = useCallback(() => {
    setQueue((prev) => (indexRef.current >= 0 && prev[indexRef.current] ? [prev[indexRef.current]] : []));
    setCurrentIndex((prev) => (prev >= 0 ? 0 : -1));
  }, []);

  const value = useMemo<PlayerContextValue>(
    () => ({
      ...engine,
      queue,
      currentIndex,
      shuffle,
      repeatMode,
      lyrics,
      lyricsLoading,
      lyricsUnavailableMessage,
      isNowPlayingOpen,
      isQueueOpen,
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
      toggleShuffle,
      cycleRepeat,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      clearQueue,
    }),
    [
      engine,
      queue,
      currentIndex,
      shuffle,
      repeatMode,
      lyrics,
      lyricsLoading,
      lyricsUnavailableMessage,
      isNowPlayingOpen,
      isQueueOpen,
      playTrack,
      togglePlay,
      nextTrack,
      prevTrack,
      seek,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      clearQueue,
    ]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}

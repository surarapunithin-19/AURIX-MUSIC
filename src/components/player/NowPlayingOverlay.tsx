import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ExternalLink,
  Gauge,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  MoreVertical,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { LyricsDisplayMode, PlaybackSpeed, TransliteratedLyricLine } from '../../types/aurix';
import { formatDuration, getActiveLyricIndex } from '../../utils/audioSync';
import { formatSleepCountdown } from '../../utils/playerHelpers';
import { buildYouTubeWatchUrl } from '../../utils/wakeLock';
import { Artwork } from '../common/Artwork';
import { AdaptiveGlowBackdrop } from './AdaptiveGlowBackdrop';
import { LiquidVolumeSlider } from './LiquidVolumeSlider';

export const NowPlayingOverlay: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    queue,
    currentIndex,
    lyrics,
    lyricsLoading,
    lyricsUnavailableMessage,
    error,
    isNowPlayingOpen,
    closeNowPlaying,
    togglePlay,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    playTrack,
    removeFromQueue,
    reorderQueue,
    sleepTimerMode,
    sleepTimerRemainingSeconds,
    openSleepTimer,
    playbackRate,
    availablePlaybackRates,
    setPlaybackRate,
  } = usePlayer();
  const {
    favourites,
    toggleFavourite,
    follows,
    toggleFollowArtist,
    openArtist,
    playlists,
    updatePlaylist,
    pushToast,
    recordListeningEvent,
    openSongMenu,
    openShareSong,
    user,
    guestId,
  } = useAurixStore();

  const [rightTab, setRightTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [autoScrollLyrics, setAutoScrollLyrics] = useState(true);
  const [lyricsMode, setLyricsMode] = useState<LyricsDisplayMode>('original');
  const [translitLoading, setTranslitLoading] = useState(false);
  const [translitNotice, setTranslitNotice] = useState<string | null>(null);
  const [translitCache, setTranslitCache] = useState<Record<string, TransliteratedLyricLine[]>>({});
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [showSpeedPicker, setShowSpeedPicker] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const hasTrack = Boolean(currentTrack);
  const backdrop = useAdaptiveArtworkColor(currentTrack);
  const activeLyricIdx = lyrics && lyrics.isSynced ? getActiveLyricIndex(lyrics.lines, currentTime) : -1;

  // Keep the off-screen overlay inert to keyboard/screen-reader focus when closed.
  useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    if (isNowPlayingOpen) {
      el.removeAttribute('inert');
    } else {
      el.setAttribute('inert', '');
    }
  }, [isNowPlayingOpen, hasTrack]);

  useEffect(() => {
    if (!isNowPlayingOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeNowPlaying();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isNowPlayingOpen, closeNowPlaying]);

  useEffect(() => {
    const container = lyricsContainerRef.current;
    const lineEl = activeLineRef.current;
    if (isNowPlayingOpen && autoScrollLyrics && lyrics?.isSynced && container && lineEl) {
      const targetTop = lineEl.offsetTop - container.clientHeight / 2 + lineEl.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, [activeLyricIdx, autoScrollLyrics, isNowPlayingOpen, lyrics?.isSynced]);

  useEffect(() => {
    setTranslitNotice(null);
  }, [currentTrack?.id]);

  useEffect(() => {
    if (
      !isNowPlayingOpen ||
      !currentTrack ||
      lyricsMode === 'original' ||
      !lyrics ||
      lyrics.lines.length === 0
    ) {
      return;
    }
    if (translitCache[currentTrack.id]) return;

    let cancelled = false;
    setTranslitLoading(true);
    setTranslitNotice(null);
    aurixApi
      .transliterateLyrics(currentTrack.id, {
        title: currentTrack.title,
        artist: currentTrack.artistName,
        lines: lyrics.lines,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.available && res.lines && res.lines.length > 0) {
          setTranslitCache((prev) => ({ ...prev, [currentTrack.id]: res.lines! }));
        }
        if (res.message) {
          setTranslitNotice(res.message);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTranslitNotice('English letters are temporarily unavailable for this track.');
        }
      })
      .finally(() => {
        if (!cancelled) setTranslitLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isNowPlayingOpen, currentTrack, lyricsMode, lyrics, translitCache]);

  if (!currentTrack) return null;

  const isLiked = favourites.includes(currentTrack.id);
  const isFollowingArtist = follows.includes(currentTrack.artistId);
  const youtubeWatchUrl = buildYouTubeWatchUrl(currentTrack.youtubeVideoId, currentTime);
  const activeTranslitLines = translitCache[currentTrack.id] ?? null;

  const handleOpenArtistPage = () => {
    const slug =
      currentTrack.artistName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || currentTrack.artistId;
    openArtist(currentTrack.artistId, {
      id: currentTrack.artistId,
      name: currentTrack.artistName,
      slug,
      avatarUrl: currentTrack.coverUrl,
      bio: `${currentTrack.artistName} on AURIX.`,
      verified: true,
      region: currentTrack.region || 'Global',
      genres: currentTrack.genre ? [currentTrack.genre] : ['Music'],
      followerCount: 0,
      monthlyListeners: 0,
    });
    closeNowPlaying();
  };

  const handleShare = () => {
    openShareSong(currentTrack);
  };

  return (
    <motion.div
      ref={overlayRef}
      role="dialog"
      aria-modal={isNowPlayingOpen}
      aria-hidden={!isNowPlayingOpen}
      aria-label="Now Playing"
      data-testid="now-playing-overlay"
      data-open={isNowPlayingOpen ? 'true' : 'false'}
      initial={false}
      animate={{
        y: isNowPlayingOpen ? '0%' : '105%',
        opacity: isNowPlayingOpen ? 1 : 0.92,
      }}
      transition={{ type: 'spring', stiffness: 360, damping: 36, mass: 0.9 }}
      className={`fixed inset-0 z-50 bg-black overflow-y-auto ${
        isNowPlayingOpen ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      {/* Adaptive dominant color gradient + 72px CSS blurred album art crossfade */}
      <AdaptiveGlowBackdrop backdrop={backdrop} blurPx={72} blurOpacity={0.3} variant="fullscreen" />

      <div className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 py-4 sm:py-6 min-h-screen flex flex-col">
        {/* Swipe-down gesture handle + top bar (only handle region drags so lyrics/queue scroll cleanly) */}
        <motion.div
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.45 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 70 || info.velocity.y > 420) {
              closeNowPlaying();
            }
          }}
          className="touch-none"
        >
          <div className="sm:hidden w-10 h-1 rounded-full bg-white/30 mx-auto mb-3" />

          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={closeNowPlaying}
              aria-label="Close full-screen player"
              className="glass-tap flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-full liquid-glass-pill text-sm text-[#F5F5F5] hover:bg-white/20"
            >
              <ChevronDown className="w-4 h-4" />
              <span>Now Playing</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openSleepTimer}
                aria-label="Sleep timer"
                data-testid="overlay-sleep-timer-button"
                className={`glass-tap flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-full text-xs font-medium ${
                  sleepTimerMode !== 'off'
                    ? 'bg-[#F5F5F5] text-[#080808]'
                    : 'liquid-glass-pill text-[#E5E5E5] hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                {sleepTimerMode !== 'off' && (
                  <span className="font-mono-tabular">
                    {sleepTimerRemainingSeconds !== null
                      ? formatSleepCountdown(sleepTimerRemainingSeconds)
                      : 'End'}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-1 p-1 rounded-full liquid-glass-floating">
                <button
                  type="button"
                  onClick={() => setRightTab('lyrics')}
                  className={`flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    rightTab === 'lyrics'
                      ? 'bg-[#F5F5F5] text-[#080808]'
                      : 'text-[#B5B5B5] hover:text-[#F5F5F5]'
                  }`}
                >
                  <Mic2 className="w-3.5 h-3.5" />
                  <span>Lyrics</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('queue')}
                  className={`flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    rightTab === 'queue'
                      ? 'bg-[#F5F5F5] text-[#080808]'
                      : 'text-[#B5B5B5] hover:text-[#F5F5F5]'
                  }`}
                >
                  <ListMusic className="w-3.5 h-3.5" />
                  <span>Queue ({queue.length})</span>
                </button>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Main 2-Column Content */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center py-6">
          {/* Left: Square Album Artwork & Audio-First Controls */}
          <div className="lg:col-span-6 flex flex-col items-center lg:items-start">
            <motion.div
              data-testid="now-playing-artwork-stage"
              aria-label={`${currentTrack.title} album artwork`}
              animate={{ scale: isPlaying && isNowPlayingOpen ? 1.015 : 1 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-[360px] min-w-[240px] min-h-[240px] aspect-square rounded-3xl overflow-hidden border border-white/15 shadow-2xl bg-black"
            >
              <motion.div
                layoutId={isNowPlayingOpen ? 'aurix-mobile-np-art' : undefined}
                transition={{ type: 'spring', stiffness: 380, damping: 34 }}
                className="w-full h-full"
              >
                <Artwork
                  src={currentTrack.coverUrl}
                  alt={`${currentTrack.title} cover art`}
                  className="w-full h-full"
                  rounded="2xl"
                />
              </motion.div>
            </motion.div>

            <div className="mt-6 w-full max-w-[360px]">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-2xl font-semibold text-[#F5F5F5] truncate">
                    {currentTrack.title}
                  </h2>
                  <div className="mt-1 flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleOpenArtistPage}
                      data-testid="now-playing-artist-link"
                      className="text-sm text-[#D4D4DC] hover:text-white hover:underline truncate max-w-full text-left"
                    >
                      {currentTrack.artistName}
                      {currentTrack.albumTitle ? ` · ${currentTrack.albumTitle}` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void toggleFollowArtist(currentTrack.artistId, {
                          artistName: currentTrack.artistName,
                          avatarUrl: currentTrack.coverUrl,
                          region: currentTrack.region,
                          genres: currentTrack.genre ? [currentTrack.genre] : [],
                        })
                      }
                      data-testid="now-playing-follow-btn"
                      aria-label={isFollowingArtist ? `Unfollow ${currentTrack.artistName}` : `Follow ${currentTrack.artistName}`}
                      className={`glass-tap inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors shrink-0 ${
                        isFollowingArtist
                          ? 'bg-white/15 border-white/30 text-white'
                          : 'bg-white/[0.06] border-white/15 text-[#C8C8D2] hover:text-white'
                      }`}
                    >
                      {isFollowingArtist ? (
                        <UserCheck className="w-3 h-3 text-[#FFB347]" />
                      ) : (
                        <UserPlus className="w-3 h-3" />
                      )}
                      <span>{isFollowingArtist ? 'Following' : 'Follow'}</span>
                    </button>
                  </div>
                  {error && (
                    <p role="alert" className="text-xs text-red-300 mt-1.5">
                      {error}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleFavourite(currentTrack.id, currentTrack)}
                    aria-label={isLiked ? 'Remove from favourites' : 'Add to favourites'}
                    className="glass-tap w-11 h-11 flex items-center justify-center rounded-full text-[#C0C0C0] hover:text-[#F5F5F5] hover:bg-white/10"
                  >
                    <motion.span
                      key={isLiked ? 'liked' : 'unliked'}
                      initial={false}
                      animate={{ scale: isLiked ? [1, 1.32, 1] : 1 }}
                      transition={{ duration: 0.25 }}
                    >
                      <Heart className={`w-5 h-5 ${isLiked ? 'fill-[#F5F5F5] text-[#F5F5F5]' : ''}`} />
                    </motion.span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShare}
                    aria-label="Share song"
                    data-testid="now-playing-share-button"
                    className="glass-tap w-11 h-11 flex items-center justify-center rounded-full text-[#ffb347] hover:bg-white/10"
                  >
                    <Share2 className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openSongMenu(currentTrack)}
                    aria-label={`More options for ${currentTrack.title}`}
                    data-testid="now-playing-options-button"
                    className="glass-tap w-11 h-11 flex items-center justify-center rounded-full text-[#E5E5E5] hover:text-white hover:bg-white/10"
                  >
                    <MoreVertical className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Progress */}
              <div className="mt-5">
                <input
                  type="range"
                  aria-label="Seek track position"
                  min={0}
                  max={duration || 1}
                  step={0.1}
                  value={Math.min(currentTime, duration || 1)}
                  onChange={(e) => seek(Number(e.target.value))}
                  style={
                    {
                      '--range-pct': `${duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0}%`,
                    } as React.CSSProperties
                  }
                  className="aurix-range w-full"
                />
                <div className="mt-1.5 flex justify-between text-xs font-mono-tabular text-[#C0C0C0]">
                  <span>{formatDuration(currentTime)}</span>
                  <span>{formatDuration(duration)}</span>
                </div>
              </div>

              {/* Transport Controls */}
              <div className="mt-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label="Toggle shuffle"
                  className={`glass-tap w-11 h-11 flex items-center justify-center rounded-full ${
                    shuffle ? 'text-[#F5F5F5] liquid-glass-pill' : 'text-[#888888] hover:text-[#F5F5F5]'
                  }`}
                >
                  <Shuffle className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={prevTrack}
                  aria-label="Previous track"
                  className="glass-tap w-11 h-11 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10"
                >
                  <SkipBack className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="glass-tap w-14 h-14 flex items-center justify-center rounded-full bg-[#F5F5F5] text-[#080808] hover:bg-white shadow-[0_10px_28px_-6px_rgba(255,255,255,0.45)]"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {isPlaying ? (
                      <motion.span
                        key="pause"
                        initial={{ scale: 0.78, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.78, opacity: 0 }}
                        transition={{ duration: 0.14 }}
                      >
                        <Pause className="w-6 h-6 fill-[#080808]" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="play"
                        initial={{ scale: 0.78, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.78, opacity: 0 }}
                        transition={{ duration: 0.14 }}
                      >
                        <Play className="w-6 h-6 fill-[#080808] ml-0.5" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
                <button
                  type="button"
                  onClick={nextTrack}
                  aria-label="Next track"
                  className="glass-tap w-11 h-11 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10"
                >
                  <SkipForward className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={cycleRepeat}
                  aria-label={`Repeat: ${repeatMode}`}
                  className={`glass-tap w-11 h-11 flex items-center justify-center rounded-full ${
                    repeatMode !== 'off'
                      ? 'text-[#F5F5F5] liquid-glass-pill'
                      : 'text-[#888888] hover:text-[#F5F5F5]'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="w-4 h-4" />
                  ) : (
                    <Repeat className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* Liquid Glass Volume, Playback Speed & Playlist Add */}
              <div className="mt-5 flex items-center gap-2">
                <LiquidVolumeSlider
                  volume={volume}
                  isMuted={isMuted}
                  onChange={setVolume}
                  onToggleMute={toggleMute}
                  size="md"
                  className="flex-1 min-w-0"
                />
                <button
                  type="button"
                  onClick={() => setShowSpeedPicker((s) => !s)}
                  aria-label="Playback speed"
                  data-testid="playback-speed-btn"
                  className={`glass-tap min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-mono-tabular whitespace-nowrap shrink-0 transition-colors ${
                    playbackRate !== 1
                      ? 'bg-[#FFB347]/20 border border-[#FFB347]/45 text-[#FFB347] font-semibold'
                      : 'liquid-glass-pill text-[#E5E5E5] hover:text-white'
                  }`}
                >
                  <Gauge className="w-3.5 h-3.5" />
                  <span data-testid="playback-speed-badge">{playbackRate}x</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPlaylistPicker((p) => !p)}
                  className="glass-tap min-h-[44px] px-3.5 py-2 rounded-full liquid-glass-pill text-xs text-[#E5E5E5] hover:text-white whitespace-nowrap shrink-0"
                >
                  Add to Playlist
                </button>
              </div>

              <AnimatePresence>
                {showSpeedPicker && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    data-testid="playback-speed-menu"
                    className="mt-3 p-2.5 rounded-2xl liquid-glass-elevated flex items-center justify-between gap-2"
                  >
                    <span className="text-[11px] font-medium text-[#B8B8C4] pl-1">Speed</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(availablePlaybackRates as PlaybackSpeed[]).map((rate) => {
                        const active = playbackRate === rate;
                        return (
                          <button
                            key={rate}
                            type="button"
                            data-testid={`speed-option-${rate}`}
                            onClick={() => {
                              setPlaybackRate(rate);
                              setShowSpeedPicker(false);
                            }}
                            className={`min-h-[36px] px-3 rounded-full text-xs font-mono-tabular font-semibold transition-colors ${
                              active
                                ? 'bg-[#F5F5F7] text-[#08080A]'
                                : 'bg-white/[0.08] text-[#E5E5EC] hover:bg-white/[0.16]'
                            }`}
                          >
                            {rate}x
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Open in YouTube (uses safe anchor tag, never window.open) */}
              {youtubeWatchUrl && (
                <div className="mt-4 flex flex-col items-start gap-1.5">
                  <a
                    href={youtubeWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-in-youtube-link"
                    className="glass-tap min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-full liquid-glass-pill text-xs font-medium text-[#F5F5F7] hover:bg-white/[0.18] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#FFB347]" />
                    <span>Open in YouTube</span>
                  </a>
                  <p className="text-[11px] text-white/55 pl-1">
                    Use YouTube Premium for background play.
                  </p>
                </div>
              )}

              <AnimatePresence>
                {showPlaylistPicker && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    className="mt-3 p-3.5 rounded-2xl liquid-glass-elevated space-y-1.5"
                  >
                    <p className="text-xs text-[#B5B5B5] mb-1">Choose a playlist</p>
                    {playlists.length === 0 ? (
                      <p className="text-xs text-[#8A8A8A]">Create a playlist first in Playlists.</p>
                    ) : (
                      playlists.slice(0, 5).map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={async () => {
                            try {
                              const nextIds = pl.trackIds.includes(currentTrack.id)
                                ? pl.trackIds
                                : [...pl.trackIds, currentTrack.id];
                              await updatePlaylist(pl.id, { trackIds: nextIds });
                              recordListeningEvent({
                                id: `hist-${Date.now()}`,
                                userId: user?.id || guestId,
                                trackId: currentTrack.id,
                                progressSeconds: currentTrack.durationSeconds,
                                durationSeconds: currentTrack.durationSeconds,
                                eventType: 'playlist_add',
                                qualified: true,
                                skipped: false,
                                playedAt: new Date().toISOString(),
                                trackSnapshot: currentTrack,
                              });
                              void aurixApi
                                .recordPlay(currentTrack.id, currentTrack.durationSeconds, false, {
                                  durationSeconds: currentTrack.durationSeconds,
                                  eventType: 'playlist_add',
                                  trackSnapshot: currentTrack,
                                })
                                .catch(() => {});
                              pushToast(`Added to "${pl.title}"`);
                              setShowPlaylistPicker(false);
                            } catch (err) {
                              pushToast(
                                err instanceof Error ? err.message : 'Sign in to edit playlists',
                                'error'
                              );
                            }
                          }}
                          className="w-full min-h-[40px] text-left px-3 py-1.5 rounded-xl text-xs text-[#F5F5F5] hover:bg-white/10"
                        >
                          {pl.title}
                        </button>
                      ))
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Right: Synchronized Lyrics or Reorderable Queue */}
          <div className="lg:col-span-6 relative overflow-hidden liquid-glass-floating rounded-[32px] p-6 h-[460px] lg:h-[540px] flex flex-col">
            <AdaptiveGlowBackdrop backdrop={backdrop} blurPx={64} blurOpacity={0.24} variant="panel" />
            <div className="relative z-10 flex flex-col flex-1 min-h-0">
              {rightTab === 'lyrics' ? (
                <>
                  <div className="space-y-3 pb-4 border-b border-white/10">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#F5F5F5]">
                          {lyrics
                            ? lyrics.isSynced
                              ? 'Synced Lyrics'
                              : 'Lyrics (Unsynced)'
                            : 'Lyrics'}
                        </h3>
                        <p className="text-xs text-[#C0C0C0]">
                          {lyrics ? lyrics.provider : 'LRCLIB synchronized lyrics'}
                        </p>
                      </div>
                      {lyrics?.isSynced && (
                        <button
                          type="button"
                          onClick={() => setAutoScrollLyrics((s) => !s)}
                          className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                            autoScrollLyrics
                              ? 'border-white/25 text-[#F5F5F5] bg-white/10'
                              : 'border-white/15 text-[#B5B5B5]'
                          }`}
                        >
                          Auto-scroll {autoScrollLyrics ? 'On' : 'Off'}
                        </button>
                      )}
                    </div>

                    {/* 3-way lyrics transliteration toggle: Original / English letters / Both */}
                    <div
                      role="tablist"
                      aria-label="Lyrics script display mode"
                      data-testid="lyrics-script-toggle"
                      className="grid grid-cols-3 gap-1 p-1 rounded-full bg-white/[0.08] border border-white/15"
                    >
                      {(
                        [
                          { id: 'original', label: 'Original' },
                          { id: 'latin', label: 'English letters' },
                          { id: 'both', label: 'Both' },
                        ] as const
                      ).map((opt) => {
                        const active = lyricsMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setLyricsMode(opt.id)}
                            className={`min-h-[34px] px-2 rounded-full text-[11px] sm:text-xs font-medium transition-all ${
                              active
                                ? 'bg-white text-[#08080A] shadow-sm'
                                : 'text-white/75 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    {translitLoading && lyricsMode !== 'original' && (
                      <div className="flex items-center gap-2 text-xs text-white/75">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Converting lyrics to English letters…</span>
                      </div>
                    )}
                    {translitNotice && lyricsMode !== 'original' && !translitLoading && (
                      <p className="text-xs text-[#FFB347]/90 bg-white/[0.06] border border-white/12 rounded-xl px-3 py-2">
                        {translitNotice}
                      </p>
                    )}
                  </div>

                  <div
                    ref={lyricsContainerRef}
                    className="relative flex-1 overflow-y-auto py-6 space-y-5 pr-2"
                    onWheel={() => setAutoScrollLyrics(false)}
                  >
                    {lyricsLoading ? (
                      <div className="space-y-4">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <div key={n} className="h-6 w-3/4 rounded-lg aurix-skeleton" />
                        ))}
                      </div>
                    ) : lyrics && lyrics.lines.length > 0 ? (
                      lyrics.isSynced ? (
                        lyrics.lines.map((line, i) => {
                          const isCurrent = i === activeLyricIdx;
                          const isPast = activeLyricIdx >= 0 && i < activeLyricIdx;
                          const romanized = activeTranslitLines?.[i]?.latin || line.text;
                          const showDifferentBoth =
                            lyricsMode === 'both' &&
                            romanized.trim().toLowerCase() !== line.text.trim().toLowerCase();
                          return (
                            <button
                              key={`${line.timeSeconds}-${i}`}
                              ref={isCurrent ? activeLineRef : null}
                              type="button"
                              onClick={() => seek(line.timeSeconds)}
                              className={`block w-full text-left transition-all duration-300 ${
                                isCurrent
                                  ? 'text-xl sm:text-2xl font-semibold text-white'
                                  : isPast
                                    ? 'text-base sm:text-lg text-white/45 hover:text-white/80'
                                    : 'text-base sm:text-lg text-white/60 hover:text-white/95'
                              }`}
                            >
                              {lyricsMode === 'latin' ? (
                                <span>{romanized}</span>
                              ) : lyricsMode === 'both' ? (
                                <span className="block space-y-1">
                                  <span className="block">{line.text}</span>
                                  {showDifferentBoth && (
                                    <span
                                      className={`block font-normal ${
                                        isCurrent
                                          ? 'text-base sm:text-lg text-[#FFB347]'
                                          : 'text-sm text-[#FFB347]/70'
                                      }`}
                                    >
                                      {romanized}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span>{line.text}</span>
                              )}
                            </button>
                          );
                        })
                      ) : (
                        <div className="space-y-3.5">
                          {lyrics.lines.map((line, i) => {
                            const romanized = activeTranslitLines?.[i]?.latin || line.text;
                            const showDifferentBoth =
                              lyricsMode === 'both' &&
                              romanized.trim().toLowerCase() !== line.text.trim().toLowerCase();
                            return (
                              <div
                                key={`${line.timeSeconds}-${i}`}
                                className="text-base sm:text-lg text-white/85 leading-relaxed"
                              >
                                {lyricsMode === 'latin' ? (
                                  <p>{romanized}</p>
                                ) : lyricsMode === 'both' ? (
                                  <>
                                    <p>{line.text}</p>
                                    {showDifferentBoth && (
                                      <p className="text-sm sm:text-base text-[#FFB347]/90 mt-0.5">
                                        {romanized}
                                      </p>
                                    )}
                                  </>
                                ) : (
                                  <p>{line.text}</p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center px-6">
                        <Mic2 className="w-8 h-8 text-[#A8A8A8] mb-3" />
                        <p className="text-sm font-medium text-[#F5F5F5]">No lyrics found</p>
                        <p className="text-xs text-[#C0C0C0] mt-1 max-w-xs">
                          {lyricsUnavailableMessage || 'No lyrics found for this track.'}
                        </p>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between pb-4 border-b border-white/10">
                    <div>
                      <h3 className="text-sm font-semibold text-[#F5F5F5]">Up Next Queue</h3>
                      <p className="text-xs text-[#B5B5B5]">{queue.length} tracks in session</p>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto py-3 space-y-1.5 pr-1">
                    {queue.map((item, idx) => (
                      <div
                        key={`${item.id}-${idx}`}
                        className={`flex items-center gap-3 p-2 rounded-xl ${
                          idx === currentIndex ? 'bg-white/12' : 'hover:bg-white/[0.06]'
                        }`}
                      >
                        <Artwork src={item.coverUrl} alt={item.title} className="w-10 h-10" rounded="lg" />
                        <button
                          type="button"
                          onClick={() => playTrack(item, queue)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="text-xs font-medium text-[#F5F5F5] truncate">{item.title}</p>
                          <p className="text-[11px] text-[#C0C0C0] truncate">{item.artistName}</p>
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => reorderQueue(idx, idx - 1)}
                            aria-label={`Move ${item.title} up`}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#C0C0C0] hover:text-white disabled:opacity-25"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === queue.length - 1}
                            onClick={() => reorderQueue(idx, idx + 1)}
                            aria-label={`Move ${item.title} down`}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#C0C0C0] hover:text-white disabled:opacity-25"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFromQueue(idx)}
                            aria-label={`Remove ${item.title} from queue`}
                            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#9E9E9E] hover:text-white"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

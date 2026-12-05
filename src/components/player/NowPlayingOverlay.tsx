import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Heart,
  ListMusic,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { audioPlayerService } from '../../services/audioPlayerService';
import { useAurixStore } from '../../store/useAurixStore';
import { formatDuration, getActiveLyricIndex } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';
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
  } = usePlayer();
  const { favourites, toggleFavourite, playlists, updatePlaylist, pushToast } = useAurixStore();

  const [rightTab, setRightTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [autoScrollLyrics, setAutoScrollLyrics] = useState(true);
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const hasTrack = Boolean(currentTrack);
  const isYouTubeTrack = Boolean(currentTrack?.source === 'youtube' && currentTrack.youtubeVideoId);
  const activeLyricIdx = lyrics ? getActiveLyricIndex(lyrics.lines, currentTime) : -1;

  // Bind the single shared YouTube IFrame host once when playback starts and keep it
  // alive across navigation and Now Playing open/close transitions.
  useEffect(() => {
    if (!hasTrack) return;
    audioPlayerService.attachYouTubeHost(ytHostRef.current);
    return () => {
      audioPlayerService.attachYouTubeHost(null);
    };
  }, [hasTrack]);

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
    if (isNowPlayingOpen && autoScrollLyrics && container && lineEl) {
      const targetTop =
        lineEl.offsetTop - container.offsetTop - container.clientHeight / 2 + lineEl.clientHeight / 2;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, [activeLyricIdx, autoScrollLyrics, isNowPlayingOpen]);

  if (!currentTrack) return null;

  const isLiked = favourites.includes(currentTrack.id);

  const handleShare = async () => {
    const shareText = `${currentTrack.title} — ${currentTrack.artistName} on AURIX`;
    try {
      await navigator.clipboard.writeText(`${shareText} (${window.location.origin})`);
      pushToast('Track link copied to clipboard');
    } catch {
      pushToast(shareText);
    }
  };

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal={isNowPlayingOpen}
      aria-hidden={!isNowPlayingOpen}
      aria-label="Now Playing"
      data-testid="now-playing-overlay"
      data-open={isNowPlayingOpen ? 'true' : 'false'}
      className={`fixed inset-0 z-50 bg-[#080808] overflow-y-auto transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        isNowPlayingOpen
          ? 'translate-y-0 pointer-events-auto'
          : 'translate-y-[105%] pointer-events-none'
      }`}
    >
      {/* Subtle monochrome artwork blur wash */}
      <div
        className="absolute inset-0 opacity-20 pointer-events-none scale-110 blur-3xl grayscale"
        style={{
          backgroundImage: `url(${currentTrack.coverUrl})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-[#080808]/88 to-[#080808] pointer-events-none" />

      <div className="relative z-10 max-w-6xl mx-auto px-5 sm:px-8 py-6 min-h-screen flex flex-col">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={closeNowPlaying}
            aria-label="Close full-screen player"
            className="flex items-center gap-2 px-4 py-2 rounded-full liquid-glass-pill text-sm text-[#F5F5F5] hover:bg-white/20 transition-colors"
          >
            <ChevronDown className="w-4 h-4" />
            <span>Now Playing</span>
          </button>

          <div className="flex items-center gap-1 p-1 rounded-full liquid-glass-floating">
            <button
              type="button"
              onClick={() => setRightTab('lyrics')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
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
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors ${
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

        {/* Main 2-Column Content */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center py-6">
          {/* Left: Large Artwork / Embedded YouTube IFrame Player & Custom Controls */}
          <div className="lg:col-span-6 flex flex-col items-center lg:items-start">
            <div
              data-testid="now-playing-artwork-stage"
              className="relative w-full max-w-[360px] min-w-[240px] min-h-[240px] aspect-square rounded-2xl overflow-hidden border border-white/10 shadow-2xl bg-black"
            >
              {/* Single shared YouTube IFrame Player container — rounded corners, >=200x200, never covered or hidden when active */}
              <div
                ref={ytHostRef}
                data-testid="youtube-player-stage"
                aria-label={isYouTubeTrack ? `YouTube player for ${currentTrack.title}` : undefined}
                className="w-full h-full"
              />
              {!isYouTubeTrack && (
                <div className="absolute inset-0">
                  <Artwork
                    src={currentTrack.coverUrl}
                    alt={`${currentTrack.title} cover art`}
                    className="w-full h-full"
                    rounded="2xl"
                  />
                </div>
              )}
            </div>

            <div className="mt-6 w-full max-w-[360px]">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-2xl font-semibold text-[#F5F5F5] truncate">
                    {currentTrack.title}
                  </h2>
                  <p className="text-sm text-[#A0A0A0] mt-0.5 truncate">
                    {currentTrack.artistName}
                    {currentTrack.albumTitle ? ` · ${currentTrack.albumTitle}` : ''}
                  </p>
                  {error && (
                    <p role="alert" className="text-xs text-red-300 mt-1.5">
                      {error}
                    </p>
                  )}
                </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void toggleFavourite(currentTrack.id)}
                      aria-label={isLiked ? 'Remove from favourites' : 'Add to favourites'}
                      className="w-10 h-10 flex items-center justify-center rounded-xl text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10"
                    >
                      <Heart className={`w-5 h-5 ${isLiked ? 'fill-[#F5F5F5] text-[#F5F5F5]' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={handleShare}
                      aria-label="Share track"
                      className="w-10 h-10 flex items-center justify-center rounded-xl text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10"
                    >
                      <Share2 className="w-5 h-5" />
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
                  <div className="mt-1.5 flex justify-between text-xs font-mono-tabular text-[#666666]">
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
                    className={`w-10 h-10 flex items-center justify-center rounded-xl ${
                      shuffle ? 'text-[#F5F5F5] bg-white/10' : 'text-[#666666] hover:text-[#F5F5F5]'
                    }`}
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={prevTrack}
                    aria-label="Previous track"
                    className="w-11 h-11 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10"
                  >
                    <SkipBack className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="w-14 h-14 flex items-center justify-center rounded-full bg-[#F5F5F5] text-[#080808] hover:bg-white transition-transform active:scale-95"
                  >
                    {isPlaying ? (
                      <Pause className="w-6 h-6 fill-[#080808]" />
                    ) : (
                      <Play className="w-6 h-6 fill-[#080808] ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={nextTrack}
                    aria-label="Next track"
                    className="w-11 h-11 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10"
                  >
                    <SkipForward className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={cycleRepeat}
                    aria-label={`Repeat: ${repeatMode}`}
                    className={`w-10 h-10 flex items-center justify-center rounded-xl ${
                      repeatMode !== 'off'
                        ? 'text-[#F5F5F5] bg-white/10'
                        : 'text-[#666666] hover:text-[#F5F5F5]'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="w-4 h-4" />
                    ) : (
                      <Repeat className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {/* Liquid Glass Volume & Playlist Add */}
                <div className="mt-5 flex items-center gap-3">
                  <LiquidVolumeSlider
                    volume={volume}
                    isMuted={isMuted}
                    onChange={setVolume}
                    onToggleMute={toggleMute}
                    size="md"
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPlaylistPicker((p) => !p)}
                    className="glass-tap px-3.5 py-2 rounded-full liquid-glass-pill text-xs text-[#E5E5E5] hover:text-white whitespace-nowrap"
                  >
                    Add to Playlist
                  </button>
                </div>

                {showPlaylistPicker && (
                  <div className="mt-3 p-3 rounded-xl bg-[#111111] border border-white/10 space-y-1.5">
                    <p className="text-xs text-[#A0A0A0] mb-1">Choose a playlist</p>
                    {playlists.length === 0 ? (
                      <p className="text-xs text-[#666666]">Create a playlist first in Playlists.</p>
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
                              pushToast(`Added to "${pl.title}"`);
                              setShowPlaylistPicker(false);
                            } catch (err) {
                              pushToast(
                                err instanceof Error ? err.message : 'Sign in to edit playlists',
                                'error'
                              );
                            }
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-[#F5F5F5] hover:bg-white/10"
                        >
                          {pl.title}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Synchronized Lyrics or Reorderable Queue */}
            <div className="lg:col-span-6 liquid-glass-floating rounded-[32px] p-6 h-[460px] lg:h-[540px] flex flex-col">
              {rightTab === 'lyrics' ? (
                <>
                  <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/10">
                    <div>
                      <h3 className="text-sm font-semibold text-[#F5F5F5]">Synchronized Lyrics</h3>
                      <p className="text-xs text-[#666666]">
                        {lyrics ? lyrics.provider : 'Verified licensing source'}
                      </p>
                    </div>
                    {lyrics && (
                      <button
                        type="button"
                        onClick={() => setAutoScrollLyrics((s) => !s)}
                        className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                          autoScrollLyrics
                            ? 'border-white/25 text-[#F5F5F5] bg-white/10'
                            : 'border-white/10 text-[#666666]'
                        }`}
                      >
                        Auto-scroll {autoScrollLyrics ? 'On' : 'Off'}
                      </button>
                    )}
                  </div>

                  <div
                    ref={lyricsContainerRef}
                    className="relative flex-1 overflow-y-auto py-6 space-y-5 pr-2"
                    onWheel={() => setAutoScrollLyrics(false)}
                  >
                    {lyricsLoading ? (
                      <p className="text-sm text-[#A0A0A0]">Loading synchronized lyrics…</p>
                    ) : lyrics && lyrics.lines.length > 0 ? (
                      lyrics.lines.map((line, i) => {
                        const isCurrent = i === activeLyricIdx;
                        const isPast = i < activeLyricIdx;
                        return (
                          <button
                            key={`${line.timeSeconds}-${i}`}
                            ref={isCurrent ? activeLineRef : null}
                            type="button"
                            onClick={() => seek(line.timeSeconds)}
                            className={`block w-full text-left transition-all duration-200 ${
                              isCurrent
                                ? 'text-xl sm:text-2xl font-semibold text-[#F5F5F5]'
                                : isPast
                                  ? 'text-base sm:text-lg text-[#666666] hover:text-[#A0A0A0]'
                                  : 'text-base sm:text-lg text-[#A0A0A0] hover:text-[#F5F5F5]'
                            }`}
                          >
                            {line.text}
                          </button>
                        );
                      })
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-center px-6">
                        <Mic2 className="w-8 h-8 text-[#666666] mb-3" />
                        <p className="text-sm font-medium text-[#F5F5F5]">Lyrics Unavailable</p>
                        <p className="text-xs text-[#A0A0A0] mt-1 max-w-xs">
                          {lyricsUnavailableMessage ||
                            'Authorized lyrics are not available for this instrumental or external recording.'}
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
                      <p className="text-xs text-[#666666]">{queue.length} tracks in session</p>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto py-3 space-y-1.5 pr-1">
                    {queue.map((item, idx) => (
                      <div
                        key={`${item.id}-${idx}`}
                        className={`flex items-center gap-3 p-2 rounded-xl ${
                          idx === currentIndex ? 'bg-white/10' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <Artwork src={item.coverUrl} alt={item.title} className="w-10 h-10" rounded="lg" />
                        <button
                          type="button"
                          onClick={() => playTrack(item, queue)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="text-xs font-medium text-[#F5F5F5] truncate">{item.title}</p>
                          <p className="text-[11px] text-[#A0A0A0] truncate">{item.artistName}</p>
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => reorderQueue(idx, idx - 1)}
                            aria-label={`Move ${item.title} up`}
                            className="w-7 h-7 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] disabled:opacity-25"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === queue.length - 1}
                            onClick={() => reorderQueue(idx, idx + 1)}
                            aria-label={`Move ${item.title} down`}
                            className="w-7 h-7 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] disabled:opacity-25"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFromQueue(idx)}
                            aria-label={`Remove ${item.title} from queue`}
                            className="w-7 h-7 flex items-center justify-center rounded-lg text-[#666666] hover:text-[#F5F5F5]"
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
    );
  };

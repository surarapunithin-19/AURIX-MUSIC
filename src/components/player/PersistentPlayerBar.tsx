import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Moon,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { useAurixStore } from '../../store/useAurixStore';
import { formatDuration } from '../../utils/audioSync';
import { formatSleepCountdown } from '../../utils/playerHelpers';
import { Artwork } from '../common/Artwork';
import { LiquidVolumeSlider } from './LiquidVolumeSlider';

export const PersistentPlayerBar: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    error,
    togglePlay,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    openNowPlaying,
    toggleQueueDrawer,
    sleepTimerMode,
    sleepTimerRemainingSeconds,
    openSleepTimer,
  } = usePlayer();
  const { favourites, toggleFavourite, setNav, isSearchInputFocused } = useAurixStore();

  const isLiked = currentTrack ? favourites.includes(currentTrack.id) : false;
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const backdrop = useAdaptiveArtworkColor(currentTrack);

  if (isSearchInputFocused) return null;

  return (
    <>
      <div
        aria-hidden="true"
        className="hidden md:block fixed bottom-0 left-[272px] lg:left-[288px] right-0 h-28 aurix-bottom-scrim pointer-events-none z-[15]"
      />
      <div
        data-testid="desktop-player-bar"
        className="hidden md:flex fixed bottom-4 left-[272px] lg:left-[288px] right-4 z-20 justify-center pointer-events-none px-2"
      >
        <div
          className="relative overflow-hidden pointer-events-auto w-full max-w-5xl h-[76px] rounded-full liquid-glass-floating px-5 flex items-center justify-between gap-5 transition-[border-color,background-color] duration-[600ms] ease-out motion-reduce:transition-none"
          style={
            backdrop
              ? {
                  borderColor: backdrop.color.tintBorder,
                  backgroundColor: `rgba(${backdrop.color.rgb[0]}, ${backdrop.color.rgb[1]}, ${backdrop.color.rgb[2]}, 0.22)`,
                }
              : undefined
          }
          role="region"
          aria-label="Audio playback bar"
        >
          {/* Left: Track Info or Empty "Pick a song" CTA */}
          <div className="relative z-10 flex items-center gap-3 min-w-0 w-[30%]">
            {currentTrack ? (
              <>
                <button
                  type="button"
                  onClick={openNowPlaying}
                  aria-label="Open Now Playing screen"
                  className={`glass-tap shrink-0 group relative rounded-2xl overflow-hidden ring-1 ring-white/15 ${
                    isPlaying ? 'aurix-artwork-playing' : ''
                  }`}
                >
                  <Artwork
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    className="w-12 h-12"
                    rounded="lg"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={openNowPlaying}
                    className="block text-sm font-medium text-[#F5F5F5] truncate max-w-full hover:underline text-left"
                  >
                    {currentTrack.title}
                  </button>
                  <p className="text-xs text-[#A8A8A8] truncate">{currentTrack.artistName}</p>
                  {error && <p className="text-[11px] text-[#F5F5F5] truncate mt-0.5">{error}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => void toggleFavourite(currentTrack.id, currentTrack)}
                  aria-label={isLiked ? 'Remove current track from favourites' : 'Add current track to favourites'}
                  className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 shrink-0"
                >
                  <motion.span
                    key={isLiked ? 'liked' : 'unliked'}
                    initial={false}
                    animate={{ scale: isLiked ? [1, 1.3, 1] : 1 }}
                    transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#F5F5F5] text-[#F5F5F5]' : ''}`} />
                  </motion.span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setNav('search')}
                className="glass-tap flex items-center gap-2.5 text-left group py-1 pr-2 rounded-full"
              >
                <span className="w-10 h-10 rounded-full liquid-glass-pill flex items-center justify-center text-[#E5E5E5] group-hover:text-white shrink-0">
                  <Music2 className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-[#F5F5F5] group-hover:underline">
                    Pick a song
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-[#9A9A9A]">
                    <Search className="w-3 h-3" />
                    <span>Search tracks to start</span>
                  </span>
                </span>
              </button>
            )}
          </div>

          {/* Center: Transport & Luminous Scrubber */}
          <div className="relative z-10 flex flex-col items-center justify-center flex-1 max-w-xl">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
                aria-pressed={shuffle}
                className={`glass-tap w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
                  shuffle
                    ? 'text-[#F5F5F5] liquid-glass-pill'
                    : 'text-[#777777] hover:text-[#F5F5F5] hover:bg-white/10'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={prevTrack}
                disabled={!currentTrack}
                aria-label="Previous track"
                className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10 transition-colors disabled:opacity-35"
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                disabled={!currentTrack}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="glass-tap w-10 h-10 flex items-center justify-center rounded-full bg-[#F5F5F5] text-[#080808] hover:bg-white hover:scale-105 transition-all disabled:opacity-35 shadow-[0_6px_20px_-6px_rgba(255,255,255,0.45)]"
              >
                <AnimatePresence mode="wait" initial={false}>
                  {isLoading ? (
                    <motion.span
                      key="loading"
                      initial={{ scale: 0.75, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.75, opacity: 0 }}
                      transition={{ duration: 0.14 }}
                    >
                      <Loader2 className="w-4 h-4 animate-spin" />
                    </motion.span>
                  ) : isPlaying ? (
                    <motion.span
                      key="pause"
                      initial={{ scale: 0.75, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.75, opacity: 0 }}
                      transition={{ duration: 0.14 }}
                    >
                      <Pause className="w-4 h-4 fill-[#080808]" />
                    </motion.span>
                  ) : (
                    <motion.span
                      key="play"
                      initial={{ scale: 0.75, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.75, opacity: 0 }}
                      transition={{ duration: 0.14 }}
                    >
                      <Play className="w-4 h-4 fill-[#080808] ml-0.5" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>

              <button
                type="button"
                onClick={nextTrack}
                disabled={!currentTrack}
                aria-label="Next track"
                className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10 transition-colors disabled:opacity-35"
              >
                <SkipForward className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`glass-tap w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
                  repeatMode !== 'off'
                    ? 'text-[#F5F5F5] liquid-glass-pill'
                    : 'text-[#777777] hover:text-[#F5F5F5] hover:bg-white/10'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-3.5 h-3.5" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="w-full flex items-center gap-2.5 mt-0.5">
              <span className="text-[11px] font-mono-tabular text-[#A8A8A8] w-9 text-right">
                {formatDuration(currentTime)}
              </span>
              <input
                type="range"
                aria-label="Playback progress"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => seek(Number(e.target.value))}
                disabled={!currentTrack}
                style={{ '--range-pct': `${progressPct}%` } as React.CSSProperties}
                className="aurix-range flex-1"
              />
              <span className="text-[11px] font-mono-tabular text-[#B0B0B0] w-9">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* Right: Sleep Timer, Lyrics, Queue, Volume, Expand */}
          <div className="relative z-10 flex items-center justify-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openSleepTimer}
              aria-label="Sleep timer"
              data-testid="desktop-sleep-timer-button"
              className={`glass-tap h-9 flex items-center justify-center gap-1.5 rounded-full transition-colors shrink-0 ${
                sleepTimerMode !== 'off'
                  ? 'px-2.5 liquid-glass-pill text-[#F5F5F5]'
                  : 'w-9 text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10'
              }`}
            >
              <Moon className="w-4 h-4 shrink-0" />
              {sleepTimerMode !== 'off' && (
                <span className="text-[11px] font-mono-tabular">
                  {sleepTimerRemainingSeconds !== null
                    ? formatSleepCountdown(sleepTimerRemainingSeconds)
                    : 'End'}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={openNowPlaying}
              disabled={!currentTrack}
              aria-label="Open synchronized lyrics"
              className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 disabled:opacity-35 shrink-0"
            >
              <Mic2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleQueueDrawer}
              aria-label="Toggle playback queue"
              className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 shrink-0"
            >
              <ListMusic className="w-4 h-4" />
            </button>

            <LiquidVolumeSlider
              volume={volume}
              isMuted={isMuted}
              onChange={setVolume}
              onToggleMute={toggleMute}
              size="sm"
              className="shrink-0"
            />

            <button
              type="button"
              onClick={openNowPlaying}
              disabled={!currentTrack}
              aria-label="Expand full-screen player"
              className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 disabled:opacity-35 shrink-0"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

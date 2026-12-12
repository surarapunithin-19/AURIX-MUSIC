import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Moon, Music2, Pause, Play, Search, SkipForward } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { useAurixStore } from '../../store/useAurixStore';
import { formatSleepCountdown } from '../../utils/playerHelpers';
import { Artwork } from '../common/Artwork';

/**
 * Floating Liquid Glass mini player capsule hovering directly above the mobile dock.
 * Never displays a demo track when nothing is playing; shows a clean "Pick a song" prompt instead.
 */
export const MobileFloatingPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    isNowPlayingOpen,
    togglePlay,
    nextTrack,
    openNowPlaying,
    sleepTimerMode,
    sleepTimerRemainingSeconds,
    openSleepTimer,
  } = usePlayer();
  const setNav = useAurixStore((s) => s.setNav);
  const isSearchInputFocused = useAurixStore((s) => s.isSearchInputFocused);
  const backdrop = useAdaptiveArtworkColor(currentTrack);

  if (isSearchInputFocused) return null;

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  if (!currentTrack) {
    return (
      <motion.div
        data-testid="mobile-mini-player"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
        className="md:hidden fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-3 right-3 z-20"
      >
        <button
          type="button"
          onClick={() => setNav('search')}
          className="glass-tap w-full liquid-glass-floating rounded-full px-3.5 py-2 flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center shrink-0 text-[#F5F5F5]">
              <Music2 className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-[#F5F5F5]">Pick a song</span>
              <span className="block text-[11px] text-[#A0A0A0] truncate">
                Search songs, artists, or playlists
              </span>
            </span>
          </span>
          <span className="w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center shrink-0 text-[#E5E5E5]">
            <Search className="w-4 h-4" />
          </span>
        </button>
      </motion.div>
    );
  }

  return (
    <motion.div
      key={currentTrack.id}
      data-testid="mobile-mini-player"
      initial={{ opacity: 0.88, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
      className="md:hidden fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-3 right-3 z-20"
    >
      <div
        className="relative liquid-glass-floating rounded-full pl-2.5 pr-1.5 py-1.5 overflow-hidden transition-[border-color] duration-[600ms] ease-out motion-reduce:transition-none"
        style={backdrop ? { borderColor: backdrop.color.tintBorder } : undefined}
      >
        {backdrop && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none transition-colors duration-[600ms] ease-out motion-reduce:transition-none"
            style={{
              backgroundColor: backdrop.color.tintBg,
            }}
          />
        )}
        <div className="relative z-10 flex items-center gap-2.5">
          <button
            type="button"
            onClick={openNowPlaying}
            aria-label="Open Now Playing"
            className="glass-tap shrink-0 w-10 h-10"
          >
            {!isNowPlayingOpen ? (
              <motion.div
                layoutId="aurix-mobile-np-art"
                transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                className={isPlaying ? 'aurix-artwork-playing' : undefined}
              >
                <Artwork
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  className="w-10 h-10 ring-1 ring-white/25"
                  rounded="full"
                />
              </motion.div>
            ) : (
              <span className="block w-10 h-10 rounded-full" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={openNowPlaying}
            className="min-w-0 flex-1 text-left py-1"
          >
            <p className="text-xs font-semibold text-[#F5F5F5] truncate">{currentTrack.title}</p>
            <p className="text-[11px] text-[#B8B8B8] truncate">{currentTrack.artistName}</p>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={openSleepTimer}
              aria-label="Sleep timer"
              data-testid="mobile-sleep-timer-button"
              className={`glass-tap min-w-[44px] h-11 px-1.5 rounded-full flex items-center justify-center gap-1 ${
                sleepTimerMode !== 'off'
                  ? 'liquid-glass-pill text-[#F5F5F5]'
                  : 'text-[#C8C8C8] hover:text-white'
              }`}
            >
              <Moon className="w-4 h-4 shrink-0" />
              {sleepTimerMode !== 'off' && sleepTimerRemainingSeconds !== null && (
                <span className="text-[10px] font-mono-tabular">
                  {formatSleepCountdown(sleepTimerRemainingSeconds)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="glass-tap w-11 h-11 rounded-full liquid-glass-pill text-[#F5F5F5] flex items-center justify-center"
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
                    <Pause className="w-4 h-4 fill-[#F5F5F5]" />
                  </motion.span>
                ) : (
                  <motion.span
                    key="play"
                    initial={{ scale: 0.75, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.75, opacity: 0 }}
                    transition={{ duration: 0.14 }}
                  >
                    <Play className="w-4 h-4 fill-[#F5F5F5] ml-0.5" />
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
            <button
              type="button"
              onClick={nextTrack}
              aria-label="Next track"
              className="glass-tap w-11 h-11 rounded-full text-[#D8D8D8] hover:text-white flex items-center justify-center"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Luminous specular progress hairline */}
        <div className="absolute bottom-0 left-5 right-5 h-[2px] bg-white/10 overflow-hidden rounded-full">
          <div className="h-full bg-white/85" style={{ width: `${progressPct}%` }} />
        </div>
      </div>
    </motion.div>
  );
};

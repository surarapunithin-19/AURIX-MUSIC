import React from 'react';
import { motion } from 'motion/react';
import { Loader2, Pause, Play, SkipForward } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAurixStore } from '../../store/useAurixStore';
import { Artwork } from '../common/Artwork';

/**
 * iPhone-inspired floating Liquid Glass mini player capsule hovering directly
 * above the floating mobile dock with 44px+ ergonomic touch targets and smooth spring entrance.
 */
export const MobileFloatingPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    playTrack,
    togglePlay,
    nextTrack,
    openNowPlaying,
  } = usePlayer();
  const tracks = useAurixStore((s) => s.tracks);

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  if (!currentTrack) {
    if (tracks.length === 0) return null;
    const featured = tracks[0];
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
        className="md:hidden fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-3 right-3 z-30"
      >
        <div className="liquid-glass-floating !bg-[#121216]/90 rounded-full pl-2.5 pr-1.5 py-1.5 flex items-center gap-3">
          <Artwork
            src={featured.coverUrl}
            alt={featured.title}
            className="w-10 h-10 ring-1 ring-white/20"
            rounded="full"
          />
          <button
            type="button"
            onClick={() => playTrack(featured, tracks)}
            className="min-w-0 flex-1 text-left py-1"
          >
            <p className="text-xs font-semibold text-[#F5F5F5] truncate">{featured.title}</p>
            <p className="text-[11px] text-[#A8A8A8] truncate">
              Tap to stream · {featured.artistName}
            </p>
          </button>
          <button
            type="button"
            onClick={() => playTrack(featured, tracks)}
            aria-label={`Play ${featured.title}`}
            className="glass-tap w-11 h-11 rounded-full bg-[#F5F5F5] text-[#080808] flex items-center justify-center shrink-0 shadow-[0_6px_18px_-6px_rgba(255,255,255,0.45)]"
          >
            <Play className="w-4 h-4 fill-[#080808] ml-0.5" />
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      key={currentTrack.id}
      initial={{ opacity: 0.88, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
      className="md:hidden fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-3 right-3 z-30"
    >
      <div className="relative liquid-glass-floating !bg-[#121216]/90 rounded-full pl-2.5 pr-1.5 py-1.5 overflow-hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={openNowPlaying}
            aria-label="Open Now Playing"
            className="glass-tap shrink-0"
          >
            <Artwork
              src={currentTrack.coverUrl}
              alt={currentTrack.title}
              className="w-10 h-10 ring-1 ring-white/25"
              rounded="full"
            />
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
              onClick={togglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="glass-tap w-11 h-11 rounded-full liquid-glass-pill text-[#F5F5F5] flex items-center justify-center"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-[#F5F5F5]" />
              ) : (
                <Play className="w-4 h-4 fill-[#F5F5F5] ml-0.5" />
              )}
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
          <div
            className="h-full bg-white/85"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
    </motion.div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Maximize2, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { useAurixStore } from '../../store/useAurixStore';
import { formatDuration } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';

/**
 * Web-based floating mini player inspired by iPhone Dynamic Island.
 * Collapses into a sleek monochrome pill and expands smoothly with spring motion.
 */
export const DynamicIslandPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    togglePlay,
    nextTrack,
    prevTrack,
    openNowPlaying,
  } = usePlayer();
  const activeNav = useAurixStore((s) => s.activeNav);
  const isSearchInputFocused = useAurixStore((s) => s.isSearchInputFocused);
  const [expanded, setExpanded] = useState(false);
  const islandRef = useRef<HTMLDivElement | null>(null);
  const backdrop = useAdaptiveArtworkColor(currentTrack);

  // Auto-collapse when navigating between pages
  useEffect(() => {
    setExpanded(false);
  }, [activeNav]);

  // Collapse on outside click or Escape key
  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (islandRef.current && !islandRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [expanded]);

  if (!currentTrack || isSearchInputFocused) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleOpenFull = () => {
    setExpanded(false);
    openNowPlaying();
  };

  return (
    <div className="hidden md:flex fixed top-4 left-[272px] lg:left-[288px] right-0 z-20 pointer-events-none px-3 justify-center">
      <motion.div
        ref={islandRef}
        layout
        transition={{ type: 'spring', stiffness: 460, damping: 36, mass: 0.85 }}
        className="pointer-events-auto liquid-glass-floating rounded-[28px] overflow-hidden text-[#F5F5F5] transition-[border-color,background-color] duration-[600ms] ease-out motion-reduce:transition-none"
        style={{
          width: expanded ? 'min(360px, calc(100vw - 24px))' : 'auto',
          ...(backdrop
            ? {
                borderColor: backdrop.color.tintBorder,
                backgroundColor: `rgba(${backdrop.color.rgb[0]}, ${backdrop.color.rgb[1]}, ${backdrop.color.rgb[2]}, 0.24)`,
              }
            : {}),
        }}
      >
        {!expanded ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={`Expand Dynamic Island player for ${currentTrack.title}`}
            className="glass-tap flex items-center gap-3 px-3 py-1.5 min-h-[40px] max-w-[260px] sm:max-w-[300px]"
          >
            <Artwork
              src={currentTrack.coverUrl}
              alt={currentTrack.title}
              className="w-7 h-7"
              rounded="full"
            />
            <span className="text-xs font-medium truncate text-[#F5F5F5]">
              {currentTrack.title}
            </span>
            <span className="flex items-end gap-[2px] h-3 shrink-0 ml-1" aria-hidden="true">
              {[0, 150, 300].map((delay) => (
                <span
                  key={delay}
                  className={`w-[2px] h-full rounded-full bg-[#F5F5F5] ${
                    isPlaying ? 'aurix-eq-bar' : 'opacity-40 scale-y-50'
                  }`}
                  style={isPlaying ? { animationDelay: `${delay}ms` } : undefined}
                />
              ))}
            </span>
          </button>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key="expanded"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="p-4"
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleOpenFull}
                  aria-label="Open full-screen Now Playing"
                  className="shrink-0"
                >
                  <Artwork
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    className="w-12 h-12"
                    rounded="xl"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#F5F5F5] truncate">
                    {currentTrack.title}
                  </p>
                  <p className="text-xs text-[#A0A0A0] truncate">
                    {currentTrack.artistName} · {isPlaying ? 'Playing' : 'Paused'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenFull}
                  aria-label="Open full-screen player"
                  className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10"
                >
                  <Maximize2 className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-3">
                <div className="h-1 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-[#F5F5F5] rounded-full"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between text-[11px] font-mono-tabular text-[#666666]">
                  <span>{formatDuration(currentTime)}</span>
                  <span>{formatDuration(duration)}</span>
                </div>
              </div>

              <div className="mt-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="text-xs text-[#A0A0A0] hover:text-[#F5F5F5] px-2 py-1.5 rounded-lg"
                >
                  Collapse
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={prevTrack}
                    aria-label="Previous track"
                    className="w-9 h-9 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Pause playback' : 'Play track'}
                    className="w-10 h-10 flex items-center justify-center rounded-full bg-[#F5F5F5] text-[#080808] hover:bg-white"
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 fill-[#080808]" />
                    ) : (
                      <Play className="w-4 h-4 fill-[#080808] ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={nextTrack}
                    aria-label="Next track"
                    className="w-9 h-9 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        )}
      </motion.div>
    </div>
  );
};

import React, { useCallback, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';

interface LiquidVolumeSliderProps {
  volume: number;
  isMuted: boolean;
  onChange: (volume: number) => void;
  onToggleMute: () => void;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Tactile Liquid Glass volume slider with:
 * - Refractive translucent pill track that expands fluidly on hover/drag
 * - Spring-animated frosted liquid fill and glass droplet lens bead
 * - Floating Liquid Glass percentage badge while sliding or wheel-scrolling
 * - Full pointer capture, mouse-wheel glide, and keyboard slider accessibility
 */
export const LiquidVolumeSlider: React.FC<LiquidVolumeSliderProps> = ({
  volume,
  isMuted,
  onChange,
  onToggleMute,
  size = 'sm',
  className = '',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const wheelHideTimer = useRef<number | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isWheelActive, setIsWheelActive] = useState(false);

  const effectiveVolume = isMuted ? 0 : Math.max(0, Math.min(1, volume));
  const pct = Math.round(effectiveVolume * 100);
  const expanded = isHovered || isDragging || isWheelActive;

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      onChange(Math.round(ratio * 100) / 100);
    },
    [onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    const next = Math.max(0, Math.min(1, Math.round((effectiveVolume + delta) * 100) / 100));
    onChange(next);
    setIsWheelActive(true);
    if (wheelHideTimer.current !== null) {
      window.clearTimeout(wheelHideTimer.current);
    }
    wheelHideTimer.current = window.setTimeout(() => setIsWheelActive(false), 750);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    let delta = 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = 0.05;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -0.05;
    else if (e.key === 'Home') {
      e.preventDefault();
      onChange(0);
      return;
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(1);
      return;
    }
    if (delta !== 0) {
      e.preventDefault();
      const next = Math.max(0, Math.min(1, Math.round((effectiveVolume + delta) * 100) / 100));
      onChange(next);
    }
  };

  const Icon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;
  const idleHeight = size === 'md' ? 7 : 6;
  const activeHeight = size === 'md' ? 13 : 11;

  return (
    <div
      className={`flex items-center gap-2 select-none ${className}`}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onWheel={handleWheel}
    >
      <motion.button
        type="button"
        onClick={onToggleMute}
        aria-label={effectiveVolume === 0 ? 'Unmute audio' : 'Mute audio'}
        whileTap={{ scale: 0.88 }}
        animate={{ scale: isDragging ? 1.08 : 1 }}
        transition={{ type: 'spring', stiffness: 460, damping: 28 }}
        className="glass-tap w-8 h-8 flex items-center justify-center rounded-full text-[#B5B5B5] hover:text-[#F5F5F5] hover:bg-white/10 shrink-0"
      >
        <Icon className="w-4 h-4" />
      </motion.button>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${pct}%`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        className={`relative flex items-center cursor-pointer touch-none py-2.5 focus-visible:outline-none ${
          size === 'md' ? 'flex-1 min-w-[120px]' : 'w-24 shrink-0'
        }`}
      >
        {/* Floating Liquid Glass Percentage Pill on drag/wheel */}
        <AnimatePresence>
          {(isDragging || isWheelActive) && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.88 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 520, damping: 30 }}
              style={{ left: `${pct}%` }}
              className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-full liquid-glass-floating text-[10px] font-mono-tabular font-semibold text-[#F5F5F5] whitespace-nowrap z-20"
            >
              {pct}%
            </motion.div>
          )}
        </AnimatePresence>

        {/* Outer Refractive Liquid Glass Capsule Track */}
        <motion.div
          animate={{
            height: expanded ? activeHeight : idleHeight,
            borderColor: expanded ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.14)',
          }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          className="relative w-full rounded-full overflow-hidden border bg-white/[0.08] backdrop-blur-md shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),0_4px_14px_-6px_rgba(0,0,0,0.75)]"
        >
          {/* Fluid Frosted-Silver Fill */}
          <motion.div
            animate={{ width: `${pct}%` }}
            transition={
              isDragging
                ? { type: 'tween', duration: 0.03, ease: 'linear' }
                : { type: 'spring', stiffness: 320, damping: 30, mass: 0.65 }
            }
            className="h-full rounded-full relative overflow-hidden"
            style={{
              background:
                'linear-gradient(90deg, rgba(210,210,210,0.75) 0%, rgba(242,242,242,0.92) 55%, rgba(255,255,255,0.98) 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85), 0 0 12px rgba(255,255,255,0.35)',
            }}
          >
            {/* Specular Glass Highlight Streak */}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-[42%] bg-gradient-to-b from-white/75 to-transparent pointer-events-none"
            />
          </motion.div>
        </motion.div>

        {/* Refractive Liquid Glass Droplet Thumb */}
        <motion.div
          aria-hidden="true"
          animate={{
            left: `${pct}%`,
            scale: isDragging ? 1.2 : isHovered ? 1 : 0.72,
            opacity: expanded ? 1 : 0.88,
          }}
          transition={
            isDragging
              ? {
                  left: { type: 'tween', duration: 0.03, ease: 'linear' },
                  scale: { type: 'spring', stiffness: 460, damping: 28 },
                }
              : { type: 'spring', stiffness: 340, damping: 28, mass: 0.6 }
          }
          className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border border-white/85"
          style={{
            background:
              'radial-gradient(circle at 32% 28%, rgba(255,255,255,1) 0%, rgba(235,235,235,0.88) 58%, rgba(190,190,190,0.68) 100%)',
            boxShadow: isDragging
              ? '0 0 0 4px rgba(255,255,255,0.18), 0 4px 14px rgba(0,0,0,0.65), inset 0 1px 1px rgba(255,255,255,1)'
              : '0 2px 8px rgba(0,0,0,0.55), inset 0 1px 1px rgba(255,255,255,0.95)',
          }}
        />
      </div>
    </div>
  );
};

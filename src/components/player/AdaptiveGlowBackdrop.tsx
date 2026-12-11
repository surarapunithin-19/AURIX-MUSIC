import React, { useEffect, useRef, useState } from 'react';
import type { ResolvedTrackBackdrop } from '../../hooks/useAdaptiveArtworkColor';

interface AdaptiveGlowBackdropProps {
  backdrop: ResolvedTrackBackdrop | null;
  /** CSS blur radius in px (60-80px recommended) */
  blurPx?: number;
  /** Opacity of blurred artwork layer (0.25-0.35 recommended) */
  blurOpacity?: number;
  /** Optional variant: full-screen (#000 bottom) vs drawer/card (#08080a bottom) */
  variant?: 'fullscreen' | 'panel';
}

/**
 * Double-buffered CSS-only adaptive album glow backdrop.
 * Layer 1: Heavily blurred album cover (blur 60-80px, scale 1.3, opacity 0.25-0.35).
 * Layer 2: Vertical gradient from dominant vibrant color (~40% opacity) to #000.
 * Crossfades smoothly over 600ms on song change with zero flash of the previous color.
 */
export const AdaptiveGlowBackdrop: React.FC<AdaptiveGlowBackdropProps> = ({
  backdrop,
  blurPx = 72,
  blurOpacity = 0.3,
  variant = 'fullscreen',
}) => {
  const [slots, setSlots] = useState<[ResolvedTrackBackdrop | null, ResolvedTrackBackdrop | null]>(() => [
    backdrop,
    null,
  ]);
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const activeSlotRef = useRef<0 | 1>(0);
  const activeKeyRef = useRef<string | null>(backdrop?.trackKey ?? null);

  useEffect(() => {
    if (!backdrop) return;
    const currentSlot = activeSlotRef.current;

    if (!activeKeyRef.current) {
      activeKeyRef.current = backdrop.trackKey;
      setSlots([backdrop, null]);
      setActiveSlot(0);
      activeSlotRef.current = 0;
      return;
    }

    if (activeKeyRef.current === backdrop.trackKey) {
      // Update same slot color without triggering crossfade
      setSlots((prev) => {
        const next: [ResolvedTrackBackdrop | null, ResolvedTrackBackdrop | null] = [...prev];
        next[currentSlot] = backdrop;
        return next;
      });
      return;
    }

    const nextSlot: 0 | 1 = currentSlot === 0 ? 1 : 0;
    activeKeyRef.current = backdrop.trackKey;

    setSlots((prev) => {
      const next: [ResolvedTrackBackdrop | null, ResolvedTrackBackdrop | null] = [...prev];
      next[nextSlot] = backdrop;
      return next;
    });

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        activeSlotRef.current = nextSlot;
        setActiveSlot(nextSlot);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [backdrop]);

  const bottomHex = variant === 'fullscreen' ? '#000000' : 'rgba(6, 6, 8, 0.94)';

  return (
    <div
      aria-hidden="true"
      data-testid="adaptive-glow-backdrop"
      data-active-color={backdrop?.color.hex ?? ''}
      className="absolute inset-0 overflow-hidden pointer-events-none select-none"
    >
      {([0, 1] as const).map((slotIndex) => {
        const slot = slots[slotIndex];
        if (!slot) return null;
        const isActive = activeSlot === slotIndex;

        return (
          <div
            key={slotIndex}
            className={`absolute inset-0 transition-opacity duration-[600ms] ease-out motion-reduce:transition-none ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {/* Blurred album artwork layer (CSS-only, GPU-composited) */}
            {slot.coverUrl && (
              <div
                data-testid={isActive ? 'adaptive-blur-layer' : undefined}
                className="absolute inset-0 bg-cover bg-center"
                style={{
                  backgroundImage: `url("${slot.coverUrl}")`,
                  filter: `blur(${blurPx}px)`,
                  transform: 'scale(1.3) translateZ(0)',
                  opacity: blurOpacity,
                }}
              />
            )}

            {/* Vertical gradient from ~40% dominant color at top to dark bottom */}
            <div
              data-testid={isActive ? 'adaptive-gradient-layer' : undefined}
              className="absolute inset-0"
              style={{
                background: `linear-gradient(180deg, ${slot.color.topGlow} 0%, ${slot.color.midGlow} 46%, rgba(0, 0, 0, 0.88) 78%, ${bottomHex} 100%)`,
              }}
            />

            {/* Soft contrast guard so white text & controls always maintain strong legibility */}
            <div className="absolute inset-0 bg-black/22" />
          </div>
        );
      })}
    </div>
  );
};

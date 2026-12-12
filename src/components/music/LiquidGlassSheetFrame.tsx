import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import { computeLiquidGlassTint } from '../../utils/liquidGlass';

interface LiquidGlassSheetFrameProps {
  track: Track;
  ariaLabel: string;
  testId: string;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Shared iOS 26 Liquid Glass bottom sheet frame.
 * - Strictly 2 backdrop-filter layers total (blurred dim backdrop + translucent 36px glass sheet)
 * - Background rgba(255,255,255,0.08) tinted with album dominant color (~18% opacity), auto-darkened on bright covers
 * - Animates ONLY transform and opacity with spring physics (zero animated blur)
 * - Swipe-down to dismiss, max 90% viewport height, safe-area inset aware (Dynamic Island & iPhone home bar)
 * - Solid rgba(28,28,30,0.94) fallback when Reduce effects is enabled or backdrop-filter is unsupported
 */
export const LiquidGlassSheetFrame: React.FC<LiquidGlassSheetFrameProps> = ({
  track,
  ariaLabel,
  testId,
  onClose,
  children,
}) => {
  const reduceEffects = useAurixStore((s) => s.reduceEffects);
  const backdrop = useAdaptiveArtworkColor(track);
  const dominantRgb: [number, number, number] = backdrop?.color.rgb ?? [48, 56, 86];
  const glassTint = computeLiquidGlassTint(dominantRgb, { reduceEffects });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      data-testid={testId}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={reduceEffects ? { duration: 0.01 } : { duration: 0.18, ease: 'easeOut' }}
      onClick={onClose}
      className="fixed inset-0 z-[80] liquid-glass-menu-backdrop flex items-end sm:items-center justify-center pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
    >
      <motion.div
        initial={reduceEffects ? { opacity: 0 } : { y: '100%', opacity: 0.96 }}
        animate={reduceEffects ? { opacity: 1 } : { y: 0, opacity: 1 }}
        exit={reduceEffects ? { opacity: 0 } : { y: '100%', opacity: 0.96 }}
        transition={
          reduceEffects
            ? { duration: 0.01 }
            : { type: 'spring', stiffness: 420, damping: 36, mass: 0.9 }
        }
        drag={reduceEffects ? false : 'y'}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.45 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 72 || info.velocity.y > 420) {
            onClose();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        style={
          reduceEffects
            ? { background: glassTint.backgroundStyle }
            : { backgroundImage: glassTint.backgroundStyle }
        }
        className="liquid-glass-menu-sheet w-full sm:max-w-[420px] sm:rounded-[28px] overflow-hidden flex flex-col"
      >
        {/* Drag handle */}
        <div
          aria-hidden="true"
          className="pt-2.5 pb-1.5 flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing"
        >
          <span className="w-10 h-1.5 rounded-full bg-white/35" />
        </div>

        {/* Scrollable body (never exceeds 90dvh) */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
          {children}
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
};

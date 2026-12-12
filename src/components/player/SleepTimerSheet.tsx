import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Moon, X } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import type { SleepTimerMode } from '../../types/aurix';
import { formatSleepCountdown } from '../../utils/playerHelpers';

const TIMER_OPTIONS: Array<{ mode: SleepTimerMode; label: string; subtitle?: string }> = [
  { mode: '15', label: '15 minutes' },
  { mode: '30', label: '30 minutes' },
  { mode: '45', label: '45 minutes' },
  { mode: '60', label: '60 minutes' },
  { mode: 'end-of-song', label: 'End of this song', subtitle: 'Pauses gently as the current track finishes' },
  { mode: 'off', label: 'Off', subtitle: 'Cancel active sleep timer' },
];

export const SleepTimerSheet: React.FC = () => {
  const {
    isSleepTimerOpen,
    closeSleepTimer,
    sleepTimerMode,
    sleepTimerRemainingSeconds,
    setSleepTimer,
  } = usePlayer();

  useEffect(() => {
    if (!isSleepTimerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSleepTimer();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSleepTimerOpen, closeSleepTimer]);

  const handleSelect = (mode: SleepTimerMode) => {
    setSleepTimer(mode);
    closeSleepTimer();
  };

  return (
    <AnimatePresence>
      {isSleepTimerOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Sleep Timer"
          data-testid="sleep-timer-sheet"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={closeSleepTimer}
          className="fixed inset-0 z-[80] liquid-glass-menu-backdrop flex items-end sm:items-center justify-center pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
        >
          <motion.div
            initial={{ y: 36, opacity: 0.92 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.45 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 70 || info.velocity.y > 420) {
                closeSleepTimer();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-[420px] liquid-glass-menu-sheet rounded-t-[28px] sm:rounded-[28px] p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-4 overflow-y-auto"
          >
            <div className="w-10 h-1.5 rounded-full bg-white/30 mx-auto" />
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center text-[#F5F5F5]">
                  <Moon className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#F5F5F5]">Sleep Timer</h2>
                  <p className="text-xs text-[#A8A8A8]">
                    {sleepTimerMode !== 'off' && sleepTimerRemainingSeconds !== null
                      ? `Pausing in ${formatSleepCountdown(sleepTimerRemainingSeconds)}`
                      : sleepTimerMode === 'end-of-song'
                        ? 'Pausing at the end of this song'
                        : 'Fade out smoothly and pause playback'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeSleepTimer}
                aria-label="Close Sleep Timer"
                className="w-10 h-10 rounded-full liquid-glass-pill flex items-center justify-center text-[#B5B5B5] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {TIMER_OPTIONS.map((opt) => {
                const isSelected = sleepTimerMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => handleSelect(opt.mode)}
                    className={`w-full min-h-[46px] px-4 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-[#F5F5F5] text-[#080808]'
                        : 'bg-[#121215]/80 hover:bg-white/10 text-[#F5F5F5] border border-white/10'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium">{opt.label}</p>
                      {opt.subtitle && (
                        <p
                          className={`text-[11px] ${
                            isSelected ? 'text-[#333333]' : 'text-[#9A9A9A]'
                          }`}
                        >
                          {opt.subtitle}
                        </p>
                      )}
                    </div>
                    {isSelected && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] text-[#8E8E8E] text-center pt-1">
              Volume gently fades out over the final 10 seconds before pausing.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { Artwork } from '../common/Artwork';
import { AdaptiveGlowBackdrop } from './AdaptiveGlowBackdrop';

export const QueueDrawer: React.FC = () => {
  const {
    currentTrack,
    isQueueOpen,
    toggleQueueDrawer,
    queue,
    currentIndex,
    playTrack,
    removeFromQueue,
    reorderQueue,
    clearQueue,
  } = usePlayer();
  const backdrop = useAdaptiveArtworkColor(currentTrack);

  return (
    <AnimatePresence>
      {isQueueOpen && (
        <motion.aside
          aria-label="Playback queue"
          data-testid="queue-drawer"
          initial={{ opacity: 0, x: 24, scale: 0.98 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 24, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="fixed top-4 right-4 bottom-28 w-80 max-w-[calc(100vw-2rem)] z-40 rounded-[28px] liquid-glass-floating overflow-hidden flex flex-col"
        >
          {backdrop && (
            <AdaptiveGlowBackdrop backdrop={backdrop} blurPx={64} blurOpacity={0.28} variant="panel" />
          )}
          <div className="relative z-10 flex flex-col flex-1 min-h-0">
            <div className="p-5 border-b border-white/10 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#F5F5F5]">Queue</h2>
                <p className="text-xs text-[#B5B5B5]">{queue.length} tracks</p>
              </div>
              <div className="flex items-center gap-2">
                {queue.length > 1 && (
                  <button
                    type="button"
                    onClick={clearQueue}
                    className="glass-tap text-xs text-[#C0C0C0] hover:text-white px-2.5 py-1.5 rounded-lg"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleQueueDrawer}
                  aria-label="Close queue panel"
                  className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#C0C0C0] hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {queue.length === 0 ? (
                <p className="text-xs text-[#B5B5B5] p-4 text-center">
                  Your queue is empty. Add tracks from anywhere in AURIX.
                </p>
              ) : (
                queue.map((track, idx) => (
                  <div
                    key={`${track.id}-${idx}`}
                    className={`flex items-center gap-2.5 p-2 rounded-xl transition-colors ${
                      idx === currentIndex ? 'bg-white/12' : 'hover:bg-white/[0.06]'
                    }`}
                  >
                    <Artwork src={track.coverUrl} alt={track.title} className="w-10 h-10" rounded="lg" />
                    <button
                      type="button"
                      onClick={() => playTrack(track, queue)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="text-xs font-medium text-[#F5F5F5] truncate">{track.title}</p>
                      <p className="text-[11px] text-[#C0C0C0] truncate">{track.artistName}</p>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => reorderQueue(idx, idx - 1)}
                        aria-label={`Move ${track.title} up in queue`}
                        className="w-7 h-7 flex items-center justify-center rounded-lg text-[#C0C0C0] hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === queue.length - 1}
                        onClick={() => reorderQueue(idx, idx + 1)}
                        aria-label={`Move ${track.title} down in queue`}
                        className="w-7 h-7 flex items-center justify-center rounded-lg text-[#C0C0C0] hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFromQueue(idx)}
                        aria-label={`Remove ${track.title} from queue`}
                        className="w-7 h-7 flex items-center justify-center rounded-lg text-[#9E9E9E] hover:text-white"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
};

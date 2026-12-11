import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { EyeOff, UserX, X } from 'lucide-react';
import type { Track } from '../../types/aurix';
import { Artwork } from '../common/Artwork';

interface NotInterestedSheetProps {
  track: Track | null;
  onClose: () => void;
  onDismissSong: (track: Track) => void;
  onDismissArtist: (track: Track) => void;
}

export const NotInterestedSheet: React.FC<NotInterestedSheetProps> = ({
  track,
  onClose,
  onDismissSong,
  onDismissArtist,
}) => {
  useEffect(() => {
    if (!track) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {track && (
        <motion.div
          key="not-interested-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Not interested options"
          data-testid="not-interested-sheet"
        >
          <motion.div
            initial={{ y: 24, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 18, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm liquid-glass-elevated rounded-[28px] p-5 space-y-4 border border-white/20 shadow-2xl"
          >
            <div className="flex items-center gap-3">
              <Artwork
                src={track.coverUrl}
                alt={track.title}
                className="w-12 h-12 shrink-0"
                rounded="xl"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#F5F5F7] truncate">{track.title}</p>
                <p className="text-xs text-[#A8A8B2] truncate">{track.artistName}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close options"
                className="glass-tap w-9 h-9 rounded-full flex items-center justify-center text-[#A8A8B2] hover:text-white hover:bg-white/10 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  onDismissSong(track);
                  onClose();
                }}
                className="glass-tap w-full min-h-[46px] px-4 py-2.5 rounded-2xl liquid-glass-pill flex items-center gap-3 text-left text-sm font-medium text-[#F5F5F7] hover:bg-white/15 transition-colors"
              >
                <EyeOff className="w-4 h-4 text-[#C8C8D2] shrink-0" />
                <span className="truncate">Not interested in this song</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onDismissArtist(track);
                  onClose();
                }}
                className="glass-tap w-full min-h-[46px] px-4 py-2.5 rounded-2xl liquid-glass-pill flex items-center gap-3 text-left text-sm font-medium text-[#F5F5F7] hover:bg-white/15 transition-colors"
              >
                <UserX className="w-4 h-4 text-[#C8C8D2] shrink-0" />
                <span className="truncate">Not interested in {track.artistName}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="glass-tap w-full min-h-[42px] rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#B8B8C2] hover:text-white transition-colors"
            >
              Cancel
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

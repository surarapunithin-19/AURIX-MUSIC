import React from 'react';
import { createPortal } from 'react-dom';
import { Lock, Radio, X } from 'lucide-react';
import { useAurixStore } from '../../store/useAurixStore';

interface PlaylistInviteModalProps {
  code: string | null;
  onClose: () => void;
}

export const PlaylistInviteModal: React.FC<PlaylistInviteModalProps> = ({ code, onClose }) => {
  const { setNav } = useAurixStore();

  if (!code) return null;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Private playlist notice"
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'rgba(18, 18, 24, 0.78)',
          backdropFilter: 'blur(36px) saturate(1.8) brightness(1.05)',
          WebkitBackdropFilter: 'blur(36px) saturate(1.8) brightness(1.05)',
          boxShadow:
            'inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 24px 70px rgba(0, 0, 0, 0.7)',
        }}
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] border border-white/[0.22] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white">
            <Lock className="w-4 h-4 text-[#FFB347]" />
            <h2 className="text-base font-semibold">Playlists Are Private</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close private playlist notice"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-white/75 leading-relaxed">
          Personal playlists on AURIX are strictly private to their owner and cannot be accessed across accounts. To share and listen to songs together in real time, open or join a Jam Room.
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              setNav('jam');
            }}
            className="glass-tap flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-white text-[#08080A] text-sm font-semibold hover:bg-white/95"
          >
            <Radio className="w-4 h-4" />
            <span>Open Jam Rooms</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-full bg-white/[0.14] text-white text-sm font-medium hover:bg-white/[0.2]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

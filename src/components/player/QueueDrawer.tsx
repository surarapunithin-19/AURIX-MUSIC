import React from 'react';
import { ArrowDown, ArrowUp, Trash2, X } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { Artwork } from '../common/Artwork';

export const QueueDrawer: React.FC = () => {
  const {
    isQueueOpen,
    toggleQueueDrawer,
    queue,
    currentIndex,
    playTrack,
    removeFromQueue,
    reorderQueue,
    clearQueue,
  } = usePlayer();

  if (!isQueueOpen) return null;

  return (
    <aside
      aria-label="Playback queue"
      className="fixed top-4 right-4 bottom-28 w-80 max-w-[calc(100vw-2rem)] z-30 rounded-[28px] liquid-glass-floating overflow-hidden flex flex-col"
    >
      <div className="p-5 border-b border-white/10 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Queue</h2>
          <p className="text-xs text-[#666666]">{queue.length} tracks</p>
        </div>
        <div className="flex items-center gap-2">
          {queue.length > 1 && (
            <button
              type="button"
              onClick={clearQueue}
              className="text-xs text-[#A0A0A0] hover:text-[#F5F5F5] px-2 py-1 rounded-lg"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={toggleQueueDrawer}
            aria-label="Close queue panel"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {queue.length === 0 ? (
          <p className="text-xs text-[#666666] p-4 text-center">
            Your queue is empty. Add tracks from anywhere in AURIX.
          </p>
        ) : (
          queue.map((track, idx) => (
            <div
              key={`${track.id}-${idx}`}
              className={`flex items-center gap-2.5 p-2 rounded-xl ${
                idx === currentIndex ? 'bg-white/10' : 'hover:bg-white/[0.04]'
              }`}
            >
              <Artwork src={track.coverUrl} alt={track.title} className="w-10 h-10" rounded="lg" />
              <button
                type="button"
                onClick={() => playTrack(track, queue)}
                className="min-w-0 flex-1 text-left"
              >
                <p className="text-xs font-medium text-[#F5F5F5] truncate">{track.title}</p>
                <p className="text-[11px] text-[#A0A0A0] truncate">{track.artistName}</p>
              </button>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => reorderQueue(idx, idx - 1)}
                  aria-label={`Move ${track.title} up in queue`}
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] disabled:opacity-25"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === queue.length - 1}
                  onClick={() => reorderQueue(idx, idx + 1)}
                  aria-label={`Move ${track.title} down in queue`}
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] disabled:opacity-25"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeFromQueue(idx)}
                  aria-label={`Remove ${track.title} from queue`}
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-[#666666] hover:text-[#F5F5F5]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
};

import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  ListMusic,
  ListPlus,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import { isPlayableYouTubeTrack } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';
import { AdaptiveGlowBackdrop } from './AdaptiveGlowBackdrop';

interface DraggableQueueRowProps {
  track: Track;
  globalIndex: number;
  isCurrent: boolean;
  totalCount: number;
  onPlay: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
}

const DraggableQueueRow: React.FC<DraggableQueueRowProps> = ({
  track,
  globalIndex,
  isCurrent,
  totalCount,
  onPlay,
  onMoveUp,
  onMoveDown,
  onRemove,
}) => {
  const dragControls = useDragControls();
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!swipeStartRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - swipeStartRef.current.x;
    const dy = touch.clientY - swipeStartRef.current.y;
    if (Math.abs(dy) > Math.abs(dx) + 8) {
      swipeStartRef.current = null;
      setSwipeOffsetX(0);
      return;
    }
    if (dx < 0) {
      setSwipeOffsetX(Math.max(-110, dx));
    }
  };

  const handleTouchEnd = () => {
    if (swipeOffsetX <= -72) {
      setSwipeOffsetX(0);
      swipeStartRef.current = null;
      onRemove();
      return;
    }
    setSwipeOffsetX(0);
    swipeStartRef.current = null;
  };

  return (
    <Reorder.Item
      value={track}
      dragListener={false}
      dragControls={dragControls}
      data-testid={`queue-row-${globalIndex}`}
      className="relative overflow-hidden rounded-xl"
    >
      <div
        aria-hidden="true"
        className="absolute inset-y-0 right-0 flex items-center justify-end pr-4 rounded-xl bg-red-500/20 text-red-200 text-xs font-medium pointer-events-none"
      >
        Remove
      </div>
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: swipeOffsetX ? `translateX(${swipeOffsetX}px)` : undefined,
          transition: swipeOffsetX ? 'none' : 'transform 160ms ease-out',
        }}
        className={`relative flex items-center gap-2 p-2 rounded-xl border transition-colors ${
          isCurrent
            ? 'bg-white/14 border-[#ffb347]/45'
            : 'bg-[#121216]/90 border-white/8 hover:bg-white/[0.08]'
        }`}
      >
        <button
          type="button"
          onPointerDown={(e) => dragControls.start(e)}
          aria-label={`Drag to reorder ${track.title}`}
          data-testid={`queue-drag-${globalIndex}`}
          className="w-8 h-10 flex items-center justify-center rounded-lg text-[#9A9A9A] hover:text-white cursor-grab active:cursor-grabbing touch-none shrink-0"
        >
          <GripVertical className="w-4 h-4" />
        </button>

        <Artwork src={track.coverUrl} alt={track.title} className="w-10 h-10 shrink-0" rounded="lg" />

        <button
          type="button"
          onClick={onPlay}
          className="min-w-0 flex-1 text-left py-1"
        >
          <p className="text-xs font-medium text-[#F5F5F5] truncate">{track.title}</p>
          <p className="text-[11px] text-[#B5B5B5] truncate">{track.artistName}</p>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={globalIndex === 0}
            onClick={onMoveUp}
            aria-label={`Move ${track.title} up in queue`}
            className="w-8 h-9 flex items-center justify-center rounded-lg text-[#C0C0C0] hover:text-white hover:bg-white/10 disabled:opacity-25"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={globalIndex >= totalCount - 1}
            onClick={onMoveDown}
            aria-label={`Move ${track.title} down in queue`}
            className="w-8 h-9 flex items-center justify-center rounded-lg text-[#C0C0C0] hover:text-white hover:bg-white/10 disabled:opacity-25"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${track.title} from queue`}
            data-testid={`queue-remove-${globalIndex}`}
            className="w-8 h-9 flex items-center justify-center rounded-lg text-[#B5B5B5] hover:text-red-300 hover:bg-red-500/15"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </Reorder.Item>
  );
};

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
    applyQueueOrder,
    clearQueue,
  } = usePlayer();
  const { user, setAuthModalOpen, createPlaylist, mergeCatalogTracks, pushToast } = useAurixStore();
  const backdrop = useAdaptiveArtworkColor(currentTrack);

  const [saveModeOpen, setSaveModeOpen] = useState(false);
  const [playlistTitle, setPlaylistTitle] = useState('');
  const [savingPlaylist, setSavingPlaylist] = useState(false);

  const nowPlayingTrack = useMemo(
    () => (currentIndex >= 0 && queue[currentIndex] ? queue[currentIndex] : currentTrack),
    [queue, currentIndex, currentTrack]
  );

  const handleOpenSaveForm = () => {
    if (!user) {
      setAuthModalOpen(true);
      pushToast('Sign in to save your queue as a playlist');
      return;
    }
    const todayLabel = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    setPlaylistTitle(`Queue Mix · ${todayLabel}`);
    setSaveModeOpen((o) => !o);
  };

  const handleSaveQueueAsPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const cleanTitle = playlistTitle.trim();
    if (!cleanTitle) {
      pushToast('Enter a playlist name', 'error');
      return;
    }
    const playable = queue.filter((t) => isPlayableYouTubeTrack(t));
    if (playable.length === 0) {
      pushToast('No playable songs in queue yet', 'error');
      return;
    }
    setSavingPlaylist(true);
    try {
      mergeCatalogTracks(playable);
      const created = await createPlaylist({
        title: cleanTitle.slice(0, 80),
        description: `Saved from AURIX Queue (${playable.length} tracks).`,
        coverUrl: playable[0]?.coverUrl || '',
        trackIds: playable.map((t) => t.id),
      });
      if (created) {
        setSaveModeOpen(false);
        setPlaylistTitle('');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not save queue as playlist', 'error');
    } finally {
      setSavingPlaylist(false);
    }
  };

  return (
    <AnimatePresence>
      {isQueueOpen && (
        <motion.aside
          aria-label="Queue manager"
          data-testid="queue-drawer"
          initial={{ opacity: 0, x: 24, scale: 0.98 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 24, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="fixed top-3 right-3 sm:top-4 sm:right-4 bottom-24 md:bottom-28 w-[396px] max-w-[calc(100vw-1.5rem)] z-50 rounded-[28px] liquid-glass-floating overflow-hidden flex flex-col"
        >
          {backdrop && (
            <AdaptiveGlowBackdrop backdrop={backdrop} blurPx={64} blurOpacity={0.28} variant="panel" />
          )}
          <div className="relative z-10 flex flex-col flex-1 min-h-0">
            <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#F5F5F5]">Queue Manager</h2>
                <p className="text-xs text-[#B5B5B5]">
                  {queue.length} {queue.length === 1 ? 'track' : 'tracks'} · Drag or swipe
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {queue.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleOpenSaveForm}
                      data-testid="queue-save-playlist-toggle"
                      className="glass-tap min-h-[38px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-[#F5F5F5]"
                    >
                      <ListPlus className="w-3.5 h-3.5 text-[#ffb347]" />
                      <span>Save</span>
                    </button>
                    <button
                      type="button"
                      onClick={clearQueue}
                      data-testid="queue-clear-button"
                      className="glass-tap min-h-[38px] text-xs text-[#C0C0C0] hover:text-white px-2.5 py-1.5 rounded-xl hover:bg-white/10"
                    >
                      Clear
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={toggleQueueDrawer}
                  aria-label="Close queue panel"
                  className="glass-tap w-10 h-10 flex items-center justify-center rounded-full text-[#C0C0C0] hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {saveModeOpen && queue.length > 0 && (
              <form
                onSubmit={(e) => void handleSaveQueueAsPlaylist(e)}
                className="px-4 py-3 border-b border-white/10 bg-white/[0.04] space-y-2"
              >
                <label htmlFor="aurix-queue-playlist-name" className="block text-[11px] font-medium text-[#D5D5D5]">
                  Save queue as playlist
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="aurix-queue-playlist-name"
                    type="text"
                    value={playlistTitle}
                    onChange={(e) => setPlaylistTitle(e.target.value)}
                    maxLength={80}
                    placeholder="Playlist title"
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white focus:outline-none focus:border-[#ffb347]"
                  />
                  <button
                    type="submit"
                    disabled={savingPlaylist}
                    data-testid="queue-save-playlist-submit"
                    className="h-10 px-3 rounded-xl bg-[#F5F5F5] text-[#08080A] text-xs font-semibold hover:bg-white inline-flex items-center gap-1.5 disabled:opacity-60 shrink-0"
                  >
                    {savingPlaylist ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Create</span>
                  </button>
                </div>
              </form>
            )}

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {nowPlayingTrack && queue.length > 0 && (
                <div>
                  <p className="px-1 mb-1.5 text-[11px] uppercase tracking-wider font-semibold text-[#A0A0A0]">
                    Now Playing
                  </p>
                  <div className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-white/[0.08] border border-white/15">
                    <Artwork
                      src={nowPlayingTrack.coverUrl}
                      alt={nowPlayingTrack.title}
                      className="w-11 h-11 shrink-0"
                      rounded="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white truncate">
                        {nowPlayingTrack.title}
                      </p>
                      <p className="text-[11px] text-[#C8C8C8] truncate">
                        {nowPlayingTrack.artistName}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {queue.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-2">
                  <ListMusic className="w-8 h-8 mx-auto text-[#8A8A8A]" />
                  <p className="text-xs text-[#C0C0C0] font-medium">Your queue is empty</p>
                  <p className="text-[11px] text-[#8E8E8E]">
                    Tap Play next or Add to queue from any song menu.
                  </p>
                </div>
              ) : (
                <div>
                  <p className="px-1 mb-1.5 text-[11px] uppercase tracking-wider font-semibold text-[#A0A0A0]">
                    Queue Order
                  </p>
                  <Reorder.Group
                    axis="y"
                    values={queue}
                    onReorder={(nextOrder) => applyQueueOrder(nextOrder)}
                    className="space-y-1.5"
                  >
                    {(() => {
                      const seenCounts = new Map<string, number>();
                      return queue.map((track, idx) => {
                        const occ = (seenCounts.get(track.id) ?? 0) + 1;
                        seenCounts.set(track.id, occ);
                        return (
                          <DraggableQueueRow
                            key={`${track.id}#${occ}`}
                            track={track}
                            globalIndex={idx}
                            isCurrent={idx === currentIndex}
                            totalCount={queue.length}
                            onPlay={() => playTrack(track, queue)}
                            onMoveUp={() => reorderQueue(idx, idx - 1)}
                            onMoveDown={() => reorderQueue(idx, idx + 1)}
                            onRemove={() => removeFromQueue(idx)}
                          />
                        );
                      });
                    })()}
                  </Reorder.Group>
                </div>
              )}
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Heart, ListPlus, Loader2, MoreVertical, Pause, Play, Radio } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import { formatDuration, isPlayableYouTubeTrack } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';
import { NotInterestedSheet } from './NotInterestedSheet';

interface TrackRowProps {
  track: Track;
  index?: number;
  queueContext?: Track[];
  onAddToPlaylist?: (track: Track) => void;
  onAddToJam?: (track: Track) => void;
  showJamButton?: boolean;
  subtitleExtra?: string;
  actionBadgeLabel?: string;
  enableNotInterested?: boolean;
}

export const TrackRow: React.FC<TrackRowProps> = React.memo(({
  track,
  index,
  queueContext,
  onAddToPlaylist,
  onAddToJam,
  showJamButton = false,
  subtitleExtra,
  actionBadgeLabel,
  enableNotInterested = true,
}) => {
  const { currentTrack, isPlaying, resolvingTrackId, playTrack, togglePlay, addToQueue } = usePlayer();
  const {
    favourites,
    toggleFavourite,
    openArtist,
    pushToast,
    mergeCatalogTracks,
    markNotInterested,
    openSongMenu,
  } = useAurixStore();

  const [notInterestedOpen, setNotInterestedOpen] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  useEffect(() => clearHoldTimer, []);

  const isActive = currentTrack?.id === track.id;
  const isResolving = resolvingTrackId === track.id;
  const isLiked = favourites.includes(track.id);
  const secondaryMeta = (subtitleExtra ?? track.albumTitle ?? '').trim();

  const handlePlay = () => {
    if (isPlayableYouTubeTrack(track)) {
      mergeCatalogTracks([track]);
    }
    if (isActive) {
      togglePlay();
    } else {
      playTrack(track, queueContext);
    }
  };

  return (
    <>
      <div
        onPointerDown={(e) => {
          if (!enableNotInterested) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          clearHoldTimer();
          pointerStartRef.current = { x: e.clientX, y: e.clientY };
          holdTimerRef.current = window.setTimeout(() => {
            suppressClickRef.current = true;
            setNotInterestedOpen(true);
            window.setTimeout(() => {
              suppressClickRef.current = false;
            }, 400);
          }, 550);
        }}
        onPointerMove={(e) => {
          if (!pointerStartRef.current || holdTimerRef.current === null) return;
          const dist = Math.hypot(
            e.clientX - pointerStartRef.current.x,
            e.clientY - pointerStartRef.current.y
          );
          if (dist > 8) {
            clearHoldTimer();
          }
        }}
        onPointerUp={clearHoldTimer}
        onPointerCancel={clearHoldTimer}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onContextMenu={(e) => {
          if (!enableNotInterested) return;
          e.preventDefault();
          clearHoldTimer();
          setNotInterestedOpen(true);
        }}
        className={`group flex items-center gap-3 px-2.5 sm:px-3 py-2 rounded-xl transition-colors select-none sm:select-auto ${
          isActive ? 'bg-white/[0.09]' : 'hover:bg-white/[0.04]'
        }`}
      >
        {typeof index === 'number' && (
          <span className="hidden sm:inline-block w-5 text-right text-xs font-mono-tabular text-[#666666]">
            {index + 1}
          </span>
        )}

        <button
          type="button"
          onClick={handlePlay}
          aria-label={isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className="glass-tap relative shrink-0 w-11 h-11 rounded-lg overflow-hidden focus-visible:outline focus-visible:outline-white"
        >
          <Artwork src={track.coverUrl} alt={`${track.title} artwork`} className="w-11 h-11" rounded="lg" />
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
              isActive || isResolving ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isResolving ? (
              <Loader2 className="w-4 h-4 text-[#F5F5F5] animate-spin" />
            ) : isActive && isPlaying ? (
              <Pause className="w-4 h-4 text-[#F5F5F5] fill-[#F5F5F5]" />
            ) : (
              <Play className="w-4 h-4 text-[#F5F5F5] fill-[#F5F5F5] ml-0.5" />
            )}
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={handlePlay}
            className={`block text-left text-sm font-medium truncate max-w-full hover:underline ${
              isActive ? 'text-white' : 'text-[#F5F5F5]'
            }`}
          >
            {track.title}
          </button>
          <div className="flex items-center gap-1.5 text-xs text-[#A0A0A0] truncate">
            {!track.isExternal && track.artistId ? (
              <button
                type="button"
                onClick={() => openArtist(track.artistId)}
                className="hover:text-[#F5F5F5] truncate"
              >
                {track.artistName}
              </button>
            ) : (
              <span className="truncate">{track.artistName}</span>
            )}
            {secondaryMeta && secondaryMeta.toLowerCase() !== track.artistName.toLowerCase() && (
              <>
                <span aria-hidden="true" className="text-[#666666] shrink-0">
                  ·
                </span>
                <span className="truncate text-[#787878]">{secondaryMeta}</span>
              </>
            )}
          </div>
        </div>

        {track.genre && (
          <div className="hidden md:block text-xs text-[#666666] truncate max-w-[140px]">
            {track.genre}
          </div>
        )}

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {actionBadgeLabel && (
            <button
              type="button"
              onClick={handlePlay}
              className="glass-tap hidden sm:inline-flex min-h-[36px] items-center gap-1 px-2.5 py-1 rounded-full liquid-glass-pill text-[11px] font-medium text-[#E8E8EC] hover:bg-white/15 whitespace-nowrap mr-1"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{actionBadgeLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              mergeCatalogTracks([track]);
              void toggleFavourite(track.id, track);
            }}
            aria-label={isLiked ? `Remove ${track.title} from favourites` : `Save ${track.title} to favourites`}
            className={`glass-tap w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg transition-colors ${
              isLiked ? 'text-[#F5F5F5]' : 'text-[#787878] hover:text-[#F5F5F5]'
            }`}
          >
            <motion.span
              key={isLiked ? 'liked' : 'unliked'}
              initial={false}
              animate={isLiked ? { scale: [1, 1.32, 1] } : { scale: 1 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center justify-center"
            >
              <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#F5F5F5]' : ''}`} />
            </motion.span>
          </button>

          <button
            type="button"
            onClick={() => {
              mergeCatalogTracks([track]);
              addToQueue(track);
              pushToast(`Queued "${track.title}"`);
            }}
            aria-label={`Add ${track.title} to queue`}
            className="glass-tap w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-[#787878] hover:text-[#F5F5F5] transition-colors"
          >
            <ListPlus className="w-4 h-4" />
          </button>

          {onAddToPlaylist && (
            <button
              type="button"
              onClick={() => onAddToPlaylist(track)}
              aria-label={`Add ${track.title} to playlist`}
              className="glass-tap hidden sm:flex min-h-[36px] items-center px-2.5 py-1.5 rounded-lg text-xs text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              + Playlist
            </button>
          )}

          {showJamButton && onAddToJam && (
            <button
              type="button"
              onClick={() => onAddToJam(track)}
              aria-label={`Queue ${track.title} in Jam Room`}
              className="glass-tap flex min-h-[36px] items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#F5F5F5] bg-white/10 hover:bg-white/15 transition-colors whitespace-nowrap"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Jam</span>
            </button>
          )}

          <span className="hidden sm:inline-block w-11 text-right text-xs font-mono-tabular text-[#666666]">
            {formatDuration(track.durationSeconds)}
          </span>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openSongMenu(track);
            }}
            aria-label={`More options for ${track.title}`}
            data-testid="track-row-options-button"
            className="glass-tap w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-full text-[#9E9E9E] hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>
      </div>

      {enableNotInterested && (
        <NotInterestedSheet
          track={notInterestedOpen ? track : null}
          onClose={() => setNotInterestedOpen(false)}
          onDismissSong={(t) => void markNotInterested({ kind: 'track', track: t })}
          onDismissArtist={(t) => void markNotInterested({ kind: 'artist', track: t })}
        />
      )}
    </>
  );
});

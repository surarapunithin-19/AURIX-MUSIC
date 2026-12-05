import React from 'react';
import { Heart, ListPlus, Pause, Play, Radio } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import { formatDuration } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';

interface TrackRowProps {
  track: Track;
  index?: number;
  queueContext?: Track[];
  onAddToPlaylist?: (track: Track) => void;
  onAddToJam?: (track: Track) => void;
  showJamButton?: boolean;
  subtitleExtra?: string;
}

export const TrackRow: React.FC<TrackRowProps> = React.memo(({
  track,
  index,
  queueContext,
  onAddToPlaylist,
  onAddToJam,
  showJamButton = false,
  subtitleExtra,
}) => {
  const { currentTrack, isPlaying, playTrack, togglePlay, addToQueue } = usePlayer();
  const { favourites, toggleFavourite, openArtist, pushToast } = useAurixStore();

  const isActive = currentTrack?.id === track.id;
  const isLiked = favourites.includes(track.id);

  const handlePlay = () => {
    if (isActive) {
      togglePlay();
    } else {
      playTrack(track, queueContext);
    }
  };

  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors ${
        isActive ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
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
        className="relative shrink-0 rounded-lg overflow-hidden focus-visible:outline focus-visible:outline-white"
      >
        <Artwork src={track.coverUrl} alt={`${track.title} artwork`} className="w-11 h-11" rounded="lg" />
        <span
          className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
            isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isActive && isPlaying ? (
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
          {!track.isExternal ? (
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
          <span aria-hidden="true" className="text-[#666666]">
            ·
          </span>
          <span className="truncate text-[#666666]">{subtitleExtra || track.albumTitle}</span>
        </div>
      </div>

      <div className="hidden md:block text-xs text-[#666666] truncate max-w-[140px]">
        {track.genre}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => void toggleFavourite(track.id)}
          aria-label={isLiked ? `Remove ${track.title} from favourites` : `Save ${track.title} to favourites`}
          className={`w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg transition-colors ${
            isLiked ? 'text-[#F5F5F5]' : 'text-[#666666] hover:text-[#F5F5F5]'
          }`}
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#F5F5F5]' : ''}`} />
        </button>

        <button
          type="button"
          onClick={() => {
            addToQueue(track);
            pushToast(`Queued "${track.title}"`);
          }}
          aria-label={`Add ${track.title} to queue`}
          className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-[#666666] hover:text-[#F5F5F5] transition-colors"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        {onAddToPlaylist && (
          <button
            type="button"
            onClick={() => onAddToPlaylist(track)}
            aria-label={`Add ${track.title} to playlist`}
            className="hidden sm:flex px-2.5 py-1.5 rounded-lg text-xs text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            + Playlist
          </button>
        )}

        {showJamButton && onAddToJam && (
          <button
            type="button"
            onClick={() => onAddToJam(track)}
            aria-label={`Queue ${track.title} in Jam Room`}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#F5F5F5] bg-white/10 hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Jam</span>
          </button>
        )}

        <span className="w-11 text-right text-xs font-mono-tabular text-[#666666]">
          {formatDuration(track.durationSeconds)}
        </span>
      </div>
    </div>
  );
});


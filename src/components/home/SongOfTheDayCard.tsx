import React from 'react';
import { motion } from 'motion/react';
import { Play, Share2, Sparkles } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAurixStore } from '../../store/useAurixStore';
import { Artwork } from '../common/Artwork';
import { formatDuration } from '../../utils/audioSync';

export const SongOfTheDayCard: React.FC = () => {
  const { songOfTheDay, mergeCatalogTracks, openShareSong } = useAurixStore();
  const { playTrack, currentTrack, isPlaying, togglePlay } = usePlayer();

  if (!songOfTheDay?.track) return null;
  const track = songOfTheDay.track;
  const isThisTrack = currentTrack?.id === track.id;

  const sourceLabel =
    songOfTheDay.source === 'friends'
      ? 'Most played by your friends'
      : songOfTheDay.source === 'taste'
        ? 'Picked for your listening taste'
        : "Today's pick on AURIX";

  const handlePlay = () => {
    mergeCatalogTracks([track]);
    if (isThisTrack) {
      togglePlay();
    } else {
      playTrack(track, [track]);
    }
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24 }}
      aria-labelledby="song-of-the-day-heading"
      data-testid="song-of-the-day-card"
      className="relative overflow-hidden liquid-glass-elevated rounded-[28px] p-4 sm:p-5 border border-white/20"
    >
      {track.coverUrl && (
        <>
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-cover bg-center opacity-25 scale-110 blur-2xl pointer-events-none"
            style={{ backgroundImage: `url(${track.coverUrl})` }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#0B0B0E]/92 via-[#0B0B0E]/75 to-[#0B0B0E]/55 pointer-events-none"
          />
        </>
      )}

      <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={handlePlay}
            aria-label={`Play ${track.title}`}
            className="glass-tap relative w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-2xl overflow-hidden shadow-lg"
          >
            <Artwork
              src={track.coverUrl}
              alt={track.title}
              className="w-16 h-16 sm:w-20 sm:h-20"
              rounded="xl"
            />
          </button>

          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FFB347]">
              <Sparkles className="w-3.5 h-3.5" />
              <h2 id="song-of-the-day-heading">Song of the day</h2>
            </div>
            <p className="mt-1 text-base sm:text-lg font-semibold text-[#F5F5F7] truncate">
              {track.title}
            </p>
            <p className="text-xs sm:text-sm text-[#C4C4CE] truncate">
              {track.artistName}
              {track.durationSeconds ? ` · ${formatDuration(track.durationSeconds)}` : ''}
            </p>
            <p className="text-[11px] text-[#9A9AA6] truncate mt-0.5">
              {songOfTheDay.reason || sourceLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePlay}
            className="glass-tap min-h-[44px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs sm:text-sm font-semibold hover:bg-white transition-colors shadow-lg"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{isThisTrack && isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={() => openShareSong(track)}
            aria-label={`Share ${track.title}`}
            className="glass-tap min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full liquid-glass-pill text-xs sm:text-sm font-medium text-[#F5F5F7] hover:bg-white/[0.16] transition-colors"
          >
            <Share2 className="w-4 h-4" />
            <span>Share</span>
          </button>
        </div>
      </div>
    </motion.section>
  );
};

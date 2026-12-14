import React, { useState } from 'react';
import {
  Check,
  Info,
  ListEnd,
  ListPlus,
  ListStart,
  Loader2,
  Mic2,
  Moon,
  PlusCircle,
  Radio,
  Share2,
  Star,
  ThumbsDown,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import { triggerHapticTap } from '../../utils/liquidGlass';
import { cleanAlbumSubtitle, cleanShareTitle } from '../../utils/songTitleClean';
import { Artwork } from '../common/Artwork';
import { LiquidGlassSheetFrame } from './LiquidGlassSheetFrame';

interface SongOptionsMenuSheetProps {
  track: Track;
  onClose: () => void;
}

export const SongOptionsMenuSheet: React.FC<SongOptionsMenuSheetProps> = ({
  track,
  onClose,
}) => {
  const { openSleepTimer, playTrack, playNext, addToEnd } = usePlayer();
  const {
    favourites,
    libraryTrackIds,
    toggleFavourite,
    toggleLibraryTrack,
    openPlaylistPicker,
    openShareSong,
    openShareLyrics,
    openTrackCredits,
    markNotInterested,
    mergeCatalogTracks,
    pushToast,
  } = useAurixStore();

  const [stationLoading, setStationLoading] = useState(false);

  const isLiked = favourites.includes(track.id);
  const isInLibrary = libraryTrackIds.includes(track.id);
  const cleanTitle = cleanShareTitle(track.title, track.artistName);
  const albumLine = cleanAlbumSubtitle(track.albumTitle, cleanTitle, track.artistName);

  const handleToggleLibrary = () => {
    triggerHapticTap(12);
    toggleLibraryTrack(track);
  };

  const handleToggleFavourite = () => {
    triggerHapticTap(14);
    mergeCatalogTracks([track]);
    void toggleFavourite(track.id, track);
  };

  const handleCreateStation = async () => {
    if (stationLoading) return;
    triggerHapticTap(12);
    setStationLoading(true);
    try {
      const res = await aurixApi.createSongStation(track);
      const stationTracks = Array.isArray(res.tracks) ? res.tracks : [];
      if (stationTracks.length === 0) {
        pushToast('No similar songs found in catalog right now.');
        return;
      }
      mergeCatalogTracks([track, ...stationTracks]);
      playTrack(track, [track, ...stationTracks]);
      pushToast(`Started ${cleanTitle} Station (${stationTracks.length + 1} tracks)`);
      onClose();
    } catch {
      pushToast('Could not start station right now.', 'error');
    } finally {
      setStationLoading(false);
    }
  };

  const handleSuggestLess = () => {
    triggerHapticTap(12);
    void markNotInterested({ kind: 'track', track });
    onClose();
  };

  const handleSleepTimer = () => {
    triggerHapticTap(10);
    onClose();
    openSleepTimer();
  };

  return (
    <LiquidGlassSheetFrame
      track={track}
      ariaLabel={`Options for ${cleanTitle}`}
      testId="song-options-menu-sheet"
      onClose={onClose}
    >
      {/* Header: 56px rounded album art + bold clean title + artist + dimmer album/movie line */}
      <div className="flex items-center gap-3.5 px-1.5 pt-1 pb-3.5">
        <Artwork
          src={track.coverUrl}
          alt={`${cleanTitle} album artwork`}
          className="w-14 h-14 shrink-0 shadow-[0_10px_24px_-8px_rgba(0,0,0,0.7)] ring-1 ring-white/20"
          rounded="xl"
        />
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-bold text-white leading-snug truncate">
            {cleanTitle}
          </h2>
          <p className="text-[13.5px] font-medium text-white/85 truncate mt-0.5">
            {track.artistName}
          </p>
          {albumLine && (
            <p className="text-[12px] text-white/60 truncate mt-0.5">
              {albumLine}
            </p>
          )}
        </div>
      </div>

      {/* Thin glass divider */}
      <div className="h-px w-full bg-white/15 mb-2" role="separator" />

      {/* 9 Action Rows (48px each, icon on left, label on right, rgba(255,255,255,0.12) press pill) */}
      <div className="space-y-0.5" role="menu" aria-label="Song actions">
        <button
          type="button"
          role="menuitem"
          onClick={handleToggleLibrary}
          data-testid="song-menu-library"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          {isInLibrary ? (
            <Check className="w-5 h-5 shrink-0 text-[#ffb347]" />
          ) : (
            <PlusCircle className="w-5 h-5 shrink-0 text-white/90" />
          )}
          <span className="truncate flex-1">
            {isInLibrary ? 'Added to Library' : 'Add to Library'}
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            triggerHapticTap(10);
            playNext(track);
            onClose();
          }}
          data-testid="song-menu-play-next"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <ListStart className="w-5 h-5 shrink-0 text-white/90" />
          <span className="truncate flex-1">Play Next</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            triggerHapticTap(10);
            addToEnd(track);
            onClose();
          }}
          data-testid="song-menu-add-to-queue"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <ListEnd className="w-5 h-5 shrink-0 text-white/90" />
          <span className="truncate flex-1">Add to End of Queue</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            triggerHapticTap(10);
            openPlaylistPicker(track);
          }}
          data-testid="song-menu-playlist"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <ListPlus className="w-5 h-5 shrink-0 text-white/90" />
          <span className="truncate flex-1">Add to a Playlist…</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            triggerHapticTap(10);
            openShareSong(track);
          }}
          data-testid="song-menu-share-song"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-semibold text-[#ffb347] focus-visible:outline focus-visible:outline-[#ffb347]"
        >
          <Share2 className="w-5 h-5 shrink-0 text-[#ffb347]" />
          <span className="truncate flex-1">Share Song</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            triggerHapticTap(10);
            openShareLyrics(track);
          }}
          data-testid="song-menu-share-lyrics"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <Mic2 className="w-5 h-5 shrink-0 text-white/90" />
          <span className="truncate flex-1">Share Lyrics…</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            triggerHapticTap(10);
            openTrackCredits(track);
          }}
          data-testid="song-menu-credits"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <Info className="w-5 h-5 shrink-0 text-white/90" />
          <span className="truncate flex-1">View Credits</span>
        </button>

        <button
          type="button"
          role="menuitem"
          disabled={stationLoading}
          onClick={() => void handleCreateStation()}
          data-testid="song-menu-station"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white disabled:opacity-60 focus-visible:outline focus-visible:outline-white/70"
        >
          {stationLoading ? (
            <Loader2 className="w-5 h-5 shrink-0 text-white/90 animate-spin" />
          ) : (
            <Radio className="w-5 h-5 shrink-0 text-white/90" />
          )}
          <span className="truncate flex-1">
            {stationLoading ? 'Starting Station…' : 'Create Station'}
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={handleSleepTimer}
          data-testid="song-menu-sleep-timer"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <Moon className="w-5 h-5 shrink-0 text-white/90" />
          <span className="truncate flex-1">Sleep Timer</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={handleToggleFavourite}
          data-testid="song-menu-favourite"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <Star
            className={`w-5 h-5 shrink-0 ${
              isLiked ? 'fill-[#ffb347] text-[#ffb347]' : 'text-white/90'
            }`}
          />
          <span className="truncate flex-1">
            {isLiked ? 'Favourited' : 'Favourite'}
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={handleSuggestLess}
          data-testid="song-menu-suggest-less"
          className="liquid-glass-row w-full flex items-center gap-3.5 px-3 text-left text-[15px] font-medium text-white focus-visible:outline focus-visible:outline-white/70"
        >
          <ThumbsDown className="w-5 h-5 shrink-0 text-white/85" />
          <span className="truncate flex-1">Suggest Less</span>
        </button>
      </div>
    </LiquidGlassSheetFrame>
  );
};

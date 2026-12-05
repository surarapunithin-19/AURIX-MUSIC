import React from 'react';
import {
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAurixStore } from '../../store/useAurixStore';
import { formatDuration } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';
import { LiquidVolumeSlider } from './LiquidVolumeSlider';

export const PersistentPlayerBar: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    volume,
    isMuted,
    shuffle,
    repeatMode,
    error,
    togglePlay,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    openNowPlaying,
    toggleQueueDrawer,
  } = usePlayer();
  const { favourites, toggleFavourite } = useAurixStore();

  const isLiked = currentTrack ? favourites.includes(currentTrack.id) : false;
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <>
      {/* Subtle bottom legibility veil so floating glass capsule stays razor-sharp over scrolled tracks */}
      <div
        aria-hidden="true"
        className="hidden md:block fixed bottom-0 left-[272px] lg:left-[288px] right-0 h-28 aurix-bottom-scrim pointer-events-none z-20"
      />
      <div className="hidden md:flex fixed bottom-4 left-[272px] lg:left-[288px] right-4 z-30 justify-center pointer-events-none px-2">
        <div
          className="pointer-events-auto w-full max-w-5xl h-[76px] rounded-full liquid-glass-floating px-5 flex items-center justify-between gap-5"
          role="region"
          aria-label="Audio playback bar"
        >
          {/* Left: Track Info */}
          <div className="flex items-center gap-3 min-w-0 w-[30%]">
            {currentTrack ? (
              <>
                <button
                  type="button"
                  onClick={openNowPlaying}
                  aria-label="Open Now Playing screen"
                  className="glass-tap shrink-0 group relative rounded-2xl overflow-hidden ring-1 ring-white/15"
                >
                  <Artwork
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    className="w-12 h-12"
                    rounded="lg"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={openNowPlaying}
                    className="block text-sm font-medium text-[#F5F5F5] truncate max-w-full hover:underline text-left"
                  >
                    {currentTrack.title}
                  </button>
                  <p className="text-xs text-[#A8A8A8] truncate">
                    {currentTrack.artistName}
                  </p>
                  {error && <p className="text-[11px] text-[#F5F5F5] truncate mt-0.5">{error}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => void toggleFavourite(currentTrack.id)}
                  aria-label={isLiked ? 'Remove current track from favourites' : 'Add current track to favourites'}
                  className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 shrink-0"
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#F5F5F5] text-[#F5F5F5]' : ''}`} />
                </button>
              </>
            ) : (
              <div className="text-xs text-[#787878] pl-1">Select any track to begin listening</div>
            )}
          </div>

          {/* Center: Transport & Luminous Scrubber */}
          <div className="flex flex-col items-center justify-center flex-1 max-w-xl">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
                aria-pressed={shuffle}
                className={`glass-tap w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
                  shuffle ? 'text-[#F5F5F5] liquid-glass-pill' : 'text-[#777777] hover:text-[#F5F5F5] hover:bg-white/10'
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={prevTrack}
                aria-label="Previous track"
                className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10 transition-colors"
              >
                <SkipBack className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={togglePlay}
                disabled={!currentTrack}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="glass-tap w-10 h-10 flex items-center justify-center rounded-full bg-[#F5F5F5] text-[#080808] hover:bg-white hover:scale-105 transition-all disabled:opacity-35 shadow-[0_6px_20px_-6px_rgba(255,255,255,0.45)]"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-[#080808]" />
                ) : (
                  <Play className="w-4 h-4 fill-[#080808] ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={nextTrack}
                aria-label="Next track"
                className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#F5F5F5] hover:bg-white/10 transition-colors"
              >
                <SkipForward className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repeat mode: ${repeatMode}`}
                className={`glass-tap w-8 h-8 flex items-center justify-center rounded-full transition-colors ${
                  repeatMode !== 'off'
                    ? 'text-[#F5F5F5] liquid-glass-pill'
                    : 'text-[#777777] hover:text-[#F5F5F5] hover:bg-white/10'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-3.5 h-3.5" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            <div className="w-full flex items-center gap-2.5 mt-0.5">
              <span className="text-[11px] font-mono-tabular text-[#A8A8A8] w-9 text-right">
                {formatDuration(currentTime)}
              </span>
              <input
                type="range"
                aria-label="Playback progress"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => seek(Number(e.target.value))}
                disabled={!currentTrack}
                style={{ '--range-pct': `${progressPct}%` } as React.CSSProperties}
                className="aurix-range flex-1"
              />
              <span className="text-[11px] font-mono-tabular text-[#777777] w-9">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* Right: Lyrics, Queue, Volume, Expand */}
          <div className="flex items-center justify-end gap-2 w-[28%] shrink-0">
            <button
              type="button"
              onClick={openNowPlaying}
              disabled={!currentTrack}
              aria-label="Open synchronized lyrics"
              className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 disabled:opacity-35 shrink-0"
            >
              <Mic2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleQueueDrawer}
              aria-label="Toggle playback queue"
              className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 shrink-0"
            >
              <ListMusic className="w-4 h-4" />
            </button>

            <LiquidVolumeSlider
              volume={volume}
              isMuted={isMuted}
              onChange={setVolume}
              onToggleMute={toggleMute}
              size="sm"
              className="shrink-0"
            />

            <button
              type="button"
              onClick={openNowPlaying}
              disabled={!currentTrack}
              aria-label="Expand full-screen player"
              className="glass-tap w-9 h-9 flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-[#F5F5F5] hover:bg-white/10 disabled:opacity-35 shrink-0"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

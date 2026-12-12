import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Home,
  Loader2,
  LogIn,
  Music2,
  Pause,
  Play,
  Share2,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import {
  consumePendingShareCode,
  resolveAutoplayOutcome,
  savePendingShareCode,
  SHARE_CODE_CLIENT_REGEX,
} from '../../utils/songShareLink';
import { cleanAlbumSubtitle, cleanShareTitle } from '../../utils/songTitleClean';
import { Artwork } from '../common/Artwork';
import { AurixLogo } from '../common/AurixLogo';

interface SongLinkPageProps {
  code: string | null;
  isValidFormat: boolean;
  onExitToHome: () => void;
}

export const SongLinkPage: React.FC<SongLinkPageProps> = ({
  code,
  isValidFormat,
  onExitToHome,
}) => {
  const {
    user,
    authStatus,
    setAuthModalOpen,
    mergeCatalogTracks,
    openShareSong,
    pushToast,
  } = useAurixStore();

  const {
    currentTrack,
    isPlaying,
    isLoading,
    autoplayBlocked,
    playTrack,
    togglePlay,
    addToQueue,
    openNowPlaying,
  } = usePlayer();

  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>(() =>
    !code || !isValidFormat ? 'unavailable' : 'loading'
  );
  const [track, setTrack] = useState<Track | null>(null);
  const [autoplayAttempted, setAutoplayAttempted] = useState(false);
  const stationQueuedForIdRef = useRef<string | null>(null);
  const autoplayAttemptedForKeyRef = useRef<string | null>(null);

  const backdrop = useAdaptiveArtworkColor(track);
  const dominantRgb = backdrop?.color.rgb ?? [48, 60, 102];

  // Fetch /s/<code> metadata from server (increments openCount once; never calls YouTube Search API)
  useEffect(() => {
    if (!code || !isValidFormat || !SHARE_CODE_CLIENT_REGEX.test(code)) {
      setStatus('unavailable');
      setTrack(null);
      return;
    }

    const controller = new AbortController();
    setStatus('loading');

    void aurixApi
      .resolveShareLink(code, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        mergeCatalogTracks([res.track]);
        setTrack(res.track);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('unavailable');
          setTrack(null);
        }
      });

    return () => controller.abort();
  }, [code, isValidFormat, mergeCatalogTracks]);

  const isThisTrackCurrent = Boolean(track && currentTrack?.id === track.id);
  const isThisTrackPlaying = isThisTrackCurrent && isPlaying;
  const isThisTrackAutoplayBlocked = isThisTrackCurrent && autoplayBlocked;

  // When signed in and song is ready, attempt autoplay ONCE automatically
  useEffect(() => {
    if (status !== 'ready' || !track || !user || authStatus === 'checking') return;
    const key = `${code || ''}::${track.id}::${user.id}`;
    if (autoplayAttemptedForKeyRef.current === key) return;
    autoplayAttemptedForKeyRef.current = key;

    // Clear any pending post-auth code now that the user landed back on this song
    consumePendingShareCode();
    setAutoplayAttempted(true);
    playTrack(track, [track]);
  }, [status, track, user, authStatus, code, playTrack]);

  // After playback starts, queue similar songs from cache + iTunes ONLY (never YouTube Search API)
  useEffect(() => {
    if (!track || !user || !isThisTrackPlaying) return;
    if (stationQueuedForIdRef.current === track.id) return;
    stationQueuedForIdRef.current = track.id;

    void aurixApi
      .createSongStation(track)
      .then((res) => {
        const similar = (res.tracks || []).filter((t) => t.id !== track.id).slice(0, 12);
        if (similar.length > 0) {
          mergeCatalogTracks(similar);
          for (const nextSong of similar) {
            addToQueue(nextSong);
          }
        }
      })
      .catch(() => {
        // Non-fatal: song continues playing even if radio station fetch fails
      });
  }, [track, user, isThisTrackPlaying, mergeCatalogTracks, addToQueue]);

  const handleManualPlayTap = () => {
    if (!track) return;
    if (!user) {
      if (code && SHARE_CODE_CLIENT_REGEX.test(code)) {
        savePendingShareCode(code);
      }
      setAuthModalOpen(true);
      return;
    }
    if (isThisTrackCurrent && !isThisTrackPlaying) {
      togglePlay();
    } else if (!isThisTrackCurrent) {
      playTrack(track, [track]);
    } else {
      openNowPlaying();
    }
  };

  const handleSignInPrompt = () => {
    if (code && SHARE_CODE_CLIENT_REGEX.test(code)) {
      savePendingShareCode(code);
    }
    setAuthModalOpen(true);
  };

  if (status === 'loading') {
    return (
      <div
        data-testid="song-link-page-loading"
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-[#08080a] text-white"
      >
        <AurixLogo className="w-8 h-8 text-white" />
        <div className="mt-6 flex items-center gap-2.5 text-sm text-white/75">
          <Loader2 className="w-4 h-4 animate-spin text-[#ffb347]" />
          <span>Opening shared song…</span>
        </div>
      </div>
    );
  }

  if (status === 'unavailable' || !track) {
    return (
      <div
        data-testid="song-link-unavailable"
        className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-[#08080a] text-white"
      >
        <div className="w-full max-w-md liquid-glass rounded-[28px] p-8 border border-white/20 space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center text-white/80">
            <Music2 className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-white">This song link isn't available</h1>
            <p className="text-sm text-white/70 leading-relaxed">
              The link may have expired or been mistyped. Explore full-length songs and playlists on AURIX.
            </p>
          </div>
          <button
            type="button"
            onClick={onExitToHome}
            data-testid="song-link-open-home"
            className="w-full min-h-[48px] rounded-2xl bg-[#ffb347] hover:bg-[#ffc166] text-[#111114] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <Home className="w-4 h-4" />
            <span>Open AURIX Home</span>
          </button>
        </div>
      </div>
    );
  }

  const cleanTitle = cleanShareTitle(track.title, track.artistName);
  const albumSubtitle = cleanAlbumSubtitle(track.albumTitle, cleanTitle, track.artistName);
  const autoplayState = resolveAutoplayOutcome({
    attempted: autoplayAttempted,
    isPlaying: isThisTrackPlaying,
    autoplayBlocked: isThisTrackAutoplayBlocked,
  });
  const showTapToPlayOverlay = Boolean(user && autoplayState === 'needs-tap' && !isLoading);

  return (
    <div
      data-testid="song-link-page"
      className="min-h-screen relative overflow-hidden flex flex-col text-white"
      style={{
        background: `radial-gradient(circle at 50% 22%, rgba(${dominantRgb[0]}, ${dominantRgb[1]}, ${dominantRgb[2]}, 0.55) 0%, rgba(12, 12, 16, 0.96) 68%, #070709 100%)`,
      }}
    >
      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between gap-3 px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        <button
          type="button"
          onClick={onExitToHome}
          data-testid="song-link-back-home"
          className="min-h-[44px] px-3.5 rounded-full bg-white/10 hover:bg-white/18 border border-white/18 text-xs font-semibold text-white flex items-center gap-1.5 backdrop-blur-xl transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>AURIX Home</span>
        </button>

        <AurixLogo className="w-6 h-6 text-white" />

        <button
          type="button"
          onClick={() => openShareSong(track)}
          aria-label="Share this song"
          className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/18 border border-white/18 flex items-center justify-center text-white backdrop-blur-xl transition-colors"
        >
          <Share2 className="w-4 h-4 text-[#ffb347]" />
        </button>
      </header>

      {/* Main Centered Song Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 pb-[max(7rem,env(safe-area-inset-bottom))]">
        <div
          className="w-full max-w-[420px] rounded-[28px] p-6 sm:p-7 border border-white/22 shadow-[0_32px_80px_-14px_rgba(0,0,0,0.78)]"
          style={{
            background: `linear-gradient(165deg, rgba(${dominantRgb[0]}, ${dominantRgb[1]}, ${dominantRgb[2]}, 0.24) 0%, rgba(20, 20, 24, 0.72) 100%)`,
            backdropFilter: 'blur(36px) saturate(1.7)',
            WebkitBackdropFilter: 'blur(36px) saturate(1.7)',
          }}
        >
          {/* Album Art with Tap-to-Play Overlay when browser blocks autoplay */}
          <div className="relative mx-auto w-full max-w-[280px] aspect-square rounded-[22px] overflow-hidden shadow-[0_24px_48px_-14px_rgba(0,0,0,0.82)]">
            <Artwork
              src={track.coverUrl}
              alt={`${cleanTitle} cover art`}
              className="w-full h-full"
              rounded="2xl"
            />

            {showTapToPlayOverlay && (
              <button
                type="button"
                onClick={handleManualPlayTap}
                data-testid="song-link-tap-to-play"
                className="absolute inset-0 z-20 bg-black/52 hover:bg-black/42 backdrop-blur-[2px] transition-colors flex flex-col items-center justify-center gap-3 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffb347]"
              >
                <span className="w-18 h-18 rounded-full bg-[#ffb347] text-[#111114] flex items-center justify-center shadow-[0_14px_34px_rgba(0,0,0,0.65)]">
                  <Play className="w-8 h-8 fill-current ml-1" />
                </span>
                <span className="px-4 py-1.5 rounded-full bg-black/55 border border-white/25 text-sm font-semibold tracking-tight">
                  Tap to play
                </span>
              </button>
            )}
          </div>

          {/* Song Metadata */}
          <div className="mt-6 text-center space-y-1">
            <h1 className="text-2xl font-bold text-white leading-tight line-clamp-2">
              {cleanTitle}
            </h1>
            <p className="text-sm font-medium text-white/80 truncate">{track.artistName}</p>
            {albumSubtitle && (
              <p className="text-xs text-white/55 truncate">{albumSubtitle}</p>
            )}
          </div>

          {/* Action Controls */}
          <div className="mt-6 space-y-2.5">
            {authStatus === 'checking' ? (
              <div className="min-h-[50px] rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center gap-2 text-xs text-white/80">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Restoring session…</span>
              </div>
            ) : !user ? (
              <>
                <p
                  data-testid="song-link-signin-prompt"
                  className="text-xs text-white/75 text-center pb-1"
                >
                  Stream full-length audio and queue similar songs on AURIX.
                </p>
                <button
                  type="button"
                  onClick={handleSignInPrompt}
                  data-testid="song-link-signin-button"
                  className="w-full min-h-[50px] rounded-2xl bg-[#ffb347] hover:bg-[#ffc166] text-[#111114] font-semibold text-sm flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Sign in or create an account to play</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (isThisTrackPlaying) {
                      togglePlay();
                    } else {
                      handleManualPlayTap();
                    }
                  }}
                  data-testid="song-link-play-toggle"
                  className="w-full min-h-[50px] rounded-2xl bg-[#ffb347] hover:bg-[#ffc166] text-[#111114] font-semibold text-sm flex items-center justify-center gap-2 shadow-lg transition-colors"
                >
                  {isThisTrackCurrent && isLoading && !autoplayBlocked ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Starting playback…</span>
                    </>
                  ) : isThisTrackPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" />
                      <span>Playing on AURIX</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>{showTapToPlayOverlay ? 'Tap to play' : 'Play Song'}</span>
                    </>
                  )}
                </button>

                {isThisTrackCurrent && (
                  <button
                    type="button"
                    onClick={() => {
                      openNowPlaying();
                      pushToast('Opened Now Playing');
                    }}
                    className="liquid-glass-row w-full min-h-[46px] flex items-center justify-center gap-2 text-xs font-medium text-white/90 border border-white/18"
                  >
                    <span>Open Full Player &amp; Queue</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

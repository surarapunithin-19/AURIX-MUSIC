import React, { useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ListMusic,
  Loader2,
  LogIn,
  Play,
  Plus,
  Share2,
  X,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import { formatDuration } from '../../utils/audioSync';
import { triggerHapticTap } from '../../utils/liquidGlass';
import { cleanAlbumSubtitle, cleanShareTitle, extractReleaseYear } from '../../utils/songTitleClean';
import { Artwork } from '../common/Artwork';
import { LiquidGlassSheetFrame } from './LiquidGlassSheetFrame';
import { ShareLyricsSheet } from './ShareLyricsSheet';
import { ShareSongSheet } from './ShareSongSheet';
import { SongOptionsMenuSheet } from './SongOptionsMenuSheet';

// ---------------------------------------------------------------------------
// VIEW CREDITS SHEET (Artist, Album, Release Year, Label from iTunes metadata)
// ---------------------------------------------------------------------------
const TrackCreditsSheet: React.FC<{
  track: Track;
  onClose: () => void;
  onBack: () => void;
}> = ({ track, onClose, onBack }) => {
  const cleanTitle = cleanShareTitle(track.title, track.artistName);
  const [loading, setLoading] = useState(true);
  const [credits, setCredits] = useState({
    artist: track.artistName || 'Unknown Artist',
    album: cleanAlbumSubtitle(track.albumTitle) || track.albumTitle || `${cleanTitle} — Single`,
    releaseYear: extractReleaseYear(track.createdAt) || '—',
    label: track.rights?.rightsHolder || 'Official Release',
    genre: track.genre || 'Music',
    durationSeconds: track.durationSeconds || 210,
  });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void aurixApi
      .fetchTrackCredits(track, controller.signal)
      .then((res) => {
        if (res.credits) {
          setCredits({
            artist: res.credits.artist,
            album: res.credits.album,
            releaseYear: res.credits.releaseYear,
            label: res.credits.label,
            genre: res.credits.genre,
            durationSeconds: res.credits.durationSeconds,
          });
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [track]);

  const rows = [
    { label: 'Song', value: cleanTitle },
    { label: 'Artist', value: credits.artist },
    { label: 'Album', value: credits.album },
    { label: 'Release Year', value: credits.releaseYear },
    { label: 'Label', value: credits.label },
    { label: 'Genre', value: credits.genre },
    { label: 'Duration', value: formatDuration(credits.durationSeconds) },
  ];

  return (
    <LiquidGlassSheetFrame
      track={track}
      ariaLabel={`Credits for ${cleanTitle}`}
      testId="track-credits-sheet"
      onClose={onClose}
    >
      <div className="flex items-center justify-between gap-2 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to song options"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h2 className="text-[16px] font-bold text-white">Credits</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Credits"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="h-px w-full bg-white/15 mb-3" role="separator" />

      <div className="flex items-center gap-3.5 px-1.5 pb-4">
        <Artwork
          src={track.coverUrl}
          alt={`${cleanTitle} artwork`}
          className="w-14 h-14 shrink-0 ring-1 ring-white/20"
          rounded="xl"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-white truncate">{cleanTitle}</p>
          <p className="text-xs text-white/75 truncate">{credits.artist}</p>
        </div>
        {loading && <Loader2 className="w-4 h-4 text-white/60 animate-spin shrink-0" />}
      </div>

      <dl className="divide-y divide-white/10 px-1.5 pb-2">
        {rows.map((row) => (
          <div key={row.label} className="py-3 flex items-baseline justify-between gap-4">
            <dt className="text-xs text-white/60 shrink-0">{row.label}</dt>
            <dd className="text-sm font-medium text-white text-right truncate">{row.value}</dd>
          </div>
        ))}
      </dl>
    </LiquidGlassSheetFrame>
  );
};

// ---------------------------------------------------------------------------
// ADD TO A PLAYLIST PICKER SHEET (with inline "New playlist" creation)
// ---------------------------------------------------------------------------
const AddToPlaylistSheet: React.FC<{
  track: Track;
  onClose: () => void;
  onBack: () => void;
}> = ({ track, onClose, onBack }) => {
  const {
    user,
    guestId,
    playlists,
    createPlaylist,
    updatePlaylist,
    recordListeningEvent,
    setAuthModalOpen,
    pushToast,
  } = useAurixStore();

  const cleanTitle = cleanShareTitle(track.title, track.artistName);
  const [creatingNew, setCreatingNew] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const recordPlaylistAdd = () => {
    recordListeningEvent({
      id: `hist-${Date.now()}`,
      userId: user?.id || guestId,
      trackId: track.id,
      progressSeconds: track.durationSeconds,
      durationSeconds: track.durationSeconds,
      eventType: 'playlist_add',
      qualified: true,
      skipped: false,
      playedAt: new Date().toISOString(),
      trackSnapshot: track,
    });
    void aurixApi
      .recordPlay(track.id, track.durationSeconds, false, {
        durationSeconds: track.durationSeconds,
        eventType: 'playlist_add',
        trackSnapshot: track,
      })
      .catch(() => {});
  };

  const handleAddToExisting = async (playlistId: string, playlistTitle: string, existingIds: string[]) => {
    if (submitting) return;
    if (!user) {
      pushToast('Sign in to save tracks to playlists');
      setAuthModalOpen(true);
      return;
    }
    setSubmitting(true);
    try {
      const nextIds = existingIds.includes(track.id) ? existingIds : [...existingIds, track.id];
      await updatePlaylist(playlistId, { trackIds: nextIds });
      recordPlaylistAdd();
      triggerHapticTap(12);
      pushToast(`Added to "${playlistTitle}"`);
      onClose();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Sign in to edit playlists', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || submitting) return;
    if (!user) {
      pushToast('Sign in to create playlists');
      setAuthModalOpen(true);
      return;
    }
    setSubmitting(true);
    try {
      const created = await createPlaylist({
        title,
        isPublic: false,
        coverUrl: track.coverUrl,
        trackIds: [track.id],
      });
      if (created) {
        recordPlaylistAdd();
        triggerHapticTap(14);
        pushToast(`Created "${created.title}" with "${cleanTitle}"`);
        onClose();
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not create playlist.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LiquidGlassSheetFrame
      track={track}
      ariaLabel={`Add ${cleanTitle} to a playlist`}
      testId="playlist-picker-sheet"
      onClose={onClose}
    >
      <div className="flex items-center justify-between gap-2 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to song options"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h2 className="text-[16px] font-bold text-white">Add to a Playlist</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Playlist Picker"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="h-px w-full bg-white/15 mb-3" role="separator" />

      {/* New playlist button or inline form */}
      {!creatingNew ? (
        <button
          type="button"
          onClick={() => setCreatingNew(true)}
          data-testid="playlist-picker-new-button"
          className="liquid-glass-row w-full px-3 flex items-center gap-3.5 text-left text-[15px] font-semibold text-[#ffb347] mb-2"
        >
          <span className="w-9 h-9 rounded-xl bg-[#ffb347]/20 border border-[#ffb347]/40 flex items-center justify-center shrink-0">
            <Plus className="w-4 h-4 text-[#ffb347]" />
          </span>
          <span>New playlist</span>
        </button>
      ) : (
        <form onSubmit={handleCreateNew} className="mb-3 p-3 rounded-2xl bg-white/10 border border-white/15 space-y-2.5">
          <label htmlFor="aurix-new-pl-name" className="block text-xs font-medium text-white/80">
            New playlist name
          </label>
          <input
            id="aurix-new-pl-name"
            type="text"
            autoFocus
            maxLength={60}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Late Night Drive"
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/30 border border-white/20 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#ffb347]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreatingNew(false)}
              className="min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-white/75 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!newTitle.trim() || submitting}
              className="min-h-[40px] px-4 rounded-xl bg-[#ffb347] text-[#111114] text-xs font-semibold disabled:opacity-40"
            >
              {submitting ? 'Creating…' : 'Create & Add'}
            </button>
          </div>
        </form>
      )}

      {/* Existing playlists */}
      <div className="space-y-1 max-h-[42dvh] overflow-y-auto">
        {playlists.length === 0 ? (
          <p className="text-xs text-white/65 text-center py-6">
            No playlists yet. Tap “New playlist” above to create one.
          </p>
        ) : (
          playlists.map((pl) => {
            const alreadyAdded = pl.trackIds.includes(track.id);
            return (
              <button
                key={pl.id}
                type="button"
                disabled={submitting}
                onClick={() => void handleAddToExisting(pl.id, pl.title, pl.trackIds)}
                className="liquid-glass-row w-full px-3 flex items-center gap-3.5 text-left"
              >
                <span className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0 text-white/80">
                  <ListMusic className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-white truncate">{pl.title}</span>
                  <span className="block text-[11px] text-white/60">
                    {pl.trackIds.length} {pl.trackIds.length === 1 ? 'song' : 'songs'}
                  </span>
                </span>
                {alreadyAdded && <Check className="w-4 h-4 text-[#ffb347] shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </LiquidGlassSheetFrame>
  );
};

// ---------------------------------------------------------------------------
// SHARED TRACK DEEP LINK PREVIEW (/?track=<id>)
// Shows art, title, artist, and a Play button; prompts guests to sign in.
// ---------------------------------------------------------------------------
export const TrackDeepLinkModal: React.FC<{
  track: Track | null;
  onClose: () => void;
}> = ({ track, onClose }) => {
  const { user, setAuthModalOpen, openShareSong, mergeCatalogTracks } = useAurixStore();
  const { playTrack, openNowPlaying } = usePlayer();

  if (!track) return null;

  const cleanTitle = cleanShareTitle(track.title, track.artistName);
  const albumLine = cleanAlbumSubtitle(track.albumTitle, cleanTitle, track.artistName);

  const handlePlay = () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    mergeCatalogTracks([track]);
    playTrack(track);
    openNowPlaying();
    onClose();
  };

  return (
    <LiquidGlassSheetFrame
      track={track}
      ariaLabel={`Shared song preview: ${cleanTitle}`}
      testId="track-deeplink-preview"
      onClose={onClose}
    >
      <div className="flex items-center justify-between pb-1">
        <span className="text-xs font-semibold tracking-[0.18em] text-[#ffb347] uppercase pl-1">
          Shared on AURIX
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close shared song preview"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex flex-col items-center text-center pt-2 pb-3 px-2">
        <Artwork
          src={track.coverUrl}
          alt={`${cleanTitle} cover art`}
          className="w-44 h-44 shadow-[0_22px_48px_-14px_rgba(0,0,0,0.8)] ring-1 ring-white/25"
          rounded="2xl"
        />
        <h2 className="mt-4 text-xl font-bold text-white leading-snug max-w-full truncate">
          {cleanTitle}
        </h2>
        <p className="text-sm text-white/80 mt-0.5 truncate max-w-full">
          {track.artistName}
        </p>
        {albumLine && (
          <p className="text-xs text-white/60 mt-0.5 truncate max-w-full">
            {albumLine}
          </p>
        )}

        <div className="mt-5 w-full space-y-2.5">
          {user ? (
            <button
              type="button"
              onClick={handlePlay}
              data-testid="deeplink-play-button"
              className="w-full min-h-[48px] rounded-2xl bg-[#ffb347] text-[#111114] font-semibold text-sm flex items-center justify-center gap-2 shadow-lg"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Play on AURIX</span>
            </button>
          ) : (
            <>
              <p className="text-xs text-white/80">
                Sign in to AURIX to play this song and save it to your library.
              </p>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                data-testid="deeplink-signin-button"
                className="w-full min-h-[48px] rounded-2xl bg-[#ffb347] text-[#111114] font-semibold text-sm flex items-center justify-center gap-2 shadow-lg"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In to Play</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              onClose();
              openShareSong(track);
            }}
            className="liquid-glass-row w-full min-h-[46px] flex items-center justify-center gap-2 text-xs font-medium text-white/90 border border-white/15"
          >
            <Share2 className="w-4 h-4 text-[#ffb347]" />
            <span>Share Card</span>
          </button>
        </div>
      </div>
    </LiquidGlassSheetFrame>
  );
};

// ---------------------------------------------------------------------------
// UNIFIED SHEET HOST (renders at most ONE Liquid Glass sheet at a time)
// ---------------------------------------------------------------------------
export const SongSheetsHost: React.FC = () => {
  const { activeSheet, closeActiveSheet, openSongMenu, openShareLyrics } = useAurixStore();

  return (
    <AnimatePresence mode="wait">
      {activeSheet?.kind === 'song-menu' && (
        <SongOptionsMenuSheet
          key={`menu-${activeSheet.track.id}`}
          track={activeSheet.track}
          onClose={closeActiveSheet}
        />
      )}
      {activeSheet?.kind === 'share-song' && (
        <ShareSongSheet
          key={`share-${activeSheet.track.id}-${activeSheet.lyricLines?.length ?? 0}`}
          track={activeSheet.track}
          lyricLines={activeSheet.lyricLines}
          onClose={closeActiveSheet}
          onBack={() =>
            activeSheet.lyricLines && activeSheet.lyricLines.length > 0
              ? openShareLyrics(activeSheet.track)
              : openSongMenu(activeSheet.track)
          }
        />
      )}
      {activeSheet?.kind === 'share-lyrics' && (
        <ShareLyricsSheet
          key={`lyrics-${activeSheet.track.id}`}
          track={activeSheet.track}
          onClose={closeActiveSheet}
          onBack={() => openSongMenu(activeSheet.track)}
        />
      )}
      {activeSheet?.kind === 'credits' && (
        <TrackCreditsSheet
          key={`credits-${activeSheet.track.id}`}
          track={activeSheet.track}
          onClose={closeActiveSheet}
          onBack={() => openSongMenu(activeSheet.track)}
        />
      )}
      {activeSheet?.kind === 'playlist-picker' && (
        <AddToPlaylistSheet
          key={`pl-${activeSheet.track.id}`}
          track={activeSheet.track}
          onClose={closeActiveSheet}
          onBack={() => openSongMenu(activeSheet.track)}
        />
      )}
    </AnimatePresence>
  );
};

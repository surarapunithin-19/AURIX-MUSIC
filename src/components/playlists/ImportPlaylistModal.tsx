import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, Link2, Loader2, Music2, Trash2, X } from 'lucide-react';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { ImportedPlaylistPreview, Track } from '../../types/aurix';
import { formatDuration } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';

interface ImportPlaylistModalProps {
  open: boolean;
  onClose: () => void;
}

export const ImportPlaylistModal: React.FC<ImportPlaylistModalProps> = ({ open, onClose }) => {
  const { user, setAuthModalOpen, mergeCatalogTracks, applySyncedPlaylist, openPlaylist, pushToast } =
    useAurixStore();

  const [urlInput, setUrlInput] = useState('');
  const [fetching, setFetching] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportedPlaylistPreview | null>(null);
  const [playlistTitle, setPlaylistTitle] = useState('');
  const [selectedTracks, setSelectedTracks] = useState<Track[]>([]);

  useEffect(() => {
    if (!open) {
      setError(null);
      setPreview(null);
      setSelectedTracks([]);
      setUrlInput('');
      setPlaylistTitle('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleFetchPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onClose();
      setAuthModalOpen(true);
      pushToast('Sign in to import playlists');
      return;
    }
    const clean = urlInput.trim();
    if (!clean) {
      setError('Paste a YouTube or YouTube Music playlist link.');
      return;
    }
    setFetching(true);
    setError(null);
    try {
      const res = await aurixApi.previewPlaylistImport(clean);
      setPreview(res.preview);
      setPlaylistTitle(res.preview.title || 'Imported Playlist');
      setSelectedTracks(res.preview.tracks || []);
    } catch (err) {
      setPreview(null);
      setSelectedTracks([]);
      setError(err instanceof Error ? err.message : 'Unable to import playlist.');
    } finally {
      setFetching(false);
    }
  };

  const handleRemoveTrack = (trackId: string) => {
    setSelectedTracks((prev) => prev.filter((t) => t.id !== trackId));
  };

  const handleCommitImport = async () => {
    if (!preview || committing || selectedTracks.length === 0) return;
    const cleanTitle = playlistTitle.trim() || preview.title || 'Imported Playlist';
    setCommitting(true);
    setError(null);
    try {
      const res = await aurixApi.commitPlaylistImport({
        title: cleanTitle.slice(0, 80),
        description: `Imported from YouTube playlist (${selectedTracks.length} songs).`,
        tracks: selectedTracks,
      });
      mergeCatalogTracks(selectedTracks);
      applySyncedPlaylist(res.playlist);
      openPlaylist(res.playlist.id);
      pushToast(`Imported "${res.playlist.title}" (${res.importedCount} songs)`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save imported playlist.');
    } finally {
      setCommitting(false);
    }
  };

  const unplayableItems = preview ? preview.items.filter((item) => !item.playable) : [];

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import playlist from link"
      data-testid="import-playlist-modal"
      className="fixed inset-0 z-[115] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'rgba(18, 18, 24, 0.84)',
          backdropFilter: 'blur(36px) saturate(1.75)',
          WebkitBackdropFilter: 'blur(36px) saturate(1.75)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.28), 0 24px 64px rgba(0,0,0,0.72)',
        }}
        className="w-full max-w-xl rounded-t-[28px] sm:rounded-[28px] border border-white/20 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-h-[90dvh] flex flex-col gap-4"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden shrink-0" />

        <div className="flex items-start justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-[#FFB347] font-semibold">
              <Link2 className="w-3.5 h-3.5" />
              <span>YouTube &amp; YT Music</span>
            </div>
            <h2 className="text-lg font-semibold text-white mt-0.5">Import Playlist</h2>
            <p className="text-xs text-[#A0A0AA] mt-0.5">
              Up to 100 songs per playlist ·{' '}
              {preview
                ? `${preview.remainingDailyImports} / ${preview.dailyLimit} imports left today`
                : '5 imports per day'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleFetchPreview(e)} className="flex flex-col sm:flex-row gap-2 shrink-0">
          <label htmlFor="import-playlist-url" className="sr-only">
            YouTube or YouTube Music playlist link
          </label>
          <input
            id="import-playlist-url"
            type="url"
            data-testid="import-playlist-url-input"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              setError(null);
            }}
            placeholder="https://music.youtube.com/playlist?list=PL..."
            className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-white/[0.06] border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-[#8E8E98] focus:outline-none focus:border-white/40"
          />
          <button
            type="submit"
            disabled={fetching}
            data-testid="import-playlist-fetch-btn"
            className="glass-tap min-h-[44px] px-5 py-2 rounded-xl bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0"
          >
            {fetching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{fetching ? 'Scanning…' : 'Preview'}</span>
          </button>
        </form>

        {error && (
          <div
            role="alert"
            data-testid="import-playlist-error"
            className="rounded-2xl bg-red-500/15 border border-red-400/30 p-3.5 flex items-start gap-2.5 text-xs text-red-100 shrink-0"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
            <span>{error}</span>
          </div>
        )}

        {preview && (
          <>
            <div className="space-y-1.5 shrink-0">
              <label htmlFor="import-playlist-title" className="block text-[11px] text-[#A0A0AA]">
                Playlist name
              </label>
              <input
                id="import-playlist-title"
                type="text"
                maxLength={80}
                value={playlistTitle}
                onChange={(e) => setPlaylistTitle(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-white/[0.06] border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-white/35"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-[#C4C4CE] shrink-0">
              <span>
                {selectedTracks.length} {selectedTracks.length === 1 ? 'song' : 'songs'} ready to import
              </span>
              {unplayableItems.length > 0 && (
                <span className="text-[11px] text-[#FFB347]">
                  {unplayableItems.length} unavailable skipped
                </span>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] pr-1 min-h-0">
              {selectedTracks.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#9A9AA6] space-y-2">
                  <Music2 className="w-6 h-6 mx-auto text-[#707078]" />
                  <p>No songs selected. Paste another playlist link to preview.</p>
                </div>
              ) : (
                selectedTracks.map((track, idx) => (
                  <div
                    key={`${track.id}-${idx}`}
                    data-testid={`import-preview-row-${idx}`}
                    className="flex items-center gap-2.5 py-2"
                  >
                    <Artwork src={track.coverUrl} alt={track.title} className="w-10 h-10 shrink-0" rounded="lg" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-white truncate">{track.title}</p>
                      <p className="text-[11px] text-[#9A9AA6] truncate">
                        {track.artistName}
                        {track.durationSeconds ? ` · ${formatDuration(track.durationSeconds)}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveTrack(track.id)}
                      aria-label={`Remove ${track.title} from import`}
                      data-testid={`import-remove-track-${idx}`}
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-[#A0A0AA] hover:text-red-300 hover:bg-red-500/15 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] text-xs text-[#D4D4DC] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="import-playlist-commit-btn"
                disabled={committing || selectedTracks.length === 0}
                onClick={() => void handleCommitImport()}
                className="glass-tap min-h-[44px] inline-flex items-center gap-1.5 px-5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-45"
              >
                {committing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>
                  {committing ? 'Importing…' : `Import ${selectedTracks.length} songs`}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

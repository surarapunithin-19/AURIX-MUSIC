import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Play, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { AiPlaylistItem, AiPlaylistResult, Track } from '../../types/aurix';
import { formatDuration } from '../../utils/audioSync';
import { Artwork } from '../common/Artwork';

interface CreateAiPlaylistModalProps {
  open: boolean;
  onClose: () => void;
}

const PROMPT_EXAMPLES = [
  'late night drive, Telugu and Tamil',
  'rainy monsoon acoustic Hindi and indie ballads',
  'high energy midnight workout electronic',
];

export const CreateAiPlaylistModal: React.FC<CreateAiPlaylistModalProps> = ({ open, onClose }) => {
  const { mergeCatalogTracks, createPlaylist, openPlaylist, pushToast } = useAurixStore();
  const { playTrack } = usePlayer();

  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<AiPlaylistResult | null>(null);
  const [editableTitle, setEditableTitle] = useState('');
  const [items, setItems] = useState<AiPlaylistItem[]>([]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleGenerate = async (targetPrompt?: string) => {
    const clean = (targetPrompt ?? prompt).trim();
    if (!clean) return;
    if (targetPrompt) setPrompt(targetPrompt);
    setLoading(true);
    setError(null);
    try {
      const res = await aurixApi.generateAiPlaylist(clean);
      setDraft(res);
      setEditableTitle(res.title);
      setItems(res.items);
      if (res.tracks.length > 0) {
        mergeCatalogTracks(res.tracks);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not generate AI playlist. Check server configuration and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const playableTracks: Track[] = items
    .map((item) => item.track)
    .filter((t): t is Track => Boolean(t));

  const handleSave = async () => {
    if (!draft) return;
    const finalTitle = editableTitle.trim() || draft.title || 'AI Playlist';
    if (playableTracks.length === 0) {
      pushToast('No playable tracks left to save in this playlist.', 'error');
      return;
    }
    setSaving(true);
    try {
      mergeCatalogTracks(playableTracks);
      const created = await createPlaylist({
        title: finalTitle,
        description: draft.description,
        isPublic: false,
        coverUrl: playableTracks[0]?.coverUrl,
        trackIds: playableTracks.map((t) => t.id),
      });
      if (created) {
        onClose();
        openPlaylist(created.id);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save playlist', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Create Playlist with AI"
          data-testid="create-ai-playlist-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            initial={{ y: 36, opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col liquid-glass-sheet rounded-t-[28px] sm:rounded-[28px] overflow-hidden"
          >
            {/* Header (supports mobile swipe-down dismiss) */}
            <motion.div
              drag="y"
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.45 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 70 || info.velocity.y > 420) onClose();
              }}
              className="touch-none px-5 pt-2.5 pb-4 border-b border-white/10 shrink-0"
            >
              <div className="sm:hidden w-10 h-1 rounded-full bg-white/25 mx-auto mb-3" />
              <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full liquid-glass-pill flex items-center justify-center text-[#F5F5F5]">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#F5F5F5]">Create Playlist with AI</h2>
                  <p className="text-xs text-[#A0A0A0]">
                    Describe a mood, languages, or vibe — remove any track before saving.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI playlist creator"
                className="w-10 h-10 rounded-full liquid-glass-pill flex items-center justify-center text-[#B5B5B5] hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
              </div>
            </motion.div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleGenerate();
                }}
                className="space-y-3"
              >
                <label htmlFor="ai-playlist-prompt" className="block text-xs text-[#A8A8A8]">
                  What kind of playlist should we build?
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="ai-playlist-prompt"
                    type="text"
                    maxLength={240}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="e.g. late night drive, Telugu and Tamil"
                    className="flex-1 min-h-[44px] rounded-xl bg-[#111111] border border-white/15 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/35"
                  />
                  <button
                    type="submit"
                    disabled={loading || prompt.trim().length < 2}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40 whitespace-nowrap flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Curating…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Generate</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PROMPT_EXAMPLES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      disabled={loading}
                      onClick={() => void handleGenerate(ex)}
                      className="px-3 py-1.5 rounded-full bg-[#151518] border border-white/10 text-xs text-[#B5B5B5] hover:text-white hover:border-white/25 transition-colors"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </form>

              {error && (
                <div
                  role="alert"
                  className="p-4 rounded-2xl bg-[#181214] border border-white/15 text-xs text-[#F5F5F5]"
                >
                  {error}
                </div>
              )}

              {loading && (
                <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#F5F5F5]" />
                  <p className="text-sm text-[#D5D5D5]">Matching songs to playable catalog streams…</p>
                </div>
              )}

              {!loading && draft && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-[#111114] border border-white/10 space-y-2.5">
                    <label htmlFor="ai-playlist-title" className="block text-[11px] text-[#9A9A9A]">
                      Playlist Title
                    </label>
                    <input
                      id="ai-playlist-title"
                      type="text"
                      maxLength={80}
                      value={editableTitle}
                      onChange={(e) => setEditableTitle(e.target.value)}
                      className="w-full rounded-xl bg-[#18181C] border border-white/10 px-3 py-2 text-sm font-semibold text-[#F5F5F5] focus:outline-none focus:border-white/30"
                    />
                    <p className="text-xs text-[#A8A8A8]">{draft.description}</p>
                    <p className="text-[11px] font-mono-tabular text-[#8E8E8E]">
                      {items.length} tracks · {playableTracks.length} ready to stream
                    </p>
                  </div>

                  {items.length === 0 ? (
                    <p className="text-xs text-[#8E8E8E] text-center py-6">
                      All preview tracks were removed. Generate again to curate another mix.
                    </p>
                  ) : (
                    <div className="divide-y divide-white/[0.06] rounded-2xl bg-[#111111] border border-white/10 overflow-hidden">
                      {items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-white/[0.04]"
                        >
                          <Artwork
                            src={item.coverUrl}
                            alt={item.suggestedTitle}
                            className="w-11 h-11 shrink-0"
                            rounded="lg"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-[#F5F5F5] truncate">
                              {item.suggestedTitle}
                            </p>
                            <p className="text-xs text-[#A0A0A0] truncate">
                              {item.suggestedArtist} · {item.albumTitle}
                            </p>
                          </div>
                          <span className="hidden sm:inline-block text-[11px] font-mono-tabular text-[#8A8A8A] shrink-0">
                            {formatDuration(item.durationSeconds)}
                          </span>
                          {item.playable && item.track && (
                            <button
                              type="button"
                              onClick={() => playTrack(item.track!, playableTracks)}
                              aria-label={`Preview ${item.suggestedTitle}`}
                              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-[#F5F5F5] shrink-0"
                            >
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            aria-label={`Remove ${item.suggestedTitle} from AI preview`}
                            className="w-10 h-10 rounded-full flex items-center justify-center text-[#8E8E8E] hover:text-white hover:bg-white/10 shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Actions */}
            {draft && !loading && (
              <div className="px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#0C0C0E]/95 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={loading}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#18181B] border border-white/15 text-xs font-medium text-[#E5E5E5] hover:text-white"
                >
                  Regenerate
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={playableTracks.length === 0}
                    onClick={() => playableTracks[0] && playTrack(playableTracks[0], playableTracks)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#18181B] border border-white/15 text-xs font-medium text-[#F5F5F5] disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Play Mix</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving || playableTracks.length === 0}
                    onClick={() => void handleSave()}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40 flex items-center gap-1.5"
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Save Playlist</span>
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

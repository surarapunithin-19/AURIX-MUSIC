import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Heart,
  Link2,
  Lock,
  Play,
  Plus,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { aurixApi } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { Track } from '../types/aurix';
import { formatDuration, isPlayableYouTubeTrack, reorderList } from '../utils/audioSync';
import { dedupeRecentHistory } from '../utils/tasteEngine';
import { Artwork } from '../components/common/Artwork';
import { CreateAiPlaylistModal } from '../components/music/CreateAiPlaylistModal';
import { TrackRow } from '../components/music/TrackRow';
import { ImportPlaylistModal } from '../components/playlists/ImportPlaylistModal';

export const LibraryPlaylistsPage: React.FC<{ mode: 'library' | 'playlists' }> = ({ mode }) => {
  const {
    user,
    tracks,
    artists,
    playlists,
    favourites,
    libraryTrackIds,
    likedPlaylists,
    follows,
    listeningHistory,
    guestHistory,
    recordListeningEvent,
    selectedPlaylistId,
    openPlaylist,
    openArtist,
    createPlaylist,
    applySyncedPlaylist,
    duplicatePlaylist,
    likePlaylist,
    deletePlaylist,
    setAuthModalOpen,
    pushToast,
  } = useAurixStore();
  const { playTrack, toggleShuffle } = usePlayer();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [addingTrackId, setAddingTrackId] = useState('');
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Please enter a playlist title.');
      return;
    }
    try {
      const created = await createPlaylist({
        title: title.trim(),
        description: description.trim(),
        isPublic: false,
        isCollaborative: false,
      });
      if (created) {
        setTitle('');
        setDescription('');
        setShowCreateForm(false);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create playlist.');
    }
  };

  if (mode === 'library') {
    const trackMap = new Map<string, Track>();
    for (const t of tracks) {
      if (isPlayableYouTubeTrack(t) || t.source === 'itunes') trackMap.set(t.id, t);
    }
    const savedLibraryIds = Array.from(new Set([...libraryTrackIds, ...favourites]));
    const likedTrackObjs = savedLibraryIds
      .map((id) => trackMap.get(id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));
    const followedArtistObjs = Array.from(new Set(follows))
      .map((id) => artists.find((a) => a.id === id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
    const activeHistory = user ? listeningHistory : guestHistory;
    const historyTracks = dedupeRecentHistory(activeHistory, trackMap, {
      limit: 10,
      windowMs: 30 * 24 * 60 * 60 * 1000,
    }).map((item) => item.track);

    return (
      <div className="space-y-10 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Your Library</h1>
            <p className="text-sm text-[#A0A0A0] mt-1">
              Liked tracks, followed artists, playlists, and listening history.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              data-testid="import-playlist-button"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl liquid-glass-pill text-xs font-semibold text-[#F5F5F5] hover:bg-white/15 whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5 text-[#FFB347]" />
              <span>Import playlist</span>
            </button>
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              data-testid="create-with-ai-button"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl liquid-glass-pill text-xs font-semibold text-[#F5F5F5] hover:bg-white/15 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Create with AI</span>
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
              >
                Sign In to Sync Library
              </button>
            )}
          </div>
        </div>

        {/* Liked Tracks */}
        <section>
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-base font-semibold text-[#F5F5F5]">Liked Tracks</h2>
            <span className="text-xs font-mono-tabular text-[#666666]">
              {likedTrackObjs.length} saved
            </span>
          </div>
          {likedTrackObjs.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#111111] border border-white/10">
              <p className="text-sm text-[#F5F5F5]">No liked tracks yet</p>
              <p className="text-xs text-[#A0A0A0] mt-1">
                Tap the heart icon on any track to save it permanently to your library.
              </p>
            </div>
          ) : (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
              {likedTrackObjs.map((t, i) => (
                <TrackRow key={t.id} track={t} index={i} queueContext={likedTrackObjs} />
              ))}
            </div>
          )}
        </section>

        {/* Followed Artists */}
        <section>
          <h2 className="text-base font-semibold text-[#F5F5F5] mb-3">Followed Artists</h2>
          {followedArtistObjs.length === 0 ? (
            <p className="text-xs text-[#666666] p-5 rounded-2xl bg-[#111111] border border-white/10">
              Follow artists to receive new release notifications.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {followedArtistObjs.map((artist) => (
                <button
                  key={artist.id}
                  type="button"
                  onClick={() => openArtist(artist.id)}
                  className="p-4 rounded-2xl bg-[#111111] border border-white/10 hover:bg-[#171717] text-center"
                >
                  <Artwork src={artist.avatarUrl} alt={artist.name} className="w-16 h-16 mx-auto mb-2.5" rounded="full" />
                  <p className="text-sm font-medium text-[#F5F5F5] truncate">{artist.name}</p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Listening History */}
        <section>
          <h2 className="text-base font-semibold text-[#F5F5F5] mb-3">Listening History</h2>
          {historyTracks.length === 0 ? (
            <p className="text-xs text-[#666666] p-5 rounded-2xl bg-[#111111] border border-white/10">
              Your recent listening sessions will appear here once you sign in and play music.
            </p>
          ) : (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-2 divide-y divide-white/[0.06]">
              {historyTracks.map((t, i) => (
                <TrackRow key={`${t.id}-${i}`} track={t} index={i} queueContext={historyTracks} />
              ))}
            </div>
          )}
        </section>

        <CreateAiPlaylistModal open={aiModalOpen} onClose={() => setAiModalOpen(false)} />
        <ImportPlaylistModal open={importModalOpen} onClose={() => setImportModalOpen(false)} />
      </div>
    );
  }

  // PLAYLISTS VIEW (strictly owned & private per account)
  const ownPlaylists = user ? playlists.filter((p) => p.ownerId === user.id) : [];
  const activePlaylist =
    ownPlaylists.find((p) => p.id === selectedPlaylistId) || ownPlaylists[0] || null;
  const activeTracks = activePlaylist
    ? activePlaylist.trackIds
        .map((id) => tracks.find((t) => t.id === id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
    : [];
  const totalDurationSec = activeTracks.reduce((sum, t) => sum + t.durationSeconds, 0);
  const isOwner = Boolean(activePlaylist && user && activePlaylist.ownerId === user.id);
  const canEditActive = isOwner;

  const commitPlaylistTrackMutation = async (nextTrackIds: string[], successToast?: string) => {
    if (!activePlaylist) return;
    try {
      const res = await aurixApi.updatePlaylistTracks(
        activePlaylist.id,
        nextTrackIds,
        activePlaylist.revision
      );
      applySyncedPlaylist(res.playlist);
      if (successToast) {
        pushToast(successToast);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to update playlist tracks', 'error');
    }
  };

  if (!user) {
    return (
      <div className="space-y-8 pb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Playlists</h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            All playlists on AURIX are private to your account.
          </p>
        </div>
        <div className="liquid-glass rounded-2xl p-8 text-center space-y-4 max-w-lg">
          <Lock className="w-7 h-7 text-[#F5F5F5] mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#F5F5F5]">Sign in to view your playlists</h2>
            <p className="text-xs text-[#A0A0A0]">
              Your playlists are private to your account. To share songs live with friends, start or join a Jam Room.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
          >
            Sign In / Create Account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Playlists</h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            Your private collections. Share songs live anytime in a Jam Room.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            data-testid="import-playlist-button"
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl liquid-glass-pill text-xs font-semibold text-[#F5F5F5] hover:bg-white/15 whitespace-nowrap"
          >
            <Link2 className="w-4 h-4 text-[#FFB347]" />
            <span>Import playlist</span>
          </button>
          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            data-testid="create-with-ai-button"
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl liquid-glass-pill text-xs font-semibold text-[#F5F5F5] hover:bg-white/15 whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            <span>Create with AI</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((s) => !s)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>New Playlist</span>
          </button>
        </div>
      </div>

      {/* Create Playlist Form */}
      {showCreateForm && (
        <form onSubmit={handleCreate} className="liquid-glass rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Create New Private Playlist</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pl-title" className="block text-xs text-[#A0A0A0] mb-1.5">
                Title
              </label>
              <input
                id="pl-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Late Night Minimal"
                className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
              />
            </div>
            <div>
              <label htmlFor="pl-desc" className="block text-xs text-[#A0A0A0] mb-1.5">
                Description
              </label>
              <input
                id="pl-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Calm instrumental focus tracks"
                className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
              />
            </div>
          </div>

          <p className="flex items-center gap-1.5 text-xs text-[#8E8E98]">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Private to your account — only you can view or edit this playlist.</span>
          </p>

          {formError && <p className="text-xs text-[#F5F5F5]">{formError}</p>}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
            >
              Create Playlist
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-4 py-2 rounded-xl bg-[#171717] text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Split Layout: Playlist List + Active Playlist Details */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 space-y-2">
          {ownPlaylists.length === 0 ? (
            <div className="p-5 rounded-2xl bg-[#111111] border border-white/10 text-xs text-[#A0A0A0]">
              You have no playlists yet. Create one above to get started.
            </div>
          ) : (
            ownPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => openPlaylist(pl.id)}
                className={`w-full flex items-center gap-3 p-3 rounded-2xl border text-left transition-colors ${
                  activePlaylist?.id === pl.id
                    ? 'bg-[#171717] border-white/20'
                    : 'bg-[#111111] border-white/10 hover:bg-[#171717]'
                }`}
              >
                <Artwork src={pl.coverUrl} alt={pl.title} className="w-12 h-12" rounded="lg" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[#F5F5F5] truncate">{pl.title}</p>
                  <p className="text-xs text-[#666666] truncate">
                    {pl.trackIds.length} tracks · Private
                  </p>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8">
          {activePlaylist ? (
            <div className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row gap-5 items-start">
                <Artwork
                  src={activePlaylist.coverUrl}
                  alt={activePlaylist.title}
                  className="w-32 h-32 sm:w-40 sm:h-40"
                  rounded="2xl"
                />
                <div className="min-w-0 flex-1">
                  <p
                    data-testid="playlist-privacy-badge"
                    className="text-xs text-[#A0A0AA] flex items-center gap-1.5"
                  >
                    <Lock className="w-3 h-3" />
                    <span>Private Playlist</span>
                  </p>
                  <h2 className="text-2xl font-semibold text-[#F5F5F5] mt-1">
                    {activePlaylist.title}
                  </h2>
                  {activePlaylist.description && (
                    <p className="text-sm text-[#A0A0A0] mt-1.5">{activePlaylist.description}</p>
                  )}
                  <p className="text-xs text-[#666666] mt-2 font-mono-tabular">
                    By {activePlaylist.ownerName} · {activeTracks.length} tracks ·{' '}
                    {formatDuration(totalDurationSec)} · {activePlaylist.likeCount} likes
                  </p>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={activeTracks.length === 0}
                      onClick={() => activeTracks[0] && playTrack(activeTracks[0], activeTracks)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40"
                    >
                      <Play className="w-3.5 h-3.5 fill-[#080808]" />
                      <span>Play All</span>
                    </button>
                    <button
                      type="button"
                      disabled={activeTracks.length === 0}
                      onClick={() => {
                        if (activeTracks.length === 0) return;
                        toggleShuffle();
                        playTrack(activeTracks[0], activeTracks);
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020] disabled:opacity-40"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>Shuffle</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void likePlaylist(activePlaylist.id)}
                      aria-label="Like playlist"
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${
                          likedPlaylists.includes(activePlaylist.id)
                            ? 'fill-[#F5F5F5] text-[#F5F5F5]'
                            : ''
                        }`}
                      />
                      <span>Like</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void duplicatePlaylist(activePlaylist.id)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate</span>
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => void deletePlaylist(activePlaylist.id)}
                        aria-label={`Delete playlist ${activePlaylist.title}`}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Add Track Control */}
              {canEditActive && (
                <div className="pt-4 border-t border-white/10 flex flex-wrap items-center gap-2">
                  <label htmlFor="add-track-select" className="sr-only">
                    Add a track to this playlist
                  </label>
                  <select
                    id="add-track-select"
                    value={addingTrackId}
                    onChange={(e) => setAddingTrackId(e.target.value)}
                    className="flex-1 min-w-[200px] rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5]"
                  >
                    <option value="">Select a catalog track to add…</option>
                    {tracks
                      .filter((t) => !activePlaylist.trackIds.includes(t.id))
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} — {t.artistName}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={!addingTrackId || activePlaylist.trackIds.length >= 500}
                    onClick={async () => {
                      if (!addingTrackId) return;
                      await commitPlaylistTrackMutation(
                        [...activePlaylist.trackIds, addingTrackId],
                        'Track added to playlist'
                      );
                      const addedTrack = tracks.find((t) => t.id === addingTrackId);
                      if (addedTrack) {
                        recordListeningEvent({
                          id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          userId: user?.id || 'guest',
                          trackId: addedTrack.id,
                          playedAt: new Date().toISOString(),
                          progressSeconds: addedTrack.durationSeconds,
                          durationSeconds: addedTrack.durationSeconds,
                          skipped: false,
                          qualified: true,
                          eventType: 'playlist_add',
                          trackSnapshot: addedTrack,
                        });
                        if (user) {
                          void aurixApi
                            .recordPlay(addedTrack.id, addedTrack.durationSeconds, false, {
                              durationSeconds: addedTrack.durationSeconds,
                              eventType: 'playlist_add',
                              trackSnapshot: addedTrack,
                            })
                            .catch(() => {});
                        }
                      }
                      setAddingTrackId('');
                    }}
                    className="px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold disabled:opacity-40"
                  >
                    Add Track
                  </button>
                </div>
              )}

              {/* Tracks List with addedBy avatar & Reorder/Remove */}
              <div className="divide-y divide-white/[0.06]">
                {activeTracks.length === 0 ? (
                  <p className="text-xs text-[#666666] py-6 text-center">
                    This playlist has no tracks yet.
                  </p>
                ) : (
                  activeTracks.map((track, idx) => (
                    <div key={track.id} className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <TrackRow track={track} index={idx} queueContext={activeTracks} />
                      </div>
                      {canEditActive && (
                          <div className="flex items-center gap-1 pr-2 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                void commitPlaylistTrackMutation(
                                  reorderList(activePlaylist.trackIds, idx, idx - 1)
                                )
                              }
                              aria-label={`Move ${track.title} up`}
                              className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] disabled:opacity-25"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === activeTracks.length - 1}
                              onClick={() =>
                                void commitPlaylistTrackMutation(
                                  reorderList(activePlaylist.trackIds, idx, idx + 1)
                                )
                              }
                              aria-label={`Move ${track.title} down`}
                              className="w-8 h-8 flex items-center justify-center rounded-lg text-[#A0A0A0] hover:text-[#F5F5F5] disabled:opacity-25"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void commitPlaylistTrackMutation(
                                  activePlaylist.trackIds.filter((id) => id !== track.id)
                                )
                              }
                              aria-label={`Remove ${track.title} from playlist`}
                              className="w-8 h-8 flex items-center justify-center rounded-lg text-[#666666] hover:text-[#F5F5F5]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <CreateAiPlaylistModal open={aiModalOpen} onClose={() => setAiModalOpen(false)} />
      <ImportPlaylistModal open={importModalOpen} onClose={() => setImportModalOpen(false)} />
    </div>
  );
};

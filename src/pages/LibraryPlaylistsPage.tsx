import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Heart,
  Link2,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Shuffle,
  Sparkles,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { aurixApi } from '../services/api';
import { liveSyncService } from '../services/liveSyncService';
import { useAurixStore } from '../store/useAurixStore';
import type { Track } from '../types/aurix';
import { formatDuration, isPlayableYouTubeTrack, reorderList } from '../utils/audioSync';
import { buildPlaylistInviteUrl } from '../utils/deepLinkRoutes';
import { dedupeRecentHistory } from '../utils/tasteEngine';
import { Artwork } from '../components/common/Artwork';
import { UserAvatar } from '../components/common/UserAvatar';
import { CreateAiPlaylistModal } from '../components/music/CreateAiPlaylistModal';
import { TrackRow } from '../components/music/TrackRow';
import { ImportPlaylistModal } from '../components/playlists/ImportPlaylistModal';

export const LibraryPlaylistsPage: React.FC<{ mode: 'library' | 'playlists' }> = ({ mode }) => {
  const {
    user,
    tracks,
    artists,
    playlists,
    friends,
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
    updatePlaylist,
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
  const [isPublic, setIsPublic] = useState(true);
  const [isCollaborative, setIsCollaborative] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [addingTrackId, setAddingTrackId] = useState('');
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Collaborative playlist controls
  const [collabPanelOpen, setCollabPanelOpen] = useState(false);
  const [inviteUsername, setInviteUsername] = useState('');
  const [invitingUser, setInvitingUser] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);

  const activePlaylistForSync =
    mode === 'playlists'
      ? playlists.find((p) => p.id === selectedPlaylistId) || playlists[0] || null
      : null;

  useEffect(() => {
    if (!activePlaylistForSync?.id || !user) return;
    liveSyncService.subscribePlaylist(activePlaylistForSync.id);
    return () => {
      liveSyncService.unsubscribePlaylist(activePlaylistForSync.id);
    };
  }, [activePlaylistForSync?.id, user]);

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
        isPublic,
        isCollaborative,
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

  // PLAYLISTS VIEW
  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId) || playlists[0] || null;
  const activeTracks = activePlaylist
    ? activePlaylist.trackIds
        .map((id) => tracks.find((t) => t.id === id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
    : [];
  const totalDurationSec = activeTracks.reduce((sum, t) => sum + t.durationSeconds, 0);
  const isOwner = Boolean(activePlaylist && user && activePlaylist.ownerId === user.id);
  const isCollaborator = Boolean(
    activePlaylist &&
      user &&
      activePlaylist.isCollaborative &&
      activePlaylist.collaborators?.some((c) => c.userId === user.id)
  );
  const canEditActive = isOwner || isCollaborator;
  const collaborators = activePlaylist?.collaborators ?? [];
  const activeInviteUrl =
    activePlaylist?.inviteCode && typeof window !== 'undefined'
      ? buildPlaylistInviteUrl(window.location.origin, activePlaylist.inviteCode)
      : null;

  const commitPlaylistTrackMutation = async (nextTrackIds: string[], successToast?: string) => {
    if (!activePlaylist) return;
    try {
      const res = await aurixApi.updatePlaylistTracks(
        activePlaylist.id,
        nextTrackIds,
        activePlaylist.revision
      );
      applySyncedPlaylist(res.playlist);
      if (res.conflictMerged) {
        pushToast('Merged concurrent collaborator edits');
      } else if (successToast) {
        pushToast(successToast);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to update playlist tracks', 'error');
    }
  };

  const handleToggleCollaborative = async () => {
    if (!activePlaylist || !isOwner) return;
    try {
      await updatePlaylist(activePlaylist.id, {
        isCollaborative: !activePlaylist.isCollaborative,
      });
      pushToast(
        activePlaylist.isCollaborative
          ? 'Collaborative mode turned off'
          : 'Playlist is now collaborative'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update playlist', 'error');
    }
  };

  const handleInviteByUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlaylist || !inviteUsername.trim()) return;
    setInvitingUser(true);
    try {
      const res = await aurixApi.invitePlaylistCollaborator(activePlaylist.id, {
        username: inviteUsername.trim().replace(/^@/, ''),
      });
      applySyncedPlaylist(res.playlist);
      setInviteUsername('');
      pushToast(`Invited ${res.collaborator.displayName} to collaborate`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not invite user', 'error');
    } finally {
      setInvitingUser(false);
    }
  };

  const handleGenerateInviteLink = async (rotate = false) => {
    if (!activePlaylist || !isOwner) return;
    setLinkBusy(true);
    try {
      const res = await aurixApi.createPlaylistInviteLink(activePlaylist.id, rotate);
      applySyncedPlaylist(res.playlist);
      pushToast(rotate ? 'Invite link rotated' : 'Invite link ready');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not create invite link', 'error');
    } finally {
      setLinkBusy(false);
    }
  };

  const handleRevokeInviteLink = async () => {
    if (!activePlaylist || !isOwner) return;
    setLinkBusy(true);
    try {
      const res = await aurixApi.revokePlaylistInviteLink(activePlaylist.id);
      applySyncedPlaylist(res.playlist);
      pushToast('Invite link revoked');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not revoke invite link', 'error');
    } finally {
      setLinkBusy(false);
    }
  };

  const handleRemoveCollaborator = async (targetUserId: string, label: string) => {
    if (!activePlaylist) return;
    try {
      const res = await aurixApi.removePlaylistCollaborator(activePlaylist.id, targetUserId);
      applySyncedPlaylist(res.playlist);
      pushToast(targetUserId === user?.id ? 'Left collaborative playlist' : `Removed ${label}`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update collaborators', 'error');
    }
  };

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5]">Playlists</h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            Curate private, public, and collaborative collections.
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
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Create New Playlist</h2>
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

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#A0A0A0]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="accent-white"
              />
              <span>Public playlist</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isCollaborative}
                onChange={(e) => setIsCollaborative(e.target.checked)}
                className="accent-white"
              />
              <span>Collaborative (friends can add tracks)</span>
            </label>
          </div>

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
          {playlists.map((pl) => (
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
                  {pl.ownerName} · {pl.trackIds.length} tracks
                  {!pl.isPublic ? ' · Private' : ''}
                </p>
              </div>
            </button>
          ))}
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
                  <p className="text-xs text-[#666666] flex items-center gap-1.5">
                    {!activePlaylist.isPublic && <Lock className="w-3 h-3" />}
                    {activePlaylist.isCollaborative && <Users className="w-3 h-3" />}
                    <span>
                      {activePlaylist.isPublic ? 'Public Playlist' : 'Private Playlist'}
                      {activePlaylist.isCollaborative ? ' · Collaborative' : ''}
                    </span>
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
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            `${window.location.origin}/?playlist=${activePlaylist.id}`
                          );
                          pushToast('Playlist share link copied');
                        } catch {
                          pushToast('Share link ready');
                        }
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </button>
                    {isOwner && (
                      <>
                        <button
                          type="button"
                          data-testid="toggle-collaborative-btn"
                          onClick={() => void handleToggleCollaborative()}
                          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs transition-colors ${
                            activePlaylist.isCollaborative
                              ? 'bg-white/15 border-white/30 text-[#F5F5F5]'
                              : 'bg-[#171717] border-white/10 text-[#A0A0A0] hover:text-[#F5F5F5]'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>
                            {activePlaylist.isCollaborative ? 'Collaborative: On' : 'Make Collaborative'}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="manage-collaborators-btn"
                          onClick={() => setCollabPanelOpen((v) => !v)}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020]"
                        >
                          <Link2 className="w-3.5 h-3.5 text-[#FFB347]" />
                          <span>Invite ({collaborators.length}/20)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deletePlaylist(activePlaylist.id)}
                          aria-label={`Delete playlist ${activePlaylist.title}`}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </>
                    )}
                    {isCollaborator && !isOwner && user && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveCollaborator(user.id, 'yourself')}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-rose-300"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>Leave</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Collaborative Playlist Management Panel (Owner & Members) */}
              {(collabPanelOpen || activePlaylist.isCollaborative) && (
                <div
                  data-testid="collaborative-panel"
                  className="liquid-glass rounded-[22px] p-4 space-y-4 border border-white/15"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#FFB347]" />
                      <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#F5F5F7]">
                        Collaborators ({collaborators.length + 1} / 20)
                      </h3>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#9A9AA6]">
                      {activePlaylist.trackIds.length} / 500 tracks
                    </span>
                  </div>

                  {/* Collaborator pills */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-xs text-[#F5F5F7]">
                      <span>{activePlaylist.ownerName}</span>
                      <span className="text-[10px] text-[#FFB347]">Owner</span>
                    </span>
                    {collaborators.map((c) => (
                      <span
                        key={c.userId}
                        className="inline-flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-full bg-white/[0.08] border border-white/12 text-xs text-[#E5E5EC]"
                      >
                        <UserAvatar
                          avatarUrl={c.avatarUrl}
                          avatarId={c.avatarId}
                          displayName={c.displayName}
                          username={c.username}
                          className="w-5 h-5"
                          textClassName="text-[9px]"
                        />
                        <span>{c.displayName}</span>
                        {isOwner && (
                          <button
                            type="button"
                            aria-label={`Remove ${c.displayName}`}
                            onClick={() => void handleRemoveCollaborator(c.userId, c.displayName)}
                            className="ml-0.5 text-[#A0A0AA] hover:text-rose-300"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>

                  {/* Owner-only invite controls */}
                  {isOwner && (
                    <div className="space-y-3 pt-2 border-t border-white/10">
                      <form onSubmit={(e) => void handleInviteByUsername(e)} className="flex gap-2">
                        <input
                          type="text"
                          value={inviteUsername}
                          onChange={(e) => setInviteUsername(e.target.value)}
                          placeholder="Invite friend by @username…"
                          aria-label="Invite collaborator by username"
                          className="flex-1 min-w-0 min-h-[40px] rounded-xl bg-white/[0.06] border border-white/15 px-3 py-1.5 text-xs text-[#F5F5F7] placeholder:text-[#8E8E98] focus:outline-none focus:border-white/35"
                        />
                        <button
                          type="submit"
                          disabled={invitingUser || !inviteUsername.trim()}
                          className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-40 shrink-0"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{invitingUser ? 'Inviting…' : 'Invite'}</span>
                        </button>
                      </form>

                      {friends.filter((f) => !collaborators.some((c) => c.userId === f.id)).length >
                        0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-[#8E8E98]">Quick invite:</span>
                          {friends
                            .filter((f) => !collaborators.some((c) => c.userId === f.id))
                            .slice(0, 6)
                            .map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await aurixApi.invitePlaylistCollaborator(
                                      activePlaylist.id,
                                      { userId: f.id }
                                    );
                                    applySyncedPlaylist(res.playlist);
                                    pushToast(`Invited ${f.displayName}`);
                                  } catch (err) {
                                    pushToast(
                                      err instanceof Error ? err.message : 'Invite failed',
                                      'error'
                                    );
                                  }
                                }}
                                className="px-2.5 py-1 rounded-full bg-white/[0.08] border border-white/12 text-[11px] text-[#D8D8E2] hover:text-white"
                              >
                                + {f.displayName}
                              </button>
                            ))}
                        </div>
                      )}

                      {/* Revocable /p/<code> invite link */}
                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs text-[#C8C8D2]">
                            Revocable invite link (/p/code)
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!activeInviteUrl ? (
                              <button
                                type="button"
                                disabled={linkBusy}
                                data-testid="create-playlist-invite-link-btn"
                                onClick={() => void handleGenerateInviteLink(false)}
                                className="glass-tap min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-45"
                              >
                                <Link2 className="w-3.5 h-3.5" />
                                <span>Create invite link</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={linkBusy}
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(activeInviteUrl);
                                      setCopiedInviteLink(true);
                                      pushToast('Collaborative invite link copied');
                                      window.setTimeout(() => setCopiedInviteLink(false), 1800);
                                    } catch {
                                      pushToast(activeInviteUrl);
                                    }
                                  }}
                                  className="glass-tap min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white"
                                >
                                  {copiedInviteLink ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{copiedInviteLink ? 'Copied' : 'Copy link'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={linkBusy}
                                  onClick={() => void handleGenerateInviteLink(true)}
                                  className="glass-tap min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full liquid-glass-pill text-xs text-[#D8D8E2] hover:text-white"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>Rotate</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={linkBusy}
                                  onClick={() => void handleRevokeInviteLink()}
                                  className="glass-tap min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-full liquid-glass-pill text-xs text-rose-300 hover:bg-rose-500/20"
                                >
                                  <X className="w-3 h-3" />
                                  <span>Revoke</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        {activeInviteUrl && (
                          <p
                            data-testid="playlist-invite-url"
                            className="text-[11px] font-mono-tabular text-[#FFB347] bg-black/30 border border-white/10 rounded-xl px-3 py-2 truncate"
                          >
                            {activeInviteUrl}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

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
                  activeTracks.map((track, idx) => {
                    const attr = activePlaylist.trackAttribution?.[track.id];
                    return (
                      <div key={track.id} className="flex items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <TrackRow track={track} index={idx} queueContext={activeTracks} />
                        </div>
                        {activePlaylist.isCollaborative && attr && (
                          <div
                            title={`Added by ${attr.addedByName}`}
                            className="shrink-0 flex items-center gap-1 pr-1"
                          >
                            <UserAvatar
                              avatarUrl={attr.addedByAvatarUrl}
                              avatarId={attr.addedByAvatarId}
                              displayName={attr.addedByName}
                              className="w-6 h-6 ring-1 ring-white/20"
                              textClassName="text-[9px]"
                            />
                          </div>
                        )}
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
                    );
                  })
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

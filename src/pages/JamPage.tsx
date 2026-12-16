import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Copy,
  Flag,
  Loader2,
  LogOut,
  Pause,
  Play,
  Plus,
  QrCode,
  Radio,
  Search,
  Send,
  SkipForward,
  ThumbsUp,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { aurixApi } from '../services/api';
import { jamSyncService, type JamSyncSnapshot } from '../services/jamSyncService';
import { buildYouTubeFallbackUrl } from '../utils/audioMatching';
import { useAurixStore } from '../store/useAurixStore';
import type { JamFloatingReaction, Track } from '../types/aurix';
import {
  formatDuration,
  isPlayableYouTubeTrack,
  isResolvableCatalogTrack,
} from '../utils/audioSync';
import { buildJamJoinUrl } from '../utils/deepLinkRoutes';
import {
  getJamSkipThreshold,
  JAM_ALLOWED_REACTIONS,
  JAM_REACTION_COOLDOWN_MS,
} from '../utils/playerHelpers';
import { Artwork } from '../components/common/Artwork';
import { UserAvatar } from '../components/common/UserAvatar';
import { JamQrInviteModal } from '../components/jam/JamQrInviteModal';
import { JamQrScannerModal } from '../components/jam/JamQrScannerModal';

interface VisualReaction extends JamFloatingReaction {
  offsetPct: number;
}

export const JamPage: React.FC = () => {
  const {
    user,
    guestId,
    tracks,
    jamRooms,
    friends,
    bootstrap,
    mergeCatalogTracks,
    setAuthModalOpen,
    pushToast,
  } = useAurixStore();
  const { currentTime, duration, isPlaying } = usePlayer();

  const [jamSnap, setJamSnap] = useState<JamSyncSnapshot>(() => jamSyncService.getSnapshot());
  const [roomName, setRoomName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [allowControls, setAllowControls] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [creating, setCreating] = useState(false);

  // Floating reactions + brief per-user cooldown
  const [floatingReactions, setFloatingReactions] = useState<VisualReaction[]>([]);
  const [reactionCoolingDown, setReactionCoolingDown] = useState(false);

  // Request-a-song live search
  const [showRequestSearch, setShowRequestSearch] = useState(false);
  const [requestQuery, setRequestQuery] = useState('');
  const [requestSearching, setRequestSearching] = useState(false);
  const [requestRemoteSongs, setRequestRemoteSongs] = useState<Track[]>([]);
  const [resolvingRequestId, setResolvingRequestId] = useState<string | null>(null);
  const [qrInviteOpen, setQrInviteOpen] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);

  const actorId = user?.id || guestId;
  const actorName = user?.displayName || 'Guest Listener';
  const actorUsername = user?.username || guestId;
  const actorAvatar = user?.avatarUrl || '';

  useEffect(() => {
    return jamSyncService.subscribe(setJamSnap);
  }, []);

  useEffect(() => {
    const timers: number[] = [];
    const unsubscribe = jamSyncService.subscribeReactions((reaction) => {
      const seed = reaction.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      const offsetPct = 14 + (seed % 72);
      setFloatingReactions((prev) => [...prev.slice(-16), { ...reaction, offsetPct }]);
      const t = window.setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((item) => item.id !== reaction.id));
      }, 2400);
      timers.push(t);
    });
    return () => {
      unsubscribe();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // Debounced live song search inside Jam "Request a song"
  useEffect(() => {
    if (!showRequestSearch) return;
    const clean = requestQuery.trim();
    if (clean.length < 2) {
      setRequestRemoteSongs([]);
      setRequestSearching(false);
      return;
    }

    const controller = new AbortController();
    setRequestSearching(true);
    const timer = window.setTimeout(() => {
      aurixApi
        .searchGlobal(clean, controller.signal)
        .then((res) => {
          const playable = (res.songs || []).filter((t) => isResolvableCatalogTrack(t));
          setRequestRemoteSongs(playable);
        })
        .catch(() => {
          // Fallback cleanly to local catalog filter
        })
        .finally(() => {
          setRequestSearching(false);
        });
    }, 320);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [requestQuery, showRequestSearch]);

  const requestCandidates = useMemo(() => {
    const clean = requestQuery.trim().toLowerCase();
    const localFiltered = clean
      ? tracks.filter(
          (t) =>
            t.title.toLowerCase().includes(clean) ||
            t.artistName.toLowerCase().includes(clean) ||
            t.albumTitle.toLowerCase().includes(clean)
        )
      : tracks.slice(0, 8);

    const seen = new Set<string>();
    const combined: Track[] = [];
    for (const item of [...localFiltered, ...requestRemoteSongs]) {
      if (!isResolvableCatalogTrack(item) || seen.has(item.id)) continue;
      seen.add(item.id);
      combined.push(item);
      if (combined.length >= 16) break;
    }
    return combined;
  }, [requestQuery, tracks, requestRemoteSongs]);

  const joinRoomById = (roomId: string, roomCode?: string) => {
    if (!user) {
      setAuthModalOpen(true);
      pushToast('Sign in to join a Jam Room');
      return;
    }
    jamSyncService.connectToRoom({
      roomId,
      roomCode,
      userId: user.id,
      displayName: user.displayName,
      username: user.username,
      avatarUrl: user.avatarUrl || '',
    });
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      pushToast('Sign in to create a Jam Room');
      return;
    }
    if (!roomName.trim()) return;
    setCreating(true);
    try {
      const res = await aurixApi.createJamRoom({
        name: roomName.trim(),
        isPublic,
        allowParticipantControls: allowControls,
        initialTrackId: tracks[0]?.id,
      });
      setRoomName('');
      await bootstrap();
      joinRoomById(res.room.id, res.room.roomCode);
      pushToast(`Created Jam Room "${res.room.name}" (${res.room.roomCode})`);
      void useAurixStore.getState().syncAchievements();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to create Jam Room', 'error');
    } finally {
      setCreating(false);
    }
  };

  const joinByCodeValue = async (rawCode: string) => {
    if (!user) {
      setAuthModalOpen(true);
      pushToast('Sign in to join a Jam Room');
      return;
    }
    const clean = rawCode.trim();
    if (!clean) return;
    try {
      const res = await aurixApi.findJamRoomByCode(clean);
      setJoinCode('');
      joinRoomById(res.room.id, res.room.roomCode);
      pushToast(`Joined "${res.room.name}"`);
      void useAurixStore.getState().syncAchievements();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Room code not found', 'error');
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    await joinByCodeValue(joinCode);
  };

  const handleSendReaction = (emoji: string) => {
    if (reactionCoolingDown) return;
    setReactionCoolingDown(true);
    jamSyncService.send({ type: 'jam:react', emoji });
    window.setTimeout(() => {
      setReactionCoolingDown(false);
    }, JAM_REACTION_COOLDOWN_MS);
  };

  const handleRequestSong = async (track: Track) => {
    let targetTrack = track;
    if (!isPlayableYouTubeTrack(track)) {
      setResolvingRequestId(track.id);
      try {
        const res = await aurixApi.resolveTrackPlayback(track);
        if (!res.track || !isPlayableYouTubeTrack(res.track)) {
          const isQuota = Boolean(res.quotaLimited || res.reason === 'quota_exceeded');
          const message = isQuota
            ? 'Search limit reached for today, try again after 1:30 PM IST'
            : res.notice || "This song can't be played here";
          const href =
            res.youtubeUrl && /^https:\/\//i.test(res.youtubeUrl)
              ? res.youtubeUrl
              : buildYouTubeFallbackUrl({
                  title: track.title,
                  artistName: track.artistName,
                  youtubeVideoId: track.youtubeVideoId,
                  preferSearch: !isQuota,
                });
          pushToast(message, 'error', {
            action: { label: 'Open in YouTube', href, external: true },
            durationMs: 8500,
          });
          return;
        }
        targetTrack = res.track;
      } catch {
        pushToast("This song can't be played here", 'error', {
          action: {
            label: 'Open in YouTube',
            href: buildYouTubeFallbackUrl({
              title: track.title,
              artistName: track.artistName,
              youtubeVideoId: track.youtubeVideoId,
              preferSearch: true,
            }),
            external: true,
          },
          durationMs: 8500,
        });
        return;
      } finally {
        setResolvingRequestId(null);
      }
    }
    mergeCatalogTracks([targetTrack]);
    jamSyncService.send({ type: 'jam:queue-add', trackId: targetTrack.id, track: targetTrack });
    pushToast(`Requested "${targetTrack.title}"`);
  };

  const activeRoom = jamSnap.room;

  if (!activeRoom) {
    return (
      <div className="space-y-10 pb-8">
        <div>
          <p className="text-xs text-[#A0A0A0] tracking-wide">AURIX JAM</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F5] mt-1">
            Jam with Friends
          </h1>
          <p className="text-sm text-[#A0A0A0] mt-1 max-w-2xl">
            Real-time synchronized listening rooms powered by WebSockets and server-authoritative timestamps. All participants listen to authorized streams in sync.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Jam Room */}
          <form
            onSubmit={handleCreateRoom}
            className="lg:col-span-7 liquid-glass rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#F5F5F5]">Create a Jam Room</h2>
            <div>
              <label htmlFor="jam-room-name" className="block text-xs text-[#A0A0A0] mb-1.5">
                Room name
              </label>
              <input
                id="jam-room-name"
                type="text"
                required
                minLength={2}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="Midnight Minimal Session"
                className="w-full rounded-xl bg-[#111111] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
              />
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-[#A0A0A0]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="accent-white"
                />
                <span>Public room (discoverable in Search)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowControls}
                  onChange={(e) => setAllowControls(e.target.checked)}
                  className="accent-white"
                />
                <span>Allow participants to control playback</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={creating || !roomName.trim()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40"
            >
              {creating ? 'Opening Room…' : 'Create Jam Room'}
            </button>
          </form>

          {/* Join by Code */}
          <form
            onSubmit={handleJoinByCode}
            className="lg:col-span-5 bg-[#111111] border border-white/10 rounded-2xl p-6 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-3">
              <h2 className="text-base font-semibold text-[#F5F5F5]">Join with Room Code</h2>
              <p className="text-xs text-[#A0A0A0]">
                Enter an invitation code (for example, AURX-01) to join an existing synchronized room.
              </p>
              <div>
                <label htmlFor="jam-join-code" className="block text-xs text-[#A0A0A0] mb-1.5">
                  Room code
                </label>
                <input
                  id="jam-join-code"
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="AURX-01"
                  className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2.5 text-sm font-mono-tabular text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
                />
              </div>
            </div>
            <div className="space-y-2">
              <button
                type="submit"
                disabled={!joinCode.trim()}
                className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#171717] border border-white/15 text-xs font-semibold text-[#F5F5F5] hover:bg-[#202020] disabled:opacity-40"
              >
                Join Room
              </button>
              <button
                type="button"
                data-testid="jam-scan-qr-button"
                onClick={() => setQrScannerOpen(true)}
                className="glass-tap w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 rounded-xl liquid-glass-pill text-xs font-semibold text-[#F5F5F7] hover:bg-white/[0.16]"
              >
                <Camera className="w-4 h-4 text-[#FFB347]" />
                <span>Scan to join</span>
              </button>
            </div>
          </form>
        </div>

        <JamQrScannerModal
          open={qrScannerOpen}
          onClose={() => setQrScannerOpen(false)}
          onDetectedCode={(detectedCode) => {
            setQrScannerOpen(false);
            void joinByCodeValue(detectedCode);
          }}
        />

        {/* Public Active Jam Rooms */}
        <section>
          <div className="flex items-baseline justify-between mb-4">
            <h2 className="text-base font-semibold text-[#F5F5F5]">Active Public Rooms</h2>
            <span className="text-xs font-mono-tabular text-[#666666]">
              {jamRooms.length} live
            </span>
          </div>
          {jamRooms.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#111111] border border-white/10 text-center">
              <p className="text-sm text-[#F5F5F5]">No active public Jam Rooms right now.</p>
              <p className="text-xs text-[#A0A0A0] mt-1">Create one above to start listening together.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {jamRooms.map((room) => {
                const roomTrack =
                  tracks.find((t) => t.id === room.playback.currentTrackId) || room.activeTrack;
                return (
                  <div
                    key={room.id}
                    className="p-5 rounded-2xl bg-[#111111] border border-white/10 flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs font-mono-tabular text-[#666666]">
                        <span>{room.roomCode}</span>
                        <span>{room.participants.length} participants</span>
                      </div>
                      <h3 className="mt-2 text-base font-semibold text-[#F5F5F5] truncate">
                        {room.name}
                      </h3>
                      <p className="text-xs text-[#A0A0A0] mt-0.5 truncate">
                        Hosted by {room.hostName}
                      </p>
                      {roomTrack && (
                        <div className="mt-3 flex items-center gap-2.5 p-2 rounded-xl bg-[#171717]">
                          <Artwork src={roomTrack.coverUrl} alt={roomTrack.title} className="w-9 h-9" rounded="md" />
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[#F5F5F5] truncate">
                              {roomTrack.title}
                            </p>
                            <p className="text-[11px] text-[#666666] truncate">
                              {roomTrack.artistName}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => joinRoomById(room.id, room.roomCode)}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white transition-colors"
                    >
                      Join Room
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // LIVE JAM ROOM VIEW
  const isHost = activeRoom.hostId === actorId;
  const canControl = isHost || activeRoom.allowParticipantControls;
  const currentTrack =
    tracks.find((t) => t.id === activeRoom.playback.currentTrackId) ||
    activeRoom.activeTrack ||
    null;

  const connectedCount = Math.max(
    1,
    activeRoom.connectedCount ?? activeRoom.participants.length
  );
  const skipVotes = activeRoom.skipVotes ?? [];
  const hasVotedSkip = skipVotes.includes(actorId);
  const skipThreshold = getJamSkipThreshold(connectedCount);

  const handleCopyInvite = async () => {
    const inviteUrl = buildJamJoinUrl(window.location.origin, activeRoom.roomCode);
    try {
      await navigator.clipboard.writeText(inviteUrl);
      pushToast(`Invite link copied (${activeRoom.roomCode})`);
    } catch {
      pushToast(`Room code: ${activeRoom.roomCode}`);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    jamSyncService.send({ type: 'jam:chat', content: chatInput.trim() });
    setChatInput('');
  };

  const handleReportRoom = async () => {
    try {
      await aurixApi.submitReport({
        targetType: 'jam_room',
        targetId: activeRoom.id,
        reason: 'User flagged Jam Room activity for moderation review.',
      });
      pushToast('Report submitted to AURIX moderation');
    } catch {
      pushToast('Unable to submit report right now', 'error');
    }
  };

  return (
    <div className="relative space-y-6 pb-8">
      {/* Real-time Floating Reactions Layer across everyone's screen */}
      <div
        aria-live="off"
        data-testid="jam-floating-reactions-layer"
        className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
      >
        <AnimatePresence>
          {floatingReactions.map((item) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 0, scale: 0.7 }}
              animate={{ opacity: [0, 1, 1, 0], y: -260, scale: [0.8, 1.15, 1] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 2.3, ease: 'easeOut' }}
              style={{ left: `${item.offsetPct}%` }}
              className="absolute bottom-28 md:bottom-24 flex items-center gap-1.5 px-2.5 py-1 rounded-full liquid-glass-floating shadow-lg"
            >
              <span className="text-xl leading-none">{item.emoji}</span>
              <span className="text-[11px] font-medium text-[#F5F5F5] max-w-[90px] truncate">
                {item.userName}
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Room Header */}
      <div className="liquid-glass rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#A0A0A0]">
            <span
              className={`w-2 h-2 rounded-full ${
                jamSnap.status === 'connected' ? 'bg-[#F5F5F5]' : 'bg-[#666666]'
              }`}
              aria-hidden="true"
            />
            <span className="capitalize">{jamSnap.status}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-[#F5F5F5]">{activeRoom.roomCode}</span>
            <span aria-hidden="true">·</span>
            <span>Host: {activeRoom.hostName}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#F5F5F5] mt-1">
            {activeRoom.name}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="jam-qr-invite-button"
            onClick={() => setQrInviteOpen(true)}
            className="glass-tap min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Invite</span>
          </button>
          <button
            type="button"
            onClick={handleCopyInvite}
            className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020]"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy Link</span>
          </button>
          <button
            type="button"
            onClick={() => void handleReportRoom()}
            aria-label="Report Jam Room"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Report</span>
          </button>
          {isHost && (
            <button
              type="button"
              onClick={() => {
                jamSyncService.endRoom();
                void bootstrap();
              }}
              className="px-3.5 py-2 rounded-xl bg-[#202020] border border-white/15 text-xs text-[#F5F5F5] hover:bg-white/15"
            >
              End Room
            </button>
          )}
          <button
            type="button"
            onClick={() => jamSyncService.leaveRoom()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </div>

      {jamSnap.lastError && (
        <div role="alert" className="p-3.5 rounded-xl bg-[#171717] border border-white/15 text-xs text-[#F5F5F5]">
          {jamSnap.lastError}
        </div>
      )}

      {/* Room 2-Column Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Synchronized Playback, Live Reactions, & Shared Queue */}
        <div className="lg:col-span-7 space-y-6">
          {/* Synchronized Player Card */}
          <div className="bg-[#111111] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#666666]">
              <span className="flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[#F5F5F5]" />
                <span>Synchronized Session Playback</span>
              </span>
              {isHost && (
                <label className="flex items-center gap-2 text-[#A0A0A0] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeRoom.allowParticipantControls}
                    onChange={(e) =>
                      jamSyncService.send({
                        type: 'jam:toggle-controls',
                        allow: e.target.checked,
                      })
                    }
                    className="accent-white"
                  />
                  <span>Shared controls</span>
                </label>
              )}
            </div>

            {currentTrack ? (
              <div className="flex flex-col sm:flex-row items-center gap-5">
                <Artwork
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  className="w-28 h-28"
                  rounded="xl"
                />
                <div className="min-w-0 flex-1 w-full">
                  <h2 className="text-lg font-semibold text-[#F5F5F5] truncate">
                    {currentTrack.title}
                  </h2>
                  <p className="text-xs text-[#A0A0A0] truncate">
                    {currentTrack.artistName} · {currentTrack.albumTitle}
                  </p>

                  <div className="mt-3">
                    <input
                      type="range"
                      aria-label="Synchronized playback position"
                      min={0}
                      max={duration || currentTrack.durationSeconds}
                      step={0.5}
                      disabled={!canControl}
                      value={Math.min(currentTime, duration || currentTrack.durationSeconds)}
                      onChange={(e) =>
                        jamSyncService.send({
                          type: 'jam:seek',
                          positionSeconds: Number(e.target.value),
                        })
                      }
                      className="aurix-range w-full"
                    />
                    <div className="flex justify-between text-[11px] font-mono-tabular text-[#666666] mt-1">
                      <span>{formatDuration(currentTime)}</span>
                      <span>{formatDuration(duration || currentTrack.durationSeconds)}</span>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canControl}
                      onClick={() =>
                        jamSyncService.send({
                          type: isPlaying ? 'jam:pause' : 'jam:play',
                          trackId: currentTrack.id,
                        })
                      }
                      className="min-h-[40px] flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-40"
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5 fill-[#080808]" />
                          <span>Pause Room</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-[#080808]" />
                          <span>Play Synced</span>
                        </>
                      )}
                    </button>

                    {/* Vote-to-Skip (host skips instantly; members vote with >50% majority) */}
                    <button
                      type="button"
                      onClick={() => jamSyncService.send({ type: 'jam:vote-skip' })}
                      data-testid="jam-vote-skip-button"
                      className={`min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                        hasVotedSkip
                          ? 'bg-[#F5F5F5] text-[#080808] border-[#F5F5F5]'
                          : 'bg-[#171717] border-white/15 text-[#F5F5F5] hover:bg-[#222226]'
                      }`}
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      <span>{isHost ? 'Skip Track' : hasVotedSkip ? 'Voted Skip' : 'Skip'}</span>
                      {!isHost && (
                        <span className="ml-1 font-mono-tabular text-[11px] opacity-85">
                          {skipVotes.length}/{connectedCount} votes to skip
                        </span>
                      )}
                    </button>

                    {isHost && (
                      <span className="text-[11px] font-mono-tabular text-[#8E8E8E]">
                        {skipVotes.length}/{connectedCount} votes to skip (needs {skipThreshold})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#666666]">Add a track below to start playback.</p>
            )}

            {/* Live Reaction Bar */}
            <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#A0A0A0]">Send a live reaction</span>
              <div className="flex items-center gap-2" data-testid="jam-reaction-bar">
                {JAM_ALLOWED_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    disabled={reactionCoolingDown}
                    onClick={() => handleSendReaction(emoji)}
                    aria-label={`React ${emoji}`}
                    className="glass-tap w-11 h-11 rounded-full liquid-glass-pill text-lg flex items-center justify-center hover:scale-105 active:scale-95 transition-transform disabled:opacity-50"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Shared Queue & Song Request */}
          <div className="bg-[#111111] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#F5F5F5]">Shared Queue & Song Requests</h2>
                <p className="text-xs text-[#8E8E8E] font-mono-tabular">
                  {activeRoom.queue.length} queued
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRequestSearch((v) => !v)}
                data-testid="jam-request-song-button"
                className="min-h-[40px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
              >
                {showRequestSearch ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{showRequestSearch ? 'Close Search' : 'Request a song'}</span>
              </button>
            </div>

            {showRequestSearch && (
              <div className="p-3.5 rounded-2xl bg-[#161619] border border-white/15 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={requestQuery}
                    onChange={(e) => setRequestQuery(e.target.value)}
                    placeholder="Search any song or artist to queue…"
                    aria-label="Search song to request in Jam room"
                    className="w-full min-h-[44px] pl-9 pr-9 py-2 rounded-xl bg-[#101012] border border-white/10 text-xs text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
                  />
                  {requestSearching && (
                    <Loader2 className="w-4 h-4 animate-spin text-[#A0A0A0] absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto divide-y divide-white/[0.06] rounded-xl bg-[#111113] border border-white/[0.06]">
                  {requestCandidates.length === 0 ? (
                    <p className="text-xs text-[#8A8A8A] py-5 text-center">
                      No matching playable songs found.
                    </p>
                  ) : (
                    requestCandidates.map((track) => (
                      <div key={track.id} className="flex items-center gap-3 p-2.5">
                        <Artwork src={track.coverUrl} alt={track.title} className="w-9 h-9 shrink-0" rounded="md" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[#F5F5F5] truncate">{track.title}</p>
                          <p className="text-[11px] text-[#8E8E8E] truncate">{track.artistName}</p>
                        </div>
                        <button
                          type="button"
                          disabled={resolvingRequestId === track.id}
                          onClick={() => void handleRequestSong(track)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-50 shrink-0"
                        >
                          {resolvingRequestId === track.id ? 'Loading…' : 'Add'}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2">
              {activeRoom.queue.length === 0 ? (
                <p className="text-xs text-[#666666] py-4 text-center">
                  Queue is empty. Tap &quot;Request a song&quot; so anyone in the room can add tracks and vote.
                </p>
              ) : (
                activeRoom.queue.map((item, idx) => {
                  const track = item.track || tracks.find((t) => t.id === item.trackId);
                  if (!track) return null;
                  const voted = item.voterIds.includes(actorId);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-[#171717] border border-white/[0.06]"
                    >
                      <span className="text-xs font-mono-tabular text-[#666666] w-6 text-center shrink-0">
                        {idx === 0 ? 'Next' : idx + 1}
                      </span>
                      <Artwork src={track.coverUrl} alt={track.title} className="w-10 h-10 shrink-0" rounded="lg" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[#F5F5F5] truncate">{track.title}</p>
                        <p className="text-[11px] text-[#8A8A8A] truncate">
                          {track.artistName} · Requested by {item.addedByName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => jamSyncService.send({ type: 'jam:queue-vote', itemId: item.id })}
                        aria-label={`Vote for ${track.title}`}
                        className={`min-h-[36px] flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular border shrink-0 ${
                          voted
                            ? 'bg-[#F5F5F5] text-[#080808] border-[#F5F5F5]'
                            : 'bg-[#111111] text-[#A0A0A0] border-white/10 hover:text-[#F5F5F5]'
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" />
                        <span>{item.voterIds.length}</span>
                      </button>
                      {(isHost || item.addedByUserId === actorId) && (
                        <button
                          type="button"
                          onClick={() =>
                            jamSyncService.send({ type: 'jam:queue-remove', itemId: item.id })
                          }
                          aria-label={`Remove ${track.title} from Jam queue`}
                          className="w-9 h-9 flex items-center justify-center rounded-lg text-[#8A8A8A] hover:text-[#F5F5F5] shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right: Participants, Invites & Real-Time Chat */}
        <div className="lg:col-span-5 space-y-6">
          {/* Participants */}
          <div className="bg-[#111111] border border-white/10 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F5F5F5] flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>Participants ({activeRoom.participants.length})</span>
              </h2>
            </div>
            <div className="space-y-2 max-h-40 overflow-y-auto">
              {activeRoom.participants.map((p) => (
                <div key={p.userId} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      avatarUrl={p.avatarUrl}
                      avatarId={p.avatarId}
                      displayName={p.displayName}
                      username={p.username}
                      seed={p.userId}
                      className="w-8 h-8"
                      textClassName="text-[11px]"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#F5F5F5] truncate">{p.displayName}</p>
                      <p className="text-[11px] text-[#666666] truncate">
                        {p.isHost ? 'Host' : `@${p.username}`}
                      </p>
                    </div>
                  </div>
                  {isHost && !p.isHost && (
                    <button
                      type="button"
                      onClick={() =>
                        jamSyncService.send({ type: 'jam:remove-participant', targetUserId: p.userId })
                      }
                      aria-label={`Remove ${p.displayName} from room`}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-[#666666] hover:text-[#F5F5F5]"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {user && friends.length > 0 && (
              <div className="pt-3 border-t border-white/10">
                <p className="text-xs text-[#666666] mb-2">Invite friends</p>
                <div className="flex flex-wrap gap-1.5">
                  {friends.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={async () => {
                        try {
                          await aurixApi.inviteFriendToJam(activeRoom.id, f.id);
                          pushToast(`Invited ${f.displayName}`);
                        } catch (err) {
                          pushToast(
                            err instanceof Error ? err.message : 'Unable to invite friend',
                            'error'
                          );
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                    >
                      + {f.displayName}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Real-Time Chat */}
          <div className="bg-[#111111] border border-white/10 rounded-2xl p-5 flex flex-col h-[380px]">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h2 className="text-sm font-semibold text-[#F5F5F5]">Jam Chat</h2>
              <div className="flex items-center gap-1">
                {JAM_ALLOWED_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    disabled={reactionCoolingDown}
                    onClick={() => handleSendReaction(emoji)}
                    aria-label={`Send floating reaction ${emoji}`}
                    className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#171717] text-sm hover:bg-white/10 disabled:opacity-50"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
              {activeRoom.messages.map((m) => {
                const participantAvatar =
                  m.userAvatar ||
                  activeRoom.participants.find((p) => p.userId === m.userId)?.avatarUrl ||
                  '';
                return (
                  <div key={m.id} className="flex items-start gap-2.5 text-xs">
                    <UserAvatar
                      avatarUrl={participantAvatar}
                      displayName={m.userName}
                      seed={m.userId}
                      className="w-6 h-6 mt-0.5"
                      textClassName="text-[10px]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-[#F5F5F5] truncate">{m.userName}</span>
                        <span className="text-[10px] font-mono-tabular text-[#666666] shrink-0">
                          {new Date(m.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="text-[#A0A0A0] mt-0.5 break-words">{m.content}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleSendChat} className="pt-3 border-t border-white/10 flex gap-2">
              <label htmlFor="jam-chat-input" className="sr-only">
                Send a message to Jam Chat
              </label>
              <input
                id="jam-chat-input"
                type="text"
                maxLength={320}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Message the room…"
                className="flex-1 rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5] placeholder-[#666666] focus:outline-none focus:border-white/30"
              />
              <button
                type="submit"
                disabled={!chatInput.trim()}
                aria-label="Send Jam message"
                className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#F5F5F5] text-[#080808] disabled:opacity-35 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
      <JamQrInviteModal
        open={qrInviteOpen}
        onClose={() => setQrInviteOpen(false)}
        roomCode={activeRoom.roomCode}
        roomName={activeRoom.name}
      />
    </div>
  );
};

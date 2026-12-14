import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Award,
  Check,
  Flame,
  ListPlus,
  Loader2,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { aurixApi, type FriendSummary } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { AchievementBadge, FriendBlend } from '../../types/aurix';
import { Artwork } from '../common/Artwork';
import { UserAvatar } from '../common/UserAvatar';

interface FriendBlendModalProps {
  friend: FriendSummary | null;
  onClose: () => void;
}

export const FriendBlendModal: React.FC<FriendBlendModalProps> = ({ friend, onClose }) => {
  const { playTrack } = usePlayer();
  const { mergeCatalogTracks, applySyncedPlaylist, openPlaylist, pushToast } = useAurixStore();

  const [loading, setLoading] = useState(false);
  const [blend, setBlend] = useState<FriendBlend | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedPlaylistId, setSavedPlaylistId] = useState<string | null>(null);

  useEffect(() => {
    if (!friend) {
      setBlend(null);
      setError(null);
      setSavedPlaylistId(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setSavedPlaylistId(null);
    aurixApi
      .fetchFriendBlend(friend.id, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setBlend(res.blend);
        if (res.blend.tracks.length > 0) {
          mergeCatalogTracks(res.blend.tracks);
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load Blend right now.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [friend?.id]);

  useEffect(() => {
    if (!friend) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [friend, onClose]);

  if (!friend) return null;

  const handleSaveAsPlaylist = async () => {
    if (!blend || saving || blend.tracks.length === 0) return;
    setSaving(true);
    try {
      const res = await aurixApi.saveFriendBlend(friend.id, {
        title: `Blend: You + ${friend.displayName}`,
      });
      mergeCatalogTracks(blend.tracks);
      applySyncedPlaylist(res.playlist);
      setSavedPlaylistId(res.playlist.id);
      pushToast(`Saved "${res.playlist.title}" to your playlists`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save Blend', 'error');
    } finally {
      setSaving(false);
    }
  };

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Blend with ${friend.displayName}`}
      data-testid="friend-blend-modal"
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
        className="w-full max-w-lg rounded-t-[28px] sm:rounded-[28px] border border-white/20 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-h-[88dvh] flex flex-col gap-4"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden shrink-0" />

        <div className="flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <UserAvatar
              avatarUrl={friend.avatarUrl}
              avatarId={friend.avatarId}
              displayName={friend.displayName}
              username={friend.username}
              className="w-11 h-11 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-[#FFB347] font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Daily Friend Blend</span>
              </div>
              <h2 className="text-base sm:text-lg font-semibold text-white truncate">
                You &amp; {friend.displayName}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Blend"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-xs text-[#C4C4CE]">
            <Loader2 className="w-6 h-6 animate-spin text-[#FFB347]" />
            <span>Mixing your shared taste profile…</span>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-2xl bg-red-500/15 border border-red-400/30 p-4 flex items-start gap-2.5 text-xs text-red-100"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
            <span>{error}</span>
          </div>
        ) : blend ? (
          <>
            <div className="grid grid-cols-2 gap-3 shrink-0">
              <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-[#A0A0AA]">Taste Match</p>
                <p
                  data-testid="blend-match-percent"
                  className="text-2xl font-semibold text-[#FFB347] font-mono-tabular mt-0.5"
                >
                  {blend.matchPercent}%
                </p>
              </div>
              <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-3.5 min-w-0">
                <p className="text-[11px] uppercase tracking-wider text-[#A0A0AA]">
                  Shared Artists
                </p>
                <p
                  data-testid="blend-shared-artists"
                  className="text-xs font-medium text-white mt-1 line-clamp-2 leading-relaxed"
                >
                  {blend.sharedArtists.length > 0
                    ? blend.sharedArtists.slice(0, 3).join(', ')
                    : 'Fresh discovery mix'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={blend.tracks.length === 0}
                onClick={() => blend.tracks[0] && playTrack(blend.tracks[0], blend.tracks)}
                className="glass-tap min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-45"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play Blend ({blend.tracks.length})</span>
              </button>

              {savedPlaylistId ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openPlaylist(savedPlaylistId);
                  }}
                  className="glass-tap min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-xs font-semibold text-emerald-100"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Open Playlist</span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="save-blend-playlist-btn"
                  disabled={saving || blend.tracks.length === 0}
                  onClick={() => void handleSaveAsPlaylist()}
                  className="glass-tap min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.12] border border-white/18 text-xs font-semibold text-white hover:bg-white/[0.18] disabled:opacity-45"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ListPlus className="w-3.5 h-3.5 text-[#FFB347]" />
                  )}
                  <span>{saving ? 'Saving…' : 'Save as Playlist'}</span>
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] pr-1 min-h-0">
              {blend.tracks.map((track, idx) => (
                <button
                  key={`${track.id}-${idx}`}
                  type="button"
                  onClick={() => playTrack(track, blend.tracks)}
                  className="w-full flex items-center gap-3 py-2.5 px-2 rounded-xl hover:bg-white/[0.06] text-left transition-colors"
                >
                  <span className="w-5 text-center text-[11px] font-mono-tabular text-[#8E8E98] shrink-0">
                    {idx + 1}
                  </span>
                  <Artwork src={track.coverUrl} alt={track.title} className="w-10 h-10 shrink-0" rounded="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#F5F5F7] truncate">{track.title}</p>
                    <p className="text-[11px] text-[#A0A0AA] truncate">{track.artistName}</p>
                  </div>
                  <Play className="w-3.5 h-3.5 text-[#A0A0AA] shrink-0" />
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

interface FriendBadgesModalProps {
  friend: FriendSummary | null;
  onClose: () => void;
}

export const FriendBadgesModal: React.FC<FriendBadgesModalProps> = ({ friend, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [streakDays, setStreakDays] = useState(0);
  const [badges, setBadges] = useState<AchievementBadge[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!friend) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    aurixApi
      .fetchFriendBadges(friend.id, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setHidden(Boolean(res.hidden));
        setStreakDays(res.streakDays || 0);
        setBadges(Array.isArray(res.badges) ? res.badges : []);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load badges.');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [friend?.id]);

  if (!friend) return null;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${friend.displayName} badges`}
      data-testid="friend-badges-modal"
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
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] border border-white/20 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-h-[80dvh] flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Award className="w-5 h-5 text-[#FFB347] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                {friend.displayName}&apos;s Badges
              </h2>
              {!loading && !hidden && (
                <p className="text-xs text-[#A0A0AA] flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-[#FFB347]" />
                  <span>{streakDays}-day listening streak</span>
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close badges"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#C4C4CE]">
            <Loader2 className="w-5 h-5 animate-spin text-[#FFB347]" />
            <span>Loading badges…</span>
          </div>
        ) : error ? (
          <p className="text-xs text-red-300">{error}</p>
        ) : hidden ? (
          <div className="rounded-2xl bg-white/[0.06] border border-white/12 p-5 text-center space-y-1.5">
            <p className="text-sm font-medium text-white">Badges are private</p>
            <p className="text-xs text-[#9A9AA6]">
              {friend.displayName} chose to keep their badges and streaks hidden from friends.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 overflow-y-auto pr-1">
            {badges.map((b) => (
              <div
                key={b.id}
                className={`rounded-2xl p-3 border ${
                  b.unlocked
                    ? 'bg-white/[0.09] border-white/20'
                    : 'bg-white/[0.03] border-white/8 opacity-55'
                }`}
              >
                <p className="text-xs font-semibold text-white truncate">{b.title}</p>
                <p className="text-[11px] text-[#A0A0AA] mt-0.5 line-clamp-2">{b.description}</p>
                <p className="text-[10.5px] font-mono-tabular text-[#FFB347] mt-2">
                  {b.unlocked ? 'Unlocked' : `${b.current}/${b.target}`}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

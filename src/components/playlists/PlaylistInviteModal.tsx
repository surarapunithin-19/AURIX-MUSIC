import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Users, X } from 'lucide-react';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import { clearPendingPlaylistInviteCode, savePendingPlaylistInviteCode } from '../../utils/deepLinkRoutes';
import { Artwork } from '../common/Artwork';

interface PlaylistInviteModalProps {
  code: string | null;
  onClose: () => void;
}

export const PlaylistInviteModal: React.FC<PlaylistInviteModalProps> = ({ code, onClose }) => {
  const { user, applySyncedPlaylist, openPlaylist, setAuthModalOpen, pushToast } = useAurixStore();
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alreadyMember, setAlreadyMember] = useState(false);
  const [preview, setPreview] = useState<{
    id: string;
    title: string;
    description: string;
    ownerName: string;
    trackCount: number;
    collaboratorCount: number;
    coverUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreview(null);
    aurixApi
      .previewPlaylistInvite(code)
      .then((res) => {
        if (cancelled) return;
        setPreview(res.preview);
        setAlreadyMember(res.alreadyMember);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : 'This playlist invite link is invalid or has been revoked.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [code, user?.id]);

  if (!code) return null;

  const handleJoin = async () => {
    if (!user) {
      savePendingPlaylistInviteCode(code);
      setAuthModalOpen(true);
      pushToast('Sign in to join this collaborative playlist');
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const res = await aurixApi.joinPlaylistByCode(code);
      clearPendingPlaylistInviteCode();
      applySyncedPlaylist(res.playlist);
      openPlaylist(res.playlist.id);
      pushToast(
        res.joined
          ? `Joined "${res.playlist.title}" as a collaborator`
          : `Opened "${res.playlist.title}"`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join playlist.');
    } finally {
      setJoining(false);
    }
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Collaborative playlist invite"
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'rgba(18, 18, 24, 0.78)',
          backdropFilter: 'blur(36px) saturate(1.8) brightness(1.05)',
          WebkitBackdropFilter: 'blur(36px) saturate(1.8) brightness(1.05)',
          boxShadow:
            'inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 24px 70px rgba(0, 0, 0, 0.7)',
        }}
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] border border-white/[0.22] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white">
            <Users className="w-4 h-4 text-[#FFB347]" />
            <h2 className="text-base font-semibold">Collaborative Playlist Invite</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist invite"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex flex-col items-center gap-2 text-white/75 text-sm">
            <Loader2 className="w-6 h-6 animate-spin" />
            <span>Loading invite details…</span>
          </div>
        ) : error ? (
          <div className="space-y-4">
            <p className="text-sm text-rose-200 bg-rose-500/15 border border-rose-400/25 rounded-2xl p-4">
              {error}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-full bg-white/[0.14] text-white text-sm font-medium hover:bg-white/[0.2]"
            >
              Close
            </button>
          </div>
        ) : preview ? (
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <Artwork
                src={preview.coverUrl}
                alt={preview.title}
                className="w-20 h-20 shrink-0"
                rounded="2xl"
              />
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-semibold text-white truncate">{preview.title}</h3>
                <p className="text-xs text-white/75 truncate mt-0.5">
                  Created by {preview.ownerName}
                </p>
                <p className="text-xs text-white/60 mt-1 font-mono-tabular">
                  {preview.trackCount} {preview.trackCount === 1 ? 'track' : 'tracks'} ·{' '}
                  {preview.collaboratorCount}{' '}
                  {preview.collaboratorCount === 1 ? 'member' : 'members'}
                </p>
              </div>
            </div>

            {preview.description && (
              <p className="text-xs text-white/75 leading-relaxed">{preview.description}</p>
            )}

            <button
              type="button"
              disabled={joining}
              onClick={() => void handleJoin()}
              className="glass-tap w-full min-h-[44px] rounded-full bg-white text-[#08080A] text-sm font-semibold hover:bg-white/95 disabled:opacity-50"
            >
              {joining
                ? 'Joining…'
                : !user
                  ? 'Sign in & Join Playlist'
                  : alreadyMember
                    ? 'Open Playlist'
                    : 'Join as Collaborator'}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

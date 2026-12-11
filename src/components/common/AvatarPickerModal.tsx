import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Trash2, Upload, X } from 'lucide-react';
import { motion } from 'motion/react';
import {
  BUILT_IN_AVATAR_GROUPS,
  BUILT_IN_AVATARS,
  extractBuiltInAvatarId,
  formatBuiltInAvatarUrl,
  isCustomPhotoUrl,
} from '../../data/builtInAvatars';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { UserProfile } from '../../types/aurix';
import { validateAvatarFileClient } from '../../utils/avatarCrop';
import { AvatarCropModal } from './AvatarCropModal';
import { BuiltInAvatarSvg } from './BuiltInAvatarSvg';
import { UserAvatar } from './UserAvatar';

interface AvatarPickerModalProps {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
}

type PendingAvatarState =
  | { kind: 'built-in'; avatarId: string }
  | { kind: 'cropped-photo'; blob: Blob; previewUrl: string }
  | { kind: 'remove-photo' }
  | { kind: 'existing-photo'; avatarUrl: string }
  | { kind: 'none' };

function getInitialPendingState(user: UserProfile): PendingAvatarState {
  const builtInId = extractBuiltInAvatarId(user.avatarUrl, user.avatarId);
  if (builtInId) {
    return { kind: 'built-in', avatarId: builtInId };
  }
  if (isCustomPhotoUrl(user.avatarUrl)) {
    return { kind: 'existing-photo', avatarUrl: user.avatarUrl };
  }
  return { kind: 'none' };
}

export const AvatarPickerModal: React.FC<AvatarPickerModalProps> = ({
  open,
  user,
  onClose,
}) => {
  const { setUser, pushToast } = useAurixStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pending, setPending] = useState<PendingAvatarState>(() => getInitialPendingState(user));
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setPending(getInitialPendingState(user));
      setCropFile(null);
      setErrorMsg(null);
    }
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cropFile && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, cropFile, saving, onClose]);

  const groupedAvatars = useMemo(
    () =>
      BUILT_IN_AVATAR_GROUPS.map((group) => ({
        group,
        items: BUILT_IN_AVATARS.filter((a) => a.group === group),
      })),
    []
  );

  if (!open) return null;

  const hasExistingOrStagedPhoto =
    pending.kind === 'existing-photo' ||
    pending.kind === 'cropped-photo' ||
    isCustomPhotoUrl(user.avatarUrl);

  const previewProps = (() => {
    if (pending.kind === 'built-in') {
      return {
        avatarId: pending.avatarId,
        avatarUrl: formatBuiltInAvatarUrl(pending.avatarId),
      };
    }
    if (pending.kind === 'cropped-photo') {
      return {
        avatarId: null,
        avatarUrl: pending.previewUrl,
      };
    }
    if (pending.kind === 'existing-photo') {
      return {
        avatarId: null,
        avatarUrl: pending.avatarUrl,
      };
    }
    return {
      avatarId: null,
      avatarUrl: '',
    };
  })();

  const selectedBuiltInMeta =
    pending.kind === 'built-in'
      ? BUILT_IN_AVATARS.find((a) => a.id === pending.avatarId) || null
      : null;

  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const check = validateAvatarFileClient(file);
    if (!check.ok) {
      setErrorMsg(check.error || 'Photo is too big, try another one');
      return;
    }

    setErrorMsg(null);
    setCropFile(file);
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      if (pending.kind === 'cropped-photo') {
        const res = await aurixApi.uploadAvatarPhoto(pending.blob);
        setUser(res.user);
        pushToast('Profile photo updated');
        onClose();
        return;
      }

      if (pending.kind === 'remove-photo') {
        const res = await aurixApi.removeAvatarPhoto();
        setUser(res.user);
        pushToast('Profile photo removed');
        onClose();
        return;
      }

      if (pending.kind === 'built-in') {
        const res = await aurixApi.selectBuiltInAvatar(pending.avatarId);
        setUser(res.user);
        pushToast('Avatar updated');
        onClose();
        return;
      }

      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save avatar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose profile avatar"
        className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget && !saving && !cropFile) {
            onClose();
          }
        }}
      >
        <motion.div
          initial={{ y: 28, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="w-full sm:max-w-lg max-h-[88vh] rounded-t-3xl sm:rounded-3xl liquid-glass-floating border border-white/15 flex flex-col overflow-hidden shadow-2xl"
        >
          {/* Mobile bottom-sheet drag handle affordance */}
          <div className="pt-3 pb-1 flex justify-center sm:hidden">
            <div className="w-10 h-1.5 rounded-full bg-white/25" />
          </div>

          {/* Header & Live Preview */}
          <div className="px-5 pt-3 sm:pt-5 pb-4 border-b border-white/10 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F5F5]">Choose Your Avatar</h2>
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                aria-label="Close avatar picker"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-4">
              <UserAvatar
                avatarUrl={previewProps.avatarUrl}
                avatarId={previewProps.avatarId}
                avatarUpdatedAt={user.avatarUpdatedAt}
                displayName={user.displayName}
                username={user.username}
                seed={user.id}
                className="w-20 h-20 ring-2 ring-white/25 shrink-0"
                textClassName="text-2xl"
              />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm font-semibold text-[#F5F5F5] truncate">
                  {pending.kind === 'cropped-photo'
                    ? 'New custom photo'
                    : pending.kind === 'existing-photo'
                      ? 'Uploaded photo'
                      : pending.kind === 'remove-photo'
                        ? 'Photo will be removed'
                        : selectedBuiltInMeta?.name || user.displayName}
                </p>
                <p className="text-xs text-[#9A9AA4]">
                  {selectedBuiltInMeta
                    ? `${selectedBuiltInMeta.group} · Built-in vector`
                    : pending.kind === 'remove-photo'
                      ? 'Restores your previous avatar or initials'
                      : '256×256 optimized WebP'}
                </p>
              </div>
            </div>

            {/* Top Action Row: Upload photo, Remove photo, Save */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChosen}
                  className="hidden"
                  data-testid="avatar-file-input"
                />
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving}
                  className="min-h-[44px] px-4 rounded-xl bg-[#1C1C22] border border-white/15 text-xs font-medium text-[#F5F5F5] hover:bg-white/10 flex items-center gap-2 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload photo</span>
                </motion.button>

                {hasExistingOrStagedPhoto && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    disabled={saving}
                    onClick={() => {
                      setErrorMsg(null);
                      setPending({ kind: 'remove-photo' });
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#171717] border border-white/10 text-xs font-medium text-[#D4D4D4] hover:text-red-300 hover:border-red-400/35 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove photo</span>
                  </motion.button>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={saving}
                  onClick={() => void handleSave()}
                  data-testid="avatar-save-button"
                  className="ml-auto min-h-[44px] px-5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Saving…' : 'Save'}</span>
                </motion.button>
              </div>

              <p className="text-[11px] text-[#9A9AA4]">
                Your photo is visible to other AURIX users.
              </p>

              {errorMsg && (
                <p role="alert" className="text-xs text-red-300">
                  {errorMsg}
                </p>
              )}
            </div>
          </div>

          {/* Scrollable 4-per-row Grouped Grid of 40 Built-in Avatars */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
            {groupedAvatars.map(({ group, items }) => (
              <section key={group} aria-label={group} className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#9A9AA4]">
                  {group}
                </h3>
                <div className="grid grid-cols-4 gap-3">
                  {items.map((item) => {
                    const selected = pending.kind === 'built-in' && pending.avatarId === item.id;
                    return (
                      <motion.button
                        key={item.id}
                        type="button"
                        whileTap={{ scale: 0.92 }}
                        onClick={() => {
                          setErrorMsg(null);
                          setPending({ kind: 'built-in', avatarId: item.id });
                        }}
                        aria-label={`Select ${item.name}`}
                        aria-pressed={selected}
                        data-avatar-id={item.id}
                        className={`group flex flex-col items-center gap-1.5 p-1.5 rounded-2xl transition-colors min-h-[44px] ${
                          selected
                            ? 'bg-white/12'
                            : 'hover:bg-white/[0.06]'
                        }`}
                      >
                        <div
                          className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-full transition-transform ${
                            selected
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-[#111116] scale-[1.03]'
                              : 'ring-1 ring-white/15 group-hover:ring-white/35'
                          }`}
                        >
                          <BuiltInAvatarSvg avatarId={item.id} title={item.name} />
                          {selected && (
                            <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-white text-[#080808] flex items-center justify-center shadow">
                              <Check className="w-3 h-3 stroke-[3]" />
                            </span>
                          )}
                        </div>
                        <span
                          className={`text-[11px] leading-tight text-center line-clamp-1 ${
                            selected ? 'text-white font-semibold' : 'text-[#A8A8B3]'
                          }`}
                        >
                          {item.name}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </motion.div>
      </div>

      {cropFile && (
        <AvatarCropModal
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onSaveCrop={({ blob, previewUrl }) => {
            setCropFile(null);
            setPending({ kind: 'cropped-photo', blob, previewUrl });
          }}
        />
      )}
    </>
  );
};

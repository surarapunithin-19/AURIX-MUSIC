import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { ApiError, aurixApi, configureSessionAfterAuth, setAuthToken } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { UserPreferences } from '../types/aurix';
import { validateDisplayName, validatePassword } from '../utils/authValidation';
import { AvatarPickerModal } from '../components/common/AvatarPickerModal';
import { PasswordStrengthMeter } from '../components/common/PasswordStrengthMeter';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { UserAvatar } from '../components/common/UserAvatar';

export const AccountPages: React.FC<{ mode: 'profile' | 'settings' | 'notifications' }> = ({
  mode,
}) => {
  const {
    authStatus,
    user,
    friends,
    friendRequests,
    notifications,
    listeningHistory,
    guestHistory,
    reduceEffects,
    setReduceEffects,
    clearListeningHistory,
    setUser,
    setAuthModalOpen,
    logout,
    bootstrap,
    pushToast,
  } = useAurixStore();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [profileNameError, setProfileNameError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<
    Array<{ id: string; username: string; displayName: string; avatarUrl: string; isOnline: boolean }>
  >([]);
  const [saving, setSaving] = useState(false);

  // Sign out confirmation state
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmNewPw, setShowConfirmNewPw] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [pwErrors, setPwErrors] = useState<{
    currentPassword?: string;
    newPassword?: string;
    confirmPassword?: string;
    general?: string;
  }>({});

  // Delete account state (password confirmation required)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeletePw, setShowDeletePw] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setBio(user.bio || '');
    }
  }, [user?.id, user?.displayName, user?.bio]);

  const handleConfirmedSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
      setConfirmingSignOut(false);
    }
  };

  const handleDeleteAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deletingAccount) return;
    if (!deletePassword) {
      setDeleteError('Enter your password to delete your account');
      return;
    }
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      await aurixApi.deleteAccount(deletePassword);
      setAuthToken(null);
      setUser(null);
      setDeletePassword('');
      setShowDeleteConfirm(false);
      await bootstrap();
      pushToast('Your account has been deleted');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete account');
    } finally {
      setDeletingAccount(false);
    }
  };

  if (!user && authStatus === 'checking') {
    return (
      <div className="max-w-2xl py-12 flex items-center gap-3 text-sm text-[#A0A0A0]">
        <Loader2 className="w-4 h-4 animate-spin text-[#F5F5F5]" />
        <span>Restoring your session…</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-2xl py-8 space-y-6">
        <div className="space-y-3">
          <h1 className="text-2xl font-semibold text-[#F5F5F5] capitalize">{mode}</h1>
          <p className="text-sm text-[#A0A0A0]">
            Sign in or create an AURIX account to sync your profile, friends, privacy controls, and notifications.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="glass-tap min-h-[44px] px-5 py-2.5 rounded-full bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
            >
              Sign In / Create Account
            </button>
            <PWAInstallButton compact />
          </div>
        </div>

        {mode === 'settings' && (
          <section className="liquid-glass rounded-2xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Visual Effects &amp; Motion</h2>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px]">
              <div>
                <span className="block text-sm text-[#F5F5F5]">Reduce effects</span>
                <span className="block text-xs text-[#8E8E98] mt-0.5">
                  Replaces translucent Liquid Glass blur with solid surfaces and softens animations.
                </span>
              </div>
              <input
                type="checkbox"
                data-testid="reduce-effects-toggle"
                checked={reduceEffects}
                onChange={(e) => setReduceEffects(e.target.checked)}
                className="w-5 h-5 accent-white shrink-0"
              />
            </label>
          </section>
        )}
      </div>
    );
  }

  if (mode === 'notifications') {
    return (
      <div className="space-y-6 pb-8 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[#F5F5F5]">Notifications</h1>
            <p className="text-sm text-[#A0A0A0] mt-1">
              Friend requests, Jam invitations, artist updates, and account alerts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await aurixApi.markNotificationsRead();
                await bootstrap();
                pushToast('All notifications marked as read');
              }}
              className="px-3.5 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5]"
            >
              Mark All Read
            </button>
            <button
              type="button"
              onClick={async () => {
                await aurixApi.clearNotifications();
                await bootstrap();
                pushToast('Notifications cleared');
              }}
              className="px-3.5 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              Clear All
            </button>
          </div>
        </div>

        {notifications.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#111111] border border-white/10 text-center">
            <Bell className="w-7 h-7 text-[#666666] mx-auto mb-2" />
            <p className="text-sm text-[#F5F5F5]">You are all caught up</p>
            <p className="text-xs text-[#A0A0A0] mt-1">
              New friend requests, Jam invites, and artist releases will show here.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {notifications.map((n) => (
              <div
                key={n.id}
                className={`p-4 rounded-2xl border flex items-start justify-between gap-4 ${
                  n.isRead
                    ? 'bg-[#111111] border-white/10'
                    : 'bg-[#171717] border-white/20'
                }`}
              >
                <div>
                  <p className="text-sm font-medium text-[#F5F5F5]">{n.title}</p>
                  <p className="text-xs text-[#A0A0A0] mt-0.5">{n.body}</p>
                  <p className="text-[11px] font-mono-tabular text-[#666666] mt-1.5">
                    {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={async () => {
                      await aurixApi.markNotificationsRead(n.id);
                      await bootstrap();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/10 text-xs text-[#F5F5F5] shrink-0"
                  >
                    Mark read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (mode === 'settings') {
    const updatePref = async (patch: Partial<UserPreferences>) => {
      try {
        const res = await aurixApi.updateProfile({ preferences: patch });
        setUser(res.user);
        pushToast('Privacy & notification settings saved');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Update failed', 'error');
      }
    };

    return (
      <div className="space-y-8 pb-8 max-w-3xl">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F5F5]">Settings</h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            Control listening privacy, social invitations, notifications, and offline installation.
          </p>
        </div>

        <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Privacy & Social Controls</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pref-listening" className="block text-xs text-[#A0A0A0] mb-1.5">
                Who can see your listening activity
              </label>
              <select
                id="pref-listening"
                value={user.preferences.showListeningActivity}
                onChange={(e) =>
                  void updatePref({
                    showListeningActivity: e.target.value as UserPreferences['showListeningActivity'],
                  })
                }
                className="w-full rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5]"
              >
                <option value="everyone">Everyone</option>
                <option value="friends">Friends only</option>
                <option value="nobody">Nobody</option>
              </select>
            </div>

            <div>
              <label htmlFor="pref-invites" className="block text-xs text-[#A0A0A0] mb-1.5">
                Who can invite you to Jam Rooms
              </label>
              <select
                id="pref-invites"
                value={user.preferences.allowJamInvites}
                onChange={(e) =>
                  void updatePref({
                    allowJamInvites: e.target.value as UserPreferences['allowJamInvites'],
                  })
                }
                className="w-full rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5]"
              >
                <option value="everyone">Everyone</option>
                <option value="friends">Friends only</option>
                <option value="nobody">Nobody</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 pt-2 text-xs text-[#F5F5F5]">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-[#A0A0A0]">Appear online to friends</span>
              <input
                type="checkbox"
                checked={user.preferences.appearOnline}
                onChange={(e) => void updatePref({ appearOnline: e.target.checked })}
                className="accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-[#A0A0A0]">Make new playlists public by default</span>
              <input
                type="checkbox"
                checked={user.preferences.publicPlaylistsDefault}
                onChange={(e) => void updatePref({ publicPlaylistsDefault: e.target.checked })}
                className="accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-[#A0A0A0]">Allow incoming friend requests</span>
              <input
                type="checkbox"
                checked={user.preferences.allowFriendRequests === 'everyone'}
                onChange={(e) =>
                  void updatePref({
                    allowFriendRequests: e.target.checked ? 'everyone' : 'nobody',
                  })
                }
                className="accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-[#A0A0A0]">Notify on new releases from followed artists</span>
              <input
                type="checkbox"
                checked={user.preferences.notifyArtistReleases}
                onChange={(e) => void updatePref({ notifyArtistReleases: e.target.checked })}
                className="accent-white"
              />
            </label>
          </div>
        </section>

        <section className="liquid-glass rounded-2xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Visual Effects &amp; Motion</h2>
          <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px]">
            <div>
              <span className="block text-sm text-[#F5F5F5]">Reduce effects</span>
              <span className="block text-xs text-[#8E8E98] mt-0.5">
                Disables frosted glass blur and non-essential motion for extra performance or comfort.
              </span>
            </div>
            <input
              type="checkbox"
              data-testid="reduce-effects-toggle"
              checked={reduceEffects}
              onChange={(e) => setReduceEffects(e.target.checked)}
              className="w-5 h-5 accent-white shrink-0"
            />
          </label>
        </section>

        <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">App Installation &amp; Offline Audio</h2>
          <p className="text-xs text-[#A0A0A0]">
            Install AURIX as a Progressive Web App on laptop or phone. Streamed AURIX catalog metadata caches automatically via the Service Worker.
          </p>
          <div className="max-w-xs">
            <PWAInstallButton />
          </div>
        </section>

        <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F5F5F5]">Account Session</h2>
              <p className="text-xs text-[#666666] mt-0.5">Signed in as {user.email}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!confirmingSignOut ? (
                <button
                  type="button"
                  onClick={() => setConfirmingSignOut(true)}
                  className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 bg-[#171717] border border-white/15 rounded-xl px-3 py-1.5">
                  <span className="text-xs text-[#D4D4D4]">Sign out?</span>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleConfirmedSignOut()}
                    className="min-h-[36px] px-3 rounded-lg bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
                  >
                    {signingOut ? 'Signing out…' : 'Yes, Sign Out'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingSignOut(false)}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm((v) => !v);
                  setDeleteError(null);
                  setDeletePassword('');
                }}
                className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-red-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete My Account</span>
              </button>
            </div>
          </div>

          {showDeleteConfirm && (
            <form
              onSubmit={handleDeleteAccountSubmit}
              noValidate
              className="pt-4 border-t border-white/10 space-y-3"
            >
              <p className="text-xs text-red-200">
                This permanently deletes your profile, playlists, and library. Enter your password to confirm.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <label htmlFor="settings-delete-pw" className="sr-only">
                    Confirm password to delete account
                  </label>
                  <input
                    id="settings-delete-pw"
                    type={showDeletePw ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => {
                      setDeletePassword(e.target.value);
                      setDeleteError(null);
                    }}
                    placeholder="Enter your password"
                    className="w-full min-h-[44px] rounded-xl bg-[#171717] border border-white/15 px-3.5 py-2 pr-11 text-base sm:text-sm text-[#F5F5F5]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeletePw((p) => !p)}
                    aria-label={showDeletePw ? 'Hide password' : 'Show password'}
                    className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
                  >
                    {showDeletePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={deletingAccount}
                  className="min-h-[44px] px-4 rounded-xl bg-red-500/80 hover:bg-red-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {deletingAccount ? 'Deleting…' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeletePassword('');
                    setDeleteError(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                >
                  Cancel
                </button>
              </div>
              {deleteError && (
                <p role="alert" className="text-xs text-red-300">
                  {deleteError}
                </p>
              )}
            </form>
          )}
        </section>
      </div>
    );
  }

  // PROFILE & FRIENDS VIEW
  const pendingIncoming = friendRequests.filter(
    (r) => r.receiverId === user.id && r.status === 'pending'
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const dn = validateDisplayName(displayName);
    if (!dn.ok) {
      setProfileNameError(dn.error);
      return;
    }
    setProfileNameError(null);
    setSaving(true);
    try {
      const res = await aurixApi.updateProfile({
        displayName: dn.value,
        bio: bio.trim(),
      });
      setUser(res.user);
      pushToast('Profile updated');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changingPassword) return;

    const errs: typeof pwErrors = {};
    if (!currentPassword) errs.currentPassword = 'Enter your current password';
    const newCheck = validatePassword(newPassword);
    if (!newCheck.ok) errs.newPassword = newCheck.error;
    if (!confirmNewPassword) {
      errs.confirmPassword = 'Confirm your new password';
    } else if (newPassword !== confirmNewPassword) {
      errs.confirmPassword = "Passwords don't match";
    }

    if (Object.keys(errs).length > 0) {
      setPwErrors(errs);
      return;
    }

    setChangingPassword(true);
    setPwErrors({});
    try {
      const res = await aurixApi.changePassword({
        currentPassword,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      await configureSessionAfterAuth(res.token, res.expiresAt);
      setUser(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowCurrentPw(false);
      setShowNewPw(false);
      setShowConfirmNewPw(false);
      pushToast('Password updated');
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors) {
        setPwErrors(err.fieldErrors);
      } else {
        setPwErrors({
          general: err instanceof Error ? err.message : 'Unable to change password',
        });
      }
    } finally {
      setChangingPassword(false);
    }
  };

  const handleSearchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await aurixApi.searchUsers(userSearch);
    setFoundUsers(res.users.filter((u) => u.id !== user.id));
  };

  return (
    <div className="space-y-8 pb-8">
      <div className="liquid-glass rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setAvatarPickerOpen(true)}
            aria-label="Change avatar"
            data-testid="profile-avatar-button"
            className="group relative rounded-full focus-visible:outline focus-visible:outline-white shrink-0"
          >
            <UserAvatar
              avatarUrl={user.avatarUrl}
              avatarId={user.avatarId}
              avatarUpdatedAt={user.avatarUpdatedAt}
              displayName={user.displayName}
              username={user.username}
              seed={user.id}
              className="w-16 h-16 ring-2 ring-white/15 group-hover:ring-white/50 transition-all"
              textClassName="text-xl"
            />
            <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#F5F5F5] text-[#080808] flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
              <Camera className="w-3.5 h-3.5" />
            </span>
          </button>
          <div className="space-y-1.5 min-w-0">
            <div>
              <h1 className="text-2xl font-semibold text-[#F5F5F5] truncate">{user.displayName}</h1>
              <p className="text-xs text-[#A0A0A0] truncate">
                @{user.username} · {user.email} · {user.roles.join(' / ')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAvatarPickerOpen(true)}
              data-testid="change-avatar-button"
              className="glass-tap min-h-[36px] px-3 py-1 rounded-xl bg-white/[0.08] border border-white/15 text-xs font-medium text-[#F5F5F5] hover:bg-white/[0.14] inline-flex items-center gap-1.5"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Change avatar</span>
            </button>
          </div>
        </div>
        {!confirmingSignOut ? (
          <button
            type="button"
            onClick={() => setConfirmingSignOut(true)}
            className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2 bg-[#171717] border border-white/15 rounded-xl px-3.5 py-2">
            <span className="text-xs text-[#D4D4D4]">Sign out of AURIX?</span>
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleConfirmedSignOut()}
              className="min-h-[36px] px-3 rounded-lg bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
            >
              {signingOut ? 'Signing out…' : 'Yes, Sign Out'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingSignOut(false)}
              className="min-h-[36px] px-3 rounded-lg text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Edit Profile */}
        <form
          onSubmit={handleSaveProfile}
          noValidate
          className="lg:col-span-6 bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4"
        >
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Edit Profile</h2>
          <div>
            <label htmlFor="prof-name" className="block text-xs text-[#A0A0A0] mb-1.5">
              Display name
            </label>
            <input
              id="prof-name"
              type="text"
              maxLength={40}
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                setProfileNameError(null);
              }}
              className="w-full min-h-[44px] rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 text-base sm:text-sm text-[#F5F5F5]"
            />
            {profileNameError && (
              <p role="alert" className="mt-1.5 text-xs text-red-300">
                {profileNameError}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="prof-bio" className="block text-xs text-[#A0A0A0] mb-1.5">
              Bio
            </label>
            <textarea
              id="prof-bio"
              rows={3}
              maxLength={240}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Share your musical taste…"
              className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2.5 text-base sm:text-sm text-[#F5F5F5]"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save Profile'}
          </button>
        </form>

        {/* Friends & Requests */}
        <div className="lg:col-span-6 bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Friends & Connections</h2>

          <form onSubmit={handleSearchUsers} className="flex gap-2">
            <label htmlFor="friend-search" className="sr-only">
              Find AURIX listeners
            </label>
            <input
              id="friend-search"
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search listeners by username…"
              className="flex-1 rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5]"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] flex items-center gap-1"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Find</span>
            </button>
          </form>

          {foundUsers.length > 0 && (
            <div className="space-y-2 border-b border-white/10 pb-4">
              {foundUsers.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <UserAvatar
                      avatarUrl={u.avatarUrl}
                      displayName={u.displayName}
                      username={u.username}
                      seed={u.id}
                      className="w-8 h-8"
                      textClassName="text-[11px]"
                    />
                    <div>
                      <p className="text-xs font-medium text-[#F5F5F5]">{u.displayName}</p>
                      <p className="text-[11px] text-[#666666]">@{u.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await aurixApi.sendFriendRequest(u.id);
                        pushToast(`Friend request sent to ${u.displayName}`);
                      } catch (err) {
                        pushToast(err instanceof Error ? err.message : 'Request failed', 'error');
                      }
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/10 text-xs text-[#F5F5F5]"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {pendingIncoming.length > 0 && (
            <div className="space-y-2 border-b border-white/10 pb-4">
              <p className="text-xs text-[#A0A0A0]">Incoming Requests</p>
              {pendingIncoming.map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#F5F5F5]">
                    {req.senderName} (@{req.senderUsername})
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        await aurixApi.respondFriendRequest(req.id, 'accept');
                        await bootstrap();
                        pushToast('Friend request accepted');
                      }}
                      aria-label={`Accept ${req.senderName}`}
                      className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#F5F5F5] text-[#080808]"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await aurixApi.respondFriendRequest(req.id, 'reject');
                        await bootstrap();
                      }}
                      aria-label={`Reject ${req.senderName}`}
                      className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#171717] text-[#A0A0A0]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs text-[#666666]">Connected Friends ({friends.length})</p>
            {friends.length === 0 ? (
              <p className="text-xs text-[#666666]">Search above to connect with friends.</p>
            ) : (
              friends.map((f) => (
                <div key={f.id} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <UserAvatar
                      avatarUrl={f.avatarUrl}
                      displayName={f.displayName}
                      username={f.username}
                      seed={f.id}
                      className="w-8 h-8"
                      textClassName="text-[11px]"
                    />
                    <div>
                      <p className="text-xs font-medium text-[#F5F5F5]">{f.displayName}</p>
                      <p className="text-[11px] text-[#666666]">
                        {f.isOnline ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>
                  <UserCheck className="w-4 h-4 text-[#666666]" />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Change Password */}
        <form
          onSubmit={handleChangePasswordSubmit}
          noValidate
          className="lg:col-span-6 bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#A0A0A0]" />
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Change Password</h2>
          </div>

          <div>
            <label htmlFor="prof-current-pw" className="block text-xs text-[#A0A0A0] mb-1.5">
              Current password
            </label>
            <div className="relative">
              <input
                id="prof-current-pw"
                type={showCurrentPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setPwErrors((p) => ({ ...p, currentPassword: undefined, general: undefined }));
                }}
                placeholder="Enter current password"
                className="w-full min-h-[44px] rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 pr-11 text-base sm:text-sm text-[#F5F5F5]"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
              >
                {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {pwErrors.currentPassword && (
              <p role="alert" className="mt-1.5 text-xs text-red-300">
                {pwErrors.currentPassword}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="prof-new-pw" className="block text-xs text-[#A0A0A0] mb-1.5">
              New password
            </label>
            <div className="relative">
              <input
                id="prof-new-pw"
                type={showNewPw ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={72}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setPwErrors((p) => ({ ...p, newPassword: undefined, general: undefined }));
                }}
                placeholder="At least 8 characters"
                className="w-full min-h-[44px] rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 pr-11 text-base sm:text-sm text-[#F5F5F5]"
              />
              <button
                type="button"
                onClick={() => setShowNewPw((v) => !v)}
                aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
              >
                {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {pwErrors.newPassword && (
              <p role="alert" className="mt-1.5 text-xs text-red-300">
                {pwErrors.newPassword}
              </p>
            )}
            <PasswordStrengthMeter password={newPassword} />
          </div>

          <div>
            <label htmlFor="prof-confirm-new-pw" className="block text-xs text-[#A0A0A0] mb-1.5">
              Confirm new password
            </label>
            <div className="relative">
              <input
                id="prof-confirm-new-pw"
                type={showConfirmNewPw ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={72}
                value={confirmNewPassword}
                onChange={(e) => {
                  setConfirmNewPassword(e.target.value);
                  setPwErrors((p) => ({ ...p, confirmPassword: undefined, general: undefined }));
                }}
                placeholder="Re-enter new password"
                className="w-full min-h-[44px] rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 pr-11 text-base sm:text-sm text-[#F5F5F5]"
              />
              <button
                type="button"
                onClick={() => setShowConfirmNewPw((v) => !v)}
                aria-label={
                  showConfirmNewPw ? 'Hide confirm password' : 'Show confirm password'
                }
                className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
              >
                {showConfirmNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {(pwErrors.confirmPassword ||
              (confirmNewPassword && confirmNewPassword !== newPassword)) && (
              <p role="alert" className="mt-1.5 text-xs text-red-300">
                {pwErrors.confirmPassword || "Passwords don't match"}
              </p>
            )}
          </div>

          {pwErrors.general && (
            <p role="alert" className="text-xs text-red-300">
              {pwErrors.general}
            </p>
          )}

          <button
            type="submit"
            disabled={changingPassword}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-50 flex items-center gap-2"
          >
            {changingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{changingPassword ? 'Updating…' : 'Update Password'}</span>
          </button>
        </form>

        {/* Listening History */}
        <div className="lg:col-span-6 liquid-glass rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Listening History</h2>
            <span className="text-xs font-mono-tabular text-[#8E8E98]">
              {listeningHistory.length || guestHistory.length} events
            </span>
          </div>
          <p className="text-xs text-[#A0A0A0] leading-relaxed">
            Clear your listening history and reset personalized Home taste recommendations across your account.
          </p>
          <button
            type="button"
            data-testid="clear-history-button"
            disabled={clearingHistory}
            onClick={async () => {
              setClearingHistory(true);
              try {
                await clearListeningHistory();
              } catch (err) {
                pushToast(
                  err instanceof Error ? err.message : 'Unable to clear history',
                  'error'
                );
              } finally {
                setClearingHistory(false);
              }
            }}
            className="glass-tap min-h-[44px] px-4 py-2 rounded-xl bg-[#171717] border border-white/15 text-xs font-medium text-[#F5F5F5] hover:bg-white/10 disabled:opacity-50"
          >
            {clearingHistory ? 'Clearing…' : 'Clear history'}
          </button>
        </div>

        {/* Delete My Account */}
        <div className="lg:col-span-6 bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-[#A0A0A0]" />
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Delete My Account</h2>
          </div>
          <p className="text-xs text-[#A0A0A0] leading-relaxed">
            Permanently remove your AURIX account, saved likes, playlists, and active sessions. This action cannot be undone.
          </p>

          {!showDeleteConfirm ? (
            <button
              type="button"
              onClick={() => {
                setShowDeleteConfirm(true);
                setDeleteError(null);
                setDeletePassword('');
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#171717] border border-white/15 text-xs font-medium text-red-300 hover:bg-red-500/10 hover:border-red-400/40 transition-colors"
            >
              Delete My Account
            </button>
          ) : (
            <form onSubmit={handleDeleteAccountSubmit} noValidate className="space-y-3">
              <div>
                <label htmlFor="prof-delete-pw" className="block text-xs text-[#D4D4D4] mb-1.5">
                  Confirm your password
                </label>
                <div className="relative">
                  <input
                    id="prof-delete-pw"
                    type={showDeletePw ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => {
                      setDeletePassword(e.target.value);
                      setDeleteError(null);
                    }}
                    placeholder="Enter your password"
                    className="w-full min-h-[44px] rounded-xl bg-[#171717] border border-white/15 px-3.5 py-2 pr-11 text-base sm:text-sm text-[#F5F5F5]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeletePw((v) => !v)}
                    aria-label={showDeletePw ? 'Hide password' : 'Show password'}
                    className="absolute right-0 top-0 bottom-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A0A0A0] hover:text-[#F5F5F5]"
                  >
                    {showDeletePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {deleteError && (
                  <p role="alert" className="mt-1.5 text-xs text-red-300">
                    {deleteError}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={deletingAccount}
                  className="min-h-[44px] px-4 rounded-xl bg-red-500/85 hover:bg-red-500 text-white text-xs font-semibold disabled:opacity-50 flex items-center gap-2"
                >
                  {deletingAccount && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{deletingAccount ? 'Deleting…' : 'Confirm Delete My Account'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeletePassword('');
                    setDeleteError(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <AvatarPickerModal
        open={avatarPickerOpen}
        user={user}
        onClose={() => setAvatarPickerOpen(false)}
      />
    </div>
  );
};

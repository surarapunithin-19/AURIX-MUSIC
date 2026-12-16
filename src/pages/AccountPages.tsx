import React, { useEffect, useState } from 'react';
import {
  Bell,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  MessageSquare,
  Play,
  Search,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Star,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ApiError,
  aurixApi,
  configureSessionAfterAuth,
  setAuthToken,
} from '../services/api';
import { jamSyncService } from '../services/jamSyncService';
import { liveSyncService } from '../services/liveSyncService';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushSupportState,
} from '../services/pushClient';
import { useAurixStore } from '../store/useAurixStore';
import { clearAllUserLocalCaches } from '../utils/userCacheCleanup';
import type { DeviceSessionSummary, UserPreferences } from '../types/aurix';
import { validateDisplayName, validatePassword } from '../utils/authValidation';
import { formatOpenedByFriendsLabel, formatReadableShortLink } from '../utils/songShareLink';
import { isWakeLockSupported } from '../utils/wakeLock';
import { Artwork } from '../components/common/Artwork';
import { AvatarPickerModal } from '../components/common/AvatarPickerModal';
import { PasswordStrengthMeter } from '../components/common/PasswordStrengthMeter';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { UserAvatar } from '../components/common/UserAvatar';
import { AchievementsPanel } from '../components/profile/AchievementsPanel';
import { WrappedStatsPanel } from '../components/profile/WrappedStatsPanel';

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
    keepScreenOn,
    setKeepScreenOn,
    removeFriend,
    setNav,
    consolePanel,
    openConsolePanel,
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
    Array<{ id: string; username: string; displayName: string; avatarId?: string | null; avatarUrl: string; isOnline: boolean }>
  >([]);
  const [saving, setSaving] = useState(false);

  // Push notifications & feedback state
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [feedbackCategory, setFeedbackCategory] = useState<'general' | 'feature' | 'bug'>('general');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackRating, setFeedbackRating] = useState<number | null>(5);
  const [feedbackSending, setFeedbackSending] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState(false);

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
  const [sharedSongs, setSharedSongs] = useState<
    Array<{
      code: string;
      trackId: string;
      youtubeVideoId: string | null;
      title: string;
      artistName: string;
      coverUrl: string | null;
      openCount: number;
      shortUrl: string;
      createdAt: string;
    }>
  >([]);
  const [loadingSharedSongs, setLoadingSharedSongs] = useState(false);

  // Signed-in devices state (Profile > Devices)
  const [deviceSessions, setDeviceSessions] = useState<DeviceSessionSummary[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [revokingAllDevices, setRevokingAllDevices] = useState(false);

  const formatLastActive = (iso: string): string => {
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return 'Recently active';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'Active just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `Last active ${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `Last active ${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    return `Last active ${diffDays}d ago`;
  };

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setBio(user.bio || '');
    }
  }, [user?.id, user?.displayName, user?.bio]);

  useEffect(() => {
    if (mode !== 'profile' || !user) return;
    const controller = new AbortController();
    setLoadingSharedSongs(true);
    void aurixApi
      .fetchMySharedSongs(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setSharedSongs(res.links || []);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSharedSongs(false);
      });

    setLoadingDevices(true);
    void aurixApi
      .fetchSessions(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setDeviceSessions(Array.isArray(res.sessions) ? res.sessions : []);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoadingDevices(false);
      });

    return () => controller.abort();
  }, [mode, user?.id]);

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
      liveSyncService.disconnect();
      jamSyncService.leaveRoom();
      await clearAllUserLocalCaches();
      useAurixStore.setState({
        user: null,
        authStatus: 'guest',
        selectedPlaylistId: null,
        playlists: [],
        friends: [],
        friendsActivity: [],
        favourites: [],
        libraryTrackIds: [],
        likedPlaylists: [],
        follows: [],
        listeningHistory: [],
        guestHistory: [],
        notifications: [],
        friendRequests: [],
        homeFeed: null,
        songOfTheDay: null,
        consolePanel: null,
        consoleOpen: false,
        achievements: null,
      });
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

  const handleFeedbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (feedbackSending || feedbackMessage.trim().length < 5) {
      pushToast('Please enter at least 5 characters of feedback.', 'error');
      return;
    }
    setFeedbackSending(true);
    try {
      await aurixApi.submitFeedback({
        category: feedbackCategory,
        message: feedbackMessage.trim(),
        rating: feedbackRating,
      });
      setFeedbackMessage('');
      setFeedbackSent(true);
      pushToast('Thanks for your feedback!');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not send feedback', 'error');
    } finally {
      setFeedbackSending(false);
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
          <>
            <section className="liquid-glass rounded-2xl p-6 space-y-4">
              <h2 className="text-sm font-semibold text-[#F5F5F5]">Playback &amp; Display</h2>
              <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px]">
                <div>
                  <span className="block text-sm text-[#F5F5F5]">Keep screen on while playing</span>
                  <span className="block text-xs text-[#8E8E98] mt-0.5">
                    {isWakeLockSupported()
                      ? 'Prevents your phone screen from dimming during playback.'
                      : 'Supported on modern mobile browsers (no-op here).'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  data-testid="keep-screen-on-toggle"
                  checked={keepScreenOn}
                  onChange={(e) => setKeepScreenOn(e.target.checked)}
                  className="w-5 h-5 accent-white shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px] pt-2 border-t border-white/10">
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

            <section className="liquid-glass rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#FFB347]" />
                <h2 className="text-sm font-semibold text-[#F5F5F5]">Send Feedback</h2>
              </div>
              <form onSubmit={(e) => void handleFeedbackSubmit(e)} className="space-y-3">
                <select
                  aria-label="Feedback category"
                  value={feedbackCategory}
                  onChange={(e) =>
                    setFeedbackCategory(e.target.value as 'general' | 'feature' | 'bug')
                  }
                  className="w-full min-h-[42px] rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5]"
                >
                  <option value="general">General feedback</option>
                  <option value="feature">Feature request</option>
                  <option value="bug">Report a bug</option>
                </select>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={feedbackMessage}
                  onChange={(e) => {
                    setFeedbackMessage(e.target.value);
                    setFeedbackSent(false);
                  }}
                  placeholder="Tell us what is working well or what we should improve…"
                  className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5]"
                />
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        aria-label={`Rate ${star} stars`}
                        onClick={() => setFeedbackRating(star)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/10"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            feedbackRating && star <= feedbackRating
                              ? 'fill-[#FFB347] text-[#FFB347]'
                              : 'text-[#666666]'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={feedbackSending || feedbackMessage.trim().length < 5}
                    className="glass-tap min-h-[42px] px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-45"
                  >
                    {feedbackSending ? 'Sending…' : feedbackSent ? 'Sent' : 'Send feedback'}
                  </button>
                </div>
              </form>
            </section>
          </>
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
        pushToast('Settings saved');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Update failed', 'error');
      }
    };

    const shareListeningOn = user.preferences.showListeningActivity !== 'nobody';
    const pushSupport = getPushSupportState();

    const handleTogglePush = async (nextEnabled: boolean) => {
      if (pushBusy) return;
      setPushBusy(true);
      setPushNotice(null);
      try {
        if (nextEnabled) {
          const result = await enablePushNotifications();
          setPushNotice(result.message);
          if (result.ok) {
            await updatePref({ pushEnabled: true });
          } else {
            pushToast(result.message, 'error');
          }
        } else {
          const result = await disablePushNotifications();
          setPushNotice(result.message);
          await updatePref({ pushEnabled: false });
        }
      } finally {
        setPushBusy(false);
      }
    };

    return (
      <div className="space-y-8 pb-8 max-w-3xl">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F5F5]">Settings</h1>
          <p className="text-sm text-[#A0A0A0] mt-1">
            Control listening privacy, playback wake lock, push notifications, and feedback.
          </p>
        </div>

        {/* Privacy & Friends Activity */}
        <section className="liquid-glass rounded-2xl p-6 space-y-5">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">Privacy &amp; Social Controls</h2>

          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px]">
              <div>
                <span className="block text-sm text-[#F5F5F5]">Share what I&apos;m listening to</span>
                <span className="block text-xs text-[#8E8E98] mt-0.5">
                  Visible to accepted friends only — never public.
                </span>
              </div>
              <input
                type="checkbox"
                data-testid="share-listening-toggle"
                checked={shareListeningOn}
                onChange={(e) =>
                  void updatePref({
                    showListeningActivity: e.target.checked ? 'friends' : 'nobody',
                  })
                }
                className="w-5 h-5 accent-white shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px] pt-3 border-t border-white/10">
              <div>
                <span className="block text-sm text-[#F5F5F5]">Private session</span>
                <span className="block text-xs text-[#8E8E98] mt-0.5">
                  Temporarily hide your live listening activity from friends.
                </span>
              </div>
              <input
                type="checkbox"
                data-testid="private-session-toggle"
                checked={Boolean(user.preferences.privateSession)}
                onChange={(e) => void updatePref({ privateSession: e.target.checked })}
                className="w-5 h-5 accent-white shrink-0"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-white/10">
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
              className="w-full max-w-xs min-h-[42px] rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5]"
            >
              <option value="everyone">Everyone</option>
              <option value="friends">Friends only</option>
              <option value="nobody">Nobody</option>
            </select>
          </div>

          <div className="space-y-3 pt-2 text-xs text-[#F5F5F5]">
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#A0A0A0]">Appear online to friends</span>
              <input
                type="checkbox"
                checked={user.preferences.appearOnline}
                onChange={(e) => void updatePref({ appearOnline: e.target.checked })}
                className="w-4 h-4 accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#A0A0A0]">Allow incoming friend requests</span>
              <input
                type="checkbox"
                checked={user.preferences.allowFriendRequests === 'everyone'}
                onChange={(e) =>
                  void updatePref({
                    allowFriendRequests: e.target.checked ? 'everyone' : 'nobody',
                  })
                }
                className="w-4 h-4 accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#A0A0A0]">Hide badges from friends</span>
              <input
                type="checkbox"
                data-testid="hide-badges-toggle"
                checked={Boolean(user.preferences.hideBadgesFromFriends)}
                onChange={(e) => void updatePref({ hideBadgesFromFriends: e.target.checked })}
                className="w-4 h-4 accent-white"
              />
            </label>
          </div>
        </section>

        {/* Playback & Display (Wake Lock + Reduce Effects) */}
        <section className="liquid-glass rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#FFB347]" />
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Playback &amp; Display</h2>
          </div>

          <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px]">
            <div>
              <span className="block text-sm text-[#F5F5F5]">Keep screen on while playing</span>
              <span className="block text-xs text-[#8E8E98] mt-0.5">
                {isWakeLockSupported()
                  ? 'Uses the Screen Wake Lock API to keep your screen awake during playback.'
                  : 'Your browser does not expose Screen Wake Lock (safely ignored).'}
              </span>
            </div>
            <input
              type="checkbox"
              data-testid="keep-screen-on-toggle"
              checked={keepScreenOn}
              onChange={(e) => {
                setKeepScreenOn(e.target.checked);
                void updatePref({ keepScreenOn: e.target.checked });
              }}
              className="w-5 h-5 accent-white shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px] pt-3 border-t border-white/10">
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

        {/* Push Notifications & Quiet Hours */}
        <section className="liquid-glass rounded-2xl p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#FFB347]" />
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Notifications</h2>
          </div>

          <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[44px]">
            <div>
              <span className="block text-sm text-[#F5F5F5]">Notifications</span>
              <span className="block text-xs text-[#8E8E98] mt-0.5">
                Receive alerts when friends start a Jam, send invites, or add you (capped at 5/hr).
              </span>
            </div>
            <input
              type="checkbox"
              data-testid="push-notifications-toggle"
              disabled={pushBusy}
              checked={Boolean(user.preferences.pushEnabled)}
              onChange={(e) => void handleTogglePush(e.target.checked)}
              className="w-5 h-5 accent-white shrink-0"
            />
          </label>

          {(pushNotice || pushSupport !== 'supported') && (
            <p className="text-xs text-[#C8C8D2] bg-white/[0.06] border border-white/12 rounded-xl px-3.5 py-2.5">
              {pushNotice ||
                (pushSupport === 'denied'
                  ? 'Browser notifications are currently blocked for AURIX.'
                  : pushSupport === 'insecure-context'
                    ? 'Web Push requires HTTPS or an installed PWA.'
                    : 'Push notifications are not supported on this browser.')}
            </p>
          )}

          <div className="space-y-2.5 pt-3 border-t border-white/10 text-xs text-[#F5F5F5]">
            <p className="text-[11px] uppercase tracking-wider text-[#8E8E98]">Notify me about</p>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#C4C4CE]">Friend starts a Jam</span>
              <input
                type="checkbox"
                checked={user.preferences.notifyJamStarted !== false}
                onChange={(e) => void updatePref({ notifyJamStarted: e.target.checked })}
                className="w-4 h-4 accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#C4C4CE]">Jam invitations</span>
              <input
                type="checkbox"
                checked={user.preferences.notifyJamInvites !== false}
                onChange={(e) => void updatePref({ notifyJamInvites: e.target.checked })}
                className="w-4 h-4 accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#C4C4CE]">Collaborative playlist invites</span>
              <input
                type="checkbox"
                checked={user.preferences.notifyPlaylistInvite !== false}
                onChange={(e) => void updatePref({ notifyPlaylistInvite: e.target.checked })}
                className="w-4 h-4 accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#C4C4CE]">Friend requests</span>
              <input
                type="checkbox"
                checked={user.preferences.notifyFriendRequests !== false}
                onChange={(e) => void updatePref({ notifyFriendRequests: e.target.checked })}
                className="w-4 h-4 accent-white"
              />
            </label>
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[36px]">
              <span className="text-[#C4C4CE]">New releases from followed artists</span>
              <input
                type="checkbox"
                checked={user.preferences.notifyArtistReleases}
                onChange={(e) => void updatePref({ notifyArtistReleases: e.target.checked })}
                className="w-4 h-4 accent-white"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-white/10 space-y-3">
            <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[38px]">
              <div>
                <span className="block text-sm text-[#F5F5F5]">Quiet hours</span>
                <span className="block text-xs text-[#8E8E98]">
                  Silence push notifications overnight.
                </span>
              </div>
              <input
                type="checkbox"
                data-testid="quiet-hours-toggle"
                checked={Boolean(user.preferences.quietHoursEnabled)}
                onChange={(e) => void updatePref({ quietHoursEnabled: e.target.checked })}
                className="w-5 h-5 accent-white shrink-0"
              />
            </label>

            {user.preferences.quietHoursEnabled && (
              <div className="grid grid-cols-2 gap-3 max-w-sm">
                <div>
                  <label htmlFor="quiet-start" className="block text-[11px] text-[#A0A0AA] mb-1">
                    Start time
                  </label>
                  <input
                    id="quiet-start"
                    type="time"
                    value={user.preferences.quietHoursStart || '22:00'}
                    onChange={(e) => void updatePref({ quietHoursStart: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl bg-[#171717] border border-white/15 px-3 py-1.5 text-xs text-[#F5F5F5]"
                  />
                </div>
                <div>
                  <label htmlFor="quiet-end" className="block text-[11px] text-[#A0A0AA] mb-1">
                    End time
                  </label>
                  <input
                    id="quiet-end"
                    type="time"
                    value={user.preferences.quietHoursEnd || '08:00'}
                    onChange={(e) => void updatePref({ quietHoursEnd: e.target.value })}
                    className="w-full min-h-[40px] rounded-xl bg-[#171717] border border-white/15 px-3 py-1.5 text-xs text-[#F5F5F5]"
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Feedback Form */}
        <section
          data-testid="feedback-section"
          className="liquid-glass rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#FFB347]" />
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Send Feedback</h2>
          </div>
          <form onSubmit={(e) => void handleFeedbackSubmit(e)} className="space-y-3">
            <select
              aria-label="Feedback category"
              value={feedbackCategory}
              onChange={(e) =>
                setFeedbackCategory(e.target.value as 'general' | 'feature' | 'bug')
              }
              className="w-full max-w-xs min-h-[42px] rounded-xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#F5F5F5]"
            >
              <option value="general">General feedback</option>
              <option value="feature">Feature request</option>
              <option value="bug">Report a bug</option>
            </select>
            <textarea
              rows={3}
              maxLength={1000}
              data-testid="feedback-textarea"
              value={feedbackMessage}
              onChange={(e) => {
                setFeedbackMessage(e.target.value);
                setFeedbackSent(false);
              }}
              placeholder="Share a bug report, feature idea, or quick note…"
              className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2.5 text-sm text-[#F5F5F5]"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`Rate ${star} stars`}
                    onClick={() => setFeedbackRating(star)}
                    className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        feedbackRating && star <= feedbackRating
                          ? 'fill-[#FFB347] text-[#FFB347]'
                          : 'text-[#666666]'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <button
                type="submit"
                data-testid="feedback-submit-btn"
                disabled={feedbackSending || feedbackMessage.trim().length < 5}
                className="glass-tap min-h-[42px] px-5 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white disabled:opacity-45"
              >
                {feedbackSending ? 'Sending…' : feedbackSent ? 'Feedback sent' : 'Send feedback'}
              </button>
            </div>
          </form>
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
      <div className="liquid-glass rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 overflow-hidden">
        <div className="flex items-center gap-4 min-w-0 w-full sm:w-auto flex-1">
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
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold text-[#F5F5F5] truncate">{user.displayName}</h1>
              <p className="text-xs text-[#A0A0A0] truncate">
                @{user.username} · {user.email}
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

      {/* Achievements & Streaks */}
      <AchievementsPanel />

      {/* Wrapped Listening Stats */}
      <WrappedStatsPanel />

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
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Friends &amp; Connections</h2>
            <button
              type="button"
              onClick={() => setNav('friends')}
              className="inline-flex items-center gap-1 text-xs text-[#FFB347] hover:underline"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Friends tab</span>
            </button>
          </div>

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
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      avatarUrl={f.avatarUrl}
                      avatarId={f.avatarId}
                      displayName={f.displayName}
                      username={f.username}
                      seed={f.id}
                      className="w-8 h-8"
                      textClassName="text-[11px]"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#F5F5F5] truncate">{f.displayName}</p>
                      <p className="text-[11px] text-[#666666] truncate">
                        @{f.username} · {f.isOnline ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${f.displayName}`}
                    onClick={() => void removeFriend(f.id)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-[#8E8E98] hover:text-rose-300 hover:bg-white/10 shrink-0"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Shared Songs & Open Stats */}
        <div
          data-testid="profile-shared-songs"
          className="lg:col-span-12 liquid-glass rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#ffb347]" />
              <h2 className="text-sm font-semibold text-[#F5F5F5]">Shared songs</h2>
            </div>
            <span className="text-xs font-mono-tabular text-[#8E8E98]">
              {sharedSongs.length} {sharedSongs.length === 1 ? 'link' : 'links'}
            </span>
          </div>

          {loadingSharedSongs ? (
            <div className="flex items-center gap-2 py-4 text-xs text-[#A0A0A0]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading shared songs…</span>
            </div>
          ) : sharedSongs.length === 0 ? (
            <p className="text-xs text-[#A0A0A0] leading-relaxed">
              Songs you share from AURIX will appear here with how many friends opened your link.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {sharedSongs.map((item) => {
                const readableLink = formatReadableShortLink(item.shortUrl, item.code);
                return (
                  <div
                    key={item.code}
                    data-testid={`shared-song-item-${item.code}`}
                    className="flex items-center gap-3 p-3 rounded-2xl bg-[#171717] border border-white/10"
                  >
                    <Artwork
                      src={item.coverUrl || ''}
                      alt={`${item.title} cover`}
                      className="w-12 h-12 shrink-0"
                      rounded="xl"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#F5F5F5] truncate">{item.title}</p>
                      <p className="text-[11px] text-[#A0A0A0] truncate">{item.artistName}</p>
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <span
                          data-testid={`shared-song-opens-${item.code}`}
                          className="text-[11px] font-medium text-[#ffb347]"
                        >
                          {formatOpenedByFriendsLabel(item.openCount)}
                        </span>
                        <span className="text-[10.5px] font-mono text-[#787882] truncate">
                          {readableLink}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard?.writeText(item.shortUrl);
                            pushToast('Link copied - paste it in your Snap or chat');
                          } catch {
                            pushToast('Could not copy link right now.', 'error');
                          }
                        }}
                        aria-label={`Copy share link for ${item.title}`}
                        className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/18 flex items-center justify-center text-[#F5F5F5]"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <a
                        href={`/s/${item.code}`}
                        aria-label={`Open shared song ${item.title}`}
                        className="w-9 h-9 rounded-xl bg-[#ffb347]/20 hover:bg-[#ffb347]/30 border border-[#ffb347]/40 flex items-center justify-center text-[#ffb347]"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Signed-In Devices */}
        <div
          data-testid="profile-devices-section"
          className="lg:col-span-12 liquid-glass rounded-2xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Laptop className="w-4 h-4 text-[#FFB347]" />
              <div>
                <h2 className="text-sm font-semibold text-[#F5F5F5]">Devices</h2>
                <p className="text-xs text-[#8E8E98]">
                  Each signed-in device stays active for 12 months with rolling renewal.
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="sign-out-everywhere-btn"
              disabled={revokingAllDevices}
              onClick={async () => {
                if (revokingAllDevices) return;
                setRevokingAllDevices(true);
                try {
                  await aurixApi.revokeAllSessions();
                  await logout();
                  pushToast('Signed out from all devices');
                } catch (err) {
                  pushToast(
                    err instanceof Error ? err.message : 'Unable to sign out everywhere',
                    'error'
                  );
                } finally {
                  setRevokingAllDevices(false);
                }
              }}
              className="glass-tap min-h-[40px] px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-400/35 text-xs font-medium text-red-200 hover:bg-red-500/25 disabled:opacity-50"
            >
              {revokingAllDevices ? 'Signing out…' : 'Sign out everywhere'}
            </button>
          </div>

          {loadingDevices ? (
            <div className="flex items-center gap-2 py-3 text-xs text-[#A0A0A0]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading signed-in devices…</span>
            </div>
          ) : deviceSessions.length === 0 ? (
            <p className="text-xs text-[#A0A0A0]">
              Only your current browser session is active.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.08]">
              {deviceSessions.map((sess) => {
                const isMobile = /iPhone|iPad|Android/i.test(sess.deviceName);
                return (
                  <div
                    key={sess.id}
                    data-testid={`device-session-row-${sess.id}`}
                    className="py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white/[0.08] border border-white/12 flex items-center justify-center text-[#E5E5EA] shrink-0">
                        {isMobile ? (
                          <Smartphone className="w-4 h-4" />
                        ) : (
                          <Laptop className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-xs font-medium text-[#F5F5F5] truncate">
                            {sess.deviceName}
                          </p>
                          {sess.isCurrent && (
                            <span
                              data-testid="current-device-badge"
                              className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[10px] font-semibold text-emerald-200"
                            >
                              This device
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#8E8E98] mt-0.5">
                          {formatLastActive(sess.lastActiveAt)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={revokingSessionId === sess.id}
                      onClick={async () => {
                        setRevokingSessionId(sess.id);
                        try {
                          const res = await aurixApi.revokeSession(sess.id);
                          if (res.revokedCurrent) {
                            await logout();
                          } else {
                            setDeviceSessions((prev) => prev.filter((item) => item.id !== sess.id));
                            pushToast(`Signed out ${sess.deviceName}`);
                          }
                        } catch (err) {
                          pushToast(
                            err instanceof Error ? err.message : 'Unable to sign out device',
                            'error'
                          );
                        } finally {
                          setRevokingSessionId(null);
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#171717] border border-white/12 text-xs text-[#E5E5EA] hover:bg-white/10 disabled:opacity-50 shrink-0"
                    >
                      {revokingSessionId === sess.id ? 'Signing out…' : 'Sign out'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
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

      {consolePanel && (
        <div className="pt-2">
          <button
            type="button"
            data-testid="profile-private-panel-entry"
            onClick={() => openConsolePanel()}
            className="glass-tap w-full flex items-center justify-between gap-3 px-4 py-3.5 rounded-2xl liquid-glass border border-white/15 hover:border-white/28 text-left transition-colors"
          >
            <span className="flex items-center gap-2.5 text-sm font-medium text-[#E5E5EA]">
              <SlidersHorizontal className="w-4 h-4 text-[#A0A0AA]" />
              <span>{consolePanel.label}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[#8E8E98]" />
          </button>
        </div>
      )}

      <AvatarPickerModal
        open={avatarPickerOpen}
        user={user}
        onClose={() => setAvatarPickerOpen(false)}
      />
    </div>
  );
};

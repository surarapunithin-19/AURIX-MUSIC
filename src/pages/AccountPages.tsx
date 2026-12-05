import React, { useState } from 'react';
import { Bell, Check, LogOut, Search, Trash2, UserCheck, UserPlus, X } from 'lucide-react';
import { aurixApi } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import type { UserPreferences } from '../types/aurix';
import { Artwork } from '../components/common/Artwork';
import { PWAInstallButton } from '../components/common/PWAInstallButton';

export const AccountPages: React.FC<{ mode: 'profile' | 'settings' | 'notifications' }> = ({
  mode,
}) => {
  const {
    user,
    friends,
    friendRequests,
    notifications,
    setUser,
    setAuthModalOpen,
    logout,
    bootstrap,
    pushToast,
  } = useAurixStore();

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<
    Array<{ id: string; username: string; displayName: string; avatarUrl: string; isOnline: boolean }>
  >([]);
  const [saving, setSaving] = useState(false);

  if (!user) {
    return (
      <div className="max-w-lg py-12 space-y-4">
        <h1 className="text-2xl font-semibold text-[#F5F5F5] capitalize">{mode}</h1>
        <p className="text-sm text-[#A0A0A0]">
          Sign in or create an AURIX account to manage your profile, friends, privacy controls, and notifications.
        </p>
        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-5 py-2.5 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
          >
            Sign In / Create Account
          </button>
          <PWAInstallButton compact />
        </div>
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

        <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#F5F5F5]">App Installation & Offline Audio</h2>
          <p className="text-xs text-[#A0A0A0]">
            Install AURIX as a Progressive Web App on laptop or phone. Streamed AURIX Originals and catalog metadata cache automatically via the Service Worker for resilient offline playback.
          </p>
          <div className="max-w-xs">
            <PWAInstallButton />
          </div>
        </section>

        <section className="bg-[#111111] border border-white/10 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#F5F5F5]">Account Session</h2>
            <p className="text-xs text-[#666666] mt-0.5">Signed in as {user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void logout()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5] hover:bg-[#202020]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await aurixApi.deleteAccount();
                await logout();
                pushToast('Account deleted');
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#A0A0A0] hover:text-[#F5F5F5]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Account</span>
            </button>
          </div>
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
    setSaving(true);
    try {
      const res = await aurixApi.updateProfile({
        displayName: displayName.trim() || user.displayName,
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

  const handleSearchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await aurixApi.searchUsers(userSearch);
    setFoundUsers(res.users.filter((u) => u.id !== user.id));
  };

  return (
    <div className="space-y-8 pb-8">
      <div className="liquid-glass rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Artwork src={user.avatarUrl} alt={user.displayName} className="w-16 h-16" rounded="full" />
          <div>
            <h1 className="text-2xl font-semibold text-[#F5F5F5]">{user.displayName}</h1>
            <p className="text-xs text-[#A0A0A0]">
              @{user.username} · {user.roles.join(' / ')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#171717] border border-white/10 text-xs text-[#F5F5F5]"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Edit Profile */}
        <form
          onSubmit={handleSaveProfile}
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
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 text-sm text-[#F5F5F5]"
            />
          </div>
          <div>
            <label htmlFor="prof-bio" className="block text-xs text-[#A0A0A0] mb-1.5">
              Bio
            </label>
            <textarea
              id="prof-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Share your musical taste…"
              className="w-full rounded-xl bg-[#171717] border border-white/10 px-3.5 py-2 text-sm text-[#F5F5F5]"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white"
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
                    <Artwork src={u.avatarUrl} alt={u.displayName} className="w-8 h-8" rounded="full" />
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
                    <Artwork src={f.avatarUrl} alt={f.displayName} className="w-8 h-8" rounded="full" />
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
      </div>
    </div>
  );
};

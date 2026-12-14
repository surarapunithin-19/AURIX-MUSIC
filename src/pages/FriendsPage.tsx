import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Search,
  Settings,
  Sparkles,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { aurixApi, type FriendSummary } from '../services/api';
import { useAurixStore } from '../store/useAurixStore';
import { UserAvatar } from '../components/common/UserAvatar';
import { FriendBadgesModal, FriendBlendModal } from '../components/friends/FriendBlendModal';
import { FriendsActivitySection } from '../components/home/FriendsActivitySection';

const FRIENDS_HINT_KEY = 'aurix_friends_hint_dismissed_v1';

export const FriendsPage: React.FC = () => {
  const {
    user,
    friends,
    friendRequests,
    bootstrap,
    refreshFriendsActivity,
    removeFriend,
    setAuthModalOpen,
    setNav,
    pushToast,
  } = useAurixStore();

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<
    Array<{
      id: string;
      username: string;
      displayName: string;
      avatarId?: string | null;
      avatarUrl: string;
      isOnline: boolean;
      allowFriendRequests: string;
    }>
  >([]);
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [blendFriend, setBlendFriend] = useState<FriendSummary | null>(null);
  const [badgesFriend, setBadgesFriend] = useState<FriendSummary | null>(null);
  const [showHint, setShowHint] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem(FRIENDS_HINT_KEY) !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (user) {
      void refreshFriendsActivity();
    }
  }, [user, refreshFriendsActivity]);

  const dismissHint = () => {
    setShowHint(false);
    try {
      window.localStorage.setItem(FRIENDS_HINT_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-5">
        <div className="liquid-glass-elevated rounded-[28px] p-6 sm:p-8 space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl liquid-glass-pill flex items-center justify-center text-[#F5F5F7]">
            <Users className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-semibold text-[#F5F5F7]">Listen with Friends</h1>
          <p className="text-sm text-[#A8A8B2] leading-relaxed">
            Sign in to add friends by username, see what they are listening to live, and jump into
            their Jam sessions.
          </p>
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="glass-tap min-h-[44px] px-6 py-2.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-sm font-semibold hover:bg-white transition-colors"
          >
            Sign in to AURIX
          </button>
        </div>
      </div>
    );
  }

  const pendingIncoming = friendRequests.filter(
    (r) => r.status === 'pending' && r.receiverId === user.id
  );
  const pendingOutgoing = friendRequests.filter(
    (r) => r.status === 'pending' && r.senderId === user.id
  );
  const friendIdSet = new Set(friends.map((f) => f.id));

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = query.trim().replace(/^@/, '');
    if (clean.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      const res = await aurixApi.searchUsers(clean);
      setResults(res.users);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Search failed', 'error');
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (receiverId: string, name: string) => {
    try {
      await aurixApi.sendFriendRequest(receiverId);
      setSentIds((prev) => [...prev, receiverId]);
      pushToast(`Friend request sent to ${name}`);
      await bootstrap();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not send request', 'error');
    }
  };

  const handleRespond = async (requestId: string, action: 'accept' | 'reject') => {
    try {
      await aurixApi.respondFriendRequest(requestId, action);
      pushToast(action === 'accept' ? 'Friend added' : 'Request declined');
      await bootstrap();
      await refreshFriendsActivity();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update request', 'error');
    }
  };

  const handleRemoveFriend = async (friendId: string) => {
    setRemovingId(friendId);
    try {
      await removeFriend(friendId);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not remove friend', 'error');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-8 pb-8 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[#F5F5F7]">Friends</h1>
          <p className="text-xs sm:text-sm text-[#A8A8B2] mt-1">
            See what accepted friends are playing live and join their Jam sessions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setNav('settings')}
          className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full liquid-glass-pill text-xs font-medium text-[#E5E5EC] hover:bg-white/[0.16]"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>Activity privacy</span>
        </button>
      </div>

      {/* Short onboarding hint */}
      {showHint && (
        <div
          data-testid="friends-onboarding-hint"
          className="liquid-glass-elevated rounded-[24px] p-4 flex items-start justify-between gap-3 border border-white/20"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#F5F5F7]">Private by default</p>
            <p className="text-xs text-[#B8B8C4] leading-relaxed">
              Only accepted friends can see what you are listening to. You can turn off activity
              sharing or start a Private session anytime in Settings.
            </p>
          </div>
          <button
            type="button"
            onClick={dismissHint}
            aria-label="Dismiss hint"
            className="glass-tap w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-[#A8A8B2] hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search by username */}
      <section className="liquid-glass rounded-[26px] p-4 sm:p-5 space-y-4">
        <form onSubmit={(e) => void handleSearch(e)} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#8E8E98] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a friend by @username…"
              aria-label="Search friends by username"
              className="w-full min-h-[44px] bg-white/[0.06] border border-white/15 rounded-full pl-10 pr-4 py-2 text-sm text-[#F5F5F7] placeholder:text-[#8E8E98] focus:outline-none focus:border-white/35"
            />
          </div>
          <button
            type="submit"
            disabled={searching || query.trim().length < 2}
            className="glass-tap min-h-[44px] px-5 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs sm:text-sm font-semibold hover:bg-white disabled:opacity-45 shrink-0"
          >
            {searching ? 'Searching…' : 'Search'}
          </button>
        </form>

        {results.length > 0 && (
          <div className="divide-y divide-white/[0.06]">
            {results.map((u) => {
              const alreadyFriend = friendIdSet.has(u.id);
              const alreadySent =
                sentIds.includes(u.id) || pendingOutgoing.some((r) => r.receiverId === u.id);
              return (
                <div key={u.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      avatarUrl={u.avatarUrl}
                      avatarId={u.avatarId}
                      displayName={u.displayName}
                      username={u.username}
                      className="w-10 h-10"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F5F5F7] truncate">{u.displayName}</p>
                      <p className="text-xs text-[#8E8E98] truncate">@{u.username}</p>
                    </div>
                  </div>
                  {alreadyFriend ? (
                    <span className="text-xs text-emerald-400 font-medium px-3">Friends</span>
                  ) : alreadySent ? (
                    <span className="text-xs text-[#A8A8B2] px-3">Requested</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSendRequest(u.id, u.displayName)}
                      className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full liquid-glass-pill text-xs font-medium text-[#F5F5F7] hover:bg-white/[0.16] shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add friend</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Incoming Friend Requests */}
      {pendingIncoming.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-[#F5F5F7]">
            Friend requests ({pendingIncoming.length})
          </h2>
          <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
            {pendingIncoming.map((req) => (
              <div
                key={req.id}
                className="flex items-center justify-between gap-3 p-2.5 sm:p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#F5F5F7] truncate">
                    {req.senderName}
                  </p>
                  <p className="text-xs text-[#8E8E98] truncate">@{req.senderUsername}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRespond(req.id, 'accept')}
                    className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRespond(req.id, 'reject')}
                    className="glass-tap min-h-[40px] inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full liquid-glass-pill text-xs text-[#C8C8D2] hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Decline</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Friends Activity */}
      <FriendsActivitySection />

      {/* Friends List */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-[#F5F5F7]">
          Your friends ({friends.length})
        </h2>
        {friends.length === 0 ? (
          <div className="liquid-glass rounded-[24px] p-5 text-sm text-[#A8A8B2]">
            You have not added any friends yet. Search by username above to connect.
          </div>
        ) : (
          <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
            {friends.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-3 p-2.5 sm:p-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <UserAvatar
                    avatarUrl={f.avatarUrl}
                    avatarId={f.avatarId}
                    displayName={f.displayName}
                    username={f.username}
                    className="w-10 h-10"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F5F5F7] truncate">{f.displayName}</p>
                    <p className="text-xs text-[#8E8E98] truncate">
                      @{f.username} · {f.isOnline ? 'Online' : 'Offline'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <button
                    type="button"
                    data-testid={`make-blend-${f.id}`}
                    onClick={() => setBlendFriend(f)}
                    className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Make a Blend</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`view-badges-${f.id}`}
                    onClick={() => setBadgesFriend(f)}
                    aria-label={`View ${f.displayName}'s badges`}
                    className="glass-tap min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 rounded-full liquid-glass-pill text-xs text-[#E5E5EC] hover:text-white"
                  >
                    <Award className="w-3.5 h-3.5 text-[#FFB347]" />
                    <span>Badges</span>
                  </button>
                  <button
                    type="button"
                    disabled={removingId === f.id}
                    onClick={() => void handleRemoveFriend(f.id)}
                    className="glass-tap min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full liquid-glass-pill text-xs text-[#C8C8D2] hover:text-rose-300"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    <span>{removingId === f.id ? 'Removing…' : 'Remove'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <FriendBlendModal friend={blendFriend} onClose={() => setBlendFriend(null)} />
      <FriendBadgesModal friend={badgesFriend} onClose={() => setBadgesFriend(null)} />
    </div>
  );
};

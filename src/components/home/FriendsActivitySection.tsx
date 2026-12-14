import React from 'react';
import { Play, Radio, RotateCw, Users } from 'lucide-react';
import { usePlayer } from '../../context/PlayerContext';
import { useAurixStore } from '../../store/useAurixStore';
import { aurixApi } from '../../services/api';
import { jamSyncService } from '../../services/jamSyncService';
import type { FriendActivityItem } from '../../types/aurix';
import { Artwork } from '../common/Artwork';
import { UserAvatar } from '../common/UserAvatar';

interface FriendsActivitySectionProps {
  compact?: boolean;
  onSeeAll?: () => void;
}

export const FriendsActivitySection: React.FC<FriendsActivitySectionProps> = ({
  compact = false,
  onSeeAll,
}) => {
  const {
    user,
    friends,
    friendsActivity,
    sectionStatus,
    retryHomeSection,
    mergeCatalogTracks,
    setNav,
    pushToast,
  } = useAurixStore();
  const { playTrack } = usePlayer();

  if (!user) return null;
  const status = sectionStatus.friendsActivity;

  const visibleItems = compact ? friendsActivity.slice(0, 4) : friendsActivity;

  const handlePlayFriendTrack = (item: FriendActivityItem) => {
    if (!item.track) return;
    mergeCatalogTracks([item.track]);
    playTrack(item.track, [item.track]);
  };

  const handleJoinFriendJam = async (
    e: React.MouseEvent,
    item: FriendActivityItem
  ) => {
    e.stopPropagation();
    if (!item.jamRoom?.roomCode && !item.jamRoom?.roomId) return;
    try {
      const room = item.jamRoom.roomCode
        ? (await aurixApi.findJamRoomByCode(item.jamRoom.roomCode)).room
        : null;
      const roomId = room?.id || item.jamRoom.roomId;
      if (!roomId) {
        pushToast('That Jam room is no longer active.', 'error');
        return;
      }
      jamSyncService.connectToRoom({
        roomId,
        userId: user.id,
        displayName: user.displayName,
        username: user.username,
        avatarUrl: user.avatarUrl,
      });
      setNav('jam');
      pushToast(`Joined ${item.displayName}'s Jam`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not join Jam room', 'error');
    }
  };

  return (
    <section
      aria-labelledby="friends-activity-heading"
      data-testid="friends-activity-section"
      className="space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[#A8A8B2]" />
          <h2 id="friends-activity-heading" className="text-lg font-semibold text-[#F5F5F7]">
            Friends activity
          </h2>
        </div>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-xs text-[#A8A8B2] hover:text-[#F5F5F7] min-h-[36px] px-2"
          >
            {friends.length === 0 ? 'Add friends' : 'See all'}
          </button>
        )}
      </div>

      {visibleItems.length === 0 && status.status === 'loading' ? (
        <div
          data-testid="friends-activity-skeleton"
          className="liquid-glass rounded-[24px] p-3 space-y-2"
        >
          {[1, 2].map((n) => (
            <div key={n} className="h-12 rounded-xl aurix-skeleton" />
          ))}
        </div>
      ) : visibleItems.length === 0 && (status.status === 'timeout' || status.status === 'error') ? (
        <div
          data-testid="friends-activity-error"
          className="liquid-glass rounded-[24px] p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-xs sm:text-sm text-[#A8A8B2]">
            {status.status === 'timeout'
              ? 'Friends activity took too long to load.'
              : status.error || 'Could not load friends activity.'}
          </p>
          <button
            type="button"
            data-testid="retry-section-friendsActivity"
            onClick={() => void retryHomeSection('friendsActivity')}
            className="glass-tap min-h-[40px] shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="liquid-glass rounded-[24px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-[#A8A8B2]">
            {friends.length === 0
              ? 'Add friends by username to see what they are playing and jump into their Jams.'
              : 'None of your friends have shared listening activity yet.'}
          </p>
          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="glass-tap min-h-[40px] shrink-0 px-4 py-2 rounded-full liquid-glass-pill text-xs font-medium text-[#F5F5F7] hover:bg-white/[0.16]"
            >
              Open Friends
            </button>
          )}
        </div>
      ) : (
        <div className="liquid-glass rounded-[24px] p-2 divide-y divide-white/[0.06]">
          {visibleItems.map((item) => {
            const canPlay = Boolean(item.track);
            const inJam = Boolean(item.jamRoom?.roomId || item.jamRoom?.roomCode);
            return (
              <div
                key={item.userId}
                role={canPlay ? 'button' : undefined}
                tabIndex={canPlay ? 0 : undefined}
                onClick={() => canPlay && handlePlayFriendTrack(item)}
                onKeyDown={(e) => {
                  if (canPlay && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    handlePlayFriendTrack(item);
                  }
                }}
                className={`group flex items-center gap-3 p-2.5 sm:p-3 rounded-2xl transition-colors ${
                  canPlay ? 'cursor-pointer hover:bg-white/[0.06]' : ''
                }`}
              >
                <div className="relative shrink-0">
                  <UserAvatar
                    avatarUrl={item.avatarUrl}
                    avatarId={item.avatarId}
                    displayName={item.displayName}
                    username={item.username}
                    className="w-10 h-10"
                  />
                  {item.isListeningNow && (
                    <span
                      aria-label="Listening now"
                      className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-[#0E0E12]"
                    />
                  )}
                </div>

                {item.track && (
                  <div className="relative w-11 h-11 shrink-0 rounded-xl overflow-hidden">
                    <Artwork
                      src={item.track.coverUrl}
                      alt={item.track.title}
                      className="w-11 h-11"
                      rounded="lg"
                    />
                    <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                    </span>
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-xs font-semibold text-[#F5F5F7] truncate">
                      {item.displayName}
                    </p>
                    <span
                      className={`text-[11px] shrink-0 ${
                        item.isListeningNow ? 'text-emerald-400 font-medium' : 'text-[#8E8E98]'
                      }`}
                    >
                      · {item.timeAgoLabel}
                    </span>
                  </div>
                  {item.track ? (
                    <p className="text-xs text-[#C2C2CC] truncate mt-0.5">
                      <span className="font-medium text-[#F5F5F7]">{item.track.title}</span>
                      {' · '}
                      <span className="text-[#A0A0AC]">{item.track.artistName}</span>
                    </p>
                  ) : (
                    <p className="text-xs text-[#8E8E98] truncate mt-0.5">
                      @{item.username} · Ready to listen
                    </p>
                  )}
                </div>

                {inJam ? (
                  <button
                    type="button"
                    onClick={(e) => void handleJoinFriendJam(e, item)}
                    className="glass-tap min-h-[38px] shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F5F5F7] text-[#08080A] text-xs font-semibold hover:bg-white transition-colors"
                  >
                    <Radio className="w-3.5 h-3.5" />
                    <span>Join Jam</span>
                  </button>
                ) : canPlay ? (
                  <button
                    type="button"
                    aria-label={`Play ${item.track?.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePlayFriendTrack(item);
                    }}
                    className="glass-tap w-10 h-10 shrink-0 rounded-full liquid-glass-pill flex items-center justify-center text-[#F5F5F7] hover:bg-white/[0.16]"
                  >
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

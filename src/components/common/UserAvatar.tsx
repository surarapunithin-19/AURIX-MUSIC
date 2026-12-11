import React, { useEffect, useState } from 'react';
import {
  extractBuiltInAvatarId,
  getInitialsPalette,
  getUserInitials,
} from '../../data/builtInAvatars';
import { BuiltInAvatarSvg } from './BuiltInAvatarSvg';

interface UserAvatarProps {
  avatarUrl?: string | null;
  avatarId?: string | null;
  avatarUpdatedAt?: number;
  displayName?: string | null;
  username?: string | null;
  seed?: string;
  className?: string;
  textClassName?: string;
  alt?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  avatarUrl,
  avatarId,
  avatarUpdatedAt,
  displayName,
  username,
  seed,
  className = 'w-9 h-9',
  textClassName = 'text-xs',
  alt,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl, avatarId, avatarUpdatedAt]);

  const builtInId = extractBuiltInAvatarId(avatarUrl, avatarId);
  const label = alt || displayName || username || 'AURIX listener';

  if (builtInId) {
    return (
      <div
        className={`relative rounded-full overflow-hidden shrink-0 select-none bg-[#171717] ${className}`}
      >
        <BuiltInAvatarSvg avatarId={builtInId} title={label} className="w-full h-full block" />
      </div>
    );
  }

  let resolvedSrc = (avatarUrl || '').trim();
  if (
    resolvedSrc &&
    avatarUpdatedAt &&
    resolvedSrc.startsWith('/api/avatars/') &&
    !resolvedSrc.includes('v=')
  ) {
    resolvedSrc = `${resolvedSrc}${resolvedSrc.includes('?') ? '&' : '?'}v=${avatarUpdatedAt}`;
  }

  if (resolvedSrc && !imgFailed) {
    return (
      <div
        className={`relative rounded-full overflow-hidden shrink-0 select-none bg-[#171717] border border-white/10 ${className}`}
      >
        <img
          src={resolvedSrc}
          alt={label}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover block"
        />
      </div>
    );
  }

  const initials = getUserInitials(displayName, username);
  const [bgFrom, bgTo] = getInitialsPalette(seed || username || displayName || 'aurix');

  return (
    <div
      role="img"
      aria-label={label}
      style={{ background: `linear-gradient(135deg, ${bgFrom}, ${bgTo})` }}
      className={`relative rounded-full overflow-hidden shrink-0 select-none flex items-center justify-center border border-white/15 font-semibold text-[#F5F5F5] tracking-wide ${textClassName} ${className}`}
    >
      {initials}
    </div>
  );
};

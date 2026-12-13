import React, { useEffect, useState } from 'react';
import { Megaphone, X } from 'lucide-react';
import type { PublicAnnouncement } from '../../types/aurix';

const DISMISSED_KEY = 'aurix_dismissed_announcement_id_v1';

export const AnnouncementBanner: React.FC<{
  announcement: PublicAnnouncement | null;
}> = ({ announcement }) => {
  const [dismissedId, setDismissedId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(DISMISSED_KEY);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!announcement) return;
    try {
      const saved = window.localStorage.getItem(DISMISSED_KEY);
      setDismissedId(saved);
    } catch {
      // Ignore storage errors
    }
  }, [announcement?.id]);

  if (!announcement || !announcement.message.trim() || dismissedId === announcement.id) {
    return null;
  }

  const handleDismiss = () => {
    setDismissedId(announcement.id);
    try {
      window.localStorage.setItem(DISMISSED_KEY, announcement.id);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      role="status"
      data-testid="global-announcement-banner"
      className="mb-5 flex items-center justify-between gap-3 px-4 py-3 rounded-[22px] liquid-glass-elevated border border-white/22 text-xs text-[#F5F5F7]"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-7 h-7 rounded-full bg-white/12 border border-white/18 flex items-center justify-center shrink-0">
          <Megaphone className="w-3.5 h-3.5 text-[#FFB347]" />
        </span>
        <p className="leading-snug text-[#F5F5F7] break-words">{announcement.message}</p>
      </div>
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss announcement"
        className="w-8 h-8 rounded-full flex items-center justify-center text-[#B0B0BC] hover:text-white hover:bg-white/12 shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

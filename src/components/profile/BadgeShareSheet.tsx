import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Loader2, Share2, X } from 'lucide-react';
import { useAurixStore } from '../../store/useAurixStore';
import type { AchievementBadge } from '../../types/aurix';
import { renderBadgeShareCardBlob } from '../../utils/badgeShareCardCanvas';
import {
  getExportFileExtension,
  getExportMimeType,
  shareOrDownloadCard,
  type ShareCardFormat,
} from '../../utils/shareCardCanvas';

interface BadgeShareSheetProps {
  badge: AchievementBadge | null;
  displayName: string;
  streakDays: number;
  qualifiedPlays: number;
  onClose: () => void;
}

export const BadgeShareSheet: React.FC<BadgeShareSheetProps> = ({
  badge,
  displayName,
  streakDays,
  qualifiedPlays,
  onClose,
}) => {
  const { pushToast } = useAurixStore();
  const [format, setFormat] = useState<ShareCardFormat>('story');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!badge) {
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    let activeUrl: string | null = null;
    setRendering(true);
    renderBadgeShareCardBlob({
      badge,
      displayName,
      streakDays,
      qualifiedPlays,
      format,
    })
      .then((blob) => {
        if (cancelled) return;
        activeUrl = URL.createObjectURL(blob);
        setPreviewUrl(activeUrl);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [badge, displayName, streakDays, qualifiedPlays, format]);

  if (!badge) return null;

  const handleAction = async (mode: 'share' | 'download') => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await renderBadgeShareCardBlob({
        badge,
        displayName,
        streakDays,
        qualifiedPlays,
        format,
      });
      const ext = getExportFileExtension(format);
      const mimeType = getExportMimeType(format);
      const filename = `aurix-badge-${badge.id}-${format}.${ext}`;

      if (mode === 'download') {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        pushToast(
          format === 'sticker' ? 'Badge PNG sticker saved' : 'Badge Story card saved'
        );
        return;
      }

      const result = await shareOrDownloadCard({
        blob,
        filename,
        mimeType,
        title: `${badge.title} — AURIX`,
        text: `Unlocked "${badge.title}" on AURIX (${streakDays}-day streak)`,
        url: window.location.origin,
      });
      if (result.message) {
        pushToast(result.message, result.method === 'error' ? 'error' : 'neutral');
      }
    } finally {
      setExporting(false);
    }
  };

  const sheet = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${badge.title} badge`}
      data-testid="badge-share-sheet"
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'rgba(18, 18, 24, 0.84)',
          backdropFilter: 'blur(36px) saturate(1.8)',
          WebkitBackdropFilter: 'blur(36px) saturate(1.8)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.3), 0 24px 70px rgba(0,0,0,0.72)',
        }}
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] border border-white/20 p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 max-h-[90dvh] overflow-y-auto"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Share my badge</h2>
            <p className="text-xs text-white/70">{badge.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close badge share sheet"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-full bg-white/[0.08] border border-white/15">
          <button
            type="button"
            onClick={() => setFormat('story')}
            className={`min-h-[40px] rounded-full text-xs font-semibold transition-all ${
              format === 'story' ? 'bg-white text-[#08080A]' : 'text-white/80 hover:text-white'
            }`}
          >
            Story (1080×1920)
          </button>
          <button
            type="button"
            onClick={() => setFormat('sticker')}
            className={`min-h-[40px] rounded-full text-xs font-semibold transition-all ${
              format === 'sticker' ? 'bg-white text-[#08080A]' : 'text-white/80 hover:text-white'
            }`}
          >
            Transparent Sticker
          </button>
        </div>

        <div
          className={`flex items-center justify-center rounded-2xl p-3 border border-white/15 min-h-[240px] ${
            format === 'sticker'
              ? 'bg-[radial-gradient(#ffffff24_1px,transparent_1px)] [background-size:14px_14px] bg-[#16161C]'
              : 'bg-black/30'
          }`}
        >
          {rendering || !previewUrl ? (
            <Loader2 className="w-6 h-6 animate-spin text-[#FFB347]" />
          ) : (
            <img
              src={previewUrl}
              alt={`${badge.title} share card`}
              data-testid="badge-share-preview"
              className="max-h-[44dvh] w-auto rounded-xl object-contain"
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleAction('share')}
            className="glass-tap min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-white text-[#08080A] text-sm font-semibold hover:bg-white/95 disabled:opacity-50"
          >
            <Share2 className="w-4 h-4" />
            <span>{exporting ? 'Preparing…' : 'Share'}</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleAction('download')}
            className="glass-tap min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.14] border border-white/20 text-white text-sm font-medium hover:bg-white/[0.2] disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Save PNG</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheet, document.body) : sheet;
};

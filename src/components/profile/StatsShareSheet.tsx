import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share2, X } from 'lucide-react';
import type { ListeningStatsSummary } from '../../utils/listeningStats';
import {
  getExportFileExtension,
  getExportMimeType,
  shareOrDownloadCard,
  type ShareCardFormat,
} from '../../utils/shareCardCanvas';
import {
  exportStatsShareCardBlob,
  renderStatsShareCardToCanvas,
} from '../../utils/statsShareCardCanvas';
import { useAurixStore } from '../../store/useAurixStore';

interface StatsShareSheetProps {
  open: boolean;
  onClose: () => void;
  stats: ListeningStatsSummary;
  displayName: string;
  username?: string;
}

export const StatsShareSheet: React.FC<StatsShareSheetProps> = ({
  open,
  onClose,
  stats,
  displayName,
  username,
}) => {
  const { pushToast } = useAurixStore();
  const [format, setFormat] = useState<ShareCardFormat>('story');
  const [exporting, setExporting] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    renderStatsShareCardToCanvas(canvasRef.current, {
      stats,
      displayName,
      username,
      format,
    });
  }, [open, stats, displayName, username, format]);

  if (!open) return null;

  const handleExport = async (mode: 'share' | 'download') => {
    if (!canvasRef.current || exporting) return;
    setExporting(true);
    try {
      renderStatsShareCardToCanvas(canvasRef.current, {
        stats,
        displayName,
        username,
        format,
      });
      const blob = await exportStatsShareCardBlob(canvasRef.current, format);
      if (!blob) {
        pushToast('Could not generate stats card image.', 'error');
        return;
      }
      const ext = getExportFileExtension(format);
      const mimeType = getExportMimeType(format);
      const filename = `aurix-wrapped-${stats.timeframe}-${format}.${ext}`;

      if (mode === 'download') {
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
        pushToast(
          format === 'sticker'
            ? 'Transparent PNG sticker saved'
            : '1080×1920 Story card saved'
        );
        return;
      }

      const result = await shareOrDownloadCard({
        blob,
        filename,
        mimeType,
        title: `${displayName}'s AURIX Wrapped`,
        text: `My AURIX listening stats (${stats.totalMinutes} mins, ${stats.streakDays}d streak)`,
        url: window.location.origin,
      });
      if (result.message) {
        pushToast(result.message, result.method === 'error' ? 'error' : 'neutral');
      }
    } finally {
      setExporting(false);
    }
  };

  const sheetContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share listening stats"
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
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] border border-white/[0.22] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 max-h-[92dvh] overflow-y-auto"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">Share my stats</h2>
            <p className="text-xs text-white/70">
              Liquid-glass Wrapped card ready for Stories or Stickers
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stats share sheet"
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
          className={`flex items-center justify-center rounded-2xl p-3 border border-white/15 overflow-hidden ${
            format === 'sticker'
              ? 'bg-[radial-gradient(#ffffff24_1px,transparent_1px)] [background-size:14px_14px] bg-[#16161C]'
              : 'bg-black/30'
          }`}
        >
          <canvas
            ref={canvasRef}
            data-testid="stats-share-canvas"
            className={`max-h-[46dvh] w-auto rounded-xl object-contain ${
              format === 'story' ? 'aspect-[9/16]' : ''
            }`}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('share')}
            className="glass-tap min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-white text-[#08080A] text-sm font-semibold hover:bg-white/95 disabled:opacity-50"
          >
            <Share2 className="w-4 h-4" />
            <span>{exporting ? 'Preparing…' : 'Share'}</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport('download')}
            className="glass-tap min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.14] border border-white/20 text-white text-sm font-medium hover:bg-white/[0.2] disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Save {format === 'sticker' ? 'PNG' : 'JPEG'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheetContent, document.body) : sheetContent;
};

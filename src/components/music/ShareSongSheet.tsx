import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  CircleDashed,
  Copy,
  Ghost,
  Link2,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Phone,
  X,
} from 'lucide-react';
import { useAdaptiveArtworkColor } from '../../hooks/useAdaptiveArtworkColor';
import { aurixApi } from '../../services/api';
import { useAurixStore } from '../../store/useAurixStore';
import type { Track } from '../../types/aurix';
import { triggerHapticTap } from '../../utils/liquidGlass';
import {
  canvasToShareBlob,
  getExportFileExtension,
  getExportMimeType,
  loadProxiedArtworkImage,
  renderShareCardToCanvas,
  SHARE_CARD_STYLES,
  SHARE_LINK_COPIED_TOAST,
  shareOrDownloadCard,
  SNAPCHAT_LINK_HINT,
  type ShareCardFormat,
  type ShareCardStyle,
} from '../../utils/shareCardCanvas';
import {
  buildShortSongUrl,
  formatReadableShortLink,
} from '../../utils/songShareLink';
import { buildTrackShareUrl, cleanShareTitle } from '../../utils/songTitleClean';
import { LiquidGlassSheetFrame } from './LiquidGlassSheetFrame';

interface ShareSongSheetProps {
  track: Track;
  lyricLines?: string[];
  onClose: () => void;
  onBack?: () => void;
}

const SHARE_SHORTCUTS = [
  { id: 'messages', label: 'Messages', Icon: MessageCircle },
  { id: 'whatsapp', label: 'WhatsApp', Icon: Phone },
  { id: 'whatsapp-status', label: 'WhatsApp Status', Icon: CircleDashed },
  { id: 'instagram-stories', label: 'Instagram Stories', Icon: Camera },
  { id: 'snapchat', label: 'Snapchat', Icon: Ghost },
  { id: 'more', label: 'More Options', Icon: MoreHorizontal },
] as const;

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const ShareSongSheet: React.FC<ShareSongSheetProps> = ({
  track,
  lyricLines,
  onClose,
  onBack,
}) => {
  const { pushToast } = useAurixStore();
  const backdrop = useAdaptiveArtworkColor(track);
  const dominantRgb: [number, number, number] = backdrop?.color.rgb ?? [58, 72, 128];

  const isLyricsCard = Boolean(lyricLines && lyricLines.length > 0);
  const cleanTitle = cleanShareTitle(track.title, track.artistName);

  // Full story (1080x1920 JPEG) is the default for Snapchat & Instagram Stories;
  // Sticker (transparent 2x PNG) is an instant toggle with a checkerboard transparency preview.
  const [format, setFormat] = useState<ShareCardFormat>('story');
  const [styleIdx, setStyleIdx] = useState<number>(0);
  const [artworkImg, setArtworkImg] = useState<HTMLImageElement | null>(null);
  const [shortCode, setShortCode] = useState<string | null>(null);
  const [shortUrl, setShortUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? buildTrackShareUrl(window.location.origin, track.id) : ''
  );
  const [creatingLink, setCreatingLink] = useState<boolean>(true);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [shareTip, setShareTip] = useState<string | null>(null);
  const [copiedJustNow, setCopiedJustNow] = useState<boolean>(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const swipeStartXRef = useRef<number | null>(null);

  const activeStyle: ShareCardStyle = SHARE_CARD_STYLES[styleIdx]?.id ?? 'dark-glass';
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://aurix.app';
  const shortLinkLabel = shortCode
    ? formatReadableShortLink(shortUrl || currentOrigin, shortCode)
    : formatReadableShortLink(currentOrigin);

  // Create or reuse short /s/<code> link from server immediately on open
  useEffect(() => {
    const controller = new AbortController();
    setCreatingLink(true);
    setShortCode(null);

    void aurixApi
      .createShareLink(track, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const code = res.link?.code || null;
        setShortCode(code);
        if (code) {
          setShortUrl(res.shortUrl || buildShortSongUrl(currentOrigin, code));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setShortUrl(buildTrackShareUrl(currentOrigin, track.id));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setCreatingLink(false);
      });

    return () => controller.abort();
  }, [track.id, track.youtubeVideoId, currentOrigin]);

  // Load album art safely via server-side image proxy so canvas export is never tainted
  useEffect(() => {
    let cancelled = false;
    setArtworkImg(null);
    void loadProxiedArtworkImage(track.coverUrl).then((img) => {
      if (!cancelled) setArtworkImg(img);
    });
    return () => {
      cancelled = true;
    };
  }, [track.coverUrl]);

  // Render live canvas preview whenever format, style, artwork, short link, or color updates
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    renderShareCardToCanvas(canvas, {
      track,
      format,
      style: activeStyle,
      dominantRgb,
      lyricLines,
      artworkImage: artworkImg,
      shortLinkLabel,
    });
  }, [
    track,
    format,
    activeStyle,
    dominantRgb[0],
    dominantRgb[1],
    dominantRgb[2],
    lyricLines,
    artworkImg,
    shortLinkLabel,
  ]);

  const cycleStyle = (delta: number) => {
    triggerHapticTap(8);
    setStyleIdx((prev) => (prev + delta + SHARE_CARD_STYLES.length) % SHARE_CARD_STYLES.length);
  };

  const ensureShortUrl = async (): Promise<{ url: string; label: string }> => {
    if (shortCode && shortUrl) {
      return { url: shortUrl, label: formatReadableShortLink(shortUrl, shortCode) };
    }
    try {
      const res = await aurixApi.createShareLink(track);
      if (res.link?.code) {
        const nextUrl = res.shortUrl || buildShortSongUrl(currentOrigin, res.link.code);
        setShortCode(res.link.code);
        setShortUrl(nextUrl);
        return { url: nextUrl, label: formatReadableShortLink(nextUrl, res.link.code) };
      }
    } catch {
      // Fallback to track URL if rate-limited or offline
    }
    const fallbackUrl = shortUrl || buildTrackShareUrl(currentOrigin, track.id);
    return { url: fallbackUrl, label: formatReadableShortLink(currentOrigin) };
  };

  const handleCopyLink = async () => {
    triggerHapticTap(12);
    const { url } = await ensureShortUrl();
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedJustNow(true);
      window.setTimeout(() => setCopiedJustNow(false), 2200);
      pushToast(SHARE_LINK_COPIED_TOAST);
      setShareTip(SHARE_LINK_COPIED_TOAST);
    } else {
      pushToast('Could not copy link right now.', 'error');
    }
  };

  const handleShareCard = async (shortcutId: string) => {
    if (sharingId) return;
    triggerHapticTap(12);
    setSharingId(shortcutId);
    setShareTip(null);

    try {
      const { url: shareUrl, label: cardLinkLabel } = await ensureShortUrl();

      // Automatically copy link on every share shortcut because Snapchat/Instagram drop text when an image is attached
      const copied = await copyTextToClipboard(shareUrl);
      if (copied) {
        pushToast(SHARE_LINK_COPIED_TOAST);
      }

      const exportCanvas = document.createElement('canvas');
      renderShareCardToCanvas(exportCanvas, {
        track,
        format,
        style: activeStyle,
        dominantRgb,
        lyricLines,
        artworkImage: artworkImg,
        shortLinkLabel: cardLinkLabel,
      });

      const blob = await canvasToShareBlob(exportCanvas, format);
      if (!blob) {
        pushToast('Could not generate share card right now.', 'error');
        return;
      }

      const safeSlug =
        cleanTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 40) || 'song';
      const ext = getExportFileExtension(format);
      const mimeType = getExportMimeType(format);
      const filename = `aurix-${safeSlug}${isLyricsCard ? '-lyrics' : ''}.${ext}`;

      const result = await shareOrDownloadCard({
        blob,
        filename,
        mimeType,
        title: `${cleanTitle} - ${track.artistName}`,
        text: `Listen on AURIX 🎧 ${shareUrl}`,
        url: shareUrl,
      });

      if (result.method === 'cancelled') {
        return;
      }
      if (result.method === 'download' && result.message) {
        setShareTip(result.message);
        pushToast(result.message);
      } else if (result.method === 'web-share') {
        if (!copied) {
          pushToast('Shared from AURIX');
        }
      } else if (result.method === 'error' && result.message) {
        pushToast(result.message, 'error');
      }
    } finally {
      setSharingId(null);
    }
  };

  return (
    <LiquidGlassSheetFrame
      track={track}
      ariaLabel={isLyricsCard ? `Share lyrics for ${cleanTitle}` : `Share ${cleanTitle}`}
      testId="share-song-sheet"
      onClose={onClose}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 pb-1.5">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        ) : (
          <span className="w-11 h-11" aria-hidden="true" />
        )}

        <h2 className="text-[16px] font-bold text-white tracking-tight">
          {isLyricsCard ? 'Share Lyrics' : 'Share Song'}
        </h2>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Share Song"
          className="w-11 h-11 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Live Canvas Card Preview (checkerboard behind transparent Sticker so transparency is visible) */}
      <div
        className="flex flex-col items-center py-1.5 select-none"
        onPointerDown={(e) => {
          swipeStartXRef.current = e.clientX;
        }}
        onPointerUp={(e) => {
          if (swipeStartXRef.current === null) return;
          const dx = e.clientX - swipeStartXRef.current;
          swipeStartXRef.current = null;
          if (Math.abs(dx) >= 42) {
            cycleStyle(dx < 0 ? 1 : -1);
          }
        }}
      >
        <div
          data-testid="share-preview-stage"
          data-checkerboard={format === 'sticker' ? 'true' : 'false'}
          className={`relative flex items-center justify-center rounded-3xl overflow-hidden transition-all duration-200 ${
            format === 'story'
              ? 'w-[154px] h-[274px] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.75)]'
              : 'w-[214px] h-[268px] p-2 aurix-checkerboard border border-white/15'
          }`}
        >
          <canvas
            ref={previewCanvasRef}
            data-testid="share-card-canvas"
            data-format={format}
            data-style={activeStyle}
            data-short-code={shortCode || ''}
            aria-label={`Preview of ${cleanTitle} share card (${format}, ${activeStyle})`}
            className={`max-w-full max-h-full w-auto h-auto ${
              format === 'story' ? 'rounded-2xl' : ''
            }`}
          />
        </div>

        {/* Format Toggle: Full story (default) vs Sticker (transparent) */}
        <div
          role="group"
          aria-label="Card format"
          className="mt-3 inline-flex items-center p-1 rounded-full bg-white/10 border border-white/15"
        >
          <button
            type="button"
            onClick={() => {
              triggerHapticTap(8);
              setFormat('story');
            }}
            data-testid="share-format-story"
            aria-pressed={format === 'story'}
            className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
              format === 'story'
                ? 'bg-white text-[#111114] shadow-sm'
                : 'text-white/80 hover:text-white'
            }`}
          >
            Full story
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHapticTap(8);
              setFormat('sticker');
            }}
            data-testid="share-format-sticker"
            aria-pressed={format === 'sticker'}
            className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
              format === 'sticker'
                ? 'bg-white text-[#111114] shadow-sm'
                : 'text-white/80 hover:text-white'
            }`}
          >
            Sticker (transparent)
          </button>
        </div>

        {/* 3 Swipeable Card Styles */}
        <div
          role="group"
          aria-label="Card style"
          className="mt-2 flex items-center justify-center gap-1.5"
        >
          {SHARE_CARD_STYLES.map((s, idx) => {
            const active = idx === styleIdx;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  triggerHapticTap(8);
                  setStyleIdx(idx);
                }}
                data-testid={`share-style-${s.id}`}
                aria-pressed={active}
                className={`min-h-[34px] px-3 rounded-full text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white/20 text-white border border-white/30'
                    : 'text-white/65 hover:text-white border border-transparent'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Always-visible Short Song Link + Copy Link Bar */}
      <div className="mt-2.5 flex items-center gap-2 rounded-2xl bg-white/10 border border-white/18 px-3 py-2">
        <Link2 className="w-4 h-4 text-[#ffb347] shrink-0" />
        <span
          data-testid="share-short-link-text"
          className="flex-1 min-w-0 truncate text-xs font-mono text-white/90"
        >
          {creatingLink ? 'Creating short song link…' : shortLinkLabel}
        </span>
        <button
          type="button"
          onClick={() => void handleCopyLink()}
          data-testid="share-shortcut-copy-link"
          aria-label="Copy Link"
          className="shrink-0 min-h-[36px] px-3 rounded-xl bg-white/16 hover:bg-white/24 border border-white/20 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
        >
          {copiedJustNow ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#ffb347]" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Link</span>
            </>
          )}
        </button>
      </div>

      {/* Thin divider */}
      <div className="h-px w-full bg-white/15 my-3" role="separator" />

      {/* Neutral Glass Circle Shortcuts (simple line icons, no third-party brand logos) */}
      <div
        className="flex items-start gap-2.5 overflow-x-auto pb-1.5 pt-0.5 px-0.5 snap-x"
        role="group"
        aria-label="Share destinations"
      >
        {SHARE_SHORTCUTS.map(({ id, label, Icon }) => {
          const isBusy = sharingId === id;
          return (
            <button
              key={id}
              type="button"
              disabled={Boolean(sharingId)}
              onClick={() => void handleShareCard(id)}
              data-testid={`share-shortcut-${id}`}
              aria-label={label}
              className="snap-start shrink-0 w-[64px] flex flex-col items-center gap-1.5 text-center group focus-visible:outline-none"
            >
              <span className="liquid-glass-circle w-13 h-13 rounded-full flex items-center justify-center text-white group-focus-visible:ring-2 group-focus-visible:ring-white/80">
                {isBusy ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#ffb347]" />
                ) : (
                  <Icon className="w-5 h-5 stroke-[1.75]" />
                )}
              </span>
              <span className="text-[11px] leading-tight text-white/85 font-medium line-clamp-2">
                {label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Snapchat caption/chat link hint */}
      <p
        data-testid="snapchat-link-hint"
        className="mt-1.5 px-2 text-[11.5px] leading-snug text-white/70 text-center"
      >
        {SNAPCHAT_LINK_HINT}
      </p>

      {shareTip && (
        <p
          role="status"
          data-testid="share-fallback-tip"
          className="mt-2 px-3.5 py-2.5 rounded-2xl bg-white/10 border border-white/15 text-xs text-white/90 text-center"
        >
          {shareTip}
        </p>
      )}
    </LiquidGlassSheetFrame>
  );
};

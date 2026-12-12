import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, X } from 'lucide-react';
import { buildJamJoinUrl } from '../../utils/deepLinkRoutes';
import { useAurixStore } from '../../store/useAurixStore';

interface JamQrInviteModalProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  roomName: string;
}

export const JamQrInviteModal: React.FC<JamQrInviteModalProps> = ({
  open,
  onClose,
  roomCode,
  roomName,
}) => {
  const { pushToast } = useAurixStore();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const joinUrl =
    typeof window !== 'undefined'
      ? buildJamJoinUrl(window.location.origin, roomCode)
      : `/j/${roomCode}`;

  useEffect(() => {
    if (!open || !roomCode) return;
    let cancelled = false;
    QRCode.toDataURL(joinUrl, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B0B0F',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, roomCode, joinUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      pushToast('Jam invite link copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast(`Room code: ${roomCode}`);
    }
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Invite friends to Jam with QR code"
      data-testid="jam-qr-invite-modal"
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
        className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] border border-white/[0.22] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 text-[#FFB347] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">Invite to Jam</h2>
              <p className="text-xs text-white/70 truncate">{roomName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR invite"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3">
          <div className="p-3.5 rounded-[24px] bg-white shadow-xl">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code to join Jam room ${roomCode}`}
                data-testid="jam-qr-image"
                className="w-56 h-56 block rounded-xl"
              />
            ) : (
              <div className="w-56 h-56 rounded-xl bg-neutral-200 animate-pulse" />
            )}
          </div>
          <p className="text-xs text-white/75 text-center">
            Scan with a phone camera or tap &quot;Scan to join&quot; in AURIX
          </p>
          <p className="font-mono-tabular text-sm font-semibold tracking-[0.18em] text-[#FFB347] px-3.5 py-1 rounded-full bg-white/[0.08] border border-white/15">
            {roomCode}
          </p>
        </div>

        <div className="space-y-2">
          <div className="rounded-2xl bg-black/35 border border-white/15 px-3.5 py-2.5 text-xs text-white/85 font-mono-tabular truncate">
            {joinUrl}
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="glass-tap w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-white text-[#08080A] text-sm font-semibold hover:bg-white/95"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied invite link' : 'Copy invite link'}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
